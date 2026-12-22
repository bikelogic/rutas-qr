import json
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
import geocoding


NOW = 1_800_000_000
NOW_ISO = '2027-01-15T08:00:00Z'
DAY = 24 * 60 * 60


def entry(fetched_at=NOW, coords=(41.4, 2.0)):
    return {'coords': list(coords), 'fetched_at': fetched_at}


class TestGeocodingCache(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.file = directory / 'data' / 'geocoding_cache.json'
        self.file.parent.mkdir()
        self.enterContext(patch.object(geocoding, 'CACHE_FILE', self.file))
        self.clock = self.enterContext(patch.object(geocoding.time, 'time', return_value=NOW))

    def test_purga_entradas_caducadas_o_invalidas(self):
        casos = [
            ('justo antes de caducar', entry(NOW - 30 * DAY + 1), True),
            ('exactamente 30 días', entry(NOW - 30 * DAY), False),
            ('más de 30 días', entry(NOW - 31 * DAY), False),
            ('fecha ISO que ha caducado', entry('2026-12-16T08:00:00Z'), False),
            ('fecha ISO sin zona horaria', entry('2027-01-15T08:00:00'), False),
            ('fecha ISO incorrecta', entry('2027-14-15T08:00:00Z'), False),
            ('caché antigua sin fecha', [41.4, 2.0], False),
            ('resultado sin coordenadas', None, False),
            ('fecha en el futuro', entry(NOW + 1), False),
            ('latitud fuera de rango', entry(coords=(91, 2.0)), False),
            ('longitud fuera de rango', entry(coords=(41.4, -181)), False),
        ]
        for nombre, registro, valid in casos:
            with self.subTest(caso=nombre):
                original = {'Carrer vigent 1': entry(), 'Carrer de prova 2': registro}
                self.file.write_text(json.dumps(original), encoding='utf-8')

                cache = geocoding.load_cache()

                expected = original if valid else {'Carrer vigent 1': entry()}
                self.assertEqual(cache, expected)
                stored = {'Carrer vigent 1': entry(NOW_ISO)}
                if valid:
                    stored['Carrer de prova 2'] = entry('2026-12-16T08:00:01Z')
                self.assertEqual(json.loads(self.file.read_text(encoding='utf-8')), stored)

    def test_convierte_la_fecha_existente_a_utc_sin_renovar_la_caducidad(self):
        address = 'Carrer de prova 1'
        fetched_at = NOW - 29 * DAY + 0.125
        self.file.write_text(json.dumps({address: entry(fetched_at)}), encoding='utf-8')

        self.assertEqual(geocoding.load_cache(), {address: entry(fetched_at)})
        self.assertEqual(json.loads(self.file.read_text(encoding='utf-8')), {
            address: entry('2026-12-17T08:00:00.125000Z'),
        })

        self.clock.return_value = fetched_at + 30 * DAY
        self.assertEqual(geocoding.load_cache(), {})

    def test_leer_no_renueva_la_fecha(self):
        address = 'Carrer de prova 1'
        geocoding.save_cache({address: entry(NOW - 29 * DAY)})
        cache = geocoding.load_cache()
        self.assertEqual(geocoding.get_from_cache(address, cache), (41.4, 2.0))

        self.clock.return_value = NOW + DAY

        self.assertIsNone(geocoding.get_from_cache(address, cache))
        self.assertEqual(geocoding.load_cache(), {})

    def test_recupera_un_archivo_danado_y_descarta_escrituras_incompletas(self):
        casos = [
            ('JSON truncado', '{"Carrer de prova 1":'),
            ('estructura incorrecta', '[]'),
        ]
        temporary = self.file.with_suffix('.json.tmp')
        for nombre, contenido in casos:
            with self.subTest(caso=nombre):
                self.file.write_text(contenido, encoding='utf-8')
                temporary.write_text(json.dumps({'Escritura incompleta': entry()}), encoding='utf-8')

                self.assertEqual(geocoding.load_cache(), {})
                self.assertEqual(json.loads(self.file.read_text(encoding='utf-8')), {})
                self.assertFalse(temporary.exists())
                geocoding.save_cache({'Nueva consulta': entry()})
                self.assertEqual(geocoding.load_cache(), {'Nueva consulta': entry()})

    def test_un_fallo_al_reemplazar_conserva_el_archivo_anterior(self):
        original = {'Carrer de prova 1': entry()}
        geocoding.save_cache(original)

        with patch.object(Path, 'replace', side_effect=PermissionError):
            geocoding.save_cache({'Carrer de prova 2': entry()})

        self.assertEqual(geocoding.load_cache(), original)
        self.assertFalse(self.file.with_suffix('.json.tmp').exists())

    def test_combina_escrituras_concurrentes_y_conserva_la_consulta_mas_reciente(self):
        barrier = Barrier(2, timeout=5)
        old = entry(NOW - 1, (41.5, 2.0))
        recent = entry()

        def write(updates):
            barrier.wait()
            geocoding.save_cache(updates)

        with ThreadPoolExecutor(max_workers=2) as executor:
            first = executor.submit(write, {'Carrer 1': old, 'Dirección compartida': old})
            second = executor.submit(write, {'Carrer 2': recent, 'Dirección compartida': recent})
            first.result(timeout=10)
            second.result(timeout=10)

        self.assertEqual(geocoding.load_cache(), {
            'Carrer 1': old, 'Carrer 2': recent, 'Dirección compartida': recent,
        })

    def test_invalida_una_sola_direccion(self):
        geocoding.save_cache({'Carrer 1': entry(), 'Carrer 2': entry()})

        geocoding.clear_cache('Carrer 1')

        self.assertEqual(geocoding.load_cache(), {'Carrer 2': entry()})

    def test_consulta_solo_las_direcciones_sin_coordenadas_vigentes(self):
        for parallel, extra in [(False, 0), (True, 10)]:
            with self.subTest(parallel=parallel):
                self.file.write_text(json.dumps({'Reciente': entry(), 'Caducada': entry(NOW - 30 * DAY)}), encoding='utf-8')
                new_addresses = ['Caducada', 'Sin resultado'] + [f'Nueva {n}' for n in range(extra)]
                addresses = ['Reciente', 'Reciente', *new_addresses]

                def fake_geocode(address, _api_key, *, incluir_precision=False):
                    return None if address == 'Sin resultado' else ((41.5, 2.0), {})

                with patch.object(geocoding, 'geocode_with_google_maps', side_effect=fake_geocode) as request:
                    _, missing = geocoding.geocode_and_store(addresses, delay=0, use_parallel=parallel)

                self.assertCountEqual([call.args[0] for call in request.call_args_list], new_addresses)
                self.assertEqual(missing, [['Sin resultado']])
                persisted = geocoding.load_cache()
                self.assertEqual(persisted['Caducada'], entry(coords=(41.5, 2.0)))
                self.assertNotIn('Sin resultado', persisted)

    def test_conserva_la_precision_y_puede_reutilizar_la_cache_antigua(self):
        old_coords = (41.4, 2.0)
        new_coords = (41.5, 2.0)
        legacy_coords = (41.6, 2.0)
        self.file.write_text(json.dumps({
            'Antigua': entry(coords=old_coords),
            'Aviso anterior': {**entry(coords=legacy_coords), 'dudosa': True},
        }), encoding='utf-8')
        precise = {'location_type': 'ROOFTOP'}
        uncertain = {'location_type': 'RANGE_INTERPOLATED', 'partial_match': True}
        responses = [(new_coords, precise), (new_coords, uncertain)]
        for addresses in [('Antigua', 'Aviso anterior', 'Precisa', 'Dudosa'),
                          ('Dudosa', 'Precisa', 'Aviso anterior', 'Antigua')]:
            with self.subTest(orden=addresses):
                precision = {}
                with patch.object(geocoding, 'geocode_with_google_maps', side_effect=responses) as request:
                    _, missing = geocoding.geocode_and_store(addresses, delay=0, precision_por_punto=precision)

                self.assertEqual(missing, [])
                self.assertEqual(precision, {old_coords: None, new_coords: True, legacy_coords: True})
                if addresses[0] == 'Antigua':
                    self.assertEqual(request.call_count, 2)
                else:
                    request.assert_not_called()
                cache = geocoding.load_cache()
                self.assertEqual(cache['Precisa'], {**entry(coords=new_coords), **precise})
                self.assertEqual(cache['Dudosa'], {**entry(coords=new_coords), **uncertain})
                self.assertEqual(cache['Aviso anterior'], {**entry(coords=legacy_coords), 'dudosa': True})
