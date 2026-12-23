const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = name => fs.readFileSync(path.join(__dirname, '../docs', name), 'utf8');
const routesUrl = 'https://script.google.com/macros/s/test-routes/exec';
const excessesUrl = 'https://script.google.com/macros/s/test-excesses/exec';
const zones = { fabriques: [], centre: [], mirasol: [], altres: [] };

function openPage(page, settings = {}) {
    const requests = [];
    const elements = new Map();
    const events = {};
    const window = {
        BIKELOGIC_CONFIG: { REORDER_WEB_APP_URL: routesUrl, EXCESOS_WEB_APP_URL: excessesUrl, ...settings.config },
        addEventListener() {},
    };
    const context = vm.createContext({
        setTimeout() {}, clearTimeout() {}, Sortable: { get() {} }, navigator: {},
        window,
        document: {
            addEventListener(name, callback) { events[name] = callback; },
            getElementById(id) {
                if (!elements.has(id)) elements.set(id, {
                    addEventListener(type, cb) { this[type] = cb; }, style: {}, querySelector: () => ({}),
                    replaceChildren() {}, classList: { remove() {} },
                });
                return elements.get(id);
            },
        },
        async fetch(url, options) {
            assert.equal(options.method, 'POST');
            assert.equal(options.credentials, 'omit');
            assert.equal(options.headers['Content-Type'], 'text/plain;charset=UTF-8');
            assert.equal(options.headers.Authorization, undefined);
            const payload = JSON.parse(options.body);
            requests.push([url, payload]);
            if (settings.status) return { ok: false, status: settings.status };
            const response = {
                loadScanner: { ok: true, rows: [[]] },
                loadReorder: { ok: true, zones },
                addExceso: { ok: true, message: 'Afegit' },
                deleteExceso: { ok: true, message: 'Esborrat' },
            }[payload.action];
            assert.ok(response);
            return { status: 200, ok: true, json: async () => response };
        },
    });
    const run = script => vm.runInContext(script, context);
    run(source('apps-script-client.js'));
    run(source(page + '/app.js'));
    if (page === 'reorder') run('buildBoard = renderItems = initSortable = () => {};');
    events.DOMContentLoaded();
    return { run, requests, elements };
}

const ready = () => new Promise(resolve => setImmediate(resolve));
for (const [page, action, html] of [['scanner', 'loadScanner', 'index.html'], ['reorder', 'loadReorder', 'reorder.html']]) {
    test(page + ' carga las rutas al abrir GitHub Pages sin OAuth', async () => {
        assert.match(source(html), /apps-script-client\.js/);
        assert.doesNotMatch(source(html), /accounts\.google\.com|google-auth\.js|web-session\.js/);
        const first = openPage(page);
        const reopened = openPage(page);
        await ready();
        for (const app of [first, reopened]) {
            assert.deepEqual(app.requests, [[routesUrl, { action }]]);
            if (page === 'scanner') assert.equal(app.elements.get('startBtn').disabled, false);
            else assert.equal(app.elements.get('exportBtn').disabled, false);
        }
    });
    for (const [scenario, settings, message] of [
        ['sin URL', { config: { REORDER_WEB_APP_URL: '' } }, /REORDER_WEB_APP_URL/],
        ['con un /dev', { config: { REORDER_WEB_APP_URL: routesUrl.replace('/exec', '/dev') } }, /REORDER_WEB_APP_URL/],
        ['con un despliegue restringido', { status: 401 }, /qualsevol usuari/],
    ]) {
        test(page + ' informa del error ' + scenario, async () => {
            const app = openPage(page, settings);
            await ready();
            assert.match(app.elements.get(page === 'scanner' ? 'status' : 'status-text').textContent, message);
            assert.equal(app.requests.length, settings.status ? 1 : 0);
        });
    }
}
for (const [action, message] of [['addExceso', 'Afegit'], ['deleteExceso', 'Esborrat']]) {
    test('el escáner confirma ' + action + ' desde el script de excesos', async () => {
        const app = openPage('scanner');
        await ready();
        await app.run(`
            var operationStatus = { style: {} };
            updateExcess({ action: '${action}', barcode: '0012345678' }, operationStatus, {}, 'Processant', () => {});
        `);
        assert.deepEqual(app.requests.at(-1), [excessesUrl, { action, barcode: '0012345678' }]);
        assert.equal(app.run('operationStatus.textContent'), '✅ ' + message);
    });
}
