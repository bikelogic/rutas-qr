const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const reorder = path.join(__dirname, '..', 'docs', 'reorder');
const server = fs.readFileSync(path.join(reorder, 'apps_script_reorder_addition.js'), 'utf8');
const editor = fs.readFileSync(path.join(reorder, 'app.js'), 'utf8');
const googleAuth = fs.readFileSync(path.join(reorder, '..', 'google-auth.js'), 'utf8');

function zones(address) {
    return {
        fabriques: [], centre: [], mirasol: [],
        altres: [{ addr: address, code: '0012345678' }],
    };
}

function runServer({ current, base, changes, action = 'saveReorder', email = 'editor@example.test',
                     allowed = 'editor@example.test', available = true, failedWrite = false, scannerRows }) {
    const calls = [];
    const writes = [];
    const context = vm.createContext({
        console: { error() {} },
        Session: { getActiveUser: () => ({ getEmail: () => email }) },
        LockService: {
            getScriptLock: () => ({
                tryLock() { calls.push('lock'); return available; },
                releaseLock() { calls.push('release'); },
            }),
        },
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: name => ({ REORDER_SPREADSHEET_ID: 'sheet-id', REORDER_ALLOWED_EMAILS: allowed })[name],
            }),
        },
        SpreadsheetApp: {
            openById: id => {
                assert.equal(id, 'sheet-id');
                calls.push('open');
                return {
                    getSheetByName: () => ({
                        getLastRow: () => scannerRows?.length ?? 2,
                        getMaxRows: () => 2,
                        getSheetId: () => 3,
                        getRange: (...range) => ({
                            getDisplayValues() {
                                calls.push('read');
                                if (action === 'loadScanner') {
                                    assert.deepEqual(range, [1, 1, scannerRows.length, 17]);
                                    return scannerRows;
                                }
                                return [Array(9).fill('').concat(current, '0012345678')];
                            },
                        }),
                    }),
                };
            },
        },
        Sheets: {
            Spreadsheets: {
                batchUpdate(payload) {
                    calls.push('write');
                    writes.push(payload);
                    if (failedWrite) throw new Error('Simulated Sheets error');
                },
            },
        },
        request: { action, base, zones: changes },
    });
    vm.runInContext(server, context);
    return { response: vm.runInContext('reorderRoutes(request)', context), calls, writes };
}

const serverCases = [
    { name: 'guarda sobre el orden leído', base: zones('A'), changes: zones('B'),
        ok: true, status: 'saved', calls: ['open', 'lock', 'read', 'write', 'release'] },
    { name: 'rechaza un orden obsoleto', base: zones('Anterior'), changes: zones('B'),
        ok: false, status: 'conflict', calls: ['open', 'lock', 'read', 'release'] },
    { name: 'confirma un reintento sin reescribir', base: zones('Anterior'), changes: zones('A'),
        ok: true, status: 'saved', calls: ['open', 'lock', 'read', 'release'] },
    { name: 'rechaza una zona ausente', base: zones('A'), changes: { fabriques: [] },
        ok: false, calls: ['open'] },
    { name: 'espera a que termine el otro guardado', base: zones('A'), changes: zones('B'),
        available: false, ok: false, calls: ['open', 'lock'] },
    { name: 'libera el bloqueo si falla Sheets', base: zones('A'), changes: zones('B'),
        failedWrite: true, ok: false, calls: ['open', 'lock', 'read', 'write', 'release'] },
    { name: 'rechaza la lectura de un usuario fuera de la lista', action: 'loadReorder',
        email: 'otro@example.test', ok: false, status: 'forbidden', calls: [] },
    { name: 'rechaza el guardado sin identidad', email: '', base: zones('A'), changes: zones('B'),
        ok: false, status: 'forbidden', calls: [] },
    { name: 'rechaza el acceso si la lista está vacía', allowed: '', action: 'loadReorder',
        ok: false, status: 'forbidden', calls: [] },
    { name: 'carga las rutas con un usuario autorizado', action: 'loadReorder',
        email: 'EDITOR@example.test', ok: true, calls: ['open', 'read'] },
    { name: 'rechaza escanear rutas con una cuenta no autorizada', action: 'loadScanner',
        email: 'otro@example.test', ok: false, status: 'forbidden', calls: [] },
    { name: 'lee las columnas del escáner conservando la posición y el formato de los códigos', action: 'loadScanner',
        ok: true, calls: ['open', 'read'], scannerRows: [
            ['HWB', 'PCS', 'CUSTOMER', 'Instruction', '', '', '', '', '', '', '', '', '', '', '', 'Altres', 'Codis'],
            ['0012345678', '2', 'Client', 'Detalle interno', '', '', '', '', '', '', '', '', '', '', '', 'Adreça, 4', '0012345678'],
        ], expectedRows: [
            ['HWB', 'PCS', 'CUSTOMER', '', '', '', '', '', '', '', '', '', '', '', '', 'Altres', 'Codis'],
            ['0012345678', '2', 'Client', '', '', '', '', '', '', '', '', '', '', '', '', 'Adreça, 4', '0012345678'],
        ] },
    { name: 'el escáner admite una hoja sin rutas', action: 'loadScanner',
        ok: true, calls: ['open'], scannerRows: [], expectedRows: [] },
];

for (const scenario of serverCases) {
    test('Apps Script ' + scenario.name, () => {
        const { response, calls, writes } = runServer({ current: 'A', ...scenario });
        assert.equal(response.ok, scenario.ok);
        assert.equal(response.status, scenario.status);
        assert.deepEqual(calls, scenario.calls);

        if (scenario.action === 'loadReorder' && scenario.ok) {
            assert.equal(response.zones.altres[0].code, '0012345678');
            assert.equal(response.zones.altres[0].origRow, 2);
        }
        if (scenario.expectedRows) assert.deepEqual(JSON.parse(JSON.stringify(response.rows)), scenario.expectedRows);
        if (scenario.ok && writes.length) {
            const requests = writes[0].requests;
            assert.deepEqual(Array.from(requests, entry => entry.updateCells.range.startColumnIndex), [6, 9, 12, 15]);
            assert.equal(requests[3].updateCells.range.endColumnIndex, 17); // Q queda dentro, R queda fuera.
            assert.equal(requests[3].updateCells.rows[0].values[1].userEnteredValue.stringValue, '0012345678');
        }
    });
}

function browser() {
    const elements = new Map();
    const context = vm.createContext({
        document: { getElementById(id) {
            if (!elements.has(id)) elements.set(id, { addEventListener() {} });
            return elements.get(id);
        } },
        window: { addEventListener() {}, BIKELOGIC_CONFIG: {
            REORDER_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
            REORDER_SCRIPT_DEPLOYMENT_ID: 'test-deployment',
        } },
        clearTimeout() {},
        setTimeout() {},
        original: zones('A'),
        edit: zones('B'),
    });
    vm.runInContext(googleAuth, context);
    vm.runInContext(editor, context);
    vm.runInContext(`
        syncStateFromDOM = () => {};
        baseZones = original;
        zoneItems = edit;
        dirty = true;
        googleToken = { value: 'test-token', expiresAt: Date.now() + 60000 };
    `, context);
    return { context, elements };
}

test('el reordenador permite reconectar al caducar y conserva el orden pendiente', () => {
    const { context, elements } = browser();
    vm.runInContext('googleToken.expiresAt = Date.now() - 1; updateControls();', context);
    assert.equal(elements.get('connectBtn').disabled, false);
    assert.equal(elements.get('retrySaveBtn').disabled, true);
    assert.equal(vm.runInContext('dirty', context), true);
    assert.equal(vm.runInContext('zoneItems.altres[0].addr', context), 'B');
});

const responseCases = [
    { name: 'confirma la escritura', body: { ok: true, status: 'saved' }, saved: true },
    { name: 'rechaza la versión original', body: { ok: false, status: 'conflict' }, conflict: true },
    { name: 'devuelve un error', body: { ok: false } },
    { name: 'devuelve una respuesta sin confirmación', body: { ok: true } },
    { name: 'falla la conexión', networkError: true, message: /contactar amb Apps Script/ },
    { name: 'rechaza una sesión caducada', httpStatus: 401, disconnected: true },
    { name: 'deniega el acceso', httpStatus: 403, message: /denegat l’accés/ },
    { name: 'limita las peticiones', httpStatus: 429, message: /limitat les peticions/ },
    { name: 'deniega el acceso al usuario', body: { ok: false, status: 'forbidden' }, disconnected: true },
];

for (const scenario of responseCases) {
    test('el editor conserva el estado cuando el servidor ' + scenario.name, async () => {
        const { context, elements } = browser();
        context.fetch = async (url, options) => {
            assert.equal(url, 'https://script.googleapis.com/v1/scripts/test-deployment:run');
            assert.equal(options.headers.Authorization, 'Bearer test-token');
            if (scenario.networkError) throw new Error('Red no disponible');
            if (scenario.httpStatus) return { ok: false, status: scenario.httpStatus };
            return { ok: true, json: async () => ({ done: true, response: { result: scenario.body } }) };
        };
        await vm.runInContext('saveToSheet()', context);
        assert.equal(elements.get('save-indicator').className, scenario.saved ? 'saved' : 'save-error');
        if (scenario.message) assert.match(elements.get('save-indicator').textContent, scenario.message);
        assert.equal(vm.runInContext('dirty', context), !scenario.saved);
        assert.equal(vm.runInContext('conflict', context), Boolean(scenario.conflict));
        assert.equal(vm.runInContext('zoneItems.altres[0].addr', context), 'B');
        assert.equal(vm.runInContext('baseZones.altres[0].addr', context), scenario.saved ? 'B' : 'A');
        assert.equal(vm.runInContext('googleToken === null', context), Boolean(scenario.disconnected));
    });
}

test('el segundo guardado espera la confirmación y usa el primer orden guardado', async () => {
    const { context, elements } = browser();
    const requests = [];
    let confirmSave;
    context.fetch = (_url, options) => {
        const request = JSON.parse(options.body);
        assert.equal(request.function, 'reorderRoutes');
        requests.push(request.parameters[0]);
        return new Promise(resolve => {
            confirmSave = () => resolve({
                ok: true,
                json: async () => ({ done: true, response: { result: { ok: true, status: 'saved' } } }),
            });
        });
    };
    const first = vm.runInContext('saveToSheet()', context);
    await vm.runInContext("zoneItems.altres[0].addr = 'C'; scheduleSave(); saveToSheet()", context);
    assert.equal(requests.length, 1);
    assert.equal(elements.get('save-indicator').className, 'saving');
    confirmSave();
    await first;
    const second = vm.runInContext('saveToSheet()', context);
    assert.equal(requests[1].base.altres[0].addr, 'B');
    assert.equal(requests[1].zones.altres[0].addr, 'C');
    confirmSave();
    await second;
});

for (const [name, token, calls] of [
    ['sin credenciales', null, 0],
    ['con credenciales caducadas', { value: 'old-token', expiresAt: 0 }, 0],
    ['con credenciales vigentes', { value: 'current-token', expiresAt: Date.now() + 60000 }, 1],
]) {
    test('lectura del Sheet ' + name, async () => {
        const { context } = browser();
        context.token = token;
        let sent = 0;
        context.fetch = async (_url, options) => {
            sent++;
            assert.equal(options.headers.Authorization, 'Bearer current-token');
            assert.deepEqual(JSON.parse(options.body).parameters, [{ action: 'loadReorder' }]);
            return { ok: true, json: async () => ({ done: true, response: { result: { ok: true, zones: zones('A') } } }) };
        };
        vm.runInContext('googleToken = token;', context);
        const request = vm.runInContext("runReorder({ action: 'loadReorder' })", context);
        if (calls) assert.equal((await request).zones.altres[0].addr, 'A');
        else await assert.rejects(request, /Torna a connectar/);
        assert.equal(sent, calls);
    });
}
