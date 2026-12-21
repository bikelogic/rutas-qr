"""Caché privada y exclusión mutua entre ejecuciones del trabajo de rutas."""
import json
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

from google.api_core.exceptions import NotFound, PreconditionFailed

import geocoding

CACHE_PREFIX = 'cache/geocoding/'
LOCK_OBJECT = 'locks/publish-routes'
# El despliegue configura un tiempo máximo de ejecución de 20 minutos.
LOCK_TTL = timedelta(minutes=25)


class RoutingInProgress(RuntimeError):
    pass


@contextmanager
def lock_routing(bucket):
    for _ in range(3):
        blob = bucket.blob(LOCK_OBJECT)
        try:
            blob.upload_from_string('', if_generation_match=0, timeout=15)
            generation = int(blob.generation)
            break
        except PreconditionFailed:
            try:
                blob.reload(timeout=15)
                if datetime.now(timezone.utc) - blob.updated < LOCK_TTL:
                    raise RoutingInProgress from None
                blob.delete(if_generation_match=int(blob.generation), timeout=15)
            except (NotFound, PreconditionFailed):
                continue
    else:
        raise RoutingInProgress

    try:
        yield
    finally:
        try:
            blob.delete(if_generation_match=generation, timeout=15)
        except (NotFound, PreconditionFailed):
            pass


def restore_cache(bucket):
    """Prepara el archivo local con las coordenadas vigentes de todas las fechas."""
    snapshot = {}
    cache = {}
    now = time.time()
    for blob in bucket.list_blobs(prefix=CACHE_PREFIX, timeout=15):
        if not blob.name.endswith('.json'):
            continue
        try:
            raw = json.loads(blob.download_as_text(if_generation_match=int(blob.generation), timeout=15))
        except NotFound:
            continue
        except (ValueError, RecursionError):
            raw = None

        snapshot[blob.name] = (int(blob.generation), raw)
        valid, _ = geocoding._normalize_cache(raw, now)
        for address, entry in valid.items():
            previous = cache.get(address)
            if previous is None or entry['fetched_at'] > previous['fetched_at']:
                cache[address] = entry

    geocoding.CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
    geocoding._write_cache(cache)
    return snapshot


def persist_cache(bucket, snapshot):
    """Guarda solo los días modificados y borra entradas caducadas o sustituidas."""
    cache, _ = geocoding._read_cache(time.time())
    shards = {}
    for address, entry in geocoding._serialize_cache(cache).items():
        day = entry['fetched_at'][:10]
        shards.setdefault(day, {})[address] = entry
    new_objects = {f'{CACHE_PREFIX}{day}.json': (day, rows) for day, rows in shards.items()}

    for name in sorted(snapshot.keys() | new_objects.keys()):
        generation, previous = snapshot.get(name, (0, None))
        blob = bucket.blob(name)
        if name not in new_objects:
            try:
                blob.delete(if_generation_match=generation, timeout=15)
            except NotFound:
                pass
            continue
        day, rows = new_objects[name]
        if rows != previous:
            blob.custom_time = datetime.fromisoformat(day).replace(tzinfo=timezone.utc)
            try:
                blob.upload_from_string(
                    json.dumps(rows, ensure_ascii=False, allow_nan=False),
                    content_type='application/json', if_generation_match=generation, timeout=15,
                )
            except PreconditionFailed:
                # La regla de caducidad puede borrar el objeto mientras arranca el job.
                # El reintento solo lo crea si sigue sin existir.
                if not generation:
                    raise
                blob.upload_from_string(
                    json.dumps(rows, ensure_ascii=False, allow_nan=False),
                    content_type='application/json', if_generation_match=0, timeout=15,
                )
