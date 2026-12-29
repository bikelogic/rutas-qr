const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../docs/cloud/apps_script_cloud_routes.js'), 'utf8');
const { oauthScopes } = require('../docs/cloud/appsscript.json');
const defaultLine = [[41.48, 2.08], [41.49, 2.09]];
const testProfile = { name: 'Aquest dia', lines: { Indust: defaultLine, Centre: defaultLine, Mirasol: defaultLine } };
const testSelection = { Indust: testProfile.name, Centre: testProfile.name, Mirasol: testProfile.name };
const testSnapshot = {
    name: 'Indústria / Fàbriques: Aquest dia · Centre: Aquest dia · Mira-sol: Aquest dia',
    lines: testProfile.lines,
    selection: testSelection,
};

function fakeAppsScript(scenario = {}) {
    const calls = [];
    const alerts = [];
    const dialogs = [];
    const logs = [];
    let rows = [
        ['Perfil', 'Indústria', 'Centre', 'Mira-sol'],
        [testProfile.name, ...Object.values(testProfile.lines).map(line => JSON.stringify(line))],
    ];
    let snapshot = scenario.snapshot ? JSON.stringify(scenario.snapshot) : '';
    let identity = scenario.sheet ?? 'routes-sheet';
    let flushes = 0;
    const properties = {
        BIKELOGIC_CLOUD_JOB: 'projects/example/locations/europe-southwest1/jobs/bikelogic-rutas',
        BIKELOGIC_CLOUD_SPREADSHEET_ID: 'routes-sheet',
    };
    const profileSheet = {
        getLastRow: () => rows.length,
        setFrozenRows() {},
        getRange(row, column, height, width) {
            if (row === 'A1:D1') return { getValues: () => [rows[0]] };
            if (row === 'F2') return { getValue: () => snapshot, setValue: value => { snapshot = value; } };
            if (row === 'F1') return { setValue() {} };
            return {
                getValues: () => Array.from({ length: height }, (_, i) => rows[row - 1 + i] ?? Array(width).fill('')),
                setValues(values) { rows.splice(row - 1, height, ...values); },
                clearContent() { rows[row - 1].fill('', column - 1, column - 1 + width); },
            };
        },
    };
    const context = vm.createContext({
        console: { log: message => logs.push(message) },
        SpreadsheetApp: {
            getUi: () => ({ alert: message => alerts.push(message), showModalDialog: dialog => dialogs.push(dialog.file) }),
            getActiveSpreadsheet: () => ({
                getId: () => identity,
                getSheetByName: () => rows.length && profileSheet,
                insertSheet: () => profileSheet,
            }),
            flush() { flushes++; },
        },
        HtmlService: { createHtmlOutputFromFile: file => ({ file, setWidth() { return this; }, setHeight() { return this; } }) },
        PropertiesService: { getScriptProperties: () => ({
            getProperty: key => properties[key], setProperty: (key, value) => { properties[key] = value; },
        }) },
        LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
        Utilities: {
            formatDate: () => '20/12/2026 09:03',
            parseCsv: text => text.trim().split('\n').map(line => Array.from(
                line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g),
                ([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain,
            )),
        },
        ScriptApp: {
            AuthMode: { FULL: 'FULL' },
            getAuthorizationInfo(mode) {
                assert.equal(mode, 'FULL');
                return { getAuthorizedScopes: () => scenario.scopes === undefined ? oauthScopes : scenario.scopes };
            },
            getOAuthToken: () => 'token-de-prueba',
        },
        UrlFetchApp: { fetch(url, options) {
            assert.equal(options.headers.Authorization, 'Bearer token-de-prueba');
            calls.push(options.method);
            if (options.method === 'post') {
                assert.equal(options.payload, '{}');
                assert.match(url, /\/jobs\/bikelogic-rutas:run$/);
                assert.ok(snapshot);
                assert.ok(flushes);
            }
            const denied = scenario.code && options.method === (scenario.deniedMethod ?? 'get');
            return {
                getResponseCode: () => denied ? scenario.code : 200,
                getContentText: () => denied
                    ? scenario.body ?? JSON.stringify({ error: { details: [{ reason: scenario.reason }] } })
                    : JSON.stringify({ executions: scenario.found ?? [] }),
            };
        } },
    });
    vm.runInContext(script, context);
    return {
        context, alerts, calls, dialogs, logs,
        snapshot: () => JSON.parse(snapshot || 'null'),
        removeProfiles() { rows = []; },
        changeSheet(next) { identity = next; },
    };
}

const startProfile = context => context.iniciarCalculoConPerfilBikeLogic(testSelection, JSON.stringify(testProfile.lines));

for (const scenario of [
    { name: 'solicita un cálculo con la línea previsualizada', methods: ['get', 'post'], message: /Càlcul sol·licitat/, saved: true },
    { name: 'evita cambiar el perfil durante un cálculo', found: [{}], methods: ['get'], error: /càlcul en curs/ },
    { name: 'protege el destino de una copia', sheet: 'another-sheet', methods: [], error: /revisa/i },
    { name: 'identifica una autorización no válida', code: 401, methods: ['get'], error: /401.*consultar.*autorizar/ },
    { name: 'identifica la falta del ámbito de Cloud', code: 403, reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        methods: ['get'], error: /403.*consultar.*cloud-platform/ },
    { name: 'identifica la API deshabilitada', code: 403, reason: 'SERVICE_DISABLED',
        methods: ['get'], error: /403.*API de Cloud Run/ },
    { name: 'tolerar un rechazo sin JSON', code: 403, body: '<html>Error</html>',
        methods: ['get'], error: /403.*consultar.*run\.executions\.list/ },
    { name: 'distingue el rechazo al iniciar el cálculo', code: 403, deniedMethod: 'post',
        methods: ['get', 'post'], saved: true, error: /403.*iniciar.*run\.jobs\.run/ },
    { name: 'pide actualizar una vista con líneas antiguas', preview: '{}', methods: ['get'], error: /ha canviat/ },
]) {
    test(scenario.name, () => {
        const google = fakeAppsScript(scenario);
        const start = () => google.context.iniciarCalculoConPerfilBikeLogic(
            testSelection, scenario.preview ?? JSON.stringify(testProfile.lines),
        );
        if (scenario.error) assert.throws(start, scenario.error);
        else assert.match(start(), scenario.message);
        assert.deepEqual(google.calls, scenario.methods);
        assert.deepEqual(google.snapshot(), scenario.saved ? testSnapshot : null);
    });
}

test('el botón abre el mapa en la hoja configurada', () => {
    const google = fakeAppsScript();
    google.context.ejecutarRutasEnLaNube();
    google.changeSheet('another-sheet');
    google.context.ejecutarRutasEnLaNube();
    assert.deepEqual(google.dialogs, ['route_profiles']);
    assert.match(google.alerts.at(-1), /revisa/i);
    assert.equal(google.calls.length, 0);
});

for (const scenario of [
    { name: 'consulta Cloud Run con permisos completos' },
    { name: 'consulta Cloud Run aunque Google no enumere los permisos', scopes: null },
    { name: 'indica si falta cloud-platform y conserva el error de la consulta',
        scopes: oauthScopes.filter(scope => !scope.endsWith('/cloud-platform')),
        code: 403, reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' },
]) {
    test(`diagnóstico desde el editor — ${scenario.name}`, () => {
        const google = fakeAppsScript(scenario);
        const check = () => google.context.comprobarAccesoRutasBikeLogic();
        if (scenario.code) {
            assert.throws(check, /403.*cloud-platform/);
            assert.match(google.logs.join('\n'), /cloud-platform — no aparece/);
            assert.doesNotMatch(google.logs.join('\n'), /consulta de Cloud Run correcta/i);
        } else {
            check();
            assert.match(google.logs.at(-1), /consulta de Cloud Run correcta/i);
        }
        assert.doesNotMatch(google.logs.join('\n'), /token-de-prueba/);
        assert.deepEqual(google.dialogs, []);
        assert.deepEqual(google.alerts, []);
        assert.deepEqual(google.calls, ['get']);
        assert.equal(google.snapshot(), null);
    });
}

test('muestra el resultado publicado en Cloud Run', () => {
    const google = fakeAppsScript({ found: [{ completionTime: '2026-12-20T08:03:00Z',
        conditions: [{ type: 'Completed', state: 'CONDITION_SUCCEEDED' }] }] });
    google.context.consultarRutasEnLaNube();
    assert.deepEqual(google.calls, ['get']);
    assert.match(google.alerts.at(-1), /rutas se publicaron correctamente/);
});

test('crea el perfil Habitual con los mismos puntos y orden que los CSV actuales', () => {
    const google = fakeAppsScript();
    google.removeProfiles();
    const data = JSON.parse(JSON.stringify(google.context.cargarPerfilesBikeLogic()));
    assert.deepEqual(data.selected, { Indust: 'Habitual', Centre: 'Habitual', Mirasol: 'Habitual' });
    for (const [zone, file] of Object.entries({ Indust: 'Fabriques', Centre: 'Centre', Mirasol: 'Mirasol' })) {
        const csv = fs.readFileSync(path.join(__dirname, `../data/Poligons i Rutes- Linea ${file}.csv`), 'utf8');
        const points = Array.from(csv.matchAll(/POINT\s*\(\s*([-0-9.]+)\s+([-0-9.]+)\s*\)/g),
            ([, lng, lat]) => [Number(lat), Number(lng)]);
        assert.deepEqual(data.options[zone], [{ name: 'Habitual', points }]);
    }
});

const csvPoints = 'WKT,nombre\n"POINT (2.1 41.5)",A\n"POINT (2.2 41.6)",B';
const csvLine = 'WKT,nombre\n"LINESTRING (2.1 41.5, 2.2 41.6)",Ruta';

for (const scenario of [
    { name: 'importa puntos en una sola zona', csv: csvPoints },
    { name: 'importa una línea dibujada con WKT LINESTRING', csv: csvLine },
    { name: 'rechaza un CSV con un solo punto', csv: 'WKT\n"POINT (2.1 41.5)"', error: /dos punts/ },
    { name: 'rechaza un CSV con coordenadas fuera de rango', csv: 'WKT\n"POINT (2.1 91)"\n"POINT (2.2 41.6)"', error: /incorrectes/ },
]) {
    test(scenario.name, () => {
        const { context } = fakeAppsScript();
        const save = () => context.guardarLineasBikeLogic('Centre', [{ name: 'Ruta de tarda', text: scenario.csv }]);
        if (scenario.error) assert.throws(save, scenario.error);
        else {
            const { options } = JSON.parse(JSON.stringify(save()));
            assert.deepEqual(options.Centre[1], { name: 'Ruta de tarda', points: [[41.5, 2.1], [41.6, 2.2]] });
            assert.deepEqual(options.Indust, [{ name: testProfile.name, points: defaultLine }]);
            assert.deepEqual(options.Mirasol, [{ name: testProfile.name, points: defaultLine }]);
        }
    });
}

test('una segunda solicitud no modifica el perfil si Cloud Run todavía no lista la primera', () => {
    const google = fakeAppsScript();
    startProfile(google.context);
    assert.throws(() => startProfile(google.context), /càlcul en curs/);
    assert.deepEqual(google.calls, ['get', 'post', 'get']);
    assert.deepEqual(google.snapshot(), testSnapshot);
});

test('combina alternativas distintas y mantiene la selección por zona al volver a abrir', () => {
    const google = fakeAppsScript({ snapshot: testProfile });
    const { context } = google;
    const legacy = JSON.parse(JSON.stringify(context.cargarPerfilesBikeLogic()));
    assert.deepEqual(legacy.selected, testSelection);
    context.guardarLineasBikeLogic('Centre', [
        { name: 'Tarda', text: csvLine },
        { name: 'Matí', text: csvPoints },
    ]);
    context.guardarLineasBikeLogic('Mirasol', [{ name: 'Tarda', text: csvLine.replace('2.1 41.5', '2.3 41.7') }]);
    const selection = { Indust: testProfile.name, Centre: 'Matí', Mirasol: 'Tarda' };
    const lines = { Indust: defaultLine, Centre: [[41.5, 2.1], [41.6, 2.2]], Mirasol: [[41.7, 2.3], [41.6, 2.2]] };
    context.iniciarCalculoConPerfilBikeLogic(selection, JSON.stringify(lines));
    assert.deepEqual(google.snapshot().lines, lines);
    assert.deepEqual(google.snapshot().selection, selection);
    assert.deepEqual(JSON.parse(JSON.stringify(context.cargarPerfilesBikeLogic().selected)), selection);
});

test('un CSV inválido deja intacto el catálogo del lote que se estaba importando', () => {
    const { context } = fakeAppsScript();
    assert.throws(() => context.guardarLineasBikeLogic('Indust', [
        { name: 'Vàlid', text: csvPoints }, { name: 'Incorrecte', text: 'WKT\n"POINT (2.1 41.5)"' },
    ]), /dos punts/);
    assert.equal(context.cargarPerfilesBikeLogic().options.Indust.length, 1);
});

test('guarda una combinación predeterminada sin sobrescribir el último cálculo', () => {
    const google = fakeAppsScript();
    const { context } = google;
    context.guardarLineasBikeLogic('Centre', [{ name: 'Matí', text: csvPoints }]);
    const defaults = { ...testSelection, Centre: 'Matí' };

    context.guardarLineasPredeterminadasBikeLogic(defaults);
    assert.deepEqual(google.calls, []);
    assert.equal(google.snapshot(), null);
    assert.deepEqual(JSON.parse(JSON.stringify(context.cargarPerfilesBikeLogic().selected)), defaults);

    startProfile(context);
    assert.deepEqual(google.snapshot(), testSnapshot);
    assert.deepEqual(JSON.parse(JSON.stringify(context.cargarPerfilesBikeLogic().selected)), defaults);
    assert.throws(() => context.guardarLineasPredeterminadasBikeLogic({ ...defaults, Mirasol: 'Inexistent' }), /Mira-sol/);
    assert.deepEqual(JSON.parse(JSON.stringify(context.cargarPerfilesBikeLogic().selected)), defaults);
    assert.deepEqual(google.calls, ['get', 'post']);
});

test('elimina la línea de una zona compartida y conserva el cálculo ya enviado', () => {
    const google = fakeAppsScript({ snapshot: testSnapshot });
    const { context } = google;
    context.guardarLineasBikeLogic('Centre', [{ name: 'Alternativa', text: csvPoints }]);
    context.guardarLineasPredeterminadasBikeLogic(testSelection);

    const { options, selected } = JSON.parse(JSON.stringify(
        context.eliminarLineaBikeLogic('Centre', testProfile.name, JSON.stringify(defaultLine)),
    ));
    assert.deepEqual(options.Indust, [{ name: testProfile.name, points: defaultLine }]);
    assert.deepEqual(options.Mirasol, [{ name: testProfile.name, points: defaultLine }]);
    assert.deepEqual(options.Centre.map(line => line.name), ['Alternativa']);
    assert.deepEqual(selected, { ...testSelection, Centre: 'Alternativa' });
    assert.deepEqual(google.snapshot(), testSnapshot);
    assert.deepEqual(google.calls, []);
});

for (const scenario of [
    { name: 'bloquea la eliminación de la última línea de una zona', nameToDelete: testProfile.name, points: defaultLine, error: /com a mínim una línia/ },
    { name: 'bloquea una vista obsoleta al eliminar', nameToDelete: 'Alternativa', points: defaultLine, error: /ha canviat/ },
    { name: 'elimina una línea importada que ocupa su propia fila', nameToDelete: 'Alternativa', points: [[41.5, 2.1], [41.6, 2.2]] },
]) {
    test(scenario.name, () => {
        const { context } = fakeAppsScript();
        if (scenario.nameToDelete !== testProfile.name) {
            context.guardarLineasBikeLogic('Mirasol', [{ name: 'Alternativa', text: csvPoints }]);
        }
        const remove = () => context.eliminarLineaBikeLogic('Mirasol', scenario.nameToDelete, JSON.stringify(scenario.points));
        if (scenario.error) assert.throws(remove, scenario.error);
        else assert.deepEqual(Array.from(remove().options.Mirasol, line => line.name), [testProfile.name]);
        assert.deepEqual(Array.from(context.cargarPerfilesBikeLogic().options.Centre, line => line.name), [testProfile.name]);
    });
}
