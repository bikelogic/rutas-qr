# Configurar BikeLogic sin inicio de sesión en GitHub Pages

El escáner y el reordenador cargan las rutas al abrirse. Dos aplicaciones web de Apps Script leen las rutas, guardan el orden y añaden o borran excesos con los permisos de la cuenta que las publica. Mantén los dos documentos en **Restringido** en Drive y publica las **aplicaciones web de Apps Script**. Cualquier visitante podrá ejecutar sus operaciones, incluidas las escrituras. Las respuestas de rutas incluyen los datos que necesitan las webs, como direcciones, códigos de barras, piezas y cliente. [Permisos de las aplicaciones web de Apps Script](https://developers.google.com/apps-script/guides/web?hl=es#permissions)

## 1. Preparar las dos hojas

1. En ambos documentos, comprueba **Compartir → Acceso general → Restringido**. La cuenta que vaya a desplegar los scripts necesita permiso de **Editor** en el documento correspondiente. [Permisos para compartir archivos de Drive](https://support.google.com/drive/answer/2494822?hl=es)
2. Usa los documentos que quieres que modifiquen las webs. Si ya trabajas con las copias, apunta a las copias. Conserva el nombre `Hoja 1` en la de rutas. Copia el ID de cada documento desde la barra del navegador, entre `/d/` y `/edit`.
3. La publicación de `Hoja 1` servía para descargar el CSV. La nueva versión carga las rutas desde Apps Script. Si ya tenías una publicación activa, mantenla mientras compruebas el cambio. Cuando hayas verificado que My Maps, la web antigua y cualquier otro consumidor ya pueden funcionar sin ese CSV, puedes retirarla en **Archivo → Compartir → Publicar en la web → Contenido publicado y configuración → Detener publicación**. [Detener una publicación en Google Sheets](https://support.google.com/docs/answer/183965?hl=es)

## 2. Publicar los dos Apps Script

Desde [Apps Script](https://script.google.com/home), abre los **dos proyectos dedicados al reordenador y a excesos** que ya configuraste. En cada uno, entra en **Editor** y sustituye el contenido del archivo correspondiente con el del repositorio. Revisa los demás archivos del mismo proyecto para que quede una sola función `doGet` y una sola `doPost`. Guarda el código.

| Proyecto | Archivo del repositorio | Propiedad del proyecto |
|---|---|---|
| Reordenador | [apps_script_reorder_addition.js](reorder/apps_script_reorder_addition.js) | `REORDER_SPREADSHEET_ID`, ID de la hoja de rutas |
| Excesos | [apps_script_excesses.js](scanner/apps_script_excesses.js) | `EXCESOS_SPREADSHEET_ID`, ID de la hoja de excesos |

Verifica el ID en **Configuración del proyecto → Propiedades de la secuencia de comandos**. Conserva el valor si ya apunta al Sheet correcto. En **Servicios** del editor debe figurar **Google Sheets API**. Si falta, pulsa **+** y añade la versión **v4**. Puedes mantener el proyecto de Google Cloud y el manifiesto que ya usabas. El acceso anónimo se configura en la implementación de tipo **Aplicación web**. [Servicios avanzados de Apps Script](https://developers.google.com/apps-script/guides/services/advanced?hl=es)

En cada proyecto, sigue estos pasos.

1. Pulsa **Implementar → Nueva implementación** y elige **Aplicación web**.
2. En **Ejecutar como**, selecciona **Yo**. En **Quién tiene acceso**, selecciona la opción para **cualquier persona, incluso sin cuenta de Google**. En el manifiesto, Google la identifica como `ANYONE_ANONYMOUS`.
3. Pulsa **Implementar** y autoriza los permisos si Google se los pide al propietario. Copia la **URL de la aplicación web** que acaba en `/exec`.
4. Abre esa URL en incógnito. El script de rutas debe mostrar `{"ok":true,"service":"routes"}` y el de excesos `{"ok":true,"service":"excesses"}`. Esta prueba comprueba el acceso al script. La lectura y la escritura del Sheet se prueban desde las webs. Si aparece el login de Google, revisa que estás usando la URL `/exec` y el acceso para cualquier persona. [Configuración de aplicaciones web de Apps Script](https://developers.google.com/apps-script/guides/web?hl=es)

## 3. Conectar GitHub Pages

En [runtime-config.js](runtime-config.js), pega la URL completa de rutas en `REORDER_WEB_APP_URL` y la de excesos en `EXCESOS_WEB_APP_URL`. Estas direcciones están a la vista en la web y son públicas.

Abre primero `docs/index.html` y `docs/reorder.html` con Live Server. Comprueba que cargan automáticamente y que un código conocido devuelve su zona y posición. En una copia de pruebas, arrastra una parada, espera a **Canvis desats** y comprueba el orden en `Hoja 1`. Añade y borra un exceso de prueba y revisa el formato de la fecha y el código de barras. Si las URLs responden en incógnito y la web devuelve un error al leer o guardar, revisa el ID del documento, el permiso de edición de la cuenta que desplegó el script y el servicio de Sheets.

Sube los cambios a la rama que publica `/docs` en GitHub Pages y prueba allí también en incógnito. El escáner está en la raíz del sitio y el reordenador en `reorder.html`. Tras editar Apps Script, actualiza cada aplicación web en **Implementar → Administrar implementaciones → Editar → Nueva versión** para conservar la URL.

Para retirar el acceso desde las webs, archiva las dos implementaciones de tipo **Aplicación web**.
