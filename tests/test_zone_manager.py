import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from zone_manager import separar_por_zonas


class TestAsignacionDeZonas(unittest.TestCase):
    def test_asigna_la_primera_zona_que_cubre_el_punto(self):
        poligonos = {
            'Indust': [(0, 0), (2, 0), (2, 2), (0, 2)],
            'Centre': [(0, 2), (2, 2), (2, 4), (0, 4)],
            'Mirasol': [(1, 3), (3, 3), (3, 5), (1, 5)],
        }
        casos = [
            ('interior de Centre', (0.5, 3), 'Centre'),
            ('borde compartido entre Fàbriques y Centre', (1, 2), 'Indust'),
            ('borde exterior de Fàbriques', (0, 1), 'Indust'),
            ('vértice exterior de Mira-sol', (3, 5), 'Mirasol'),
            ('interior de un solape entre Centre y Mira-sol', (1.5, 3.5), 'Centre'),
            ('fuera de todos los polígonos', (0, 5), 'sin_zona'),
        ]

        with patch.dict('zone_manager.ZONE_POLYGONS', poligonos, clear=True):
            for nombre, punto, zona in casos:
                with self.subTest(caso=nombre):
                    parada = (punto, 'Carrer de prova', ['7123456789'])
                    resultado = separar_por_zonas([parada])
                    self.assertEqual({clave: paradas for clave, paradas in resultado.items() if paradas}, {
                        zona: [parada],
                    })
