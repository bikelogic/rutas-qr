# Probar los excesos privados con Live Server

> Configuración anterior con OAuth. Para las webs actuales, sigue la [guía pública de GitHub Pages](../PUBLIC_SETUP.md).

El escáner pide autorización de Google al añadir o borrar un exceso. La prueba usa las pestañas mensuales de una copia privada del documento de excesos. La búsqueda de rutas y el autocompletado de piezas y cliente usan la [lectura privada del reordenador](../reorder/SETUP.md#5-cargar-rutas-privadas-desde-el-escáner).

## 1. Preparar la copia en Google Sheets

1. Entra con la cuenta que hará la prueba. Abre el documento **de excesos** y elige **Archivo → Hacer una copia**. Guárdala en una carpeta privada y deja desmarcada la opción de compartir la copia con las mismas personas si aparece.
2. En la copia, abre **Compartir**. Pon **Acceso general → Restringido** y comprueba que en la lista solo figure la cuenta de prueba como propietaria. En **Archivo → Compartir → Publicar en la web**, comprueba que la copia tampoco esté publicada. [Permisos de Drive](https://support.google.com/drive/answer/7166529?hl=es) · [Publicación en la web](https://support.google.com/docs/answer/183965?hl=es)
3. Conserva las pestañas mensuales de la copia, con sus datos y cabeceras A:M. El script usa nombres como `Desembre 2026` y crea la pestaña del mes si falta. Si ya preparaste `Excessos BikeLogic` para la primera prueba, el script actualizado la omite.
4. Copia el ID de la **copia**. Es el texto de su URL entre `/d/` y `/edit`.

## 2. Reutilizar la configuración de Google Cloud

1. En el Apps Script del reordenador que ya funciona, abre **Configuración del proyecto** y anota el **número del proyecto de Google Cloud**. El nuevo Apps Script y el cliente OAuth deben usar ese mismo proyecto para que Google admita las llamadas. [Requisitos de Apps Script](https://developers.google.com/apps-script/api/how-tos/execute)
2. En ese proyecto de Cloud, verifica que estén habilitadas **Apps Script API** y **Google Sheets API**. Si la audiencia OAuth es **Externa** y la aplicación está en **Pruebas**, añade la cuenta de prueba en **Google Auth Platform → Audiencia → Usuarios de prueba** si aún no figura.
3. En **Google Auth Platform → Clientes**, abre el cliente web del reordenador y verifica que sus **Orígenes autorizados de JavaScript** incluyan el origen exacto de Live Server, por ejemplo `http://127.0.0.1:5500`. Copia el ID de cliente, el que termina en `.apps.googleusercontent.com`. [Configuración del cliente OAuth web](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)

## 3. Crear el Apps Script de prueba

1. Con la misma cuenta propietaria de la copia, crea un proyecto independiente desde [Apps Script](https://script.google.com/). Llama al proyecto `BikeLogic Excessos Proves`. En el archivo `.gs` del proyecto pega el contenido de [apps_script_excesses.js](apps_script_excesses.js).
2. En **Configuración del proyecto**, vincula el **número de proyecto de Google Cloud** del paso anterior y activa **Mostrar el archivo de manifiesto «appsscript.json» en el editor**. Desde el editor, reemplaza el contenido del manifiesto con [appsscript.json](appsscript.json). Declara el servicio avanzado de Sheets y los permisos para editar el documento e identificar el correo de la cuenta.
3. En **Configuración del proyecto → Propiedades de la secuencia de comandos**, añade estas dos propiedades.

   | Propiedad | Valor |
   | --- | --- |
   | `EXCESOS_SPREADSHEET_ID` | ID de la copia del documento de excesos |
   | `EXCESOS_ALLOWED_EMAIL` | Correo completo de la única cuenta que hará la prueba |

4. Guarda los archivos y elige **Implementar → Nueva implementación → Ejecutable de API**. En **Quién tiene acceso** selecciona **Solo yo** y autoriza con la cuenta de prueba si Google lo pide. Copia el **ID de implementación** de este ejecutable desde **Implementar → Administrar implementaciones**. Puedes mantener el proyecto y la implementación actuales de excesos durante la prueba. [Ejecutables de API](https://developers.google.com/apps-script/api/how-tos/execute#step_2_deploy_the_script_as_an_api_executable)

Si ya creaste el ejecutable privado para la copia, reemplaza todo el `.gs` y actualiza la implementación desde **Implementar → Administrar implementaciones → Editar → Nueva versión**. Al editar esa implementación conservas su ID. [Gestionar implementaciones](https://developers.google.com/apps-script/concepts/deployments)

## 4. Configurar y probar el escáner local

1. Rellena estos campos de [runtime-config.js](../runtime-config.js). El correo autorizado y el ID del Sheet se guardan en las propiedades de Apps Script.

   | Campo | Valor |
   | --- | --- |
   | `EXCESOS_GOOGLE_CLIENT_ID` | El mismo ID de cliente OAuth que usa `REORDER_GOOGLE_CLIENT_ID`, si reutilizas ese cliente |
   | `EXCESOS_SCRIPT_DEPLOYMENT_ID` | ID de la nueva implementación de API de excesos |

2. Abre `docs/index.html` con **Open with Live Server**. Puedes pulsar **Conectar con Google** para cargar las rutas y autocompletar piezas y cliente. Pulsa **Exceso**, busca `0012345678` y, si pide los datos manualmente, introduce `1` en piezas y `Prova` en cliente. Completa el peso y las tres medidas y pulsa **Afegir Excés**. Si Google pide elegir una cuenta, selecciona la autorizada.
3. Comprueba que aparezca la fila en la pestaña del mes actual, con una fecha `dd.mm.aa` en A y los diez dígitos del código en B, incluidos los ceros iniciales. Si la fila anterior tiene fórmulas en J:M, verifica que se hayan copiado. Vuelve a guardar el mismo código con otro peso y comprueba que se actualice la misma fila. Después pulsa **Esborrar** y verifica que se elimine únicamente la fila de prueba.
4. Abre una ventana de incógnito e intenta hacer el alta con otra cuenta. Google o el script deben denegar la operación y el registro de prueba debe seguir ausente. Abre también la URL de la copia con esa cuenta y comprueba que Drive pida acceso.

El script hereda las fórmulas de la fila anterior del mismo mes. Si el mes empieza sin fórmulas, tendrás que poner las habituales en J:M de la primera fila de datos para que se copien a las siguientes.

Puedes hacer toda la prueba antes de publicar la web. La implementación antigua de excesos sigue atendiendo a la web publicada hasta que la reemplaces. Tras verificar la migración, archiva la implementación web antigua de excesos para cerrar esa vía de escritura.
