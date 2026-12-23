# Configurar el editor privado de rutas

> Configuración anterior con OAuth. Para las webs actuales, sigue la [guía pública de GitHub Pages](../PUBLIC_SETUP.md).

El editor usa un cliente OAuth de Google y un despliegue de tipo **Ejecutable de API** en el mismo proyecto estándar de Google Cloud. Puedes probarlo con Live Server y una copia privada del Sheet. [Requisitos de Apps Script](https://developers.google.com/apps-script/api/how-tos/execute)

## 1. Google Sheets

1. Haz una copia del documento para probar. Conserva el nombre de la pestaña `Hoja 1`. El editor trabaja con las direcciones y códigos de las cuatro zonas, desde la fila 2.
2. En **Compartir**, selecciona **Restringido** y da permiso de **Editor** a las cuentas que deben guardar. Si el programa Python también debe escribir en ese documento, conserva sus permisos actuales o comparte la copia con su cuenta de servicio.
3. Copia el ID del documento desde su URL. Es el texto entre `/d/` y `/edit`. Lo necesitarás como `REORDER_SPREADSHEET_ID`.
4. Comprueba en **Archivo → Compartir → Publicar en la web** que la copia de prueba no esté publicada. El reordenador y el escáner actualizado leen las rutas mediante OAuth.

## 2. Google Cloud

1. Crea o elige un proyecto estándar de Google Cloud para el editor y anota su **número de proyecto**. En **APIs y servicios → Biblioteca**, habilita **Apps Script API** y **Google Sheets API**.
2. Configura **Google Auth Platform**. Para probar con cuentas de Gmail, usa **Externo**, deja la aplicación en **Pruebas** y añade las cuentas que usarán el editor como usuarios de prueba.
3. En **Acceso a los datos** declara los dos permisos del manifiesto. Google Sheets usa el permiso `https://www.googleapis.com/auth/spreadsheets` para leer y escribir. `https://www.googleapis.com/auth/userinfo.email` identifica la cuenta que ha iniciado sesión.
4. En **Clientes**, crea un cliente OAuth de tipo **Aplicación web**. En **Orígenes autorizados de JavaScript**, añade `http://127.0.0.1:5500` si esa es la dirección de Live Server. Si abres la página con `localhost`, registra `http://localhost` y `http://localhost:5500`. Usa el puerto que muestra tu navegador. Para la web publicada, añade también su origen HTTPS, sin la ruta del repositorio. Copia el **ID de cliente** que acaba en `.apps.googleusercontent.com`. [Configuración del cliente OAuth web](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)

## 3. Apps Script

1. Crea un proyecto dedicado al editor o utiliza el proyecto existente si solo contiene código del editor. Pega el contenido de [apps_script_reorder_addition.js](apps_script_reorder_addition.js) en `Code.gs`. Un proyecto separado permite aplicar los permisos del editor sin afectar al script de excesos u otras herramientas.
2. En **Configuración del proyecto**, vincula Apps Script al **número del proyecto de Google Cloud** del paso anterior. Activa la opción de mostrar el manifiesto y copia [appsscript.json](appsscript.json) en el manifiesto del proyecto. El archivo declara el servicio avanzado de Sheets y los dos permisos OAuth.
3. En **Propiedades de la secuencia de comandos**, configura estos valores.

   | Propiedad | Valor |
   |---|---|
   | `REORDER_SPREADSHEET_ID` | ID del documento que contiene `Hoja 1` |
   | `REORDER_ALLOWED_EMAILS` | Correos autorizados, separados por comas |

4. Elige **Implementar → Nueva implementación → Ejecutable de API**. Para probar con tu cuenta usa **Solo yo**. Si habrá varios editores, selecciona el acceso autenticado que corresponda a sus cuentas. El código aplica también la lista de correos y cada usuario guarda con sus propios permisos del Sheet. Copia el **ID de esta implementación de API** desde **Administrar implementaciones**. [Ejecutables de API](https://developers.google.com/apps-script/api/how-tos/execute)
5. Cuando hayas validado el nuevo editor, archiva la implementación anterior de tipo **Aplicación web** del reordenador. Identifícala por su antigua URL `/exec` para distinguirla de otros scripts como el de excesos.

## 4. Live Server

Rellena `REORDER_GOOGLE_CLIENT_ID` y `REORDER_SCRIPT_DEPLOYMENT_ID` en [runtime-config.js](../runtime-config.js). Son identificadores. Mantén fuera de ese archivo los secretos OAuth y las credenciales de servicio.

Abre `docs/reorder.html` con **Open with Live Server**. Pulsa **Connectar amb Google**, elige una cuenta autorizada y acepta los permisos. En la copia de prueba, mueve dos direcciones y comprueba que aparece **Canvis desats** y que el orden cambia en `Hoja 1`. Desde una segunda pestaña abierta con el orden anterior, intenta guardar otro cambio para comprobar el aviso de conflicto.

Tras el primer acceso autorizado, el navegador recuerda que ya te conectaste a BikeLogic. Al volver a abrir la web o si caduca el permiso, pulsa **Connectar amb Google** para aprovechar la sesión abierta en Google. El botón **Desconnectar** borra esa preferencia. Google puede pedir que confirmes la cuenta. [Renovación de permisos en Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

## 5. Cargar rutas privadas desde el escáner

1. En el proyecto de Apps Script del reordenador, pega la última versión de [apps_script_reorder_addition.js](apps_script_reorder_addition.js). Comprueba que `REORDER_SPREADSHEET_ID` sea el ID de la **copia de rutas** y que `REORDER_ALLOWED_EMAILS` contenga la cuenta de prueba. En el documento, esa cuenta necesita acceso para abrirlo y permiso de edición si también guarda cambios desde el reordenador.
2. Ve a **Implementar → Administrar implementaciones → Editar → Nueva versión** y actualiza el ejecutable de API. Conserva los valores `REORDER_GOOGLE_CLIENT_ID` y `REORDER_SCRIPT_DEPLOYMENT_ID` en [runtime-config.js](../runtime-config.js) si usas el mismo despliegue. [Versionar la implementación](https://developers.google.com/apps-script/concepts/deployments?hl=es)
3. Abre `docs/index.html` con **Open with Live Server** y pulsa **Conectar con Google**. Busca un código presente en la copia y comprueba que devuelve la posición de esa copia. Puedes añadir a la copia un código de prueba que no esté en el documento anterior para distinguirlos. Repite con otra cuenta en incógnito para comprobar que se rechaza la lectura.
4. Para cerrar el enlace CSV anterior, ve al **documento de rutas original → Archivo → Compartir → Publicar en la web → Contenido publicado y configuración → Detener publicación**. Si la web publicada o My Maps todavía dependen de ese enlace, cambia primero su fuente. Comprueba desde incógnito que el enlace antiguo ya no permite descargar. [Detener la publicación en Google Sheets](https://support.google.com/docs/answer/183965?hl=es)

El alta y el borrado de excesos se configuran por separado en la [guía de excesos privados](../scanner/EXCESS_SETUP.md).

Si el escáner indica que el ejecutable no reconoce `loadScanner`, compara el sufijo del ID que muestra el aviso con el ejecutable seleccionado en **Administrar implementaciones**. Anota el número de versión y ábrela en **Historial del proyecto**. Busca `loadScanner` en el código de esa versión. Si solo aparece en el editor, guarda una versión nueva y asígnala a ese ejecutable. Si estás usando otro ejecutable, copia su ID a `REORDER_SCRIPT_DEPLOYMENT_ID`. [Ver el código de una versión](https://developers.google.com/apps-script/guides/versions#view_a_previous_version)
