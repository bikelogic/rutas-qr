# Configurar el editor privado de rutas

El editor usa un cliente OAuth de Google y un despliegue de tipo **Ejecutable de API** en el mismo proyecto estándar de Google Cloud. Puedes probarlo con Live Server y una copia privada del Sheet. [Requisitos de Apps Script](https://developers.google.com/apps-script/api/how-tos/execute)

## 1. Google Sheets

1. Haz una copia del documento para probar. Conserva el nombre de la pestaña `Hoja 1`. El editor trabaja con las direcciones y códigos de las cuatro zonas, desde la fila 2.
2. En **Compartir**, selecciona **Restringido** y da permiso de **Editor** a las cuentas que deben guardar. Si el programa Python también debe escribir en ese documento, conserva sus permisos actuales o comparte la copia con su cuenta de servicio.
3. Copia el ID del documento desde su URL. Es el texto entre `/d/` y `/edit`. Lo necesitarás como `REORDER_SPREADSHEET_ID`.
4. Si la copia de prueba tiene una publicación CSV activa, puedes detenerla en **Archivo → Compartir → Publicar en la web**. El editor ya lee las rutas directamente. Antes de detener la publicación del documento de producción, comprueba el escáner y My Maps. Si alguno sigue leyendo ese CSV, tiene que migrar primero o usar otra fuente.

## 2. Google Cloud

1. Crea o elige un proyecto estándar de Google Cloud para el editor y anota su **número de proyecto**. En **APIs y servicios → Biblioteca**, habilita **Apps Script API** y **Google Sheets API**.
2. Configura **Google Auth Platform**. Para probar con cuentas de Gmail, usa **Externo**, deja la aplicación en **Pruebas** y añade las cuentas que usarán el editor como usuarios de prueba.
3. En **Acceso a los datos** declara los dos permisos del manifiesto. Google Sheets usa el permiso `https://www.googleapis.com/auth/spreadsheets` para leer y escribir. `https://www.googleapis.com/auth/userinfo.email` identifica la cuenta que ha iniciado sesión.
4. En **Clientes**, crea un cliente OAuth de tipo **Aplicación web**. En **Orígenes autorizados de JavaScript**, añade `http://127.0.0.1:5500` si esa es la dirección de Live Server. Si abres la página con `localhost`, registra `http://localhost` y `http://localhost:5500`. Usa el puerto que muestra tu navegador. Para la web publicada, añade también su origen HTTPS, sin la ruta del repositorio. Copia el **ID de cliente** que acaba en `.apps.googleusercontent.com`. [Configuración del cliente OAuth web](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)

## 3. Apps Script

1. Crea un proyecto dedicado al editor o utiliza el proyecto existente si solo contiene código del editor. Pega el contenido de [apps_script_reorder_addition.js](apps_script_reorder_addition.js) en `Code.gs`. Un proyecto separado permite aplicar los permisos del editor sin afectar al script de excesos u otras herramientas.
2. En **Configuración del proyecto**, vincula Apps Script al **número del proyecto de Google Cloud** del paso anterior. Activa la opción de mostrar el manifiesto y copia [reorder-appsscript.json](reorder-appsscript.json) en `appsscript.json`. El manifiesto declara el servicio avanzado de Sheets y los dos permisos OAuth.
3. En **Propiedades de la secuencia de comandos**, configura estos valores.

   | Propiedad | Valor |
   |---|---|
   | `REORDER_SPREADSHEET_ID` | ID del documento que contiene `Hoja 1` |
   | `REORDER_ALLOWED_EMAILS` | Correos autorizados, separados por comas |

4. Elige **Implementar → Nueva implementación → Ejecutable de API**. Para probar con tu cuenta usa **Solo yo**. Si habrá varios editores, selecciona el acceso autenticado que corresponda a sus cuentas. El código aplica también la lista de correos y cada usuario guarda con sus propios permisos del Sheet. Copia el **ID de esta implementación de API** desde **Administrar implementaciones**. [Ejecutables de API](https://developers.google.com/apps-script/api/how-tos/execute)
5. Cuando hayas validado el nuevo editor, archiva la implementación anterior de tipo **Aplicación web** del reordenador. Identifícala por su antigua URL `/exec` para distinguirla de otros scripts como el de excesos.

## 4. Live Server

Rellena `REORDER_GOOGLE_CLIENT_ID` y `REORDER_SCRIPT_DEPLOYMENT_ID` en [runtime-config.js](runtime-config.js). Son identificadores. Mantén fuera de ese archivo los secretos OAuth y las credenciales de servicio.

Abre `docs/reorder.html` con **Open with Live Server**. Pulsa **Connectar amb Google**, elige una cuenta autorizada y acepta los permisos. En la copia de prueba, mueve dos direcciones y comprueba que aparece **Canvis desats** y que el orden cambia en `Hoja 1`. Desde una segunda pestaña abierta con el orden anterior, intenta guardar otro cambio para comprobar el aviso de conflicto.
