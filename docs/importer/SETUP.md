# Importar los Excel de Gmail al Sheets de rutas

El importador consulta la etiqueta de Gmail que configures y abre los adjuntos `.xlsx` y `.xls`. En el Excel busca las cabeceras `HWB`, `Pcs`, `Customer`, `Instruction` y `Adress` por su texto. También admite `Instructions` y `Address`. Usa la primera pestaña del Excel que tenga esas cabeceras y datos. Importa las filas que tengan HWB o dirección.

| Columna de destino | Columna del Excel |
| --- | --- |
| A | HWB |
| B | Pcs |
| C | Customer |
| D | Instruction |
| E | Adress |

El primer Excel válido de un día sustituye **Hoja 1!A2:E**. Los siguientes se añaden debajo de la última fila con datos en A:E. El día se calcula con la fecha de recepción en Gmail y la zona horaria **Europe/Madrid**. Si falta alguna cabecera, el Excel está vacío o las celdas que se van a importar contienen errores, se omite ese archivo. Un mismo adjunto se importa una vez por día, aunque vuelva a llegar reenviado con otro nombre y su contenido sea idéntico.

## 1. Preparar la cuenta y la copia de rutas

1. Entra en Gmail con **la cuenta que recibe los Excel**. Esa misma cuenta debe tener permiso de **Editor** sobre la copia del Sheets de rutas.
2. Usa una copia privada de la plantilla de rutas para la prueba. Comprueba que su pestaña **Hoja 1** conserva las cabeceras `Codis de Barres`, `PCS`, `Customer`, `Q` y `Direccions` en A1:E1. El primer Excel de la prueba sustituirá los datos de A2:E.
3. En Gmail, crea una etiqueta llamada `BikeLogic-Pruebas`. Durante la prueba, aplícala manualmente a los correos de prueba. Si usas varias cuentas en el navegador, comprueba el avatar antes de crear el proyecto. [Crear etiquetas en Gmail](https://support.google.com/mail/answer/118708)

## 2. Crear el proyecto de Apps Script

1. Con la cuenta anterior, abre [Apps Script](https://script.google.com/home), pulsa **Nuevo proyecto** y llámalo `BikeLogic Importar Excel - Pruebas`. Es un proyecto independiente del reordenador y de excesos.
2. En **Editor**, pega el contenido de [apps_script_email_import.js](apps_script_email_import.js) en el archivo `Código.gs` del proyecto.
3. Abre **Configuración del proyecto** con el icono del engranaje. Activa **Mostrar el archivo de manifiesto «appsscript.json» en el editor**.
4. Vuelve a **Editor**, abre `appsscript.json`, sustituye su contenido por el de [este manifiesto](appsscript.json) y guarda los archivos. Bajo **Servicios** deben aparecer `Gmail`, `Drive` y `Sheets`. El manifiesto declara la lectura de Gmail, el acceso a los archivos temporales creados por el script, la escritura en Sheets y el permiso para crear el activador. [Servicios avanzados de Apps Script](https://developers.google.com/apps-script/guides/services/advanced#enable_advanced_services)
5. En **Configuración del proyecto → Propiedades de la secuencia de comandos**, añade estas propiedades y guarda.

   | Propiedad | Valor |
   | --- | --- |
   | `IMPORT_SPREADSHEET_ID` | El ID de la copia de rutas, el texto de su URL entre `/d/` y `/edit`. |
   | `IMPORT_GMAIL_LABEL` | `BikeLogic-Pruebas` |

## 3. Probar dos adjuntos

1. Recibe hoy en esa cuenta un correo con un Excel de muestra y aplícale `BikeLogic-Pruebas`. Usa un segundo correo con un asunto diferente para probar la acumulación.
2. En **Editor**, selecciona `importarAdjuntosBikeLogic` arriba y pulsa **Ejecutar**. En la primera ejecución, elige la cuenta que recibe el correo y concede los permisos.
3. Abre **Hoja 1** de la copia. Comprueba que A1:E1 conserva las cabeceras y que A2:E contiene los envíos del primer Excel. Puedes dejar antes una fila antigua en A2:E para comprobar que desaparece.
4. Aplica la etiqueta al segundo correo, con un Excel cuyo contenido sea distinto al primero. Ejecuta la misma función otra vez. Las filas del segundo Excel deben aparecer debajo de las del primero.
5. Ejecuta de nuevo con esos mismos correos etiquetados. El registro debe indicar **0 Excel, 0 filas añadidas**. Si un archivo se omite, consulta el **Registro de ejecución** o la sección **Ejecuciones**. El script empieza con los correos del día en que se ejecuta por primera vez. A partir de ahí, revisa desde la fecha del último lote importado para recoger correos que hayan quedado pendientes cerca de medianoche.

Para comprobar un adjunto de un correo antiguo, etiqueta el correo y ejecuta `comprobarAdjuntosBikeLogic`. El registro muestra la fecha en que Gmail recibió el correo, el nombre de los Excel detectados y cuántas filas se pueden leer. La función deja intacto el lote de rutas. Para probar también el pegado con ese archivo, adjúntalo a un correo nuevo enviado a tu propia cuenta y aplica la etiqueta de pruebas.

Si un adjunto da error, el registro identifica si el fallo ocurrió al descargarlo de Gmail, decodificarlo, convertirlo en Drive o leer la copia convertida en Sheets. La advertencia incluye el mensaje del servicio que falló.

## 4. Activar la importación automática

1. En Gmail, crea una etiqueta `BikeLogic-Importar`. Crea un filtro con la dirección del remitente, el asunto habitual si lo conoces y la condición **Contiene archivos adjuntos**. En la acción del filtro selecciona **Aplicar la etiqueta → BikeLogic-Importar**. Deja desmarcada la opción de aplicar el filtro a conversaciones anteriores. [Crear un filtro en Gmail](https://support.google.com/mail/answer/6579?hl=es)
2. En Apps Script, configura `IMPORT_GMAIL_LABEL` con `BikeLogic-Importar` y `IMPORT_SPREADSHEET_ID` con el documento de rutas que usa Python. La referencia de Python está en `SPREADSHEET_ID` dentro de `src/config.py`. Si durante las pruebas cambiaste `IMPORT_START_DAY`, pon la fecha de puesta en marcha en formato `AAAA-MM-DD` para empezar desde ese día.
3. En **Editor**, selecciona `activarImportacionAutomaticaBikeLogic` y pulsa **Ejecutar** una vez con la cuenta que recibe los Excel. Acepta los permisos si Google los solicita. Si ya tenías una versión anterior, vuelve a ejecutar esta activación después de actualizar `Código.gs`. Se retirarán los activadores anteriores de importación de la misma cuenta en este proyecto. Si activas entre las 09:00 y las 11:00, se consulta Gmail en esa misma ejecución y se instala `revisarImportacionAgendadaBikeLogic` como activador recurrente. Fuera de ese horario se prepara la próxima apertura. [Activadores de tiempo de Apps Script](https://developers.google.com/apps-script/guides/triggers/installable#time-driven_triggers)
4. Abre **Importación Gmail** en el Sheets. La pestaña muestra la fecha del último lote, la fecha y hora de importación y el nombre del archivo. Al activarla en un documento con importaciones anteriores, se recupera la fecha del último lote de sus metadatos. La hora y el nombre empiezan a registrarse con el siguiente Excel importado.
5. Si hoy ya llegó un correo que quieres importar, aplícale la etiqueta `BikeLogic-Importar` a mano. El activador se ejecuta con la cuenta que lo creó, aunque el ordenador esté apagado. Para pausarlo, abre **Activadores** y elimina `abrirImportacionProgramadaBikeLogic`, `recuperarAperturaImportacionBikeLogic` y, si figura, `revisarImportacionAgendadaBikeLogic`, cuando termine cualquier revisión en curso.

### Horario de consulta automática

| Hora de Madrid | Hasta el primer Excel válido del día | Después del primer Excel |
| --- | --- | --- |
| 09:00 a 09:45 | Cada 5 min | Cada 10 min |
| 09:45 a 10:30 | Cada minuto | Cada 5 min |
| 10:30 a 11:00 | Cada 5 min | Cada 10 min |

La apertura se solicita para las 09:00 y tiene un respaldo diario alrededor de las 09:15. Cualquiera de las dos puede iniciar las consultas recurrentes. El activador recurrente se ajusta al cruzar una franja o al importar el primer Excel. Una revisión que falle deja la recurrencia activa. Apps Script controla la hora real de cada ejecución, por lo que un cambio de franja se aplica al llegar la siguiente revisión. Al cerrar la mañana se retira la recurrencia. Si ese último activador llega pasado el cierre, solo se desactiva sin leer Gmail. Para procesar un correo fuera de horario, puedes ejecutar `importarAdjuntosBikeLogic` a mano.

La automatización prepara las columnas de entrada. Ejecuta `python main.py` para limpiar direcciones, calcular coordenadas y publicar el orden de las rutas.
