"""
Módulo para gestión de zonas geográficas mediante polígonos
"""
from shapely.geometry import Point, Polygon
from config import ZONE_POLYGONS, DEPOT_COORDS, DEPOT_ADDRESS


def determinar_zona(coord):
    """
    Devuelve la primera zona configurada que cubre la coordenada, incluido su borde.
    
    Args:
        coord (tuple): Tupla (latitud, longitud)
        
    Returns:
        str: Nombre de la zona o 'sin_zona' si no pertenece a ninguna
    """
    punto = Point(coord)
    
    for zone_name, zone_coords in ZONE_POLYGONS.items():
        poligono = Polygon(zone_coords)
        if poligono.covers(punto):
            return zone_name
    
    return 'sin_zona'


def separar_por_zonas(geocoded_addresses):
    """
    Separa las direcciones geocodificadas por zonas.
    
    Args:
        geocoded_addresses (list): Lista de tuplas [(coords, address, codigos_barras), ...]
        
    Returns:
        dict: Diccionario con las direcciones separadas por zona
            {
                'Indust': [...],
                'Centre': [...],
                'Altres': [...]
            }
    """
    zonas = {
        'Indust': [],
        'Centre': [],
        'Mirasol': [],
        'sin_zona': []
    }
    
    for item in geocoded_addresses:
        # item puede ser (coords, address) o (coords, address, codigos_barras)
        if len(item) >= 3:
            coords, address, codigos_barras = item[0], item[1], item[2]
        else:
            coords, address = item[0], item[1]
            codigos_barras = []
        
        zona = determinar_zona(coords)
        
        # Mapear zonas a columnas
        if zona == 'Indust':
            zonas['Indust'].append((coords, address, codigos_barras))
        elif zona == 'Centre':
            zonas['Centre'].append((coords, address, codigos_barras))
        elif zona == 'Mirasol':
            zonas['Mirasol'].append((coords, address, codigos_barras))
        else:
            # sin_zona
            zonas['sin_zona'].append((coords, address, codigos_barras))
    
    return zonas


def agregar_punto_inicio(zonas_dict, depot_coords=DEPOT_COORDS, depot_address=DEPOT_ADDRESS):
    """
    Agrega el punto de inicio (depósito) al principio de cada zona.
    
    Args:
        zonas_dict (dict): Diccionario de zonas con direcciones
        depot_coords (tuple): Coordenadas del depósito
        depot_address (str): Dirección del depósito
        
    Returns:
        dict: Diccionario con el punto de inicio agregado a cada zona
    """
    # El depósito no tiene códigos de barras
    depot_item = (depot_coords, depot_address, [])
    
    for zona_name in zonas_dict:
        if zonas_dict[zona_name]:  # Solo si hay direcciones en la zona
            zonas_dict[zona_name].insert(0, depot_item)
    
    return zonas_dict


def obtener_estadisticas_zonas(zonas_dict):
    """
    Obtiene estadísticas sobre la distribución de direcciones por zona.
    
    Args:
        zonas_dict (dict): Diccionario de zonas con direcciones
        
    Returns:
        dict: Estadísticas por zona
    """
    stats = {}
    total = 0
    
    for zona_name, direcciones in zonas_dict.items():
        # Restar 1 si contiene el depósito
        count = len(direcciones)
        if count > 0 and direcciones[0][0] == DEPOT_COORDS:
            count -= 1
        
        stats[zona_name] = count
        total += count
    
    stats['total'] = total
    
    return stats
