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
        and isinstance(coords, list) and len(coords) == 2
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


def _write_cache(cache):
    """Reemplaza el archivo completo bajo el bloqueo del proceso que llama."""
    serialized = {
        address: {
            **entry,
            'fetched_at': datetime.fromtimestamp(entry['fetched_at'], timezone.utc).isoformat().replace('+00:00', 'Z'),
        }
        for address, entry in cache.items()
    }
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


def add_to_cache(address, coords, updates, fetched_at):
    """Registra las coordenadas con la fecha de consulta."""
    updates[address] = {'coords': list(coords), 'fetched_at': fetched_at}


def geocode_with_google_maps(address, google_maps_api_key=GOOGLE_MAPS_API_KEY):
    """
    Geocodifica una dirección usando Google Maps Geocoding API.
    
    Args:
        address (str): Dirección a geocodificar
        google_maps_api_key (str): API key de Google Maps
        
    Returns:
        tuple: (latitud, longitud) o None si no se pudo geocodificar
    """
    print(f"  🌐 API Google Maps: Geocodificando '{address[:60]}...'")
    
    base_url = "https://maps.googleapis.com/maps/api/geocode/json"
    params = {"address": address, "key": google_maps_api_key}
    
    response = requests.get(base_url, params=params)
    
    if response.status_code == 200:
        data = response.json()
        if data['status'] == 'OK':
            lat = data['results'][0]['geometry']['location']['lat']
            lon = data['results'][0]['geometry']['location']['lng']
            print(f"     ✓ Encontrado: ({lat}, {lon})")
            return (lat, lon)
        else:
            print(f"     ✗ No encontrado (status: {data['status']})")
    else:
        print(f"     ✗ Error HTTP {response.status_code}")
    
    return None


def geocode_and_store(addresses, google_maps_api_key=GOOGLE_MAPS_API_KEY, delay=0.3, use_cache=True, use_parallel=False, max_workers=5, codigos_barras=None):
    """
    Geocodifica una lista de direcciones eliminando duplicados (mismas coordenadas).
    Solo mantiene la primera dirección por cada coordenada única, pero agrupa todos los códigos de barras.
    
    Args:
        addresses (list): Lista de direcciones a geocodificar
        google_maps_api_key (str): API key de Google Maps
        delay (float): Tiempo de espera entre llamadas a la API (segundos)
        use_cache (bool): Si True, usa caché persistente
        use_parallel (bool): Si True, usa procesamiento paralelo
        max_workers (int): Número máximo de hilos paralelos
        codigos_barras (list): Lista de códigos de barras asociados a cada dirección
        
    Returns:
        tuple: (geocoded_addresses, not_found_addresses)
            - geocoded_addresses: Lista única por coordenada [(coords, address, codigos_barras), ...]
            - not_found_addresses: Lista de direcciones no encontradas
    """
    geocoded_addresses_dict = {}  # {coords: {'address': str, 'codigos': list}}
    not_found_addresses = []
    
    # Si no hay códigos de barras, crear lista vacía
    if codigos_barras is None:
        codigos_barras = [''] * len(addresses)
    
    # Asegurar que las listas tengan el mismo tamaño
    while len(codigos_barras) < len(addresses):
        codigos_barras.append('')
    
    # Crear mapeo dirección -> lista de códigos de barras (acumulando duplicados)
    address_to_codigos = {}
    for addr, cod in zip(addresses, codigos_barras):
        if addr not in address_to_codigos:
            address_to_codigos[addr] = []
        if cod:  # Solo agregar si el código no está vacío
            address_to_codigos[addr].append(cod)
    
    # Cargar caché si está habilitado
    cache = load_cache() if use_cache else {}
    updates = {} if use_cache else None
    cache_hits = 0
    
    # Separar direcciones en caché y no caché
    addresses_to_geocode = []
    
    for address, codigos_list in address_to_codigos.items():
        cached_coords = get_from_cache(address, cache)
        
        if cached_coords:
            # Usar coordenadas del caché
            cache_hits += 1
            if cached_coords not in geocoded_addresses_dict:
                geocoded_addresses_dict[cached_coords] = {'address': address, 'codigos': []}
            # Agregar todos los códigos de barras de esta dirección
            for codigo in codigos_list:
                if codigo and codigo not in geocoded_addresses_dict[cached_coords]['codigos']:
                    geocoded_addresses_dict[cached_coords]['codigos'].append(codigo)
        else:
            addresses_to_geocode.append(address)
    
    if use_cache:
        print(f"  ✓ Caché: {cache_hits} direcciones recuperadas, {len(addresses_to_geocode)} nuevas a geocodificar")
    
    # Geocodificar direcciones no encontradas en caché
    try:
        if use_parallel and len(addresses_to_geocode) > 10:
            # Geocodificación paralela
            _geocode_parallel(
                addresses_to_geocode, 
                geocoded_addresses_dict, 
                not_found_addresses,
                updates,
                google_maps_api_key,
                max_workers,
                delay,
                address_to_codigos
            )
        elif addresses_to_geocode:
            # Geocodificación secuencial
            _geocode_sequential(
                addresses_to_geocode,
                geocoded_addresses_dict,
                not_found_addresses,
                updates,
                google_maps_api_key,
                delay,
                address_to_codigos
            )
    finally:
        if updates:
            save_cache(updates)
    
    # Detectar y reportar duplicados
    total_codigos = sum(len(data['codigos']) for data in geocoded_addresses_dict.values())
    puntos_unicos = len(geocoded_addresses_dict)
    
    if total_codigos > puntos_unicos:
        print(f"  📍 {total_codigos - puntos_unicos} direcciones con coordenadas duplicadas (mismo punto de entrega)")
    
    # Convertir el diccionario a una lista de tuplas (coords, address, codigos_barras)
    geocoded_addresses = [
        (coords, data['address'], data['codigos']) 
        for coords, data in geocoded_addresses_dict.items()
    ]
    
    return geocoded_addresses, not_found_addresses


def _geocode_sequential(addresses, geocoded_dict, not_found_list, updates, api_key, delay, address_to_codigos=None):
    """
    Geocodificación secuencial (una por una).
    
    Args:
        addresses (list): Direcciones a geocodificar
        geocoded_dict (dict): Diccionario de resultados
        not_found_list (list): Lista de no encontradas
        updates (dict | None): Resultados nuevos que se guardarán en la caché.
        api_key (str): API key
        delay (float): Delay entre llamadas
        address_to_codigos (dict): Mapeo dirección -> lista de códigos de barras
    """
    if address_to_codigos is None:
        address_to_codigos = {}
    
    for address in addresses:
        coords = geocode_with_google_maps(address, api_key)
        fetched_at = time.time()
        codigos_list = address_to_codigos.get(address, [])
        
        if coords:
            # Agrupar direcciones con las mismas coordenadas
            if coords not in geocoded_dict:
                geocoded_dict[coords] = {'address': address, 'codigos': []}
            # Agregar todos los códigos de esta dirección
            for codigo in codigos_list:
                if codigo and codigo not in geocoded_dict[coords]['codigos']:
                    geocoded_dict[coords]['codigos'].append(codigo)
            if updates is not None:
                add_to_cache(address, coords, updates, fetched_at)
        else:
            not_found_list.append([address])
        
        # Esperar para no sobrepasar límites de la API
        if delay > 0:
            time.sleep(delay)


def _geocode_parallel(addresses, geocoded_dict, not_found_list, updates, api_key, max_workers, delay, address_to_codigos=None):
    """
    Geocodificación paralela usando ThreadPoolExecutor.
    
    Args:
        addresses (list): Direcciones a geocodificar
        geocoded_dict (dict): Diccionario de resultados
        not_found_list (list): Lista de no encontradas
        updates (dict | None): Resultados nuevos que se guardarán en la caché.
        api_key (str): API key
        max_workers (int): Número de hilos
        delay (float): Delay entre lotes
        address_to_codigos (dict): Mapeo dirección -> lista de códigos de barras
    """
    if address_to_codigos is None:
        address_to_codigos = {}
    
    def geocode_single(address):
        """Geocodifica una dirección individual"""
        coords = geocode_with_google_maps(address, api_key)
        return address, coords, time.time()
    
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        # Enviar todas las tareas
        future_to_address = {
            executor.submit(geocode_single, addr): addr 
            for addr in addresses
        }
        
        # Procesar resultados a medida que se completan
        for i, future in enumerate(as_completed(future_to_address)):
            address, coords, fetched_at = future.result()
            codigos_list = address_to_codigos.get(address, [])
            
            if coords:
                if coords not in geocoded_dict:
                    geocoded_dict[coords] = {'address': address, 'codigos': []}
                # Agregar todos los códigos de esta dirección
                for codigo in codigos_list:
                    if codigo and codigo not in geocoded_dict[coords]['codigos']:
                        geocoded_dict[coords]['codigos'].append(codigo)
                if updates is not None:
                    add_to_cache(address, coords, updates, fetched_at)
            else:
                not_found_list.append([address])
            
            # Pequeño delay cada cierto número de peticiones
            if delay > 0 and (i + 1) % max_workers == 0:
                time.sleep(delay)


def geocode_and_store_fast(addresses, google_maps_api_key=GOOGLE_MAPS_API_KEY, max_workers=10, codigos_barras=None):
    """
    Versión rápida de geocodificación con caché y paralelización habilitados.
    Recomendado para grandes volúmenes de direcciones.
    
    Args:
        addresses (list): Lista de direcciones
        google_maps_api_key (str): API key de Google Maps
        max_workers (int): Número de hilos paralelos (default: 10)
        codigos_barras (list): Lista de códigos de barras asociados a cada dirección
        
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
        codigos_barras=codigos_barras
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
