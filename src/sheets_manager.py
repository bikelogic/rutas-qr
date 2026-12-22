"""
Módulo para gestión de Google Sheets
"""
import json
from itertools import zip_longest

import google.auth
from google.oauth2 import service_account
from googleapiclient.discovery import build
from config import SCOPES, KEY_FILE, SPREADSHEET_ID, ZONE_ROUTE_LINES


QUALITY_MARKER = 'bikelogic_geocoding_quality'
QUALITY_SHEET_NAME = 'BikeLogic - Qualitat coordenades'
ROUTE_PROFILE_SHEET = 'Perfils de ruta'
ROUTE_ADDRESS_COLUMNS = {6: 'G', 9: 'J', 12: 'M', 15: 'P'}
QUALITY_COLORS = (
    ('A', {'red': 1, 'green': 0.88, 'blue': 0.65}),
    ('B', {'red': 0.90, 'green': 0.92, 'blue': 0.94}),
)


def _punto_de_perfil_valido(punto):
    return (
        isinstance(punto, list) and len(punto) == 2
        and all(type(valor) in (float, int) for valor in punto)
        and -90 <= punto[0] <= 90 and -180 <= punto[1] <= 180
    )


class SheetsManager:
    """Clase para gestionar operaciones con Google Sheets"""
    
    def __init__(self, key_file=KEY_FILE, spreadsheet_id=SPREADSHEET_ID):
        """
        Inicializa el gestor de Google Sheets.
        
        Args:
            key_file (str | None): Archivo JSON local o credenciales del entorno si es None
            spreadsheet_id (str): ID del spreadsheet de Google Sheets
        """
        self.spreadsheet_id = spreadsheet_id
        if key_file:
            self.creds = service_account.Credentials.from_service_account_file(key_file, scopes=SCOPES)
        else:
            self.creds, _ = google.auth.default(scopes=SCOPES)
        self.service = build('sheets', 'v4', credentials=self.creds)
        self.sheet = self.service.spreadsheets()
    
    def leer_columna(self, rango):
        """
        Lee valores de una columna del spreadsheet.
        
        Args:
            rango (str): Rango en formato 'Hoja!A1:A100'
            
        Returns:
            list: Lista de valores (una sola columna)
        """
        result = self.sheet.values().get(
            spreadsheetId=self.spreadsheet_id,
            range=rango
        ).execute()
        
        values = result.get('values', [])
        # Aplanar lista si es necesario
        return [item[0] for item in values if item]
    
    def escribir_columna(self, rango, datos, value_input_option='USER_ENTERED'):
        """
        Escribe valores en una columna del spreadsheet.
        
        Args:
            rango (str): Rango inicial en formato 'Hoja!A1' o 'A1'
            datos (list): Lista de valores a escribir
            value_input_option (str): Cómo interpreta Sheets los valores escritos.
            
        Returns:
            dict: Resultado de la operación
        """
        # Convertir lista simple a lista de listas para formato de Sheets
        if datos and not isinstance(datos[0], list):
            datos = [[item] for item in datos]
        
        result = self.sheet.values().update(
            spreadsheetId=self.spreadsheet_id,
            range=rango,
            valueInputOption=value_input_option,
            body={'values': datos}
        ).execute()
        
        return result
    
    def leer_rango_filas(self, rango):
        """
        Lee valores de un rango de filas completo (múltiples columnas).
        
        Args:
            rango (str): Rango en formato 'Hoja!A1:E100'
            
        Returns:
            list: Lista de listas con los valores de cada fila
        """
        result = self.sheet.values().get(
            spreadsheetId=self.spreadsheet_id,
            range=rango
        ).execute()
        
        return result.get('values', [])

    def leer_perfil_ruta(self):
        documento = self.sheet.get(
            spreadsheetId=self.spreadsheet_id, fields='sheets(properties(title))',
        ).execute()
        if not any(item['properties']['title'] == ROUTE_PROFILE_SHEET for item in documento.get('sheets', [])):
            return None

        snapshot = self.leer_columna(f"'{ROUTE_PROFILE_SHEET}'!F2")
        if not snapshot or not snapshot[0]:
            return None

        try:
            perfil = json.loads(snapshot[0])
        except (TypeError, ValueError):
            raise ValueError('El perfil seleccionado no contiene un JSON válido.') from None

        if not isinstance(perfil, dict) or not isinstance(perfil.get('name'), str) or not perfil['name'].strip():
            raise ValueError('Al perfil seleccionado le falta el nombre.')
        lineas = perfil.get('lines')
        if not isinstance(lineas, dict) or lineas.keys() != ZONE_ROUTE_LINES.keys():
            raise ValueError('El perfil debe contener una línea por cada zona de reparto.')
        for zona, puntos in lineas.items():
            if not isinstance(puntos, list) or not all(_punto_de_perfil_valido(punto) for punto in puntos):
                raise ValueError(f'El perfil de {zona} contiene coordenadas inválidas.')
            if len({tuple(punto) for punto in puntos}) < 2:
                raise ValueError(f'El perfil de {zona} necesita al menos dos puntos distintos.')
        return perfil
    
    def leer_direcciones_completas(self):
        """
        Lee direcciones completas de la columna E, códigos de barras de columna A,
        y columna D para filtrar filas que contengan 'Q-PRINTING'.
        
        Returns:
            tuple: (direcciones_completas, codigos_barras, filas_eliminadas)
                   filas_eliminadas es una lista de tuplas (fila_num, codigo, texto_d)
        """
        # Leer columnas A, D y E de una vez (A=códigos, D=filtro, E=direcciones)
        filas = self.leer_rango_filas('Hoja 1!a2:e')
        
        direcciones = []
        codigos_barras = []
        filas_eliminadas = []
        
        for i, fila in enumerate(filas):
            # Asegurar que la fila tiene suficientes columnas
            codigo = fila[0] if len(fila) > 0 else ''
            columna_d = fila[3] if len(fila) > 3 else ''  # Columna D (índice 3)
            direccion = fila[4] if len(fila) > 4 else ''  # Columna E (índice 4)
            
            # Verificar si contiene Q-PRINTING (case-insensitive)
            if 'Q-PRINTING' in str(columna_d).upper():
                filas_eliminadas.append((i + 2, codigo, columna_d))  # +2 porque empezamos en fila 2
                continue
            
            # Solo añadir si hay dirección
            if direccion:
                direcciones.append(direccion)
                codigos_barras.append(codigo)
        
        return direcciones, codigos_barras, filas_eliminadas
    
    def escribir_resultados_por_zona(self, zonas_ordenadas, columnas_destino=None, excluir_inicio_fin=True):
        """
        Escribe los resultados ordenados en columnas por zona.
        Ahora escribe direcciones y códigos de barras en columnas separadas.
        
        Args:
            zonas_ordenadas (dict): Diccionario con datos ordenados por zona
                                    Cada item es (coords, address, codigos_barras)
            columnas_destino (dict): Diccionario {zona: (col_dir, col_codigos)} 
                                     ej: {'Indust': ('i2', 'j2')}
                                     Si es None, usa las columnas por defecto
            excluir_inicio_fin (bool): Si True, excluye el primer y último punto (depósito)
                                       Si False, incluye todos los puntos
        
        Returns:
            dict: Resultado de las operaciones de escritura
        """
        if columnas_destino is None:
            columnas_destino = {
                'Indust': ('Hoja 1!g2', 'Hoja 1!h2'),
                'Centre': ('Hoja 1!j2', 'Hoja 1!k2'),
                'Mirasol': ('Hoja 1!m2', 'Hoja 1!n2'),
                'sin_zona': ('Hoja 1!p2', 'Hoja 1!q2')
            }
        
        resultados = {}
        
        for zona_name, items in zonas_ordenadas.items():
            if zona_name in columnas_destino and items:
                # Excluir primera y última dirección (depósito) solo si se solicita
                if excluir_inicio_fin:
                    if len(items) > 2:
                        datos_a_escribir = items[1:-1]
                    else:
                        datos_a_escribir = []
                else:
                    datos_a_escribir = items
                
                if datos_a_escribir:
                    col_dir, col_codigos = columnas_destino[zona_name]
                    
                    # Extraer direcciones y códigos de barras
                    direcciones = []
                    codigos = []
                    for item in datos_a_escribir:
                        # item puede ser (coords, address) o (coords, address, codigos_barras)
                        if len(item) >= 3:
                            coords, address, codigos_barras = item[0], item[1], item[2]
                        else:
                            coords, address = item[0], item[1]
                            codigos_barras = []
                        
                        direcciones.append(address)
                        # Unir múltiples códigos de barras con coma
                        codigos.append(', '.join(str(c) for c in codigos_barras) if codigos_barras else '')
                    
                    # Escribir direcciones
                    result_dir = self.escribir_columna(col_dir, direcciones)
                    # Escribir códigos de barras
                    result_cod = self.escribir_columna(col_codigos, codigos, value_input_option='RAW')
                    
                    resultados[zona_name] = {'direcciones': result_dir, 'codigos': result_cod}
                    print(f"  ✓ Zona {zona_name}: {len(direcciones)} direcciones en {col_dir}, códigos en {col_codigos}")
        
        return resultados

    def marcar_precision_coordenadas(self, precision_por_direccion):
        """Colorea las direcciones por su texto, de modo que el color siga los cambios de orden."""
        spreadsheet = self.sheet.get(
            spreadsheetId=self.spreadsheet_id,
            fields='sheets(properties(sheetId,title,gridProperties(rowCount)),developerMetadata(metadataKey),conditionalFormats)',
        ).execute()
        sheets = {sheet['properties']['title']: sheet for sheet in spreadsheet['sheets']}
        routes = sheets['Hoja 1']
        route_id = routes['properties']['sheetId']

        # Si dos direcciones quedan iguales al recortar espacios, prevalece el aviso dudoso.
        doubtful = {' '.join(address.split()) for address, precision in precision_por_direccion.items() if precision is True}
        unknown = {' '.join(address.split()) for address, precision in precision_por_direccion.items() if precision is None}
        groups = [sorted(doubtful - {''}), sorted(unknown - doubtful - {''})]
        values = [('Coordenada dudosa', 'Precisión no registrada'), *zip_longest(*groups, fillvalue='')]
        rows = [{'values': [{'userEnteredValue': {'stringValue': cell}} for cell in row]} for row in values]

        quality_id, quality_name, grid_rows, requests = self._quality_sheet(sheets, len(rows))
        requests.append({'updateCells': {
            'range': {
                'sheetId': quality_id, 'startRowIndex': 0, 'endRowIndex': grid_rows,
                'startColumnIndex': 0, 'endColumnIndex': 2,
            },
            'rows': rows,
            'fields': 'userEnteredValue',
        }})

        # Sustituir solo nuestras reglas para preservar el formato ajeno.
        rules = routes.get('conditionalFormats', [])
        marker = f'N("{QUALITY_MARKER}")'
        for index in reversed(range(len(rules))):
            conditions = rules[index].get('booleanRule', {}).get('condition', {}).get('values', [])
            if any(marker in condition.get('userEnteredValue', '') for condition in conditions):
                requests.append({'deleteConditionalFormatRule': {'sheetId': route_id, 'index': index}})

        title = quality_name.replace("'", "''").replace('"', '""')
        for group, (quality_column, color) in zip(groups, QUALITY_COLORS):
            if not group:
                continue
            reference = f'''INDIRECT("'{title}'!${quality_column}$2:${quality_column}${len(group) + 1}")'''
            for index, column in ROUTE_ADDRESS_COLUMNS.items():
                cell = f'TRIM({column}2)'
                formula = f'=SUMPRODUCT(({reference}={cell})*({cell}<>""))+{marker}>0'
                requests.append({'addConditionalFormatRule': {
                    'index': 0,
                    'rule': {
                        'ranges': [{
                            'sheetId': route_id, 'startRowIndex': 1, 'startColumnIndex': index, 'endColumnIndex': index + 1,
                        }],
                        'booleanRule': {
                            'condition': {'type': 'CUSTOM_FORMULA', 'values': [{'userEnteredValue': formula}]},
                            'format': {'backgroundColor': color},
                        },
                    },
                }})

        self.sheet.batchUpdate(spreadsheetId=self.spreadsheet_id, body={'requests': requests}).execute()

    def _quality_sheet(self, sheets, required_rows):
        """Reutiliza la pestaña auxiliar identificada como propia o crea una al final."""
        for title, sheet in sheets.items():
            if title == 'Hoja 1' or not any(
                item['metadataKey'] == QUALITY_MARKER for item in sheet.get('developerMetadata', [])
            ):
                continue
            sheet_id = sheet['properties']['sheetId']
            row_count = sheet['properties']['gridProperties']['rowCount']
            requests = []
            if row_count < required_rows:
                requests.append({'appendDimension': {
                    'sheetId': sheet_id, 'dimension': 'ROWS', 'length': required_rows - row_count,
                }})
            return sheet_id, title, max(required_rows, row_count), requests

        title = QUALITY_SHEET_NAME
        suffix = 2
        while title in sheets:
            title = f'{QUALITY_SHEET_NAME} {suffix}'
            suffix += 1
        ids = {sheet['properties']['sheetId'] for sheet in sheets.values()}
        sheet_id = next(number for number in range(1, len(ids) + 2) if number not in ids)
        row_count = max(2, required_rows)
        requests = [
            {'addSheet': {'properties': {
                'sheetId': sheet_id, 'title': title, 'hidden': True,
                'gridProperties': {'rowCount': row_count, 'columnCount': 2},
            }}},
            {'createDeveloperMetadata': {'developerMetadata': {
                'metadataKey': QUALITY_MARKER, 'visibility': 'DOCUMENT', 'location': {'sheetId': sheet_id},
            }}},
        ]
        return sheet_id, title, row_count, requests
    
    def escribir_no_encontradas(self, not_found_addresses, rango='r2'):
        """
        Escribe las direcciones que no se pudieron geocodificar.
        
        Args:
            not_found_addresses (list): Lista de direcciones no encontradas
            rango (str): Rango inicial donde escribir (columna R)
            
        Returns:
            dict: Resultado de la operación
        """
        if not not_found_addresses:
            print("  ✓ Todas las direcciones fueron geocodificadas correctamente")
            return None
        
        result = self.escribir_columna(f'Hoja 1!{rango}', not_found_addresses)
        print(f"  ⚠ {len(not_found_addresses)} direcciones no encontradas escritas en {rango}")
        
        return result
    
    def limpiar_columnas_resultados(self, columnas=None):
        """
        Limpia las columnas de resultados antes de escribir nuevos datos.
        
        Args:
            columnas (list): Lista de rangos a limpiar ej: ['d2:d', 'e2:e']
        """
        if columnas is None:
            # La columna Q contiene los códigos de sin_zona; R contiene las no encontradas.
            columnas = ['g2:g', 'h2:h', 'j2:j', 'k2:k', 'm2:m', 'n2:n', 'p2:p', 'q2:q', 'r2:r']
        
        for columna in columnas:
            self.sheet.values().clear(
                spreadsheetId=self.spreadsheet_id,
                range=f'Hoja 1!{columna}'
            ).execute()
        
        print(f"  ✓ Columnas de resultados limpiadas: {', '.join(columnas)}")


def crear_manager_sheets(key_file=KEY_FILE, spreadsheet_id=SPREADSHEET_ID):
    """
    Función auxiliar para crear un SheetsManager.
    
    Args:
        key_file (str): Ruta al archivo de credenciales
        spreadsheet_id (str): ID del spreadsheet
        
    Returns:
        SheetsManager: Instancia del gestor
    """
    return SheetsManager(key_file, spreadsheet_id)
