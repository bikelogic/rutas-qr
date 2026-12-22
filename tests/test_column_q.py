import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from sheets_manager import QUALITY_MARKER, QUALITY_SHEET_NAME, SheetsManager


class TestColumnasResultados(unittest.TestCase):
    def setUp(self):
        self.manager = SheetsManager.__new__(SheetsManager)
        self.manager.spreadsheet_id = 'test'
        self.manager.sheet = Mock()
        self.values = self.manager.sheet.values.return_value

    def test_publicacion_de_resultados(self):
        casos = [
            ('sin errores', [], []),
            ('un error', [['Carrer A']], [('Hoja 1!r2', [['Carrer A']])]),
            (
                'varios errores',
                [['Carrer A'], ['Carrer B']],
                [('Hoja 1!r2', [['Carrer A'], ['Carrer B']])],
            ),
        ]
        zonas = {'sin_zona': [((41.4, 2.0), 'Carrer C', ['0012345678'])]}
        escrituras_altres = [('Hoja 1!p2', [['Carrer C']], 'USER_ENTERED'), ('Hoja 1!q2', [['0012345678']], 'RAW')]

        for nombre, no_encontradas, escrituras_errores in casos:
            with self.subTest(caso=nombre):
                self.values.reset_mock()
                self.manager.limpiar_columnas_resultados()
                self.manager.escribir_resultados_por_zona(zonas, excluir_inicio_fin=False)
                self.manager.escribir_no_encontradas(no_encontradas)

                rangos_limpios = [call.kwargs['range'] for call in self.values.clear.call_args_list]
                escrituras = [
                    (call.kwargs['range'], call.kwargs['body']['values'], call.kwargs['valueInputOption'])
                    for call in self.values.update.call_args_list
                ]
                self.assertIn('Hoja 1!q2:q', rangos_limpios)
                self.assertIn('Hoja 1!r2:r', rangos_limpios)
                errores = [(rango, valores, 'USER_ENTERED') for rango, valores in escrituras_errores]
                self.assertEqual(escrituras, escrituras_altres + errores)
                self.values.get.assert_not_called()

    def test_lectura_de_lotes_acumulados(self):
        casos = [
            ('una fila', [['0012345678', 1, 'Cliente', '', 'Carrer A']], ['Carrer A'], []),
            ('envío más allá de la fila 1000', [[]] * 1000 + [
                ['0012345678', 1, 'Cliente', '', 'Carrer A'],
                ['0023456789', 1, 'Cliente', 'Q-PRINTING', 'Carrer B'],
            ], ['Carrer A'], [(1003, '0023456789', 'Q-PRINTING')]),
        ]
        for nombre, filas, esperadas, omitidas in casos:
            with self.subTest(caso=nombre):
                self.values.reset_mock()
                self.values.get.return_value.execute.return_value = {'values': filas}
                self.assertEqual(self.manager.leer_direcciones_completas(), (esperadas, ['0012345678'], omitidas))
                self.values.get.assert_called_once_with(spreadsheetId='test', range='Hoja 1!a2:e')

    def test_colores_de_precision_siguen_a_la_direccion(self):
        ruta = {'properties': {'title': 'Hoja 1', 'sheetId': 0}}
        pendiente = {'Carrer aprox. 1': True, 'Carrer antic 2': None, 'Carrer precís 3': False}
        casos = [
            ('crea pestaña auxiliar sin tocar una homónima del usuario', [ruta, {
                'properties': {'title': QUALITY_SHEET_NAME, 'sheetId': 1},
            }], 2, QUALITY_SHEET_NAME + ' 2', True, []),
            ('reutiliza pestaña auxiliar y reemplaza solo nuestras reglas', [
                {**ruta, 'conditionalFormats': [
                    {'booleanRule': {'condition': {'values': [{'userEnteredValue': '=G2="Manual"'}]}}},
                    {'booleanRule': {'condition': {'values': [{'userEnteredValue': f'=N("{QUALITY_MARKER}")=0'}]}}},
                ]},
                {'properties': {'title': QUALITY_SHEET_NAME, 'sheetId': 7, 'gridProperties': {'rowCount': 20}},
                 'developerMetadata': [{'metadataKey': QUALITY_MARKER}]},
            ], 7, QUALITY_SHEET_NAME, False, [1]),
        ]
        for nombre, sheets, auxiliar_id, titulo, crear, borrar in casos:
            with self.subTest(caso=nombre):
                self.manager.sheet.get.return_value.execute.return_value = {'sheets': sheets}
                self.manager.marcar_precision_coordenadas(pendiente)
                requests = self.manager.sheet.batchUpdate.call_args.kwargs['body']['requests']

                creations = [request['addSheet']['properties'] for request in requests if 'addSheet' in request]
                self.assertEqual(len(creations), int(crear))
                if crear:
                    self.assertTrue(creations[0]['hidden'])
                    self.assertEqual(creations[0]['title'], titulo)
                    self.assertEqual(creations[0]['sheetId'], auxiliar_id)
                self.assertEqual([request['deleteConditionalFormatRule']['index'] for request in requests
                                  if 'deleteConditionalFormatRule' in request], borrar)
                update = next(request['updateCells'] for request in requests if 'updateCells' in request)
                self.assertEqual(update['range']['sheetId'], auxiliar_id)
                self.assertEqual(update['fields'], 'userEnteredValue')
                self.assertEqual(update['rows'][1]['values'], [
                    {'userEnteredValue': {'stringValue': 'Carrer aprox. 1'}},
                    {'userEnteredValue': {'stringValue': 'Carrer antic 2'}},
                ])

                rules = [request['addConditionalFormatRule']['rule'] for request in requests
                         if 'addConditionalFormatRule' in request]
                self.assertEqual([rule['ranges'][0]['startColumnIndex'] for rule in rules], [6, 9, 12, 15] * 2)
                for rule, column, quality_column in zip(rules, 'GJMPGJMP', 'AAAABBBB'):
                    region = rule['ranges'][0]
                    self.assertEqual(region['sheetId'], 0)
                    self.assertEqual(region['startRowIndex'], 1)
                    formula = rule['booleanRule']['condition']['values'][0]['userEnteredValue']
                    self.assertIn(f'TRIM({column}2)', formula)
                    self.assertIn(f"'{titulo}'!${quality_column}$2:${quality_column}$2", formula)
                self.assertNotEqual(rules[0]['booleanRule']['format'], rules[-1]['booleanRule']['format'])


if __name__ == '__main__':
    unittest.main()
