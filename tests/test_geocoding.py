import io
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
import geocoding
import main


COORDS = (41.4, 2.0)
PRIVATE_ADDRESS = 'Carrer de prova 123'
API_KEY = 'clave-simulada'


def response(payload=None, http=200):
    result = Mock(status_code=http)
    result.json.return_value = payload
    return result


class TestGoogleGeocoding(unittest.TestCase):
    def test_interpreta_respuestas_y_reintenta_solo_fallos_temporales(self):
        success = response({'status': 'OK', 'results': [{'geometry': {'location': {'lat': 41.4, 'lng': 2.0}}}]})
        unknown = response({'status': 'UNKNOWN_ERROR'})
        malformed = response({'status': 'OK', 'results': []})
        unavailable = response(http=503)
        cases = [
            ('coordenadas válidas', [success], COORDS, None),
            ('dirección sin resultado', [response({'status': 'ZERO_RESULTS'})], None, None),
            ('timeout recuperable', [requests.Timeout(f'{PRIVATE_ADDRESS} {API_KEY}'), success], COORDS, None),
            ('fallo de conexión recuperable', [requests.ConnectionError(), success], COORDS, None),
            ('fallos temporales con reintento', [unknown, unavailable, success], COORDS, None),
            ('conexión sigue fallando', [requests.ConnectionError(API_KEY)] * 3, None, 'Se agotaron los reintentos'),
            ('respuesta incompleta', [malformed] * 3, None, 'sin coordenadas válidas'),
            ('cuota agotada', [response({'status': 'OVER_QUERY_LIMIT'})], None, 'Cuota'),
            ('límite diario o facturación', [response({'status': 'OVER_DAILY_LIMIT'})], None, 'facturación'),
            ('acceso denegado', [response({'status': 'REQUEST_DENIED', 'error_message': API_KEY})], None, 'denegó'),
            ('consulta inválida', [response({'status': 'INVALID_REQUEST'})], None, 'parámetros'),
            ('HTTP denegado', [response(http=403)], None, 'HTTP 403'),
            ('HTTP limitado', [response(http=429)], None, 'HTTP 429'),
        ]
        for name, responses, expected, error in cases:
            with self.subTest(caso=name):
                with patch.object(geocoding.requests, 'get', side_effect=responses) as get:
                    with patch.object(geocoding.time, 'sleep') as sleep:
                        if error is None:
                            self.assertEqual(geocoding.geocode_with_google_maps(PRIVATE_ADDRESS, API_KEY), expected)
                        else:
                            with self.assertRaisesRegex(geocoding.GeocodingError, error) as raised:
                                geocoding.geocode_with_google_maps(PRIVATE_ADDRESS, API_KEY)
                            self.assertNotIn(API_KEY, str(raised.exception))
                            self.assertNotIn(PRIVATE_ADDRESS, str(raised.exception))
                self.assertEqual(get.call_count, len(responses))
                self.assertTrue(all(call.kwargs['timeout'] == (3, 10) for call in get.call_args_list))
                self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2][:len(responses) - 1])

    def test_interpreta_las_senales_de_precision_de_google(self):
        cases = [
            ('ROOFTOP', False, False),
            ('ROOFTOP', True, True),
            ('RANGE_INTERPOLATED', False, True),
            ('GEOMETRIC_CENTER', False, True),
            ('APPROXIMATE', False, True),
            (None, True, True),
            (None, False, None),
        ]
        for location_type, partial, expected in cases:
            with self.subTest(location_type=location_type, partial=partial):
                result = {
                    'geometry': {'location': {'lat': 41.4, 'lng': 2.0}},
                    'partial_match': partial,
                }
                if location_type is not None:
                    result['geometry']['location_type'] = location_type
                with patch.object(geocoding.requests, 'get', return_value=response({'status': 'OK', 'results': [result]})):
                    coords, precision = geocoding.geocode_with_google_maps(
                        PRIVATE_ADDRESS, API_KEY, incluir_precision=True,
                    )
                self.assertEqual(coords, COORDS)
                fields = {'partial_match': partial}
                if location_type is not None:
                    fields['location_type'] = location_type
                self.assertEqual(precision, fields)
                self.assertIs(geocoding._es_dudosa(precision), expected)

    def test_un_fallo_detiene_los_grupos_pendientes_y_conserva_los_aciertos(self):
        for parallel in (False, True):
            with self.subTest(parallel=parallel), TemporaryDirectory() as directory:
                def geocode(address, _api_key, *, incluir_precision=False):
                    if address == 'Dirección con fallo':
                        raise geocoding.GeocodingError('Cuota agotada')
                    return COORDS, {'location_type': 'ROOFTOP'}

                addresses = ['Dirección resuelta', 'Dirección con fallo'] + [f'Pendiente {n}' for n in range(10)]
                cache_file = Path(directory) / 'geocoding_cache.json'
                with patch.object(geocoding, 'CACHE_FILE', cache_file):
                    with patch.object(geocoding, 'geocode_with_google_maps', side_effect=geocode) as request:
                        with self.assertRaisesRegex(geocoding.GeocodingError, 'Cuota agotada'):
                            geocoding.geocode_and_store(addresses, max_workers=2, use_parallel=parallel, delay=0)
                    self.assertCountEqual([call.args[0] for call in request.call_args_list], addresses[:2])
                    self.assertEqual(set(geocoding.load_cache()), {'Dirección resuelta'})


class TestPublicacionDeRutas(unittest.TestCase):
    def test_publica_segun_el_resultado_de_geocodificacion(self):
        other_address = 'Otra dirección de prueba'
        cases = [
            ('un resultado correcto y otro sin resultado', ([(COORDS, PRIVATE_ADDRESS, ['7123456789'])], [[other_address]]), 0, [()]),
            ('ninguna coincidencia', ([], [[PRIVATE_ADDRESS], [other_address]]), 1, [(['r2:r'],)]),
            ('cuota agotada', geocoding.GeocodingError('Cuota agotada'), 1, []),
            ('acceso denegado', geocoding.GeocodingError('Acceso denegado'), 1, []),
            ('se agotaron los reintentos', geocoding.GeocodingError('Se agotaron los reintentos'), 1, []),
        ]
        for name, result, exit_code, clears in cases:
            with self.subTest(caso=name):
                sheets = Mock()
                sheets.leer_direcciones_completas.return_value = (
                    [PRIVATE_ADDRESS, other_address], ['7123456789', '8123456789'], [(1, '9123456789', 'Q-PRINTING')],
                )
                output = io.StringIO()
                routes = {'Centre': [COORDS]}
                with (
                    patch.object(main, 'crear_manager_sheets', return_value=sheets),
                    patch.object(main, 'procesar_direcciones_con_modelo', return_value=[PRIVATE_ADDRESS, other_address]) as clean,
                    patch.object(main, 'geocode_and_store_fast', side_effect=[result]),
                    patch.object(main, 'separar_por_zonas', return_value=routes),
                    patch.object(main, 'procesar_zonas_con_linea', return_value=routes),
                    redirect_stdout(output), redirect_stderr(output),
                ):
                    self.assertEqual(main.main([]), exit_code)

                self.assertFalse(clean.call_args.kwargs['mostrar_comparativa'])
                self.assertEqual([call.args for call in sheets.limpiar_columnas_resultados.call_args_list], clears)
                text = output.getvalue()
                self.assertNotIn(PRIVATE_ADDRESS, text)
                self.assertNotIn('9123456789', text)
                if isinstance(result, geocoding.GeocodingError):
                    sheets.escribir_resultados_por_zona.assert_not_called()
                    sheets.escribir_no_encontradas.assert_not_called()
                    sheets.marcar_precision_coordenadas.assert_not_called()
                    self.assertIn(str(result), text)
                else:
                    self.assertEqual(sheets.escribir_resultados_por_zona.call_count, 1 if result[0] else 0)
                    sheets.escribir_no_encontradas.assert_called_once_with(result[1])
                    if result[0]:
                        sheets.marcar_precision_coordenadas.assert_called_once_with({PRIVATE_ADDRESS: None})
                    else:
                        sheets.marcar_precision_coordenadas.assert_not_called()
