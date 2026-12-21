# 🚴 BikeLogic - Sistema de Gestión de Rutas

Sistema inteligente de optimización de rutas para entregas en bicicleta en Sant Cugat del Vallès.

## 📁 Estructura del Proyecto

```
BikeLogic/
├── src/                      # Código fuente principal
│   ├── main.py              # Punto de entrada
│   ├── config.py            # Configuración del proyecto
│   ├── sheets_manager.py    # Gestión de Google Sheets
│   ├── geocoding.py         # Geocodificación de direcciones
│   ├── zone_manager.py      # Gestión de zonas geográficas
│   ├── tsp_solver.py        # Algoritmo TSP (Travelling Salesman)
│   ├── line_distance_solver.py  # Cálculo de distancias en línea
│   ├── address_cleaner.py   # Limpieza de direcciones
│   ├── street_name_corrector.py # Corrección de nombres de calles
│   └── bike.py              # Modelo de datos de bicicleta
│
├── data/                    # Datos y recursos
│   └── carrers_SantCugat.csv  # Calles de Sant Cugat
│
├── docs/                    # Webs de BikeLogic
│   ├── index.html           # Página del escáner
│   ├── scanner/             # JavaScript y CSS del escáner
│   ├── reorder.html         # Página del editor de rutas
│   ├── reorder/             # JavaScript, CSS, Apps Script y guía del editor
│   └── runtime-config.js    # Configuración compartida por las dos páginas
│
├── tests/                   # Tests (por añadir)
│
├── requirements.txt         # Dependencias Python
├── .gitignore              # Archivos ignorados por Git
└── README.md               # Este archivo
```

## 🚀 Inicio Rápido

### 1. Clonar el repositorio
```bash
git clone https://github.com/TU-USUARIO/bikelogic.git
cd bikelogic
```

### 2. Crear entorno virtual
```bash
python -m venv .venv
.venv\Scripts\activate  # Windows
# source .venv/bin/activate  # Linux/Mac
```

### 3. Instalar dependencias
```bash
pip install -r requirements.txt
```

### 4. Configurar credenciales
Crea un archivo `key1.json` con tus credenciales de Google Sheets API en la raíz del proyecto.

> ⚠️ **Importante**: Nunca subas `key1.json` a Git. Ya está en `.gitignore`.

### 5. Ejecutar
```bash
cd src
python main.py
```

La salida habitual resume el lote. Para revisar cómo se han limpiado las direcciones, ejecuta `python main.py --diagnostico` en una consola privada. Si Google Maps falla o deniega las consultas, el programa conserva las rutas anteriores. Las direcciones para las que Google confirma que no hay resultado se escriben en la columna R.

En `Hoja 1`, el nombre de la calle aparece en amarillo si Google devuelve una coincidencia parcial o una coordenada estimada. El gris indica que falta información sobre la precisión, como en la caché antigua. Estas paradas siguen en la ruta. El formato sigue a la dirección al reordenar y se actualiza al publicar un lote nuevo.

La caché conserva `location_type` y `partial_match` cuando Google los devuelve. Las entradas anteriores con `dudosa` siguen manteniendo su aviso y se completan con los datos de Google cuando se renuevan.

## Importar Excel desde Gmail

El importador guarda las cinco columnas de los adjuntos en A:E de la plantilla de rutas. El primer Excel válido del día sustituye el lote anterior y los siguientes se añaden debajo. La [guía del importador de Gmail](docs/importer/SETUP.md) explica cómo probarlo en la copia y activar la revisión periódica.

## Calcular las rutas en la nube

El trabajo de Cloud Run ejecuta Python desde un botón privado del Sheets y conserva la caché entre cálculos. La [guía de despliegue](docs/cloud/SETUP.md) incluye los pasos para probarlo con una copia y preparar el botón del equipo.

## 📱 Escáner de Códigos de Barras

Abre `docs/index.html` para usar el escáner de códigos de barras. Su JavaScript y CSS están en `docs/scanner/`.

La [guía de rutas privadas](docs/reorder/SETUP.md#5-cargar-rutas-privadas-desde-el-escáner) explica cómo conectar el escáner a la copia de rutas. La [guía de excesos privados](docs/scanner/EXCESS_SETUP.md) explica cómo probar el alta y el borrado en la copia de excesos.

### Deploy en GitHub Pages

1. Sube el repositorio a GitHub
2. Ve a Settings > Pages
3. Selecciona la rama y la carpeta `/docs`
4. ¡Listo! Tendrás una URL pública

### Deploy en Netlify

1. Arrastra la carpeta `docs/` a [Netlify Drop](https://app.netlify.com/drop)
2. O conecta el repositorio de GitHub para deploy automático

### Acceso restringido al editor de rutas

Abre `docs/reorder.html` para usar el editor de rutas. Lee y guarda las rutas con la cuenta de Google del usuario. La [guía del editor privado](docs/reorder/SETUP.md) explica cómo configurar el Sheet, el ejecutable de Apps Script y Live Server.

## 🛠️ Tecnologías

- **Python 3.8+**
- **Google Sheets API** - Gestión de datos
- **Google Maps API** - Geocodificación
- **OR-Tools** - Optimización de rutas (TSP)
- **QuaggaJS** - Escaneo de códigos de barras (web)

## 📦 Dependencias principales

```txt
google-auth
google-auth-oauthlib
google-auth-httplib2
google-api-python-client
googlemaps
ortools
```

## 🔧 Configuración

Edita `src/config.py` para configurar:
- IDs de Google Sheets
- API Keys de Google Maps
- Polígonos de zonas
- Punto de depósito (inicio de rutas)

La caché de coordenadas se guarda en `data/geocoding_cache.json` y se limpia al iniciar el procesamiento. Cada resultado caduca a los 30 días de su consulta. `fetched_at` se guarda como fecha ISO 8601 en UTC. Las marcas numéricas antiguas se convierten conservando el momento de la consulta. Las entradas sin fecha se reemplazan cuando se vuelva a consultar la dirección. Si ejecutas Python en otro entorno, puedes indicar un archivo en un volumen persistente con `BIKELOGIC_GEOCODING_CACHE_PATH`. Ese volumen debe admitir bloqueos de archivos y reemplazos atómicos.

## 📝 Licencia

[Añadir licencia]

## 👥 Contribuir

Las contribuciones son bienvenidas. Por favor:
1. Fork el proyecto
2. Crea una rama para tu feature (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add some AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## 📧 Contacto

[Añadir información de contacto]

---

**Desarrollado con ❤️ para optimizar entregas en bicicleta**
