
const REORDER_START_ROW = 2;
const REORDER_SHEET_NAME = 'Hoja 1';
const REORDER_ZONE_COLS = {
  fabriques: 7,
  centre: 10,
  mirasol: 13,
  altres: 16,
};
const REORDER_ZONE_IDS = Object.keys(REORDER_ZONE_COLS);

function doGet() {
  return reorderJson_({ ok: true, service: 'routes' });
}

function doPost(event) {
  let data;
  try {
    data = JSON.parse(event.postData.contents);
  } catch {
    return reorderJson_({ ok: false, message: 'El cos de la petició ha de ser JSON.' });
  }
  if (!['loadReorder', 'loadScanner', 'saveReorder'].includes(data?.action)) {
    return reorderJson_({ ok: false, message: 'L’acció de rutes no és vàlida.' });
  }
  return reorderJson_(applyRouteRequest_(data, PropertiesService.getScriptProperties()));
}

function reorderJson_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function reorderRoutes(data) {
  const properties = PropertiesService.getScriptProperties();
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  const allowed = (properties.getProperty('REORDER_ALLOWED_EMAILS') || '')
    .split(/[\s,]+/).map(entry => entry.toLowerCase());
  if (!email || !allowed.includes(email)) {
    return { ok: false, status: 'forbidden', message: 'Aquest compte no té accés al reordenador.' };
  }
  return applyRouteRequest_(data, properties);
}

function applyRouteRequest_(data, properties) {
  const spreadsheetId = properties.getProperty('REORDER_SPREADSHEET_ID')?.trim();
  if (!spreadsheetId) {
    return { ok: false, message: 'Falta REORDER_SPREADSHEET_ID a les propietats de l’script.' };
  }

  try {
    const sheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName(REORDER_SHEET_NAME);
    if (!sheet) return { ok: false, message: 'No s’ha trobat la pestanya Hoja 1.' };
    if (data?.action === 'loadReorder') return { ok: true, zones: readReorderZones_(sheet).zones };
    if (data?.action === 'loadScanner') {
      const lastRow = sheet.getLastRow();
      if (!lastRow) return { ok: true, rows: [] };
      const routeColumns = REORDER_ZONE_IDS.flatMap(zone => [REORDER_ZONE_COLS[zone] - 1, REORDER_ZONE_COLS[zone]]);
      const scannerColumns = new Set([0, 1, 2, ...routeColumns]);
      const rows = sheet.getRange(1, 1, lastRow, REORDER_ZONE_COLS.altres + 1).getDisplayValues()
        .map(row => row.map((value, index) => scannerColumns.has(index) ? value : ''));
      return { ok: true, rows };
    }

    const base = normalizeReorderZones_(data?.base);
    const changes = normalizeReorderZones_(data?.zones);
    if (data?.action !== 'saveReorder' || !base || !changes) {
      return { ok: false, message: 'Cal enviar les quatre zones i el seu ordre original.' };
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      return { ok: false, message: 'Hi ha un altre desament en curs. Torna-ho a provar.' };
    }
    try {
      return saveReorder_(spreadsheetId, sheet, base, changes);
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Error en accedir a les rutes:', error.name);
    return {
      ok: false,
      message: 'No s’ha pogut completar l’operació. Revisa els permisos del full i la configuració.',
    };
  }

  function normalizeReorderZones_(zones) {
    if (!zones || Object.keys(zones).length !== REORDER_ZONE_IDS.length) return null;
    const normalized = {};
    for (const zone of REORDER_ZONE_IDS) {
      if (!Array.isArray(zones[zone])) return null;
      normalized[zone] = [];
      for (const item of zones[zone]) {
        if (typeof item?.addr !== 'string' || typeof item?.code !== 'string') return null;
        const addr = item.addr.trim();
        const code = item.code.trim();
        if (!addr && !code) return null;
        normalized[zone].push({ addr, code });
      }
    }
    return normalized;
  }

  function readReorderZones_(sheet) {
    const firstColumn = REORDER_ZONE_COLS.fabriques;
    const width = REORDER_ZONE_COLS.altres + 2 - firstColumn;
    const existingRows = Math.max(0, sheet.getLastRow() - REORDER_START_ROW + 1);
    const rows = existingRows ? sheet.getRange(REORDER_START_ROW, firstColumn, existingRows, width).getDisplayValues() : [];
    const zones = Object.fromEntries(REORDER_ZONE_IDS.map(zone => {
      const column = REORDER_ZONE_COLS[zone] - firstColumn;
      const items = rows.map((row, index) => ({
        addr: row[column].trim(),
        code: row[column + 1].trim(),
        origRow: REORDER_START_ROW + index,
      }))
        .filter(item => item.addr || item.code);
      return [zone, items];
    }));
    return { zones, existingRows };
  }

  function saveReorder_(spreadsheetId, sheet, base, changes) {
    const { zones, existingRows } = readReorderZones_(sheet);
    const currentJson = JSON.stringify(normalizeReorderZones_(zones));
    // El navegador pot repetir un desament si es perd la resposta.
    if (currentJson === JSON.stringify(changes)) return { ok: true, status: 'saved' };
    if (currentJson !== JSON.stringify(base)) {
      return {
        ok: false,
        status: 'conflict',
        message: 'El full ha canviat. Copia el teu ordre abans de recarregar.',
      };
    }

    const sheetId = sheet.getSheetId();
    const endRow = REORDER_START_ROW - 1 + Math.max(existingRows, ...REORDER_ZONE_IDS.map(zone => changes[zone].length));
    const missingRows = endRow - sheet.getMaxRows();
    const requests = [];
    if (missingRows > 0) {
      requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: missingRows } });
    }
    REORDER_ZONE_IDS.forEach(zone => {
      const column = REORDER_ZONE_COLS[zone] - 1;
      requests.push({
        updateCells: {
          range: {
            sheetId,
            startRowIndex: REORDER_START_ROW - 1,
            endRowIndex: endRow,
            startColumnIndex: column,
            endColumnIndex: column + 2,
          },
          rows: changes[zone].map(({ addr, code }) => ({
            values: [addr, code].map(value => value ? { userEnteredValue: { stringValue: value } } : {}),
          })),
          fields: 'userEnteredValue',
        },
      });
    });
    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheetId);
    return { ok: true, status: 'saved' };
  }
}
