"""Configuración del job. La imagen instala este archivo como src/config.py."""
import csv
import os
import re
from pathlib import Path

SCOPES = ['https://www.googleapis.com/auth/spreadsheets']
KEY_FILE = None
SPREADSHEET_ID = os.environ['BIKELOGIC_SPREADSHEET_ID']
GOOGLE_MAPS_API_KEY = os.environ['BIKELOGIC_MAPS_API_KEY'].strip()
DEPOT_COORDS = (41.47855, 2.07228)
DEPOT_ADDRESS = 'CARRER DE SOLSONA 22, SANT CUGAT DEL VALLES 08173'

DATA_DIR = Path(__file__).resolve().parents[1] / 'data'
ZONES = {'Indust': 'Fabriques', 'Centre': 'Centre', 'Mirasol': 'Mirasol'}
POINT = re.compile(r'POINT\s*\(\s*([-0-9.]+)\s+([-0-9.]+)\s*\)')


def leer_puntos_csv(filename, minimum):
    with (DATA_DIR / filename).open(encoding='utf-8', newline='') as source:
        points = []
        for row in csv.DictReader(source):
            match = POINT.fullmatch(row['WKT'].strip())
            if match:
                longitude, latitude = map(float, match.groups())
                points.append((latitude, longitude))
    if len(points) < minimum:
        raise ValueError(f'El archivo {filename} no contiene suficientes puntos de ruta.')
    return points


ZONE_POLYGONS = {
    zone: leer_puntos_csv(f"Poligons i Rutes- Poligon {'centre' if zone == 'Centre' else name}.csv", 3)
    for zone, name in ZONES.items()
}
ZONE_ROUTE_LINES = {
    zone: leer_puntos_csv(f'Poligons i Rutes- Linea {name}.csv', 2)
    for zone, name in ZONES.items()
}
