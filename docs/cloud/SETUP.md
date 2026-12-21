# Ejecutar las rutas de BikeLogic desde Google Sheets

El botón usa tu cuenta de Google y solicita un trabajo privado de Cloud Run en Madrid. El trabajo lee A:E del Sheets configurado, ejecuta el mismo cálculo de Python y publica los resultados en el mismo documento. El segundo botón consulta el estado de la última ejecución. [Trabajos de Cloud Run](https://docs.cloud.google.com/run/docs/execute/jobs) · [Botones en Sheets](https://developers.google.com/apps-script/guides/menus#clickable_images_and_drawings_in_google_sheets)

Cloud Storage guarda el modelo entrenado, el CSV de correcciones y la caché. El contenedor incluye los CSV de las rutas habituales y los polígonos. Las variantes importadas desde el selector se guardan en Sheets. La caché empieza vacía en la nube y se rellena con las coordenadas del trabajo. Se guarda por fecha de consulta en UTC, se purga al ejecutar Python y tiene una regla de borrado por fecha, con margen antes de los 30 días. El acceso a Sheets usa una cuenta de servicio de Cloud Run. La clave de Geocoding se guarda en Secret Manager. [Identidad de Cloud Run](https://docs.cloud.google.com/run/docs/configuring/jobs/service-identity) · [Política de coordenadas de Google Maps](https://developers.google.com/maps/documentation/geocoding/policies)

## 1. Preparar Google Cloud y el Sheets de prueba

1. Crea un proyecto de Google Cloud para BikeLogic o elige uno donde puedas administrar Cloud Run y sus permisos. Anota el **ID del proyecto** y el **número del proyecto**. Vincúlalo a una cuenta de facturación. [Facturación de Google Cloud](https://docs.cloud.google.com/docs/get-started/learn-about-billing)
2. Usa la copia privada de la plantilla de rutas para el primer despliegue. Copia el ID de la URL del Sheets entre `/d/` y `/edit`. Conserva la pestaña **Hoja 1** y carga en A:E un lote pequeño de prueba.
3. Ten a mano la clave de **Geocoding API** que usa Python. Si la clave está restringida a la IP de vuestro ordenador, ese permiso debe cubrir también el entorno desde el que salen las consultas del trabajo. Mantén seleccionada **Geocoding API** en las restricciones de la clave. [Restricciones de claves de Google Maps](https://developers.google.com/maps/api-security-best-practices)
4. Instala la [CLI de Google Cloud para Windows](https://docs.cloud.google.com/sdk/docs/install-sdk) en el ordenador que tiene el modelo y `Correccions.csv`. En PowerShell ejecuta `gcloud auth login` con tu cuenta administradora del proyecto.

## 2. Desplegar el trabajo

Desde la raíz del workspace, sustituye los valores de ejemplo y ejecuta una vez.

```powershell
.\cloud\Deploy-BikeLogic.ps1 -ProjectId 'id-del-proyecto' -SpreadsheetId 'id-de-la-copia-de-rutas' -Operators @('reparto@ejemplo.com')
```

Si PowerShell indica que la ejecución de scripts está deshabilitada y la política del equipo lo permite, ejecuta `Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned` en esa ventana y vuelve a lanzar el comando. Ese ajuste se aplica a la sesión actual. [Políticas de ejecución de PowerShell](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_execution_policies)

`-Operators` recibe las cuentas de Google que verán el estado y podrán pulsar los botones. Para varias cuentas, usa `@('cuenta1@ejemplo.com', 'cuenta2@ejemplo.com')`. Comparte también el Sheets privado con esas cuentas como **Editor**. El script pedirá la clave de Maps si el secreto todavía no tiene una versión activa. Copia los dos valores `BIKELOGIC_CLOUD_JOB` y `BIKELOGIC_CLOUD_SPREADSHEET_ID` que imprime al final. [Permisos de Cloud Run](https://docs.cloud.google.com/iam/docs/roles-permissions/run)

El script crea el trabajo con **2 vCPU, 4 GiB, una tarea y 20 minutos de límite por ejecución**. Construye el contenedor con Cloud Build y guarda los datos en un bucket privado separado del bucket de compilación. Para una actualización de código, ejecuta de nuevo el mismo comando. Usa `-UpdateAssets` si has cambiado el modelo o el CSV de correcciones.

En **Compartir** del Sheets, añade como **Editor** la cuenta de servicio que imprime el script, con el formato `bikelogic-run@ID-DEL-PROYECTO.iam.gserviceaccount.com`. Los permisos del proyecto y los permisos del documento se conceden por separado.

## 3. Añadir los botones

1. Desde esa copia de Sheets, abre **Extensiones → Apps Script**. Crea un archivo de script dentro del proyecto vinculado al documento y copia [apps_script_cloud_routes.js](apps_script_cloud_routes.js). Después pulsa **+ → HTML**, llámalo `route_profiles` y copia [route_profiles.html](route_profiles.html). El Apps Script independiente que importa Gmail se gestiona por separado.
2. En **Configuración del proyecto**, vincula este script al **número del proyecto de Google Cloud** del despliegue. En ese proyecto, configura **Google Auth Platform** para los usuarios que van a pulsar los botones. Para una cuenta Gmail fuera de una organización, usa audiencia **Externa** y añade las cuentas a **Usuarios de prueba** mientras la aplicación esté en modo de pruebas. Si el proyecto vinculado ya tiene una configuración OAuth, usa esa configuración. [Vincular Apps Script a un proyecto estándar](https://developers.google.com/apps-script/guides/cloud-platform-projects) · [Configurar la aplicación OAuth](https://developers.google.com/workspace/guides/configure-oauth-consent)
3. Activa **Mostrar el archivo de manifiesto «appsscript.json» en el editor**. Si el proyecto ya contiene otros scripts, consulta **Descripción general → Ámbitos de OAuth del proyecto** y conserva los permisos actuales al añadir los de [appsscript.json](appsscript.json) a `oauthScopes`. En un proyecto nuevo puedes copiar el manifiesto entero. [Autorización de Apps Script](https://developers.google.com/apps-script/concepts/scopes)
4. En **Configuración del proyecto → Propiedades de la secuencia de comandos**, añade `BIKELOGIC_CLOUD_JOB` y `BIKELOGIC_CLOUD_SPREADSHEET_ID` con los valores que imprimió el despliegue.
5. En la hoja, crea un dibujo desde **Insertar → Dibujo** con el texto **Calcular rutas**. En el menú del dibujo, elige **Asignar secuencia de comandos** y escribe `ejecutarRutasEnLaNube`. Añade otro dibujo **Estado del cálculo** y asígnale `consultarRutasEnLaNube`. Escribe los nombres sin paréntesis. [Asignar funciones a dibujos en Google Sheets](https://developers.google.com/apps-script/guides/menus#clickable_images_and_drawings_in_google_sheets)
6. Pulsa **Calcular rutas** desde Sheets en el navegador y concede los permisos con una de las cuentas autorizadas. Elige una línea para **Indústria / Fàbriques**, otra para **Centre** y otra para **Mira-sol**. Puedes verlas juntas o por separado en el mapa. Pulsa **Calcular les rutes** y consulta **Estado del cálculo** para saber cuándo terminó. Los dibujos asignados a Apps Script se ejecutan desde el navegador de escritorio. [Ver los registros de trabajos de Cloud Run](https://docs.cloud.google.com/run/docs/logging)

El selector crea la pestaña **Perfils de ruta** con las tres líneas **Habitual** de los CSV actuales. Para añadir alternativas, pulsa **Afegir CSV**, elige una zona y selecciona uno o varios ficheros. Cada fichero aparece en el desplegable de esa zona con su nombre, sin `.csv`. Los nombres deben ser distintos dentro de cada zona. Se admiten CSV con una columna `WKT` de puntos `POINT` o líneas `LINESTRING`. Las flechas siguen el orden de los puntos dentro del CSV. Las variantes se guardan en la hoja y se pueden añadir y combinar sin otro despliegue. El mapa usa OpenStreetMap como fondo y muestra las líneas de referencia. [Política de mapas de OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/)

Si ya tenías desplegada la versión de Cloud Run que lee **Perfils de ruta**, basta con actualizar el `.gs` y el HTML del selector en Apps Script. Los perfiles completos que ya estaban guardados pasan a ofrecer su línea en el desplegable de cada zona. Si es la primera vez que instalas el selector, vuelve a desplegar la imagen de Cloud Run y añade el ámbito `script.container.ui` al manifiesto. Los dibujos conservan los mismos nombres de función. Una ejecución directa desde la consola usa las últimas líneas enviadas desde Sheets, o las habituales si todavía no se ha enviado ninguna selección.

Para cambiar las líneas que aparecen seleccionadas al abrir el mapa, elige una por zona y pulsa **Desar com a predeterminades**. La selección queda guardada para todos los operadores del mismo Sheets. Puedes escoger otras líneas para un cálculo puntual y volverás a ver las predeterminadas la próxima vez que abras el selector. Guardar esta preferencia deja intacto el último cálculo.

Para quitar una alternativa, pulsa **Eliminar CSV…**, elige la zona y la línea, y confirma con **Eliminar línia**. La línea desaparece del desplegable de esa zona. Cada zona necesita conservar al menos una línea. Si quitas la predeterminada, la primera línea restante pasa a ser la predeterminada de esa zona. El último cálculo mantiene la copia de las líneas que recibió al lanzarse.

Al pasar de la copia a la hoja definitiva, vuelve a desplegar con el ID definitivo, comparte ese documento con la misma cuenta de servicio y añade allí el script y los botones con el ID correspondiente. El importador de Gmail debe apuntar también al documento definitivo.

## 4. Coste y primera prueba

Con 30 ejecuciones mensuales de 5 minutos, la configuración inicial consumiría unos **18.000 vCPU-segundos y 36.000 GiB-segundos al mes**, antes de aplicar el descuento gratuito de Cloud Run. Es una estimación a partir del tamaño del trabajo, pendiente de confirmar con la duración real. El contenedor, el bucket de recursos y las compilaciones tienen precios separados. Con pocos cálculos diarios, esperamos quedar por debajo de 20 €/mes de infraestructura, pero el total depende también del uso de los otros proyectos de la cuenta y de las consultas de Maps. [Cloud Run](https://cloud.google.com/run/pricing) · [Artifact Registry](https://cloud.google.com/artifact-registry/pricing) · [Cloud Storage](https://cloud.google.com/storage/pricing)

En **Facturación → Presupuestos y alertas**, puedes poner una alerta de 15 € para este proyecto. El presupuesto avisa del gasto y los cargos siguen según el consumo. [Presupuestos de Google Cloud](https://docs.cloud.google.com/billing/docs/how-to/budgets)
