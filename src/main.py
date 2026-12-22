"""Procesa un lote de rutas de entrega y publica el resultado en Google Sheets."""

import sys
from argparse import ArgumentParser

from googleapiclient.errors import HttpError

from address_model_cleaner import procesar_direcciones_con_modelo
from config import GOOGLE_MAPS_API_KEY
from geocoding import GeocodingError, geocode_and_store_fast
from line_distance_solver import procesar_zonas_con_linea
from sheets_manager import crear_manager_sheets
from zone_manager import separar_por_zonas


def procesar_rutas(diagnostico=False, *, usar_perfiles=False):
    print('BikeLogic · Procesamiento de rutas')
    print('[1/4] Leyendo el lote de Google Sheets…')
    sheets_manager = crear_manager_sheets()
    try:
        perfil = sheets_manager.leer_perfil_ruta() if usar_perfiles else None
    except ValueError as error:
        print(f'Perfil de ruta inválido. {error} Se conservan las rutas anteriores.', file=sys.stderr)
        return 1
    if perfil:
        print(f'Perfil de ruta: {perfil["name"]}')
    direcciones_raw, codigos_barras, filas_eliminadas = sheets_manager.leer_direcciones_completas()
    print(f'  {len(direcciones_raw)} envíos con dirección, {len(filas_eliminadas)} filas Q-PRINTING omitidas.')
    if not direcciones_raw:
        print('No hay direcciones para procesar. Se conservan las rutas anteriores.', file=sys.stderr)
        return 1

    print('[2/4] Limpiando direcciones y consultando coordenadas…')
    direcciones = procesar_direcciones_con_modelo(direcciones_raw, mostrar_comparativa=diagnostico)
    precision_por_punto = {}
    try:
        puntos, sin_resultado = geocode_and_store_fast(
            direcciones, GOOGLE_MAPS_API_KEY, max_workers=10, codigos_barras=codigos_barras,
            precision_por_punto=precision_por_punto,
        )
    except GeocodingError as error:
        print(f'Error de geocodificación: {error} Se conservan las rutas anteriores.', file=sys.stderr)
        return 1

    if not puntos:
        if sin_resultado:
            sheets_manager.limpiar_columnas_resultados(['r2:r'])
            sheets_manager.escribir_no_encontradas(sin_resultado)
        print(f'Se conservan las rutas anteriores. {len(sin_resultado)} direcciones sin resultado en R.', file=sys.stderr)
        return 1

    print('[3/4] Ordenando las paradas por zona…')
    zonas_ordenadas = procesar_zonas_con_linea(separar_por_zonas(puntos), perfil['lines'] if perfil else None)
    print('[4/4] Publicando en Google Sheets…')
    sheets_manager.limpiar_columnas_resultados()
    sheets_manager.escribir_resultados_por_zona(zonas_ordenadas, excluir_inicio_fin=False)
    sheets_manager.escribir_no_encontradas(sin_resultado)

    paradas = sum(len(items) for items in zonas_ordenadas.values())
    zonas = ', '.join(f'{zona}: {len(items)}' for zona, items in zonas_ordenadas.items())
    print(f'Lote publicado. {paradas} paradas ({zonas}) y {len(sin_resultado)} direcciones sin resultado en R.')
    precision_por_direccion = {address: precision_por_punto.get(coords) for coords, address, _ in puntos}
    try:
        sheets_manager.marcar_precision_coordenadas(precision_por_direccion)
    except HttpError as error:
        print(f'Las rutas se publicaron, pero Google Sheets no pudo aplicar los colores (HTTP {error.resp.status}).', file=sys.stderr)
        return 1
    dudosas = sum(value is True for value in precision_por_direccion.values())
    desconocidas = sum(value is None for value in precision_por_direccion.values())
    print(f'Precisión: {dudosas} direcciones dudosas en amarillo y {desconocidas} sin precisión registrada en gris.')
    return 0


def main(argv=None, *, usar_perfiles=False):
    parser = ArgumentParser(description='Procesa un lote de rutas de BikeLogic.')
    parser.add_argument('--diagnostico', action='store_true', help='Muestra las direcciones antes y después de limpiarlas.')
    args = parser.parse_args(argv)

    try:
        return procesar_rutas(diagnostico=args.diagnostico, usar_perfiles=usar_perfiles)
    except KeyboardInterrupt:
        print('Proceso interrumpido.', file=sys.stderr)
        return 130
    except HttpError as error:
        print(f'Google Sheets rechazó la operación (HTTP {error.resp.status}). Revisa la hoja y sus permisos.', file=sys.stderr)
    except FileNotFoundError:
        print('Falta un archivo necesario. Revisa las credenciales, el modelo y los archivos de rutas.', file=sys.stderr)
    except Exception as error:
        print(f'No se pudo completar el lote ({type(error).__name__}).', file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
