import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from sheets_manager import SheetsManager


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
        escrituras_altres = [('p2', [['Carrer C']], 'USER_ENTERED'), ('q2', [['0012345678']], 'RAW')]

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
                self.assertIn('Hoja 1!q2:q1000', rangos_limpios)
                self.assertIn('Hoja 1!r2:r', rangos_limpios)
                errores = [(rango, valores, 'USER_ENTERED') for rango, valores in escrituras_errores]
                self.assertEqual(escrituras, escrituras_altres + errores)
                self.values.get.assert_not_called()


if __name__ == '__main__':
    unittest.main()
