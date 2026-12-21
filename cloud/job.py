"""Entrada del trabajo privado de Cloud Run."""
import os
import sys
from functools import partial
from pathlib import Path

from storage_state import RoutingInProgress, lock_routing, persist_cache, restore_cache

ROOT = Path(__file__).resolve().parents[1]
RUNTIME_FILES = (
    'data/Correccions.csv',
    'models/address_model4/config.json',
    'models/address_model4/generation_config.json',
    'models/address_model4/model.safetensors',
    'models/address_model4/spiece.model',
    'models/address_model4/tokenizer_config.json',
    'models/address_model4/special_tokens_map.json',
    'models/address_model4/added_tokens.json',
)


def download_assets(bucket):
    print('Preparando el modelo y las correcciones desde el almacenamiento privado.')
    for relative in RUNTIME_FILES:
        bucket.blob(f'assets/{relative}').download_to_filename(str(ROOT / relative), timeout=120)


def run_job(bucket, route_main):
    with lock_routing(bucket):
        download_assets(bucket)
        snapshot = restore_cache(bucket)
        try:
            return route_main([])
        finally:
            persist_cache(bucket, snapshot)


def main():
    try:
        from google.cloud import storage
        from main import main as route_main

        bucket = storage.Client().bucket(os.environ['BIKELOGIC_STORAGE_BUCKET'])
        return run_job(bucket, partial(route_main, usar_perfiles=True))
    except RoutingInProgress:
        print('Ya hay un cálculo de rutas en marcha. Esta ejecución no publicará resultados.', file=sys.stderr)
        return 2
    except Exception as error:
        print(f'No se completó el trabajo en la nube ({type(error).__name__}). Revisa los permisos y los recursos de despliegue.', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
