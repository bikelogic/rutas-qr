const IMPORT_TIME_ZONE = 'Europe/Madrid';
const IMPORT_SHEET_NAME = 'Hoja 1';
const IMPORT_METADATA_KEY = 'bikelogic_email_attachment';
const IMPORT_STATUS_SHEET_NAME = 'Importación Gmail';
const IMPORT_STATUS_METADATA_KEY = 'bikelogic_email_import_status';
const IMPORT_OPEN = 9 * 60;
const IMPORT_PEAK_START = 9 * 60 + 45;
const IMPORT_PEAK_END = 10 * 60 + 30;
const IMPORT_CLOSE = 11 * 60;
const IMPORT_TRIGGER = 'revisarImportacionAgendadaBikeLogic';
const IMPORT_OPEN_TRIGGER = 'abrirImportacionProgramadaBikeLogic';
const IMPORT_RECOVERY_TRIGGER = 'recuperarAperturaImportacionBikeLogic';
const IMPORT_INTERVAL_PROPERTY = 'IMPORT_REVIEW_INTERVAL';
const IMPORT_EXCEL_MIME_TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
};
const IMPORT_EXCEL_HEADERS = [
  ['hwb'],
  ['pcs'],
  ['customer'],
  ['instruction', 'instructions'],
  ['adress', 'address'],
];
const IMPORT_TEMPLATE_HEADERS = ['codis de barres', 'pcs', 'customer', 'q', 'direccions'];

class InvalidImportWorkbook extends Error {}

function activarImportacionAutomaticaBikeLogic() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const schedulerLock = LockService.getUserLock();
  schedulerLock.waitLock(10000);
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const properties = PropertiesService.getScriptProperties();
    obtenerEtiquetaDeImportacion(properties);
    const spreadsheetId = obtenerIdDeImportacion(properties);
    const workbook = leerDocumentoDeImportacion(spreadsheetId);
    const destination = leerDestinoDeImportacion(spreadsheetId, workbook);
    const last = leerRegistrosDeImportacion(destination).reduce((latest, entry) =>
      !latest || entry.day > latest.day ||
      (entry.day === latest.day && (entry.importedAt ?? '') > (latest.importedAt ?? '')) ? entry : latest, null);
    const status = prepararEstadoDeImportacion(workbook.sheets);
    Sheets.Spreadsheets.batchUpdate({
      requests: [...status.setup, solicitudEstadoDeImportacion(status.sheetId, last)],
    }, spreadsheetId);
    const scheduleKey = claveDeHorarioImportacion(spreadsheetId);
    const importedDay = last?.day ?? '';
    properties.setProperty(scheduleKey, JSON.stringify({ importedDay }));

    const previous = activadoresDeImportacion([
      IMPORT_TRIGGER, IMPORT_OPEN_TRIGGER, IMPORT_RECOVERY_TRIGGER,
      'revisarImportacionProgramadaBikeLogic', 'importarAdjuntosBikeLogic',
    ]);
    ScriptApp.newTrigger(IMPORT_RECOVERY_TRIGGER).timeBased()
      .inTimezone(IMPORT_TIME_ZONE).atHour(9).nearMinute(15).everyDays(1).create();
    for (const trigger of previous) ScriptApp.deleteTrigger(trigger);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
    schedulerLock.releaseLock();
  }
  abrirImportacionProgramadaBikeLogic();
}

function importarAdjuntosBikeLogic() {
  ejecutarImportacionBikeLogic();
}

function abrirImportacionProgramadaBikeLogic() {
  abrirImportacionBikeLogic(false);
}

function recuperarAperturaImportacionBikeLogic() {
  abrirImportacionBikeLogic(true);
}

function abrirImportacionBikeLogic(esRespaldo) {
  const lock = LockService.getUserLock();
  lock.waitLock(10000);
  try {
    const now = new Date();
    const { minute } = horaLocalDeImportacion(now);
    const abierta = minute >= IMPORT_OPEN && minute < IMPORT_CLOSE;
    const uid = PropertiesService.getUserProperties().getProperty(IMPORT_INTERVAL_PROPERTY)?.split(':')[0];
    const recurrente = activadoresDeImportacion([IMPORT_TRIGGER]).some(trigger => trigger.getUniqueId() === uid);
    if (esRespaldo && (!abierta || recurrente)) return;
    programarAperturaDeImportacion(now);
    if (!abierta || recurrente) return;

    // La revisión recurrente queda activa aunque falle esta primera lectura.
    ajustarActivadorDeImportacion();
    revisarCorreoDuranteLaManana();
  } finally {
    lock.releaseLock();
  }
}

function revisarImportacionAgendadaBikeLogic(event) {
  if (!event?.triggerUid) return;
  const lock = LockService.getUserLock();
  lock.waitLock(10000);
  try {
    const uid = PropertiesService.getUserProperties().getProperty(IMPORT_INTERVAL_PROPERTY)?.split(':')[0];
    if (uid !== String(event.triggerUid)) return;
    if (!activadoresDeImportacion([IMPORT_TRIGGER]).some(trigger => trigger.getUniqueId() === uid)) return;

    const { minute } = horaLocalDeImportacion(new Date());
    if (minute < IMPORT_OPEN || minute > IMPORT_CLOSE) {
      ajustarActivadorDeImportacion();
      return;
    }
    revisarCorreoDuranteLaManana();
  } finally {
    lock.releaseLock();
  }
}

function revisarCorreoDuranteLaManana() {
  try {
    ejecutarImportacionBikeLogic();
  } finally {
    ajustarActivadorDeImportacion();
  }
}

function ajustarActivadorDeImportacion() {
  const previous = activadoresDeImportacion([IMPORT_TRIGGER]);
  const { day, minute } = horaLocalDeImportacion(new Date());
  const userProperties = PropertiesService.getUserProperties();
  if (minute < IMPORT_OPEN || minute >= IMPORT_CLOSE) {
    for (const trigger of previous) ScriptApp.deleteTrigger(trigger);
    userProperties.deleteProperty(IMPORT_INTERVAL_PROPERTY);
    console.log('Horario de importación cerrado. Las revisiones se reanudarán por la mañana.');
    return;
  }

  const properties = PropertiesService.getScriptProperties();
  const key = claveDeHorarioImportacion(obtenerIdDeImportacion(properties));
  const { importedDay } = leerHorarioImportacion(properties, key);
  const peak = minute >= IMPORT_PEAK_START && minute < IMPORT_PEAK_END;
  const interval = peak ? (importedDay === day ? 5 : 1) : (importedDay === day ? 10 : 5);
  const [current] = previous;
  if (previous.length === 1 && userProperties.getProperty(IMPORT_INTERVAL_PROPERTY) === `${current.getUniqueId()}:${interval}`) return;

  const trigger = ScriptApp.newTrigger(IMPORT_TRIGGER).timeBased().everyMinutes(interval).create();
  userProperties.setProperty(IMPORT_INTERVAL_PROPERTY, `${trigger.getUniqueId()}:${interval}`);
  for (const previousTrigger of previous) ScriptApp.deleteTrigger(previousTrigger);
  console.log(`Revisión recurrente activa cada ${interval} min dentro del horario de importación.`);
}

function activadoresDeImportacion(handlers) {
  return ScriptApp.getProjectTriggers().filter(trigger =>
    trigger.getEventType() === ScriptApp.EventType.CLOCK && handlers.includes(trigger.getHandlerFunction()));
}

function programarAperturaDeImportacion(now) {
  const { day, minute } = horaLocalDeImportacion(now);
  const tomorrow = new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const opening = fechaDeRevisionImportacion(minute < IMPORT_OPEN ? day : tomorrow, IMPORT_OPEN);
  const previous = activadoresDeImportacion([IMPORT_OPEN_TRIGGER]);
  ScriptApp.newTrigger(IMPORT_OPEN_TRIGGER).timeBased().at(opening).create();
  for (const trigger of previous) ScriptApp.deleteTrigger(trigger);
  console.log(`Apertura de la mañana solicitada: ${Utilities.formatDate(opening, IMPORT_TIME_ZONE, 'dd/MM/yyyy HH:mm')} (hora de Madrid).`);
}

function horaLocalDeImportacion(date) {
  const [day, hour, minute] = Utilities.formatDate(date, IMPORT_TIME_ZONE, 'yyyy-MM-dd HH mm').split(' ');
  return { day, minute: Number(hour) * 60 + Number(minute) };
}

function fechaDeRevisionImportacion(day, minute) {
  const hour = String(Math.floor(minute / 60)).padStart(2, '0');
  const minutes = String(minute % 60).padStart(2, '0');
  return Utilities.parseDate(`${day} ${hour}:${minutes}`, IMPORT_TIME_ZONE, 'yyyy-MM-dd HH:mm');
}

function claveDeHorarioImportacion(spreadsheetId) {
  return `IMPORT_SCHEDULE_${spreadsheetId}`;
}

function leerHorarioImportacion(properties, key) {
  return JSON.parse(properties.getProperty(key) ?? '{}');
}

function ejecutarImportacionBikeLogic() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const spreadsheetId = obtenerIdDeImportacion(properties);
    const scheduleKey = claveDeHorarioImportacion(spreadsheetId);
    const label = obtenerEtiquetaDeImportacion(properties);
    let startDay = properties.getProperty('IMPORT_START_DAY');
    if (!startDay) {
      startDay = fechaDeImportacion(new Date());
      properties.setProperty('IMPORT_START_DAY', startDay);
    }

    const workbook = leerDocumentoDeImportacion(spreadsheetId);
    const destination = leerDestinoDeImportacion(spreadsheetId, workbook);
    const status = prepararEstadoDeImportacion(workbook.sheets);
    const imported = leerRegistrosDeImportacion(destination);
    const sources = new Set(imported.map(item => item.source));
    const digests = new Set(imported.map(item => item.digest));
    let activeDay = imported.reduce((latest, entry) => entry.day > latest ? entry.day : latest, '');
    const firstEligibleDay = activeDay > startDay ? activeDay : startDay;
    const messages = listarCorreosDeImportacion(label.id, firstEligibleDay);
    const attachmentCount = messages.reduce((total, message) => total + message.attachments.length, 0);
    console.log(`Gmail desde ${firstEligibleDay} (hora de Madrid). ${messages.length} correos etiquetados, ${attachmentCount} adjuntos Excel.`);
    const cache = CacheService.getScriptCache();
    let importedFiles = 0;
    let importedRows = 0;
    let failedFiles = 0;
    let skippedFiles = 0;

    for (const message of messages) {
      if (message.day < activeDay) continue;
      for (const attachment of message.attachments) {
        const source = `${message.id}/${attachment.partId ?? ''}`;
        const skipKey = `bikelogic-import:${spreadsheetId}:${source}`;
        const sameDay = message.day === activeDay;
        if ((sameDay && sources.has(source)) || cache.get(skipKey)) {
          skippedFiles++;
          continue;
        }

        let rows, digest;
        try {
          const bytes = leerAdjuntoDeImportacion(message.id, attachment);
          digest = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
          if (sameDay && digests.has(digest)) {
            cache.put(skipKey, 'duplicate', 21600);
            skippedFiles++;
            continue;
          }
          rows = convertirExcelDeImportacion(bytes, attachment.filename);
        } catch (error) {
          failedFiles++;
          if (error instanceof InvalidImportWorkbook) {
            cache.put(skipKey, 'invalid', 21600);
            console.warn(`Adjunto ${source} omitido. ${error.message}`);
          } else {
            console.warn(`Adjunto ${source}. ${detalleErrorDeImportacion(error)} Se volverá a intentar.`);
          }
          continue;
        }

        const entry = { day: message.day, source, digest, importedAt: new Date().toISOString(), filename: attachment.filename };
        guardarImportacion(spreadsheetId, destination.properties, entry, rows, !sameDay, status);
        if (!sameDay) {
          activeDay = message.day;
          sources.clear();
          digests.clear();
        }
        sources.add(source);
        digests.add(digest);
        importedFiles++;
        importedRows += rows.length;
      }
    }
    properties.setProperty(scheduleKey, JSON.stringify({ importedDay: activeDay }));
    console.log(`Importación finalizada. ${importedFiles} Excel, ${importedRows} filas añadidas, ${failedFiles} adjuntos con incidencias y ${skippedFiles} ya revisados.`);
  } finally {
    lock.releaseLock();
  }
}

function comprobarAdjuntosBikeLogic() {
  const label = obtenerEtiquetaDeImportacion(PropertiesService.getScriptProperties());
  const result = Gmail.Users.Messages.list('me', { labelIds: [label.id], maxResults: 5 });
  if (!result.messages?.length) {
    console.log('La etiqueta configurada no contiene mensajes en este buzón.');
    return;
  }
  for (const { id } of result.messages) {
    const { day, attachments } = leerCorreoDeImportacion(id);
    console.log(`Correo recibido el ${day} (hora de Madrid). ${attachments.length} adjuntos Excel.`);
    for (const attachment of attachments) {
      try {
        const bytes = leerAdjuntoDeImportacion(id, attachment);
        const rows = convertirExcelDeImportacion(bytes, attachment.filename);
        console.log(`${attachment.filename}. Se pudieron leer ${rows.length} filas.`);
      } catch (error) {
        console.warn(`${attachment.filename}. ${detalleErrorDeImportacion(error)}`);
      }
    }
  }
}

function obtenerEtiquetaDeImportacion(properties) {
  const labelName = properties.getProperty('IMPORT_GMAIL_LABEL')?.trim();
  if (!labelName) throw new Error('Configura IMPORT_GMAIL_LABEL en las propiedades del proyecto.');
  const label = (Gmail.Users.Labels.list('me').labels ?? []).find(item => item.name === labelName);
  if (!label) throw new Error('La etiqueta configurada no existe en la cuenta de Gmail que ejecuta el script.');
  return label;
}

function obtenerIdDeImportacion(properties) {
  const spreadsheetId = properties.getProperty('IMPORT_SPREADSHEET_ID')?.trim();
  if (!spreadsheetId) throw new Error('Configura IMPORT_SPREADSHEET_ID en las propiedades del proyecto.');
  return spreadsheetId;
}

function fechaDeImportacion(date) {
  return Utilities.formatDate(date, IMPORT_TIME_ZONE, 'yyyy-MM-dd');
}

function listarCorreosDeImportacion(labelId, startDay) {
  const midnight = Utilities.parseDate(startDay, IMPORT_TIME_ZONE, 'yyyy-MM-dd');
  const after = midnight.getTime() / 1000 - 1;
  const messages = [];
  let pageToken;
  do {
    const page = Gmail.Users.Messages.list('me', {
      labelIds: [labelId],
      q: `after:${after}`,
      pageToken,
    });
    for (const { id } of page.messages ?? []) {
      const message = leerCorreoDeImportacion(id);
      if (message.day >= startDay) messages.push(message);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return messages.sort((a, b) => a.receivedAt - b.receivedAt || a.id.localeCompare(b.id));
}

function leerCorreoDeImportacion(id) {
  const { internalDate, payload } = Gmail.Users.Messages.get('me', id, {
    format: 'full', fields: 'internalDate,payload',
  });
  const receivedAt = Number(internalDate);
  return {
    id, receivedAt, day: fechaDeImportacion(new Date(receivedAt)),
    attachments: adjuntosExcelDeImportacion(payload),
  };
}

function adjuntosExcelDeImportacion(part) {
  const attachments = [];
  if (part?.body && /\.xlsx?$/i.test(part.filename?.trim() ?? '')) attachments.push(part);
  for (const child of part?.parts ?? []) attachments.push(...adjuntosExcelDeImportacion(child));
  return attachments;
}

function leerAdjuntoDeImportacion(messageId, { body }) {
  const data = body.attachmentId
    ? ejecutarPasoDeImportacion('Descarga del adjunto en Gmail', () =>
      Gmail.Users.Messages.Attachments.get('me', messageId, body.attachmentId).data)
    : body.data;
  if (data == null || data.length === 0) throw new InvalidImportWorkbook('Gmail devolvió un adjunto vacío.');
  // El servicio avanzado de Gmail ya entrega el contenido como bytes.
  if (typeof data !== 'string') return data;
  const paddedData = data.padEnd(Math.ceil(data.length / 4) * 4, '=');
  return ejecutarPasoDeImportacion('Decodificación del adjunto de Gmail', () =>
    Utilities.base64DecodeWebSafe(paddedData));
}

function detalleErrorDeImportacion(error) {
  return String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 350);
}

function ejecutarPasoDeImportacion(paso, operacion) {
  try {
    return operacion();
  } catch (error) {
    throw new Error(`${paso}. ${detalleErrorDeImportacion(error)}`);
  }
}

function leerDocumentoDeImportacion(spreadsheetId) {
  return Sheets.Spreadsheets.get(spreadsheetId, {
    fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)),developerMetadata(metadataKey,metadataValue))',
  });
}

function leerDestinoDeImportacion(spreadsheetId, spreadsheet = leerDocumentoDeImportacion(spreadsheetId)) {
  const destination = spreadsheet.sheets?.find(sheet => sheet.properties.title === IMPORT_SHEET_NAME);
  if (!destination) throw new Error('El documento configurado no contiene la pestaña Hoja 1.');
  const { values } = Sheets.Spreadsheets.Values.get(spreadsheetId, `'${IMPORT_SHEET_NAME}'!A1:E1`);
  const header = values?.[0] ?? [];
  if (!IMPORT_TEMPLATE_HEADERS.every((name, index) => normalizarCabeceraImportacion(header[index]) === name)) {
    throw new Error('Revisa el destino. Debe ser la plantilla de rutas con sus cabeceras originales en Hoja 1, A1:E1.');
  }
  return destination;
}

function leerRegistrosDeImportacion(destination) {
  return (destination.developerMetadata ?? [])
    .filter(item => item.metadataKey === IMPORT_METADATA_KEY)
    .map(item => JSON.parse(item.metadataValue));
}

function prepararEstadoDeImportacion(sheets) {
  const owned = sheets.find(sheet => sheet.developerMetadata?.some(item => item.metadataKey === IMPORT_STATUS_METADATA_KEY));
  if (owned) return { sheetId: owned.properties.sheetId, setup: [] };

  const ids = new Set(sheets.map(sheet => sheet.properties.sheetId));
  const titles = new Set(sheets.map(sheet => sheet.properties.title.toLowerCase()));
  let sheetId = 1;
  while (ids.has(sheetId)) sheetId++;
  let title = IMPORT_STATUS_SHEET_NAME;
  for (let suffix = 2; titles.has(title.toLowerCase()); suffix++) title = `${IMPORT_STATUS_SHEET_NAME} ${suffix}`;
  return { sheetId, setup: [
    { addSheet: { properties: {
      sheetId, title, gridProperties: { rowCount: 20, columnCount: 4, frozenRowCount: 1 },
    } } },
    { createDeveloperMetadata: { developerMetadata: {
      metadataKey: IMPORT_STATUS_METADATA_KEY, location: { sheetId }, visibility: 'DOCUMENT',
    } } },
    { updateDimensionProperties: {
      range: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 },
      properties: { pixelSize: 215 }, fields: 'pixelSize',
    } },
    { updateDimensionProperties: {
      range: { sheetId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 },
      properties: { pixelSize: 500 }, fields: 'pixelSize',
    } },
    { repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 2 },
      cell: { userEnteredFormat: {
        backgroundColor: { red: 0.84, green: 0.92, blue: 0.86 }, textFormat: { bold: true },
      } },
      fields: 'userEnteredFormat',
    } },
  ] };
}

function solicitudEstadoDeImportacion(sheetId, entry) {
  const lastWrite = entry?.importedAt
    ? Utilities.formatDate(new Date(entry.importedAt), IMPORT_TIME_ZONE, 'dd/MM/yyyy HH:mm')
    : '—';
  const values = [
    ['Último lote importado', entry?.day ?? 'Todavía sin importaciones'],
    ['Fecha y hora de importación', lastWrite],
    ['Último Excel', entry?.filename ?? '—'],
  ];
  return { updateCells: {
    start: { sheetId, rowIndex: 0, columnIndex: 0 },
    rows: values.map(row => ({ values: row.map(value => ({ userEnteredValue: { stringValue: value } })) })),
    fields: 'userEnteredValue',
  } };
}

function convertirExcelDeImportacion(bytes, filename) {
  const extension = filename.trim().split('.').pop().toLowerCase();
  const blob = Utilities.newBlob(bytes, IMPORT_EXCEL_MIME_TYPES[extension], `bikelogic-import.${extension}`);
  const file = ejecutarPasoDeImportacion('Conversión del Excel en Google Drive', () =>
    Drive.Files.create(
      { name: 'BikeLogic importación temporal', mimeType: 'application/vnd.google-apps.spreadsheet' },
      blob,
      { fields: 'id' },
    ),
  );
  try {
    const { sheets } = ejecutarPasoDeImportacion('Lectura del archivo convertido en Google Sheets', () =>
      Sheets.Spreadsheets.get(file.id, {
        fields: 'sheets(data(rowData(values(formattedValue,effectiveValue(numberValue,errorValue)))))',
      }),
    );
    for (const sheet of sheets ?? []) {
      const rows = extraerFilasDeImportacion(sheet.data?.[0]?.rowData ?? []);
      if (rows.length) return rows;
    }
    throw new InvalidImportWorkbook('No contiene envíos con las cinco cabeceras HWB, Pcs, Customer, Instruction y Adress.');
  } finally {
    try {
      Drive.Files.remove(file.id);
    } catch (error) {
      console.warn('Drive no pudo eliminar un archivo temporal de BikeLogic. Revisa los archivos temporales de la cuenta.');
    }
  }
}

function normalizarCabeceraImportacion(value) {
  return String(value ?? '').trim().toLowerCase();
}

function extraerFilasDeImportacion(gridRows) {
  let columns;
  const rows = [];
  for (const row of gridRows) {
    const cells = row.values ?? [];
    const headers = cells.map(cell => normalizarCabeceraImportacion(cell.formattedValue));
    const found = IMPORT_EXCEL_HEADERS.map(names => headers.findIndex(header => names.includes(header)));
    if (found.every(index => index !== -1)) {
      columns = found;
      continue;
    }
    if (!columns) continue;
    const fields = columns.map(index => cells[index] ?? {});
    const values = fields.map(cell => String(cell.formattedValue ?? '').trim());
    if (!values[0] && !values[4]) continue;
    if (fields.some(cell => cell.effectiveValue?.errorValue)) {
      throw new InvalidImportWorkbook('Una de las cinco columnas contiene un error de Excel.');
    }
    const numericHwb = fields[0].effectiveValue?.numberValue;
    if (Number.isSafeInteger(numericHwb) && !/^\d+$/.test(values[0])) values[0] = String(numericHwb);
    values[1] = fields[1].effectiveValue?.numberValue ?? values[1];
    rows.push(values);
  }
  return rows;
}

function guardarImportacion(spreadsheetId, sheet, entry, rows, replacePrevious, status) {
  const { sheetId, gridProperties } = sheet;
  const data = replacePrevious
    ? []
    : Sheets.Spreadsheets.Values.get(spreadsheetId, `'${IMPORT_SHEET_NAME}'!A2:E`, { valueRenderOption: 'FORMULA' }).values ?? [];
  const startRowIndex = 1 + data.length;
  const requiredRows = startRowIndex + rows.length;
  const gridRows = Math.max(gridProperties.rowCount, requiredRows);
  const requests = [];
  if (gridRows > gridProperties.rowCount) {
    requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: gridRows - gridProperties.rowCount } });
  }
  if (replacePrevious) {
    requests.push({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: {
      metadataKey: IMPORT_METADATA_KEY,
      metadataLocation: { sheetId },
      locationMatchingStrategy: 'EXACT_LOCATION',
    } } } });
  }
  requests.push(
    { updateCells: {
      range: {
        sheetId, startRowIndex, endRowIndex: replacePrevious ? gridRows : requiredRows,
        startColumnIndex: 0, endColumnIndex: 5,
      },
      rows: rows.map(row => ({ values: row.map(value => ({
        userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value },
      })) })),
      fields: 'userEnteredValue',
    } },
    { createDeveloperMetadata: { developerMetadata: {
      metadataKey: IMPORT_METADATA_KEY, metadataValue: JSON.stringify(entry),
      location: { sheetId }, visibility: 'DOCUMENT',
    } } },
    ...status.setup,
    solicitudEstadoDeImportacion(status.sheetId, entry),
  );
  Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheetId);
  gridProperties.rowCount = gridRows;
  status.setup = [];
}
