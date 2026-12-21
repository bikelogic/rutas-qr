const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../docs/cloud/apps_script_cloud_routes.js'), 'utf8');

for (const scenario of [
    { name: 'lanza un cálculo nuevo', found: [], methods: ['get', 'post'], message: /Solicitud enviada/ },
    { name: 'evita lanzar mientras hay una ejecución', found: [{}], methods: ['get'], message: /Ya hay un cálculo/ },
    { name: 'protege el destino de una copia', sheet: 'another-sheet', methods: [], message: /revisa/i },
    { name: 'informa de una falta de permisos', code: 403, methods: ['get'], message: /permisos/ },
    {
        name: 'muestra el resultado publicado', action: 'consultarRutasEnLaNube', methods: ['get'],
        found: [{ completionTime: '2026-12-20T08:03:00Z', conditions: [{ type: 'Completed', state: 'CONDITION_SUCCEEDED' }] }],
        message: /rutas se publicaron correctamente/,
    },
]) {
    test(scenario.name, () => {
        const calls = [];
        const alerts = [];
        const properties = {
            BIKELOGIC_CLOUD_JOB: 'projects/example/locations/europe-southwest1/jobs/bikelogic-rutas',
            BIKELOGIC_CLOUD_SPREADSHEET_ID: 'routes-sheet',
        };
        const ctx = vm.createContext({
            SpreadsheetApp: {
                getUi: () => ({ alert: message => alerts.push(message) }),
                getActiveSpreadsheet: () => ({ getId: () => scenario.sheet ?? 'routes-sheet' }),
            },
            PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] }) },
            LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
            Utilities: { formatDate: () => '20/12/2026 09:03' },
            ScriptApp: { getOAuthToken: () => 'token-de-prueba' },
            UrlFetchApp: { fetch(url, options) {
                assert.equal(options.headers.Authorization, 'Bearer token-de-prueba');
                calls.push(options.method);
                if (options.method === 'post') {
                    assert.equal(options.payload, '{}');
                    assert.match(url, /\/jobs\/bikelogic-rutas:run$/);
                }
                return {
                    getResponseCode: () => scenario.code ?? 200,
                    getContentText: () => JSON.stringify({ executions: scenario.found }),
                };
            } },
        });
        vm.runInContext(script, ctx);
        ctx[scenario.action ?? 'ejecutarRutasEnLaNube']();
        assert.deepEqual(calls, scenario.methods);
        assert.match(alerts.at(-1), scenario.message);
    });
}
