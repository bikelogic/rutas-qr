"""
Módulo para geocodificación de direcciones usando Google Maps API
con caché persistente y procesamiento paralelo
"""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import requests
from filelock import FileLock, Timeout

from config import GOOGLE_MAPS_API_KEY

DEFAULT_CACHE_FILE = Path(__file__).resolve().parents[1] / 'data' / 'geocoding_cache.json'
CACHE_FILE = Path(os.environ.get('BIKELOGIC_GEOCODING_CACHE_PATH') or DEFAULT_CACHE_FILE).expanduser().resolve()
CACHE_TTL_SECONDS = 30 * 24 * 60 * 60
GEOCODING_TIMEOUT = (3, 10)
GEOCODING_RETRY_DELAYS = (1, 2)


class GeocodingError(RuntimeError):
    """La consulta falló por un motivo distinto a una dirección sin resultado."""


class _RetryableGeocodingError(GeocodingError):
    """Fallo temporal que admite un reintento de la misma consulta."""


def _file_lock():
    CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
    return FileLock(str(CACHE_FILE.with_name(CACHE_FILE.name + '.lock')), timeout=5)


def _temporary_cache_file():
    return CACHE_FILE.with_name(CACHE_FILE.name + '.tmp')


def _is_valid_cache_entry(entry, now):
    if not isinstance(entry, dict):
        return False
    coords = entry.get('coords')
    fetched_at = entry.get('fetched_at')
    return (
        type(fetched_at) in (int, float)
        and now - CACHE_TTL_SECONDS < fetched_at <= now
        and _valid_coordinates(coords)
    )


def _valid_coordinates(coords):
    return (
        isinstance(coords, (list, tuple)) and len(coords) == 2
        and type(coords[0]) in (int, float) and -90 <= coords[0] <= 90
        and type(coords[1]) in (int, float) and -180 <= coords[1] <= 180
    )


def _read_fetched_at(value):
    if not isinstance(value, str):
        return value

    if value.endswith('Z'):
        value = value[:-1] + '+00:00'
    try:
        date = datetime.fromisoformat(value)
        return date.timestamp() if date.tzinfo is not None else None
    except (ValueError, OverflowError, OSError):
        return None


def _read_cache(now):
    """Lee las entradas vigentes e indica si el archivo necesita saneamiento."""
    try:
        with CACHE_FILE.open(encoding='utf-8') as file:
            data = json.load(file)
    except FileNotFoundError:
        return {}, False
    except (ValueError, RecursionError):
        print('  ⚠️ Archivo de caché dañado. Se reconstruirá con nuevas consultas.')
        return {}, True

    return _normalize_cache(data, now)


def _normalize_cache(data, now):
    if not isinstance(data, dict):
        print('  ⚠️ Formato de caché inválido. Se reconstruirá con nuevas consultas.')
        return {}, True

    valid = {}
    needs_migration = False
    for address, entry in data.items():
        if not isinstance(entry, dict):
            continue
        stored_date = entry.get('fetched_at')
        normalized = {**entry, 'fetched_at': _read_fetched_at(stored_date)}
        if _is_valid_cache_entry(normalized, now):
            valid[address] = normalized
            if not isinstance(stored_date, str):
                needs_migration = True

    return valid, needs_migration or len(valid) != len(data)


def _serialize_cache(cache):
    return {
        address: {
            **entry,
            'fetched_at': datetime.fromtimestamp(entry['fetched_at'], timezone.utc).isoformat().replace('+00:00', 'Z'),
        }
        for address, entry in cache.items()
    }


def _write_cache(cache):
    """Reemplaza el archivo completo bajo el bloqueo del proceso que llama."""
    serialized = _serialize_cache(cache)
    temporary = _temporary_cache_file()
    temporary.unlink(missing_ok=True)
    try:
        with temporary.open('x', encoding='utf-8') as file:
            json.dump(serialized, file, ensure_ascii=False, indent=2, allow_nan=False)
            file.write('\n')
            file.flush()
            os.fsync(file.fileno())
        temporary.replace(CACHE_FILE)
    finally:
        temporary.unlink(missing_ok=True)


def load_cache():
    """Carga las coordenadas vigentes y purga las entradas antiguas del archivo."""
    cache = {}
    try:
        with _file_lock():
            cache, needs_cleanup = _read_cache(time.time())
            if needs_cleanup:
                _write_cache(cache)
            else:
                _temporary_cache_file().unlink(missing_ok=True)
    except (OSError, Timeout) as error:
        print(f'  ⚠️ No se ha podido leer o limpiar la caché: {type(error).__name__}')
    return cache


def save_cache(updates):
    """Añade los resultados nuevos sin perder las escrituras de otros procesos."""
    try:
        with _file_lock():
            now = time.time()
            cache, _ = _read_cache(now)
            for address, entry in updates.items():
                if not _is_valid_cache_entry(entry, now):
                    continue
                previous = cache.get(address)
                if previous is None or entry['fetched_at'] > previous['fetched_at']:
                    cache[address] = entry
            _write_cache(cache)
    except (OSError, Timeout) as error:
        print(f'  ⚠️ No se ha podido guardar la caché: {type(error).__name__}')


def get_from_cache(address, cache):
    """Devuelve las coordenadas si aún están vigentes."""
    entry = cache.get(address)
    if _is_valid_cache_entry(entry, time.time()):
        return tuple(entry['coords'])
    return None


def add_to_cache(address, coords, updates, fetched_at, precision):
    """Registra las coordenadas con la fecha y las señales de precisión de Google."""
    updates[address] = {'coords': list(coords), 'fetched_at': fetched_at, **precision}


def _es_dudosa(precision):
    location_type = precision.get('location_type')
    if precision.get('partial_match') is True or location_type in ('RANGE_INTERPOLATED', 'GEOMETRIC_CENTER', 'APPROXIMATE'):
        return True
    if location_type == 'ROOFTOP':
        return False
    anterior = precision.get('dudosa')
    return anterior if isinstance(anterior, bool) else None


def _request_coordinates(address, api_key):
    try:
        response = requests.get(
            'https://maps.googleapis.com/maps/api/geocode/json',
            params={'address': address, 'key': api_key},
            timeout=GEOCODING_TIMEOUT,
        )
    except (requests.Timeout, requests.ConnectionError):
        raise _RetryableGeocodingError('Fallo de conexión o tiempo de espera al consultar Google Maps.') from None
    except requests.RequestException:
        raise GeocodingError('No se pudo enviar la consulta a Google Maps.') from None

    http_status = response.status_code
    if http_status in (401, 403):
        raise GeocodingError(f'Google Maps denegó el acceso (HTTP {http_status}). Revisa la clave y sus permisos.')
    if http_status == 429:
        raise GeocodingError('Google Maps limitó las consultas (HTTP 429). Revisa la cuota antes de repetir el lote.')
    if http_status == 408 or 500 <= http_status < 600:
        raise _RetryableGeocodingError(f'Google Maps tuvo un fallo temporal (HTTP {http_status}).')
    if http_status != 200:
        raise GeocodingError(f'Google Maps rechazó la consulta (HTTP {http_status}).')

    try:
        data = response.json()
        status = data['status']
    except (ValueError, KeyError, TypeError):
        raise _RetryableGeocodingError('Google Maps devolvió una respuesta inválida.') from None

    if status == 'ZERO_RESULTS':
        return None
    if status == 'UNKNOWN_ERROR':
        raise _RetryableGeocodingError('Google Maps tuvo un fallo temporal (UNKNOWN_ERROR).')
    if status == 'OVER_QUERY_LIMIT':
        raise GeocodingError('Cuota de Google Maps agotada (OVER_QUERY_LIMIT).')
    if status == 'OVER_DAILY_LIMIT':
        raise GeocodingError('Google Maps bloqueó la consulta (OVER_DAILY_LIMIT). Revisa la cuota, la clave y la facturación.')
    if status == 'REQUEST_DENIED':
        raise GeocodingError('Google Maps denegó la consulta (REQUEST_DENIED). Revisa la clave y sus permisos.')
    if status == 'INVALID_REQUEST':
        raise GeocodingError('Google Maps rechazó los parámetros de la consulta (INVALID_REQUEST).')
    if status != 'OK':
        raise GeocodingError('Google Maps devolvió un estado inesperado.')

    try:
        result = data['results'][0]
        geometry = result['geometry']
        coords = (geometry['location']['lat'], geometry['location']['lng'])
    except (KeyError, IndexError, TypeError):
        raise _RetryableGeocodingError('Google Maps devolvió un resultado sin coordenadas válidas.') from None
    if not _valid_coordinates(coords):
        raise _RetryableGeocodingError('Google Maps devolvió un resultado sin coordenadas válidas.')
    precision = {}
    location_type = geometry.get('location_type')
    if isinstance(location_type, str):
        precision['location_type'] = location_type
    partial_match = result.get('partial_match')
    if isinstance(partial_match, bool):
        precision['partial_match'] = partial_match
    return coords, precision


def geocode_with_google_maps(address, google_maps_api_key=GOOGLE_MAPS_API_KEY, *, incluir_precision=False):
    """Devuelve las coordenadas, o None cuando Google confirma que no hay resultados."""
    for delay in (*GEOCODING_RETRY_DELAYS, None):
        try:
            result = _request_coordinates(address, google_maps_api_key)
            return result if incluir_precision or result is None else result[0]
        except _RetryableGeocodingError as error:
            if delay is None:
                raise GeocodingError(f'{error} Se agotaron los reintentos de la consulta.') from None
            time.sleep(delay)


def geocode_and_store(addresses, google_maps_api_key=GOOGLE_MAPS_API_KEY, delay=0.3, use_cache=True,
                      use_parallel=False, max_workers=5, codigos_barras=None, precision_por_punto=None):
    """Agrupa los códigos por coordenada y separa las direcciones sin resultado."""
    geocoded_addresses_dict = {}
    not_found_addresses = []
    address_to_codigos = {}
    codes = list(codigos_barras) if codigos_barras is not None else []
    for index, address in enumerate(addresses):
        address_codes = address_to_codigos.setdefault(address, [])
        if index < len(codes) and codes[index]:
            address_codes.append(codes[index])

    cache = load_cache() if use_cache else {}
    updates = {}
    addresses_to_geocode = []
    for address, codes_for_address in address_to_codigos.items():
        cached_coords = get_from_cache(address, cache)
        if cached_coords is None:
            addresses_to_geocode.append(address)
        else:
            dudosa = _es_dudosa(cache[address])
            _add_delivery_point(geocoded_addresses_dict, cached_coords, address, codes_for_address, dudosa)

    cache_hits = len(address_to_codigos) - len(addresses_to_geocode)
    if use_cache:
        print(f"  ✓ Caché: {cache_hits} direcciones recuperadas, {len(addresses_to_geocode)} por consultar")

    if use_parallel and len(addresses_to_geocode) > 10:
        results = _geocode_parallel(addresses_to_geocode, google_maps_api_key, max_workers, delay)
    else:
        results = _geocode_sequential(addresses_to_geocode, google_maps_api_key, delay)

    try:
        for address, coords, precision, fetched_at in results:
            if coords is None:
                not_found_addresses.append([address])
                continue
            _add_delivery_point(geocoded_addresses_dict, coords, address, address_to_codigos[address], _es_dudosa(precision))
            if use_cache:
                add_to_cache(address, coords, updates, fetched_at, precision)
    finally:
        if updates:
            save_cache(updates)

    geocoded_addresses = [
        (coords, data['address'], data['codigos'])
        for coords, data in geocoded_addresses_dict.items()
    ]
    if precision_por_punto is not None:
        precision_por_punto.update({coords: data['dudosa'] for coords, data in geocoded_addresses_dict.items()})
    return geocoded_addresses, not_found_addresses


def _add_delivery_point(points, coords, address, codes, dudosa):
    point = points.setdefault(coords, {'address': address, 'codigos': [], 'dudosa': dudosa})
    # Una señal dudosa prevalece cuando se agrupan varias direcciones en una parada.
    if dudosa is True or (dudosa is None and point['dudosa'] is False):
        point['dudosa'] = dudosa
    for code in codes:
        if code not in point['codigos']:
            point['codigos'].append(code)


def _geocode_single(address, api_key):
    result = geocode_with_google_maps(address, api_key, incluir_precision=True)
    coords, precision = result if result is not None else (None, {})
    return address, coords, precision, time.time()


def _geocode_sequential(addresses, api_key, delay):
    for address in addresses:
        yield _geocode_single(address, api_key)
        if delay > 0:
            time.sleep(delay)


def _geocode_parallel(addresses, api_key, max_workers, delay):
    """Consulta lotes limitados y guarda los resultados ya obtenidos antes de propagar un fallo."""
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        for start in range(0, len(addresses), max_workers):
            batch = addresses[start:start + max_workers]
            futures = [executor.submit(_geocode_single, address, api_key) for address in batch]
            failure = None
            for future in as_completed(futures):
                try:
                    result = future.result()
                except GeocodingError as error:
                    if failure is None:
                        failure = error
                else:
                    yield result

            if failure is not None:
                raise failure
            if delay > 0 and start + len(batch) < len(addresses):
                time.sleep(delay)


def geocode_and_store_fast(addresses, google_maps_api_key=GOOGLE_MAPS_API_KEY, max_workers=10,
                           codigos_barras=None, precision_por_punto=None):
    """
    Versión rápida de geocodificación con caché y paralelización habilitados.
    Recomendado para grandes volúmenes de direcciones.
    
    Args:
        addresses (list): Lista de direcciones
        google_maps_api_key (str): API key de Google Maps
        max_workers (int): Número de hilos paralelos (default: 10)
        codigos_barras (list): Lista de códigos de barras asociados a cada dirección
        precision_por_punto (dict): Recibe por coordenada True si es dudosa, False si es precisa o None si se desconoce.
        
    Returns:
        tuple: (geocoded_addresses, not_found_addresses)
            - geocoded_addresses: Lista única por coordenada [(coords, address, codigos_barras), ...]
            - not_found_addresses: Lista de direcciones no encontradas
    """
    return geocode_and_store(
        addresses,
        google_maps_api_key=google_maps_api_key,
        delay=0.1,  # Delay reducido con paralelo
        use_cache=True,
        use_parallel=True,
        max_workers=max_workers,
        codigos_barras=codigos_barras,
        precision_por_punto=precision_por_punto,
    )


def clear_cache(address=None):
    """Invalida una dirección exacta o vacía la caché completa."""
    try:
        with _file_lock():
            if address is None:
                CACHE_FILE.unlink(missing_ok=True)
                _temporary_cache_file().unlink(missing_ok=True)
            else:
                cache, needs_cleanup = _read_cache(time.time())
                if cache.pop(address, None) is not None or needs_cleanup:
                    _write_cache(cache)
    except (OSError, Timeout) as error:
        print(f'  ⚠️ No se ha podido invalidar la caché: {type(error).__name__}')


def get_cache_stats():
    """
    Obtiene estadísticas sobre el caché.
    
    Returns:
        dict: Estadísticas del caché
    """
    cache = load_cache()
    
    total = len(cache)
    
    return {
        'total': total,
        'geocoded': total,
        'not_found': 0,
        'file': CACHE_FILE,
        'exists': os.path.exists(CACHE_FILE)
    }
