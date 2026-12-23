const MESES_CATALAN = [
  'Gener', 'Febrer', 'Març', 'Abril', 'Maig', 'Juny',
  'Juliol', 'Agost', 'Setembre', 'Octubre', 'Novembre', 'Desembre',
];
const EXCESS_HEADERS = [
  'DATA', 'CODI BARRES', 'PCS', 'CUSTOMER', 'TIPUS',
  'PES (kg)', 'LLARG (cm)', 'AMPLE (cm)', 'ALT (cm)',
  'VOLUM (cm³)', 'PES VOL', 'EXCÉS', 'IMPORT',
];

function doGet() {
  return excessJson_({ ok: true, service: 'excesses' });
}

function doPost(event) {
  let data;
  try {
    data = JSON.parse(event.postData.contents);
  } catch {
    return excessJson_({ ok: false, message: 'El cos de la petició ha de ser JSON.' });
  }
  return excessJson_(applyExcessRequest_(data, PropertiesService.getScriptProperties()));
}

function excessJson_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function manageExcess(request) {
  const properties = PropertiesService.getScriptProperties();
  const allowed = (properties.getProperty('EXCESOS_ALLOWED_EMAIL') || '').trim().toLowerCase();
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  if (!allowed || email !== allowed) {
    return { ok: false, status: 'forbidden', message: 'Aquest compte no té permís per modificar excessos.' };
  }
  return applyExcessRequest_(request, properties);
}

function applyExcessRequest_(request, properties) {
  const action = request?.action;
  const barcode = typeof request?.barcode === 'string' ? request.barcode.trim() : '';
  if (!/^\d{10}$/.test(barcode) || !['addExceso', 'deleteExceso'].includes(action)) {
    return { ok: false, message: 'L’acció o el codi de barres no és vàlid.' };
  }

  const spreadsheetId = properties.getProperty('EXCESOS_SPREADSHEET_ID')?.trim();
  if (!spreadsheetId) return { ok: false, message: 'Falta EXCESOS_SPREADSHEET_ID a les propietats de l’script.' };

  const [day, month, year] = Utilities.formatDate(new Date(), 'Europe/Madrid', 'dd.MM.yyyy').split('.').map(Number);
  const sheetName = `${MESES_CATALAN[month - 1]} ${year}`;
  const record = action === 'addExceso' ? readRecord() : null;
  if (action === 'addExceso' && !record) {
    return { ok: false, message: 'Revisa el tipus, el pes i les mides.' };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, message: 'Hi ha una altra operació en curs. Torna-ho a provar.' };
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const currentSheet = spreadsheet.getSheetByName(sheetName);
    if (currentSheet && !hasExcessHeaders(currentSheet)) {
      return { ok: false, message: `Revisa les capçaleres A1:M1 de «${sheetName}».` };
    }
    return action === 'addExceso' ? addExcess(spreadsheet, currentSheet) : deleteExcess(spreadsheet, currentSheet);
  } catch (error) {
    console.error('Error en actualitzar un excés:', error.name);
    return { ok: false, message: 'No s’ha pogut confirmar l’operació. Revisa els permisos i el full configurat.' };
  } finally {
    lock.releaseLock();
  }

  function readRecord() {
    const { tipo } = request;
    const pcs = String(request.pcs ?? '').trim();
    const customer = typeof request.customer === 'string' ? request.customer.trim() : '';
    const measures = [request.peso, request.largo, request.ancho, request.alto];
    const decimal = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
    if (!['DELIVERY', 'BOOKING'].includes(tipo) ||
        !measures.every(value => decimal.test(String(value)) && Number.isFinite(Number(value)))) {
      return null;
    }
    const pcsValue = /^\d+$/.test(pcs) && Number.isSafeInteger(Number(pcs)) ? Number(pcs) : pcs;
    // Sheets compta els dies des del 30 de desembre de 1899.
    const date = (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / (24 * 60 * 60 * 1000);
    return [date, Number(barcode), pcsValue, customer, tipo, ...measures.map(Number)];
  }

  function hasExcessHeaders(sheet) {
    return sheet.getRange(1, 1, 1, EXCESS_HEADERS.length).getDisplayValues()[0]
      .every((label, index) => label.trim().toUpperCase() === EXCESS_HEADERS[index].toUpperCase());
  }

  function matchingRows(sheet, lastRow) {
    if (lastRow < 2) return [];
    const matches = [];
    const codes = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
    codes.forEach(([code], index) => {
      // El format mostra 10 dígits, però getValues retorna el número sense els zeros inicials.
      const saved = typeof code === 'number' ? String(code).padStart(10, '0') : String(code).trim();
      if (saved === barcode) matches.push(index + 2);
    });
    return matches;
  }

  function addExcess(spreadsheet, sheet) {
    const values = record.map(value => ({
      userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value },
    }));
    const result = { ok: true, sheet: sheetName };
    if (!sheet) {
      const ids = new Set(spreadsheet.getSheets().map(existing => existing.getSheetId()));
      let sheetId = 1;
      while (ids.has(sheetId)) sheetId++;
      const header = EXCESS_HEADERS.map(label => ({
        userEnteredValue: { stringValue: label },
        userEnteredFormat: { textFormat: { bold: true } },
      }));
      write([
        { addSheet: { properties: { sheetId, title: sheetName, gridProperties: { frozenRowCount: 1 } } } },
        { updateCells: {
          start: { sheetId, rowIndex: 0, columnIndex: 0 },
          rows: [{ values: header }, { values }],
          fields: 'userEnteredValue,userEnteredFormat.textFormat.bold',
        } },
        formatDateAndBarcode(sheetId, 2),
      ]);
      return { ...result, row: 2, message: `Excés afegit a «${sheetName}».` };
    }

    const sheetId = sheet.getSheetId();
    const lastRow = sheet.getLastRow();
    const matches = matchingRows(sheet, lastRow);
    if (matches.length > 1) return multipleMatches(sheetName);
    if (matches.length === 1) {
      const row = matches[0];
      write([
        { updateCells: {
          start: { sheetId, rowIndex: row - 1, columnIndex: 0 }, rows: [{ values }], fields: 'userEnteredValue',
        } },
        formatDateAndBarcode(sheetId, row),
      ]);
      return { ...result, row, message: `Excés actualitzat a «${sheetName}».` };
    }

    const row = lastRow + 1;
    const requests = [
      { appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue' } },
      formatDateAndBarcode(sheetId, row),
    ];
    if (lastRow >= 2) {
      requests.push({ copyPaste: {
        source: { sheetId, startRowIndex: lastRow - 1, endRowIndex: lastRow, startColumnIndex: 9, endColumnIndex: 13 },
        destination: { sheetId, startRowIndex: lastRow, endRowIndex: lastRow + 1, startColumnIndex: 9, endColumnIndex: 13 },
        pasteType: 'PASTE_FORMULA',
        pasteOrientation: 'NORMAL',
      } });
    }
    write(requests);
    return { ...result, row, message: `Excés afegit a «${sheetName}».` };
  }

  function formatDateAndBarcode(sheetId, row) {
    return { updateCells: {
      start: { sheetId, rowIndex: row - 1, columnIndex: 0 },
      rows: [{ values: [
        { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd.MM.yy' }, horizontalAlignment: 'RIGHT' } },
        { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '0000000000' }, horizontalAlignment: 'RIGHT' } },
      ] }],
      fields: 'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment',
    } };
  }

  function deleteExcess(spreadsheet, currentSheet) {
    const otherSheets = spreadsheet.getSheets().filter(sheet => sheet.getName() !== sheetName);
    const sheets = currentSheet ? [currentSheet, ...otherSheets] : otherSheets;
    for (const sheet of sheets) {
      const name = sheet.getName();
      if (name !== sheetName && !hasExcessHeaders(sheet)) continue;
      const matches = matchingRows(sheet, sheet.getLastRow());
      if (matches.length > 1) return multipleMatches(name);
      if (matches.length === 0) continue;

      const row = matches[0];
      write([{ deleteDimension: {
        range: { sheetId: sheet.getSheetId(), dimension: 'ROWS', startIndex: row - 1, endIndex: row },
      } }]);
      return { ok: true, row, sheet: name, message: `Excés esborrat de «${name}».` };
    }
    return { ok: false, message: `No s’ha trobat cap excés amb el codi ${barcode}.` };
  }

  function write(requests) {
    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheetId);
  }

  function multipleMatches(name) {
    return { ok: false, message: `Hi ha diversos excessos amb aquest codi a «${name}». Revisa les files del full.` };
  }
}
