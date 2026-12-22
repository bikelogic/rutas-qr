import importlib.util
import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from google.api_core.exceptions import NotFound, PreconditionFailed

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'src'), str(ROOT / 'cloud')]
import config
import geocoding
from job import run_job
from main import procesar_rutas
from sheets_manager import SheetsManager
from storage_state import CACHE_PREFIX, LOCK_OBJECT, RoutingInProgress, lock_routing


class Bucket:
    def __init__(self):
        self.objects = {}
        self.generation = 0

    def blob(self, name):
        return Blob(self, name)

    def list_blobs(self, prefix, **kwargs):
        return [self.blob(name).reload() for name in self.objects if name.startswith(prefix)]


class Blob:
    def __init__(self, bucket, name):
        self.bucket = bucket
        self.name = name
        self.custom_time = None

    def reload(self, **kwargs):
        try:
            data = self.bucket.objects[self.name]
        except KeyError:
            raise NotFound(self.name) from None
        self.generation = data['generation']
        self.updated = data['updated']
        return self

    def download_as_text(self, *, if_generation_match, **kwargs):
        self.reload()
        if self.generation != if_generation_match:
            raise PreconditionFailed(self.name)
        return self.bucket.objects[self.name]['body']

    def upload_from_string(self, body, *, if_generation_match, **kwargs):
        existing = self.bucket.objects.get(self.name, {})
        if existing.get('generation', 0) != if_generation_match:
            raise PreconditionFailed(self.name)
        self.bucket.generation += 1
        self.bucket.objects[self.name] = {
            'body': body, 'generation': self.bucket.generation,
            'updated': datetime.now(timezone.utc), 'custom_time': self.custom_time,
        }
        self.reload()

    def delete(self, *, if_generation_match, **kwargs):
        self.reload()
        if self.generation != if_generation_match:
            raise PreconditionFailed(self.name)
        del self.bucket.objects[self.name]


class TestCloudJob(unittest.TestCase):
    def test_selected_line_controls_the_published_order(self):
        a = (41.48, 2.08)
        b = (41.49, 2.09)
        stops = [(a, 'Carrer A', ['001']), (b, 'Carrer B', ['002'])]
        for line, expected in (([a, b], stops), ([b, a], stops[::-1])):
            with self.subTest(line=line):
                manager = Mock()
                manager.leer_perfil_ruta.return_value = {'name': 'Tarda', 'lines': {'Centre': line}}
                manager.leer_direcciones_completas.return_value = (['Carrer A', 'Carrer B'], ['001', '002'], [])
                with (
                    patch('main.crear_manager_sheets', return_value=manager),
                    patch('main.procesar_direcciones_con_modelo', return_value=['Carrer A', 'Carrer B']),
                    patch('main.geocode_and_store_fast', return_value=(stops, [])),
                    patch('main.separar_por_zonas', return_value={'Centre': stops}),
                ):
                    self.assertEqual(procesar_rutas(usar_perfiles=True), 0)
                manager.escribir_resultados_por_zona.assert_called_once_with({'Centre': expected}, excluir_inicio_fin=False)

    def test_selected_profile_is_read_from_the_sheet_and_validated(self):
        line = [[41.48, 2.08], [41.49, 2.09]]
        profile = {'name': 'Tarda', 'lines': {zone: line for zone in config.ZONE_ROUTE_LINES}}
        invalid_profile = {'name': 'Incomplet', 'lines': {'Centre': line}}
        for has_sheet, snapshot, expected in (
            (False, None, None),
            (True, None, None),
            (True, profile, profile),
            (True, invalid_profile, ValueError),
        ):
            with self.subTest(has_sheet=has_sheet, profile=snapshot):
                manager = SheetsManager.__new__(SheetsManager)
                manager.spreadsheet_id = 'routes-sheet'
                manager.sheet = Mock()
                title = 'Perfils de ruta' if has_sheet else 'Hoja 1'
                manager.sheet.get.return_value.execute.return_value = {'sheets': [{'properties': {'title': title}}]}
                manager.leer_columna = Mock(return_value=[json.dumps(snapshot)] if snapshot else [])
                if expected is ValueError:
                    with self.assertRaisesRegex(ValueError, 'cada zona'):
                        manager.leer_perfil_ruta()
                else:
                    self.assertEqual(manager.leer_perfil_ruta(), expected)
                if has_sheet:
                    manager.leer_columna.assert_called_once_with("'Perfils de ruta'!F2")
                else:
                    manager.leer_columna.assert_not_called()

    def test_cloud_config_uses_existing_routes_and_environment_identity(self):
        spec = importlib.util.spec_from_file_location('deployed_config', ROOT / 'cloud' / 'config.py')
        deployed_config = importlib.util.module_from_spec(spec)
        with patch.dict(os.environ, {'BIKELOGIC_SPREADSHEET_ID': 'testing', 'BIKELOGIC_MAPS_API_KEY': 'test\n'}):
            spec.loader.exec_module(deployed_config)
        self.assertIsNone(deployed_config.KEY_FILE)
        self.assertEqual(deployed_config.GOOGLE_MAPS_API_KEY, 'test')
        self.assertEqual(deployed_config.ZONE_POLYGONS, config.ZONE_POLYGONS)
        self.assertEqual(deployed_config.ZONE_ROUTE_LINES, config.ZONE_ROUTE_LINES)

    def test_cloud_lock_blocks_an_active_job_and_recovers_an_expired_lock(self):
        for stale in (False, True):
            with self.subTest(stale=stale):
                bucket = Bucket()
                bucket.blob(LOCK_OBJECT).upload_from_string('', if_generation_match=0)
                if stale:
                    bucket.objects[LOCK_OBJECT]['updated'] -= timedelta(minutes=26)
                    with lock_routing(bucket):
                        with self.assertRaises(RoutingInProgress):
                            with lock_routing(bucket):
                                self.fail('Otra ejecución no debe pasar el bloqueo')
                    self.assertNotIn(LOCK_OBJECT, bucket.objects)
                else:
                    with self.assertRaises(RoutingInProgress):
                        with lock_routing(bucket):
                            self.fail('Otra ejecución no debe pasar el bloqueo')
                    self.assertIn(LOCK_OBJECT, bucket.objects)

    def test_cloud_cache_survives_executions_and_removes_expired_coordinates(self):
        now = datetime.now(timezone.utc)
        expired = now - timedelta(days=31)
        bucket = Bucket()
        expired_name = f'{CACHE_PREFIX}{expired.date()}.json'
        bucket.blob(expired_name).upload_from_string(
            json.dumps({'Caducada': {'coords': [41.0, 2.0], 'fetched_at': expired.isoformat()}}),
            if_generation_match=0,
        )
        for first_run in (True, False):
            with self.subTest(first_run=first_run), TemporaryDirectory() as workspace:
                def process(argv):
                    self.assertEqual(argv, [])
                    cache = geocoding.load_cache()
                    self.assertNotIn('Caducada', cache)
                    if first_run:
                        self.assertEqual(cache, {})
                        geocoding.save_cache({
                            'Carrer A': {'coords': [41.5, 2.0], 'fetched_at': now.timestamp(), 'partial_match': True},
                        })
                    else:
                        self.assertEqual(cache['Carrer A']['coords'], [41.5, 2.0])
                        self.assertTrue(cache['Carrer A']['partial_match'])
                    return 0

                with patch('job.download_assets'), patch.object(
                    geocoding, 'CACHE_FILE', Path(workspace) / 'geocoding_cache.json',
                ):
                    self.assertEqual(run_job(bucket, process), 0)
                self.assertNotIn(expired_name, bucket.objects)
                self.assertNotIn(LOCK_OBJECT, bucket.objects)
                shard = bucket.objects[f'{CACHE_PREFIX}{now.date()}.json']
                self.assertEqual(shard['custom_time'].date(), now.date())
                if first_run:
                    generation = shard['generation']
                else:
                    self.assertEqual(shard['generation'], generation)


if __name__ == '__main__':
    unittest.main()
