const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../docs/importer/apps_script_email_import.js'), 'utf8');
const firstDay = '2026-12-20T08:00:00Z';
const nextMadridDay = '2026-12-20T23:10:00Z';
const previousRows = Array.from({ length: 5 }, (_, i) => [`Anterior ${i + 1}`]);
const workbook = [['HWB', 'Pcs', 'Customer', 'Instruction', 'Adress'], ['0000000123', 1, 'Cliente', '', 'Carrer A']];
const secondWorkbook = [
    ['Exportación'],
    ['Otra', 'Address', ' CUSTOMER ', 'Instruction', 'PCS', ' hwb '],
    [987, 'Carrer B', '=Cliente de prueba', 'Q-PRINTING', 2, '0000000456'],
];
const firstRow = workbook[1];
const secondRow = ['0000000456', 2, '=Cliente de prueba', 'Q-PRINTING', 'Carrer B'];
const invalidWorkbook = [['HWB', 'Pcs'], ['0000000789', 1]];
const mail = (id, receivedAt, ...files) => ({ id, receivedAt, files });

function fakeGoogle({ rows = previousRows, header = ['Codis de Barres', 'PCS', 'Customer', 'Q', 'Direccions'],
    now = firstDay, messages = [], lostResponse = false, failAt, attachmentEncoding = 'bytes',
    existingTriggers = [], existingSheets = [], existingEntries = [] } = {}) {
    let activeTime = now;
    let inbox = messages;
    let storedRows = structuredClone(rows);
    let gridRows = storedRows.length + 1;
    let metadata = existingEntries.map(entry => ({
        metadataKey: 'bikelogic_email_attachment', metadataValue: JSON.stringify(entry),
    }));
    let loseResponse = lostResponse;
    const properties = new Map([
        ['IMPORT_SPREADSHEET_ID', 'route-spreadsheet'],
        ['IMPORT_GMAIL_LABEL', 'BikeLogic-Pruebas'],
    ]);
    const cache = new Map();
    const batches = [];
    const triggers = [...existingTriggers];
    const userProperties = new Map();
    const triggerIds = new WeakMap(triggers.map((trigger, index) => [trigger, String(index)]));
    let nextTriggerId = triggers.length;
    const otherSheets = structuredClone(existingSheets);
    const statusRows = new Map();
    let gmailChecks = 0;
    const converted = new Map();
    const deleted = [];
    const log = [];
    let conversionCount = 0;
    const toGrid = values => values.map(row => ({ values: row.map(value => ({
        formattedValue: String(value),
        effectiveValue: typeof value === 'number' ? { numberValue: value } : undefined,
    })) }));
    const fakeLock = () => ({ tryLock: () => true, waitLock() {}, hasLock: () => true, releaseLock() {} });
    const context = vm.createContext({
        Date: class extends Date {
            constructor(value = activeTime) { super(value); }
        },
        console: { log: value => log.push(value), warn: value => log.push(value) },
        LockService: { getScriptLock: fakeLock, getUserLock: fakeLock },
        ScriptApp: {
            AuthMode: { FULL: 'FULL' },
            EventType: { CLOCK: 'CLOCK' },
            requireAllScopes(mode) { assert.equal(mode, 'FULL'); },
            getProjectTriggers: () => triggers.map(trigger => ({
                trigger,
                getHandlerFunction: () => trigger.handler,
                getEventType: () => 'CLOCK',
                getUniqueId: () => triggerIds.get(trigger),
            })),
            deleteTrigger: ({ trigger }) => triggers.splice(triggers.indexOf(trigger), 1),
            newTrigger: handler => ({
                timeBased() {
                    const trigger = { handler };
                    return {
                        at(date) {
                            assert.ok(date.getTime() > Date.parse(activeTime), 'la apertura debe estar en el futuro');
                            trigger.at = date.toISOString();
                            return this;
                        },
                        everyMinutes(minutes) { trigger.minutes = minutes; return this; },
                        everyDays(days) { trigger.days = days; return this; },
                        inTimezone(timeZone) { trigger.timeZone = timeZone; return this; },
                        atHour(hour) { trigger.hour = hour; return this; },
                        nearMinute(minute) { trigger.minute = minute; return this; },
                        create() {
                            const id = String(nextTriggerId++);
                            triggers.push(trigger);
                            triggerIds.set(trigger, id);
                            return { getUniqueId: () => id };
                        },
                    };
                },
            }),
        },
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: key => properties.get(key),
                setProperty: (key, value) => properties.set(key, value),
            }),
            getUserProperties: () => ({
                getProperty: key => userProperties.get(key),
                setProperty: (key, value) => userProperties.set(key, value),
                deleteProperty: key => userProperties.delete(key),
            }),
        },
        CacheService: { getScriptCache: () => ({
            get: key => cache.get(key), put: (key, value) => cache.set(key, value),
        }) },
        Utilities: {
            formatDate(date, timeZone, format) {
                const day = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(date);
                const time = new Intl.DateTimeFormat('sv-SE', { timeZone, timeStyle: 'short' }).format(date);
                if (format === 'yyyy-MM-dd HH mm') return `${day} ${time.replace(':', ' ')}`;
                if (format === 'dd/MM/yyyy HH:mm') return `${day.split('-').reverse().join('/')} ${time}`;
                return day;
            },
            parseDate(value, timeZone) {
                assert.equal(timeZone, 'Europe/Madrid');
                const [day, time = '00:00'] = value.split(' ');
                return new Date(`${day}T${time}:00+01:00`);
            },
            newBlob: bytes => Buffer.from(bytes),
            base64DecodeWebSafe(value) {
                if (failAt === 'decode') throw new Error('Error de prueba');
                assert.equal(value.length % 4, 0, 'la API puede omitir el relleno de Base64');
                return Buffer.from(value, 'base64url');
            },
            base64EncodeWebSafe: value => value.toString('base64url'),
            DigestAlgorithm: { SHA_256: 'sha256' },
            computeDigest: (algorithm, bytes) => createHash(algorithm).update(Buffer.from(bytes)).digest(),
        },
        Gmail: { Users: {
            Labels: { list: () => ({ labels: [{ id: 'label-id', name: 'BikeLogic-Pruebas' }] }) },
            Messages: {
                list(_user, { labelIds, pageToken, q, maxResults }) {
                    assert.equal(labelIds[0], 'label-id');
                    if (maxResults) return { messages: inbox.slice(0, maxResults) };
                    assert.match(q, /^after:\d+$/);
                    if (!pageToken) gmailChecks++;
                    const cursor = Number(pageToken ?? 0);
                    return {
                        messages: inbox.slice(cursor, cursor + 1),
                        nextPageToken: cursor + 1 < inbox.length ? String(cursor + 1) : undefined,
                    };
                },
                get(_user, id) {
                    const message = inbox.find(item => item.id === id);
                    return {
                        internalDate: String(Date.parse(message.receivedAt)),
                        payload: { parts: message.files.map((_, index) => ({
                            partId: String(index),
                            filename: message.filename ?? `file-${index}.xlsx`,
                            body: { attachmentId: String(index) },
                        })) },
                    };
                },
                Attachments: { get(_user, id, index) {
                    if (failAt === 'gmail') throw new Error('Error de prueba');
                    const file = inbox.find(item => item.id === id).files[Number(index)];
                    const bytes = Buffer.from(JSON.stringify(file));
                    const data = attachmentEncoding === 'base64url'
                        ? bytes.toString('base64url')
                        : Array.from(bytes, byte => byte > 127 ? byte - 256 : byte);
                    return { data };
                } },
            },
        } },
        Drive: { Files: {
            create(_metadata, bytes) {
                if (failAt === 'drive') throw new Error('Error de prueba');
                const id = `temporary-${++conversionCount}`;
                converted.set(id, JSON.parse(bytes.toString()));
                return { id };
            },
            remove(id) { deleted.push(id); converted.delete(id); },
        } },
        Sheets: { Spreadsheets: {
            get(id) {
                if (converted.has(id)) {
                    if (failAt === 'sheets') throw new Error('Error de prueba');
                    return { sheets: [{ data: [{ rowData: toGrid(converted.get(id)) }] }] };
                }
                assert.equal(id, 'route-spreadsheet');
                return { sheets: [{ properties: {
                    sheetId: 7, title: 'Hoja 1', gridProperties: { rowCount: gridRows },
                }, developerMetadata: metadata }, ...otherSheets] };
            },
            Values: { get(id, range) {
                assert.equal(id, 'route-spreadsheet');
                assert.match(range, /^'Hoja 1'!A(?:1:E1|2:E)$/);
                return { values: range.endsWith('E1') ? [header] : storedRows };
            } },
            batchUpdate(body, id) {
                assert.equal(id, 'route-spreadsheet');
                const requests = JSON.parse(JSON.stringify(body.requests));
                for (const { addSheet, createDeveloperMetadata, updateCells } of requests) {
                    if (addSheet) otherSheets.push({ properties: addSheet.properties, developerMetadata: [] });
                    if (createDeveloperMetadata?.developerMetadata.metadataKey === 'bikelogic_email_import_status') {
                        const marker = createDeveloperMetadata.developerMetadata;
                        const sheet = otherSheets.find(item => item.properties.sheetId === marker.location.sheetId);
                        sheet.developerMetadata.push(marker);
                    }
                    if (updateCells?.start) {
                        assert.ok(otherSheets.some(item => item.properties.sheetId === updateCells.start.sheetId));
                        statusRows.set(updateCells.start.sheetId,
                            updateCells.rows.map(row => row.values.map(cell => cell.userEnteredValue.stringValue)));
                    }
                }
                const routeUpdate = requests.find(item => item.updateCells?.range)?.updateCells;
                if (!routeUpdate) return;
                batches.push(requests);
                const expansion = requests.find(item => item.appendDimension)?.appendDimension;
                gridRows += expansion?.length ?? 0;
                const replace = requests.some(item => item.deleteDeveloperMetadata);
                const { range, rows: cells, fields } = routeUpdate;
                const entry = requests.find(item => item.createDeveloperMetadata).createDeveloperMetadata.developerMetadata;
                const start = range.startRowIndex - 1;
                assert.equal(fields, 'userEnteredValue');
                assert.equal(range.sheetId, 7);
                assert.equal(range.startColumnIndex, 0);
                assert.equal(range.endColumnIndex, 5);
                assert.equal(range.endRowIndex, replace ? gridRows : range.startRowIndex + cells.length);
                if (replace) {
                    assert.equal(start, 0);
                    storedRows = [];
                    metadata = [];
                }
                for (const [i, row] of cells.entries()) {
                    storedRows[start + i] = row.values.map(cell =>
                        cell.userEnteredValue.stringValue ?? cell.userEnteredValue.numberValue);
                }
                metadata.push(entry);
                if (loseResponse) {
                    loseResponse = false;
                    throw new Error('Respuesta perdida después de aplicar el lote');
                }
            },
        } },
    });
    vm.runInContext(script, context);
    const fireTrigger = trigger => context[trigger.handler]({ triggerUid: triggerIds.get(trigger) });
    return {
        activate: () => context.activarImportacionAutomaticaBikeLogic(),
        fireTrigger,
        fireScheduled(handler) {
            const trigger = triggers.find(item => item.handler === handler);
            assert.ok(trigger, `falta el activador ${handler}`);
            if (trigger.at) assert.ok(Date.parse(trigger.at) <= Date.parse(activeTime));
            fireTrigger(trigger);
        },
        run: () => context.importarAdjuntosBikeLogic(),
        checkAttachments: () => context.comprobarAdjuntosBikeLogic(),
        changeInbox(time, newMessages) { activeTime = time; inbox = newMessages; },
        state: () => ({
            rows: storedRows, batches, triggers, log, metadata: metadata.map(item => JSON.parse(item.metadataValue)), deleted,
            otherSheets, statusRows, gmailChecks,
        }),
    };
}

const reviewHandler = 'revisarImportacionAgendadaBikeLogic';
const openingHandler = 'abrirImportacionProgramadaBikeLogic';
const recoveryHandler = 'recuperarAperturaImportacionBikeLogic';
const scheduledOpening = at => ({ handler: openingHandler, at: new Date(at).toISOString() });

test('la activación migra el activador anterior, se puede repetir y conserva otros activadores', () => {
    const otherTrigger = { handler: 'otroProceso', minutes: 5 };
    const google = fakeGoogle({
        now: '2026-12-21T08:55:00+01:00',
        existingTriggers: [
            { handler: 'importarAdjuntosBikeLogic', minutes: 5 },
            { handler: 'revisarImportacionProgramadaBikeLogic', minutes: 1 },
            { handler: reviewHandler, at: '2026-12-20T08:05:00.000Z' },
            otherTrigger,
        ],
    });
    google.activate();
    google.activate();
    assert.deepEqual(google.state().triggers, [
        otherTrigger,
        { handler: recoveryHandler, timeZone: 'Europe/Madrid', hour: 9, minute: 15, days: 1 },
        scheduledOpening('2026-12-21T09:00:00+01:00'),
    ]);
    assert.equal(google.state().gmailChecks, 0);
    assert.equal(google.state().batches.length, 0);
    assert.deepEqual([...google.state().statusRows.values()][0][0], ['Último lote importado', 'Todavía sin importaciones']);
});

test('la activación rechaza una hoja que no es la plantilla de rutas', () => {
    const google = fakeGoogle({ header: ['Excesos'] });
    assert.throws(() => google.activate(), /plantilla de rutas/);
    assert.equal(google.state().triggers.length, 0);
});

test('la activación muestra el último lote anterior y conserva una pestaña homónima del usuario', () => {
    const existing = { properties: { sheetId: 1, title: 'Importación Gmail' }, developerMetadata: [] };
    const google = fakeGoogle({
        existingSheets: [existing], existingEntries: [{ day: '2026-12-19', source: 'old/1', digest: 'digest' }],
    });
    google.activate();
    const { otherSheets, statusRows } = google.state();
    assert.deepEqual(otherSheets[0], existing);
    assert.equal(otherSheets[1].properties.title, 'Importación Gmail 2');
    assert.deepEqual(statusRows.get(otherSheets[1].properties.sheetId), [
        ['Último lote importado', '2026-12-19'], ['Fecha y hora de importación', '—'], ['Último Excel', '—'],
    ]);
});

test('el horario cambia a las 09:45 y 10:45 y conserva la frecuencia después de importar', () => {
    const google = fakeGoogle({ now: '2026-12-21T08:55:00+01:00' });
    google.activate();
    const first = mail('first', '2026-12-21T09:46:00+01:00', workbook);
    const second = mail('second', '2026-12-21T09:51:00+01:00', secondWorkbook);
    for (const [time, handler, inbox, checks, interval, opening] of [
        ['21T09:00', openingHandler, [], 1, 5, '22T09:00'],
        ['21T09:05', reviewHandler, [], 2, 5, '22T09:00'],
        ['21T09:18', recoveryHandler, [], 2, 5, '22T09:00'],
        ['21T09:45', reviewHandler, [], 3, 1, '22T09:00'],
        ['21T09:47', reviewHandler, [first], 4, 1, '22T09:00'],
        ['21T09:52', reviewHandler, [first, second], 5, 1, '22T09:00'],
        ['21T10:44', reviewHandler, [first, second], 6, 1, '22T09:00'],
        ['21T10:45', reviewHandler, [first, second], 7, 5, '22T09:00'],
        ['21T10:50', reviewHandler, [first, second], 8, 5, '22T09:00'],
        ['21T11:00', reviewHandler, [first, second], 9, undefined, '22T09:00'],
        ['22T09:00', openingHandler, [], 10, 5, '23T09:00'],
    ]) {
        google.changeInbox(`2026-12-${time}:00+01:00`, inbox);
        google.fireScheduled(handler);
        assert.equal(google.state().gmailChecks, checks, time);
        const { triggers } = google.state();
        assert.deepEqual(triggers.filter(item => item.handler === reviewHandler),
            interval ? [{ handler: reviewHandler, minutes: interval }] : []);
        assert.deepEqual(triggers.filter(item => item.handler === openingHandler),
            [scheduledOpening(`2026-12-${opening}:00+01:00`)]);
        assert.equal(triggers.filter(item => item.handler === recoveryHandler).length, 1);
    }
    assert.deepEqual(google.state().rows, [firstRow, secondRow]);
    assert.deepEqual([...google.state().statusRows.values()][0], [
        ['Último lote importado', '2026-12-21'],
        ['Fecha y hora de importación', '21/12/2026 09:52'],
        ['Último Excel', 'file-0.xlsx'],
    ]);
});

test('el viernes programa el lunes y ningún activador consulta Gmail durante el fin de semana', () => {
    const google = fakeGoogle({ now: '2026-12-18T10:44:00+01:00' });
    const pendiente = mail('fin-de-semana', '2026-12-19T08:00:00+01:00', workbook);
    const aperturaDelLunes = scheduledOpening('2026-12-21T09:00:00+01:00');
    google.activate();
    assert.deepEqual(google.state().triggers.find(item => item.handler === openingHandler), aperturaDelLunes);
    const activadorDelViernes = google.state().triggers.find(item => item.handler === reviewHandler);
    for (const dia of ['19', '20']) {
        google.changeInbox(`2026-12-${dia}T09:15:00+01:00`, [pendiente]);
        google.fireScheduled(recoveryHandler);
        google.fireTrigger(activadorDelViernes);
        assert.equal(google.state().gmailChecks, 1, dia);
        assert.equal(google.state().batches.length, 0, dia);
        assert.ok(!google.state().triggers.some(item => item.handler === reviewHandler), dia);
        assert.deepEqual(google.state().triggers.find(item => item.handler === openingHandler), aperturaDelLunes);
    }

    google.changeInbox('2026-12-21T09:00:00+01:00', [pendiente]);
    google.fireScheduled(openingHandler);
    assert.equal(google.state().gmailChecks, 2);
    assert.equal(google.state().batches.length, 1);
    assert.equal(google.state().triggers.find(item => item.handler === reviewHandler).minutes, 5);
});

test('activar el importador en fin de semana programa el lunes y permite la importación manual', () => {
    const recibido = '2026-12-20T09:05:00+01:00';
    const google = fakeGoogle({ now: recibido, messages: [mail('manual', recibido, workbook)] });
    google.activate();
    assert.equal(google.state().gmailChecks, 0);
    assert.deepEqual(google.state().triggers.find(item => item.handler === openingHandler),
        scheduledOpening('2026-12-21T09:00:00+01:00'));
    google.run();
    assert.deepEqual(google.state().rows, [firstRow]);
});

test('una consulta con error conserva el mismo activador recurrente para el reintento', () => {
    const received = '2026-12-21T09:45:00+01:00';
    const first = mail('first', received, workbook);
    const google = fakeGoogle({ now: received, messages: [first], lostResponse: true });
    assert.throws(() => google.activate(), /Respuesta perdida/);
    const pending = google.state().triggers.find(item => item.handler === reviewHandler);
    assert.equal(pending.minutes, 1);
    google.changeInbox('2026-12-21T09:46:00+01:00', [first]);
    google.fireTrigger(pending);
    assert.equal(google.state().batches.length, 1);
    assert.equal(google.state().triggers.find(item => item.handler === reviewHandler), pending);
    google.fireTrigger(pending);
    assert.equal(google.state().gmailChecks, 3);
    assert.equal(google.state().batches.length, 1);
});

for (const { name, handler, lateHandler } of [
    { name: 'el respaldo diario no duplica la revisión si ya se abrió la mañana', handler: openingHandler, lateHandler: recoveryHandler },
    { name: 'el respaldo diario activa la revisión si la apertura de las 09:00 no arranca', handler: recoveryHandler, lateHandler: openingHandler },
]) {
    test(name, () => {
        const google = fakeGoogle({ now: '2026-12-21T08:55:00+01:00' });
        google.activate();
        const pending = [...google.state().triggers];
        google.changeInbox('2026-12-21T09:22:00+01:00', []);
        google.fireScheduled(handler);
        google.fireTrigger(pending.find(item => item.handler === lateHandler));
        assert.equal(google.state().gmailChecks, 1);
        assert.deepEqual(google.state().triggers.filter(item => item.handler === reviewHandler),
            [{ handler: reviewHandler, minutes: 5 }]);
    });
}

test('si la revisión de cierre llega tarde, desactiva la recurrencia sin consultar Gmail', () => {
    const google = fakeGoogle({ now: '2026-12-21T10:55:00+01:00' });
    google.activate();
    google.changeInbox('2026-12-21T11:01:00+01:00', []);
    google.fireScheduled(reviewHandler);
    assert.equal(google.state().gmailChecks, 1);
    assert.ok(!google.state().triggers.some(item => item.handler === reviewHandler));
    assert.ok(google.state().triggers.some(item => item.handler === openingHandler));
});

test('una revisión que se retrasa dentro del horario mantiene el mismo activador', () => {
    const google = fakeGoogle({ now: '2026-12-21T09:00:00+01:00' });
    google.activate();
    const recurring = google.state().triggers.find(item => item.handler === reviewHandler);
    google.changeInbox('2026-12-21T09:17:00+01:00', []);
    google.fireTrigger(recurring);
    assert.equal(google.state().gmailChecks, 2);
    assert.equal(google.state().triggers.find(item => item.handler === reviewHandler), recurring);
});

for (const scenario of [
    {
        name: 'reemplaza el lote anterior y añade cada Excel del mismo día en el orden de recepción',
        messages: [
            mail('resent', '2026-12-20T09:00:00Z', workbook),
            mail('latest', '2026-12-20T08:30:00Z', secondWorkbook),
            mail('first', firstDay, workbook, invalidWorkbook),
        ],
        expected: [firstRow, secondRow], batchCount: 2, conversions: 3,
    },
    {
        name: 'un Excel sin cabecera completa conserva el lote anterior',
        messages: [mail('malformed', firstDay, invalidWorkbook)],
        expected: previousRows, batchCount: 0, conversions: 1,
    },
    {
        name: 'la primera activación ignora correos de días anteriores',
        messages: [mail('old', '2026-12-19T23:00:01+01:00', workbook)],
        expected: previousRows, batchCount: 0, conversions: 0,
    },
    {
        name: 'varios adjuntos de un mismo correo se acumulan aunque la hoja necesite más filas',
        rows: [],
        messages: [mail('multi', firstDay, workbook, secondWorkbook)],
        expected: [firstRow, secondRow], batchCount: 2, conversions: 2,
    },
]) {
    test(scenario.name, () => {
        const google = fakeGoogle(scenario);
        google.run();
        google.run();
        const { rows, batches, deleted } = google.state();
        assert.deepEqual(rows, scenario.expected);
        assert.equal(batches.length, scenario.batchCount);
        assert.equal(deleted.length, scenario.conversions);
    });
}

test('el día de Madrid reinicia el lote y vuelve a admitir un archivo idéntico', () => {
    const original = mail('original', firstDay, workbook, secondWorkbook);
    const google = fakeGoogle({ messages: [original] });
    google.run();
    google.changeInbox(nextMadridDay, [original, mail('new-day', nextMadridDay, workbook)]);
    google.run();
    google.run();
    const { rows, metadata, batches } = google.state();
    assert.deepEqual(rows, [firstRow]);
    assert.equal(batches.length, 3);
    assert.equal(metadata.length, 1);
    assert.equal(metadata[0].day, '2026-12-21');
});

test('una respuesta perdida después de escribir no duplica filas al reintentar', () => {
    const google = fakeGoogle({ messages: [mail('once', firstDay, workbook)], lostResponse: true });
    assert.throws(() => google.run(), /Respuesta perdida/);
    google.run();
    const { rows, batches, metadata } = google.state();
    assert.deepEqual(rows, [firstRow]);
    assert.equal(batches.length, 1);
    assert.equal(metadata.length, 1);
});

test('una hoja con otras cabeceras queda intacta', () => {
    const google = fakeGoogle({ header: ['Excesos'], messages: [mail('first', firstDay, workbook)] });
    assert.throws(() => google.run(), /plantilla de rutas/);
    assert.deepEqual(google.state().rows, previousRows);
    assert.equal(google.state().batches.length, 0);
});

test('comprueba un Excel de un correo antiguo sin publicarlo y lo importa si llega en un mensaje nuevo', () => {
    const filename = 'FACILITY_OVERVIEW_DELIVERIES_HANDED_OVER_ES_BCNXSB_16122026.xlsx';
    const old = { ...mail('old', '2026-12-16T08:00:00Z', workbook), filename };
    const google = fakeGoogle({ messages: [old] });
    google.run();
    assert.match(google.state().log[0], /desde 2026-12-20.*0 adjuntos Excel/);
    google.checkAttachments();
    assert.deepEqual(google.state().rows, previousRows);
    assert.equal(google.state().batches.length, 0);
    assert.match(google.state().log.at(-2), /2026-12-16.*1 adjuntos Excel/);
    assert.ok(google.state().log.at(-1).includes(`${filename}. Se pudieron leer 1 filas.`));

    google.changeInbox(firstDay, [old, { ...mail('resent', firstDay, workbook), filename }]);
    google.run();
    assert.deepEqual(google.state().rows, [firstRow]);
});

for (const attachmentEncoding of ['bytes', 'base64url']) {
    test(`comprueba e importa el mismo adjunto codificado como ${attachmentEncoding}`, () => {
        const google = fakeGoogle({ attachmentEncoding, messages: [mail('first', firstDay, workbook)] });
        google.checkAttachments();
        assert.match(google.state().log.at(-1), /Se pudieron leer 1 filas/);
        assert.equal(google.state().batches.length, 0);
        google.run();
        assert.deepEqual(google.state().rows, [firstRow]);
    });
}

for (const [failAt, step] of [
    ['gmail', 'Descarga del adjunto en Gmail'],
    ['decode', 'Decodificación del adjunto de Gmail'],
    ['drive', 'Conversión del Excel en Google Drive'],
    ['sheets', 'Lectura del archivo convertido en Google Sheets'],
]) {
    test(`informa del paso que falla y conserva el lote anterior (${failAt})`, () => {
        const attachmentEncoding = failAt === 'decode' ? 'base64url' : 'bytes';
        const google = fakeGoogle({ failAt, attachmentEncoding, messages: [mail('first', firstDay, workbook)] });
        google.run();
        google.checkAttachments();
        const { rows, batches, log } = google.state();
        assert.deepEqual(rows, previousRows);
        assert.equal(batches.length, 0);
        assert.equal(log.filter(line => line.includes(`${step}. Error de prueba`)).length, 2);
    });
}
