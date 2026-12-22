const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const scanner = fs.readFileSync(path.join(__dirname, '..', 'docs', 'scanner', 'app.js'), 'utf8');
const barcode = '0012345678';

function routeRow(...cells) {
    const row = Array(17).fill('');
    for (const [column, value] of cells) {
        row[column - 1] = 'Carrer de prova';
        row[column] = value;
    }
    return row;
}

function createElement() {
    const childrenBySelector = new Map();
    return {
        style: {},
        querySelector(selector) {
            if (!childrenBySelector.has(selector)) childrenBySelector.set(selector, { style: {} });
            return childrenBySelector.get(selector);
        },
        replaceChildren(...children) { this.children = children; },
    };
}

const cases = [
    { name: 'reconoce un código exacto con ceros iniciales', rows: [routeRow([7, barcode])],
        expected: { zone: 'Fàbriques', position: 1 } },
    { name: 'encuentra un código completo en una celda con varios y respeta su posición',
        rows: [routeRow(), routeRow([16, `9999999999, ${barcode}, 8888888888`])],
        expected: { zone: 'Altres', position: 2 } },
    { name: 'repetir el código en la misma celda cuenta como una sola posición',
        rows: [routeRow([10, `${barcode}, ${barcode}`])], expected: { zone: 'Centre', position: 1 } },
    { name: 'ignora el código en la cabecera y fuera de las columnas de ruta',
        header: routeRow([7, barcode]), rows: [[barcode]], status: '❌ Código no encontrado' },
    { name: 'rechaza un fragmento del código', rows: [routeRow([13, '123456'])],
        status: '❌ Código no encontrado' },
    { name: 'rechaza el mismo número sin los ceros iniciales', rows: [routeRow([16, '12345678'])],
        status: '❌ Código no encontrado' },
    { name: 'rechaza un código seguido de caracteres adicionales', rows: [routeRow([7, `${barcode}X`])],
        status: '❌ Código no encontrado' },
    { name: 'avisa de coincidencias exactas en distintas zonas y filas',
        rows: [routeRow([7, barcode], [10, barcode]), routeRow([10, barcode])],
        status: '⚠️ Código en varias posiciones', details: 'Fàbriques - Posición 1, Centre - Posición 1, Centre - Posición 2' },
    { name: 'la cámara respeta los ceros iniciales del código leído', viaCamera: true,
        rows: [routeRow([13, barcode])], expected: { zone: 'Mirasol', position: 1 } },
    { name: 'la cámara descarta un código con un guion interior', viaCamera: true, input: '00123-45678',
        rows: [routeRow([13, barcode])] },
];

for (const scenario of cases) {
    test(`búsqueda de rutas: ${scenario.name}`, () => {
        const elements = new Map();
        const context = vm.createContext({
            input: scenario.input ?? barcode,
            rows: [scenario.header ?? [], ...scenario.rows],
            window: { addEventListener() {} },
            document: {
                addEventListener() {},
                createElement,
                getElementById(id) {
                    if (!elements.has(id)) elements.set(id, createElement());
                    return elements.get(id);
                },
            },
            navigator: {},
            setTimeout: () => 1,
            clearTimeout() {},
        });
        vm.runInContext(scanner, context);
        vm.runInContext('sheetData = rows', context);
        if (scenario.viaCamera) {
            vm.runInContext('onScanSuccess(input); onScanSuccess(input)', context);
        } else {
            assert.equal(vm.runInContext('searchInSheet(input)', context), Boolean(scenario.expected));
        }

        assert.equal(vm.runInContext('scanHistory.length', context), scenario.expected ? 1 : 0);
        if (scenario.expected) {
            assert.equal(elements.get('colNum').textContent, scenario.expected.zone);
            assert.equal(elements.get('rowNum').textContent, scenario.expected.position);
            assert.equal(elements.get('scannedCode').textContent, barcode);
        } else {
            assert.equal(elements.get('status')?.textContent, scenario.status);
            if (scenario.status) assert.equal(elements.get('rowNum').textContent, '-');
            if (scenario.details) assert.equal(elements.get('cellContent').children[2].textContent, scenario.details);
        }
    });
}
