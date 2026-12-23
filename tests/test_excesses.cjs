const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const scanner = path.join(__dirname, '..', 'docs', 'scanner');
const server = fs.readFileSync(path.join(scanner, 'apps_script_excesses.js'), 'utf8');
const client = fs.readFileSync(path.join(scanner, 'google-client.js'), 'utf8');
const googleAuth = fs.readFileSync(path.join(scanner, '..', 'google-auth.js'), 'utf8');
const scannerApp = fs.readFileSync(path.join(scanner, 'app.js'), 'utf8');
const barcode = '0012345678';
const add = {
    action: 'addExceso', barcode, pcs: '2', customer: '=Exemple',
    tipo: 'DELIVERY', peso: '12.5', largo: '40', ancho: '30', alto: '20',
};
const remove = { action: 'deleteExceso', barcode };
const headers = [
    'DATA', 'CODI BARRES', 'PCS', 'CUSTOMER', 'TIPUS', 'PES (kg)', 'LLARG (cm)',
    'AMPLE (cm)', 'ALT (cm)', 'VOLUM (cm³)', 'PES VOL', 'EXCÉS', 'IMPORT',
];
const current = { name: 'Desembre 2026', id: 99, codes: ['9999999999'] };
const older = { name: 'Novembre 2026', id: 98, codes: ['9999999999', barcode] };
const other = { name: 'Notes', id: 1, codes: [barcode], headers: ['Notes'] };
const record = [46375, 12345678, 2, '=Exemple', 'DELIVERY', 12.5, 40, 30, 20];

const serverCases = [
    { name: 'rechaza a otro usuario al añadir', email: 'otro@example.test', request: add,
        ok: false, status: 'forbidden', opens: 0 },
    { name: 'rechaza a otro usuario al borrar', email: 'otro@example.test', request: remove,
        ok: false, status: 'forbidden', opens: 0 },
    { name: 'rechaza una sesión sin correo', email: '', request: remove,
        ok: false, status: 'forbidden', opens: 0 },
    { name: 'requiere una cuenta configurada', allowed: '', request: add,
        ok: false, status: 'forbidden', opens: 0 },
    { name: 'rechaza un código inválido', request: { ...remove, barcode: '123' }, ok: false, opens: 0 },
    { name: 'rechaza medidas inválidas', request: { ...add, peso: '-1' }, ok: false, opens: 0 },
    { name: 'falla si el mes actual tiene otras cabeceras', request: add, ok: false,
        sheets: [{ ...current, headers: ['Otra pestaña'] }] },
    { name: 'crea el mes en catalán con la cabecera y el primer exceso', request: add, ok: true,
        sheets: [other, older], row: 2, sheet: current.name, id: 2, writes: ['addSheet', 'updateCells', 'updateCells'] },
    { name: 'añade el primer exceso cuando el mes solo tiene cabecera', request: add, ok: true,
        sheets: [{ ...current, codes: [] }], row: 2, sheet: current.name, id: current.id,
        writes: ['appendCells', 'updateCells'] },
    { name: 'añade al mes actual y copia las fórmulas J:M de la fila anterior', request: add, ok: true,
        sheets: [current, older], row: 3, sheet: current.name, id: current.id,
        writes: ['appendCells', 'updateCells', 'copyPaste'] },
    { name: 'actualiza el código numérico antiguo en su fila y conserva J:M', request: add, ok: true,
        sheets: [{ ...current, codes: [12345678] }], row: 2, sheet: current.name, id: current.id,
        writes: ['updateCells', 'updateCells'] },
    { name: 'corrige el formato al volver a guardar un código que estaba como texto', request: add, ok: true,
        sheets: [{ ...current, codes: [barcode] }], row: 2, sheet: current.name, id: current.id,
        writes: ['updateCells', 'updateCells'] },
    { name: 'prioriza el mes actual al borrar la fila', request: remove, ok: true,
        sheets: [older, { ...current, codes: [barcode] }], row: 2, sheet: current.name, id: current.id,
        writes: ['deleteDimension'] },
    { name: 'borra un código numérico con ceros iniciales en pantalla', request: remove, ok: true,
        sheets: [{ ...current, codes: [12345678] }], row: 2, sheet: current.name, id: current.id,
        writes: ['deleteDimension'] },
    { name: 'busca en meses anteriores y omite pestañas de otro formato', request: remove, ok: true,
        sheets: [other, current, older], row: 3, sheet: older.name, id: older.id, writes: ['deleteDimension'] },
    { name: 'avisa si no encuentra el código en las hojas de excesos', request: remove, ok: false,
        sheets: [current, other] },
    { name: 'protege un mes con varias filas para el mismo código', request: remove, ok: false,
        sheets: [{ ...current, codes: [barcode, 12345678] }] },
];

for (const scenario of serverCases) {
    test('Apps Script ' + scenario.name, () => {
        const account = 'editor@example.test';
        const opened = [];
        const batches = [];
        let releases = 0;
        const sheets = (scenario.sheets || []).map(data => ({
            getName: () => data.name,
            getSheetId: () => data.id,
            getLastRow: () => data.codes.length + 1,
            getRange(row, column, rowCount, width) {
                if (row === 1 && column === 1 && rowCount === 1 && width === 13) {
                    return { getDisplayValues: () => [headers.map((header, index) =>
                        data.headers ? data.headers[index] || '' : header)] };
                }
                assert.deepEqual([row, column, rowCount, width], [2, 2, data.codes.length, 1]);
                return { getValues: () => data.codes.map(code => [code]) };
            },
        }));
        const context = vm.createContext({
            request: scenario.request,
            console,
            Session: { getActiveUser: () => ({ getEmail: () => scenario.email ?? account }) },
            PropertiesService: { getScriptProperties: () => ({
                getProperty: key => ({ EXCESOS_ALLOWED_EMAIL: scenario.allowed ?? account,
                    EXCESOS_SPREADSHEET_ID: 'copy-id' })[key],
            }) },
            Utilities: { formatDate(_date, zone, format) {
                assert.equal(zone, 'Europe/Madrid');
                assert.equal(format, 'dd.MM.yyyy');
                return '19.12.2026';
            } },
            LockService: { getScriptLock: () => ({
                tryLock: () => true,
                releaseLock() { releases++; },
            }) },
            SpreadsheetApp: { openById(id) {
                opened.push(id);
                return { getSheetByName: name => sheets.find(sheet => sheet.getName() === name), getSheets: () => sheets };
            } },
            Sheets: { Spreadsheets: {
                batchUpdate(payload, id) { batches.push({ id, requests: JSON.parse(JSON.stringify(payload.requests)) }); },
            } },
        });
        vm.runInContext(server, context);
        const result = vm.runInContext('manageExcess(request)', context);
        assert.equal(result.ok, scenario.ok);
        assert.equal(result.status, scenario.status);
        assert.equal(result.sheet, scenario.sheet);
        assert.equal(result.row, scenario.row);
        assert.deepEqual(opened, scenario.opens === 0 ? [] : ['copy-id']);
        assert.equal(releases, opened.length);
        assert.equal(batches.length, scenario.writes ? 1 : 0);
        if (!scenario.writes) return;

        const [{ id, requests }] = batches;
        assert.equal(id, 'copy-id');
        assert.deepEqual(requests.map(request => Object.keys(request)[0]), scenario.writes);
        const format = requests.find(request => request.updateCells?.fields.startsWith('userEnteredFormat.'));
        if (scenario.request.action === 'addExceso') {
            assert.deepEqual(format?.updateCells, {
                start: { sheetId: scenario.id, rowIndex: scenario.row - 1, columnIndex: 0 },
                rows: [{ values: [
                    { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd.MM.yy' }, horizontalAlignment: 'RIGHT' } },
                    { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '0000000000' }, horizontalAlignment: 'RIGHT' } },
                ] }],
                fields: 'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment',
            });
        }
        const write = Object.assign({}, ...requests.filter(request => request !== format));
        const rowData = values => values.map(cell => cell.userEnteredValue.numberValue ?? cell.userEnteredValue.stringValue);
        if (write.addSheet) {
            assert.deepEqual(write.addSheet.properties, {
                sheetId: scenario.id, title: current.name, gridProperties: { frozenRowCount: 1 },
            });
            assert.deepEqual(rowData(write.updateCells.rows[0].values), headers);
            assert.deepEqual(rowData(write.updateCells.rows[1].values), record);
        } else if (write.updateCells) {
            assert.deepEqual(write.updateCells.start, { sheetId: scenario.id, rowIndex: scenario.row - 1, columnIndex: 0 });
            assert.deepEqual(rowData(write.updateCells.rows[0].values), record);
        }
        if (write.appendCells) {
            assert.equal(write.appendCells.sheetId, scenario.id);
            assert.deepEqual(rowData(write.appendCells.rows[0].values), record);
        }
        if (write.copyPaste) {
            const columns = { sheetId: scenario.id, startColumnIndex: 9, endColumnIndex: 13 };
            assert.deepEqual(write.copyPaste.source, { ...columns, startRowIndex: scenario.row - 2, endRowIndex: scenario.row - 1 });
            assert.deepEqual(write.copyPaste.destination, { ...columns, startRowIndex: scenario.row - 1, endRowIndex: scenario.row });
            assert.equal(write.copyPaste.pasteType, 'PASTE_FORMULA');
        }
        if (write.deleteDimension) {
            assert.deepEqual(write.deleteDimension.range, {
                sheetId: scenario.id, dimension: 'ROWS', startIndex: scenario.row - 1, endIndex: scenario.row,
            });
        }
    });
}

const browserActions = [
    { action: add, call: 'scannerGoogle.updateExcess(action)', functionName: 'manageExcess', deployment: 'excess-deployment' },
    { action: remove, call: 'scannerGoogle.updateExcess(action)', functionName: 'manageExcess', deployment: 'excess-deployment' },
    { action: { action: 'loadScanner' }, call: 'scannerGoogle.loadRoutes()', functionName: 'reorderRoutes', deployment: 'route-deployment' },
];

const browserCases = browserActions.flatMap(operation => [
    { ...operation, granted: true },
    { ...operation, granted: false, error: /Connexió amb Google incompleta/ },
]);
browserCases.push(
    { ...browserActions[2], granted: true, failure: { status: 'forbidden', message: 'Compte denegat' },
        error: /Compte denegat/ },
    { ...browserActions[2], granted: true, failure: { message: 'Cal enviar les quatre zones i el seu ordre original.' },
        error: /…ployment.*loadScanner/ },
    { ...browserActions[2], granted: false, popupError: 'popup_closed', error: /finestra de Google s’ha tancat/ },
    { ...browserActions[2], granted: false, popupError: 'popup_failed_to_open', error: /Permet les finestres emergents/ },
    { ...browserActions[2], granted: true, networkError: true, error: /contactar amb Apps Script/ },
    { ...browserActions[2], granted: true, http: 429, error: /limitat les peticions/ },
);

for (const scenario of browserCases) {
    const { action, call, functionName, deployment, granted } = scenario;
    const outcome = scenario.error ? scenario.error.source : 'permisos concedidos';
    test(`el escáner valida el acceso a ${action.action} (${outcome})`, async () => {
        const requests = [];
        let prompts = 0;
        const context = vm.createContext({
            action,
            window: {
                BIKELOGIC_CONFIG: {
                    EXCESOS_GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
                    EXCESOS_SCRIPT_DEPLOYMENT_ID: 'excess-deployment',
                    REORDER_GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
                    REORDER_SCRIPT_DEPLOYMENT_ID: 'route-deployment',
                },
                google: { accounts: { oauth2: {
                    initTokenClient: options => ({
                        requestAccessToken() {
                            prompts++;
                            if (scenario.popupError) options.error_callback({ type: scenario.popupError });
                            else options.callback({ access_token: 'test-token', expires_in: 3600 });
                        },
                    }),
                    hasGrantedAllScopes: () => granted,
                } } },
            },
            fetch: async (url, options) => {
                assert.equal(options.headers.Authorization, 'Bearer test-token');
                requests.push({ url, body: JSON.parse(options.body) });
                if (scenario.networkError) throw new Error('simulated network error');
                if (scenario.http) return { ok: false, status: scenario.http };
                const result = scenario.failure
                    ? { ok: false, ...scenario.failure }
                    : { ok: true, rows: [[barcode]] };
                return { ok: true, json: async () => ({ done: true, response: { result } }) };
            },
        });
        vm.runInContext(googleAuth, context);
        vm.runInContext(client, context);
        const response = vm.runInContext(call, context);
        if (scenario.error) await assert.rejects(response, scenario.error);
        else if (functionName === 'reorderRoutes') assert.deepEqual(await response, [[barcode]]);
        else assert.equal((await response).ok, true);
        assert.deepEqual(requests, granted ? [{
            url: `https://script.googleapis.com/v1/scripts/${deployment}:run`,
            body: { function: functionName, parameters: [action] },
        }] : []);
        if (functionName === 'reorderRoutes' && !scenario.error) {
            await vm.runInContext("scannerGoogle.updateExcess({ action: 'deleteExceso' })", context);
            assert.equal(requests[1].body.function, 'manageExcess');
            assert.equal(prompts, 1);
        }
    });
}

test('el escáner recuerda la conexión al reabrir y al caducar sin persistir el token', async () => {
    const stored = new Map();
    const prompts = [];
    let responseStatus = 200;
    function openPage() {
        const context = vm.createContext({
            window: {
                BIKELOGIC_CONFIG: {
                    REORDER_GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
                    REORDER_SCRIPT_DEPLOYMENT_ID: 'route-deployment',
                },
                localStorage: {
                    getItem: key => stored.get(key),
                    setItem: (key, value) => stored.set(key, value),
                    removeItem: key => stored.delete(key),
                },
                google: { accounts: { oauth2: {
                    initTokenClient: options => ({
                        requestAccessToken({ prompt }) {
                            prompts.push(prompt);
                            options.callback({ access_token: 'test-token', expires_in: 3600 });
                        },
                    }),
                    hasGrantedAllScopes: () => true,
                } } },
            },
            fetch: async () => ({
                ok: responseStatus === 200,
                status: responseStatus,
                json: async () => ({ done: true, response: { result: { ok: true, rows: [] } } }),
            }),
        });
        vm.runInContext(googleAuth, context);
        vm.runInContext(client, context);
        return () => vm.runInContext('scannerGoogle.loadRoutes()', context);
    }

    await openPage()();
    assert.deepEqual([...stored.values()], ['1']);
    const loadAgain = openPage();
    await loadAgain();
    responseStatus = 401;
    await assert.rejects(loadAgain(), /sessió de Google ja no és vàlida/);
    responseStatus = 200;
    await loadAgain();
    assert.deepEqual(prompts, ['select_account', '', '']);

    responseStatus = 403;
    await assert.rejects(loadAgain(), /denegat l’accés/);
    responseStatus = 200;
    await loadAgain();
    assert.equal(prompts.at(-1), 'select_account');
});

for (const allowed of [true, false]) {
    test(`el escáner habilita la búsqueda privada solo si se cargan las rutas (${allowed})`, async () => {
        const listeners = new Map();
        const elements = new Map();
        const route = [barcode, '2', 'Client'];
        let loads = 0;
        const context = vm.createContext({
            window: { addEventListener() {} },
            document: {
                addEventListener(name, callback) { listeners.set(name, callback); },
                getElementById(id) {
                    if (!elements.has(id)) {
                        const label = {};
                        elements.set(id, {
                            style: {},
                            addEventListener(name, callback) { listeners.set(`${id}-${name}`, callback); },
                            querySelector: () => label,
                            replaceChildren() {},
                        });
                    }
                    return elements.get(id);
                },
            },
            scannerGoogle: { async loadRoutes() {
                loads++;
                if (!allowed) throw new Error('Compte denegat');
                return [['HWB', 'PCS', 'CUSTOMER'], route];
            } },
        });
        vm.runInContext(scannerApp, context);
        listeners.get('DOMContentLoaded')();
        assert.equal(loads, 0);
        await listeners.get('refreshBtn-click')();
        assert.equal(loads, 1);
        assert.equal(elements.get('startBtn').disabled, !allowed);
        assert.equal(elements.get('manualBtn').disabled, !allowed);
        assert.equal(vm.runInContext(`searchBarcodeInLocalData('${barcode}').found`, context), allowed);
        assert.equal(elements.get('status').className, allowed ? 'status success' : 'status error');
    });
}
