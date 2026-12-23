const ZONES = [
    { id: 'fabriques', name: 'Fàbriques', color: '#6366f1' },
    { id: 'centre',    name: 'Centre',    color: '#f59e0b' },
    { id: 'mirasol',   name: 'Mirasol',   color: '#10b981' },
    { id: 'altres',    name: 'Altres',    color: '#ef4444' },
];

// ─── STATE ─────────────────────────────────────────────────────────────────
// zoneItems[zoneId] = [{addr, code, origRow}]
let zoneItems = {};
let baseZones = null;
let dirty = false;
let saving = false;
let loading = false;
let conflict = false;

function setStatus(icon, text, type) {
    document.getElementById('status-icon').textContent = icon;
    document.getElementById('status-text').textContent  = text;
    const bar = document.getElementById('status-bar');
    bar.className = type || '';
}

// Render a barcode SVG inline; returns empty string on failure
function renderBarcode(code) {
    if (!code) return '';
    // Take first code if comma-separated
    const raw = code.trim();
    if (!raw) return '';
    try {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        JsBarcode(svg, raw, {
            format: 'CODE128',
            displayValue: false,
            margin: 0,
            width: 1.2,
            height: 34,
            background: '#ffffff',
            lineColor: '#000000',
        });
        return { svg, text: raw };
    } catch(e) {
        return { svg: null, text: raw };
    }
}

// ─── BUILD UI ──────────────────────────────────────────────────────────────
function buildBoard() {
    const board = document.getElementById('board');
    board.innerHTML = '';

    ZONES.forEach(zone => {
        const col = document.createElement('div');
        col.className = 'zone-col';
        col.dataset.zoneId = zone.id;

        const header = document.createElement('div');
        header.className = 'zone-header';
        header.style.background  = zone.color + '22';
        header.style.borderBottom = `2px solid ${zone.color}44`;
        header.innerHTML = `
            <span style="color:${zone.color}">${zone.name}</span>
            <span class="zone-count" id="count-${zone.id}" style="color:${zone.color}">0</span>
        `;

        const list = document.createElement('div');
        list.className = 'sortable-list';
        list.id = `list-${zone.id}`;

        const addWrap = document.createElement('div');
        addWrap.className = 'add-row-wrap';
        addWrap.innerHTML = `<button class="add-row-btn" data-zone-id="${zone.id}">+ Afegir adreca</button>`;

        col.appendChild(header);
        col.appendChild(list);
        col.appendChild(addWrap);
        board.appendChild(col);
    });
}

function parseBarcodeCodes(codeRaw) {
    if (!codeRaw) return [];
    return codeRaw
        .split(',')
        .map(c => c.trim())
        .filter(Boolean);
}

function renderItems() {
    ZONES.forEach(zone => {
        const list  = document.getElementById(`list-${zone.id}`);
        const count = document.getElementById(`count-${zone.id}`);
        const items = zoneItems[zone.id] || [];
        count.textContent = items.length;

        list.innerHTML = '';

        if (items.length === 0) {
            list.innerHTML = '<div class="empty-placeholder">Cap element</div>';
            return;
        }

        items.forEach((item, idx) => {
            const card = document.createElement('div');
            card.className = 'item-card';
            card.dataset.zoneId = zone.id;
            card.dataset.addr = item.addr;
            card.dataset.code = item.code;
            card.dataset.origRow = item.origRow;
            card.dataset.showCodes = item.showCodes ? '1' : '0';
            
            // Order number - left side
            const orderEl = document.createElement('div');
            orderEl.className = 'item-order-number';
            orderEl.textContent = idx + 1;
            orderEl.style.color = zone.color;
            card.appendChild(orderEl);
            
            // Content wrapper
            const contentEl = document.createElement('div');
            contentEl.className = 'item-content';
            
            // Header with address and delete button
            const headerEl = document.createElement('div');
            headerEl.className = 'item-header';
            
            const addrEl = document.createElement('div');
            addrEl.className = 'item-address';
            addrEl.textContent = item.addr || '(sense adreça)';
            
            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'item-delete-btn';
            deleteBtn.innerHTML = '🗑️';
            deleteBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                showDeleteConfirmModal(item.addr, card);
            });
            
            headerEl.appendChild(addrEl);
            headerEl.appendChild(deleteBtn);
            contentEl.appendChild(headerEl);
            
            // Barcode gallery
            const gallery = document.createElement('div');
            gallery.className = 'barcode-gallery';
            if (item.showCodes) {
                gallery.classList.add('visible');
            }

            const codes = parseBarcodeCodes(item.code || '');
            if (codes.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'barcode-empty';
                empty.textContent = 'Sense codi de barres';
                gallery.appendChild(empty);
            } else {
                codes.forEach(code => {
                    const wrap = document.createElement('div');
                    wrap.className = 'item-barcode-wrap barcode-item';
                    wrap.style.cursor = 'pointer';
                    
                    const bc = renderBarcode(code);
                    if (bc && bc.svg) {
                        wrap.appendChild(bc.svg);
                    }
                    
                    const codeText = document.createElement('div');
                    codeText.className = 'item-code-text';
                    codeText.textContent = code;
                    wrap.appendChild(codeText);
                    
                    // Click to enlarge
                    wrap.addEventListener('click', function(e) {
                        e.stopPropagation();
                        showBarcodeModal(code, item.addr);
                    });
                    
                    gallery.appendChild(wrap);
                });
            }

            card.addEventListener('dblclick', function() {
                gallery.classList.toggle('visible');
                card.dataset.showCodes = gallery.classList.contains('visible') ? '1' : '0';
            });

            contentEl.appendChild(gallery);
            card.appendChild(contentEl);
            list.appendChild(card);
        });
    });

    document.querySelectorAll('.add-row-btn').forEach(btn => {
        btn.onclick = function() {
            addAddressToZone(btn.dataset.zoneId);
        };
    });
}

function addAddressToZone(zoneId) {
    const address = prompt('Introdueix la nova adreca:');
    if (address === null) return;

    const cleanAddress = address.trim();
    if (!cleanAddress) {
        alert('L\'adreca no pot estar buida.');
        return;
    }

    const code = prompt('Introdueix el codi de barres (pots posar-ne varios separats per coma):', '') || '';
    const list = document.getElementById(`list-${zoneId}`);
    if (!list) return;

    const card = document.createElement('div');
    card.className = 'item-card';
    card.dataset.zoneId = zoneId;
    card.dataset.addr = cleanAddress;
    card.dataset.code = code.trim();
    card.dataset.origRow = 'nou';
    card.dataset.showCodes = '0';

    list.appendChild(card);
    syncStateFromDOM();
    renderItems();
    scheduleSave();
}

function initSortable() {
    ZONES.forEach(zone => {
        const list = document.getElementById(`list-${zone.id}`);
        Sortable.create(list, {
            group:     'rutes',          // shared group = drag between columns
            animation: 150,
            handle:    '.item-card',
            ghostClass: 'sortable-ghost',
            chosenClass: 'sortable-chosen',
            dragClass:  'sortable-drag',
            onEnd() { syncStateFromDOM(); scheduleSave(); }
        });
    });
}

// After any drag, re-read the DOM to update zoneItems
function syncStateFromDOM() {
    ZONES.forEach(zone => {
        const list  = document.getElementById(`list-${zone.id}`);
        const count = document.getElementById(`count-${zone.id}`);
        const cards = list.querySelectorAll('.item-card');
        zoneItems[zone.id] = Array.from(cards).map((card, idx) => {
            // Update zone ID and order number
            card.dataset.zoneId = zone.id;
            const orderEl = card.querySelector('.item-order-number');
            if (orderEl) {
                orderEl.textContent = idx + 1;
                orderEl.style.color = zone.color;
            }
            // Update position label (hidden)
            const posEl = card.querySelector('.item-pos');
            if (posEl) posEl.textContent = `#${idx + 1}  ·  fila ${card.dataset.origRow}`;
            return {
                addr:    card.dataset.addr,
                code:    card.dataset.code,
                origRow: card.dataset.origRow,
                showCodes: card.dataset.showCodes === '1',
            };
        });
        count.textContent = zoneItems[zone.id].length;
    });
}

// ─── SAVE TO SHEET ─────────────────────────────────────────────────────────
let saveTimer = null;

function updateControls() {
    const busy = saving || loading;
    document.getElementById('reloadBtn').disabled = busy;
    document.getElementById('retrySaveBtn').disabled = busy || !baseZones || !dirty || conflict;
}

function snapshotZones() {
    return Object.fromEntries(ZONES.map(({ id }) => [
        id, zoneItems[id].map(({ addr, code }) => ({ addr, code })),
    ]));
}

function scheduleSave() {
    dirty = true;
    updateControls();
    clearTimeout(saveTimer);
    if (!saving && !loading && !conflict) saveTimer = setTimeout(saveToSheet, 800);
}

function showSaveIndicator(cls, text) {
    const el = document.getElementById('save-indicator');
    el.className = cls;
    el.textContent = text;
}

async function saveToSheet() {
    if (!baseZones || !dirty || saving || loading || conflict) return;
    clearTimeout(saveTimer);
    syncStateFromDOM();
    const zones = snapshotZones();
    const payload = { action: 'saveReorder', base: baseZones, zones };
    saving = true;
    dirty = false;
    updateControls();
    showSaveIndicator('saving', '⏳ Guardant al Drive…');

    let confirmed = false;
    try {
        const result = await callAppsScript('REORDER_WEB_APP_URL', payload);
        if (result?.ok === true && result.status === 'saved') {
            baseZones = zones;
            confirmed = true;
            if (!dirty) showSaveIndicator('saved', '✅ Canvis desats');
        } else {
            dirty = true;
            conflict = result?.status === 'conflict';
            showSaveIndicator('save-error', result?.message || 'El servidor no ha confirmat el desament.');
        }
    } catch (error) {
        dirty = true;
        showSaveIndicator('save-error', `❌ Desament sense confirmació. ${error.message}`);
    } finally {
        saving = false;
        updateControls();
        if (confirmed && dirty) scheduleSave();
    }
}

// ─── DATA LOAD ─────────────────────────────────────────────────────────────
async function loadData() {
    if (saving || loading) return;
    if (dirty && !confirm('Hi ha canvis sense desar. Vols recarregar el full?')) return;
    clearTimeout(saveTimer);
    setStatus('⏳', 'Carregant dades de Google Sheets…', 'loading');

    loading = true;
    updateControls();
    const board = document.getElementById('board');
    board.inert = true;

    try {
        const result = await callAppsScript('REORDER_WEB_APP_URL', { action: 'loadReorder' });
        if (!result.ok) throw new Error(result.message || 'No s’han pogut carregar les rutes.');
        if (!ZONES.every(({ id }) => Array.isArray(result.zones?.[id]))) {
            throw new Error('La resposta de les rutes és incompleta.');
        }
        zoneItems = result.zones;

        const total = ZONES.reduce((s, z) => s + zoneItems[z.id].length, 0);
        setStatus('✅', `${total} adreces carregades. Arrossega les targetes per reordenar.`, 'success');

        ZONES.forEach(zone => {
            const list = document.getElementById(`list-${zone.id}`);
            if (list) Sortable.get(list)?.destroy();
        });
        closeDeleteConfirmModal();
        buildBoard();
        renderItems();
        initSortable();
        baseZones = snapshotZones();
        dirty = false;
        conflict = false;
        showSaveIndicator('hidden', '');

        document.getElementById('exportBtn').disabled = false;
        document.getElementById('copyBtn').disabled   = false;

    } catch (err) {
        setStatus('❌', `Error carregant dades: ${err.message}`, 'error');
    } finally {
        board.inert = false;
        loading = false;
        updateControls();
    }
}

// ─── EXPORT ────────────────────────────────────────────────────────────────
function buildCSV() {
    syncStateFromDOM();

    const maxLen = Math.max(...ZONES.map(z => zoneItems[z.id].length));
    const lines  = [];

    // Header
    const header = ZONES.flatMap(z => [`Adreça ${z.name}`, `CB ${z.name}`]);
    lines.push(header.map(h => `"${h}"`).join(','));

    for (let i = 0; i < maxLen; i++) {
        const cols = ZONES.flatMap(zone => {
            const item = (zoneItems[zone.id] || [])[i];
            if (item) {
                const a = (item.addr || '').replace(/"/g, '""');
                const c = (item.code || '').replace(/"/g, '""');
                return [`"${a}"`, `"${c}"`];
            }
            return ['""', '""'];
        });
        lines.push(cols.join(','));
    }

    return lines.join('\n');
}

function openExportModal() {
    const csv = buildCSV();
    document.getElementById('csvOutput').value = csv;
    document.getElementById('exportModal').style.display = 'flex';
}

function copyToClipboard() {
    const csv = buildCSV();
    navigator.clipboard.writeText(csv).then(() => {
        const btn = document.getElementById('copyBtn');
        const orig = btn.textContent;
        btn.textContent = '✅ Copiat!';
        setTimeout(() => { btn.textContent = orig; }, 2000);
    }).catch(() => {
        alert('No s\'ha pogut copiar. Utilitza el botó Exportar CSV.');
    });
}

function downloadCSV() {
    const csv = document.getElementById('csvOutput').value;
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `BikeLogic_rutes_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ─── EVENTS ────────────────────────────────────────────────────────────────
document.getElementById('reloadBtn').addEventListener('click', loadData);
document.getElementById('retrySaveBtn').addEventListener('click', saveToSheet);
window.addEventListener('beforeunload', event => {
    if (dirty || saving) {
        event.preventDefault();
        event.returnValue = '';
    }
});
document.getElementById('exportBtn').addEventListener('click', openExportModal);
document.getElementById('copyBtn').addEventListener('click', copyToClipboard);
document.getElementById('closeExportBtn').addEventListener('click', () => {
    document.getElementById('exportModal').style.display = 'none';
});
document.getElementById('downloadCsvBtn').addEventListener('click', downloadCSV);

// Close modal on overlay click
document.getElementById('exportModal').addEventListener('click', function(e) {
    if (e.target === this) this.style.display = 'none';
});

// ─── BARCODE MODAL ─────────────────────────────────────────────────────────
function showBarcodeModal(code, address) {
    const modal = document.getElementById('barcodeModal');
    const body = document.getElementById('barcodeModalBody');
    const title = document.getElementById('barcodeModalTitle');
    
    body.innerHTML = '';
    title.textContent = address ? `${address}\n${code}` : `Codi: ${code}`;
    
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, code, {
        format: 'CODE128',
        displayValue: true,
        margin: 10,
        width: 2,
        height: 100,
        background: '#ffffff',
        lineColor: '#000000',
    });
    body.appendChild(svg);
    
    modal.classList.add('visible');
}

document.getElementById('closeBarcodeBtn').addEventListener('click', function() {
    document.getElementById('barcodeModal').classList.remove('visible');
});

document.getElementById('barcodeModal').addEventListener('click', function(e) {
    if (e.target === this) {
        this.classList.remove('visible');
    }
});

// ─── DELETE CONFIRMATION MODAL ─────────────────────────────────────────────
let cardToDelete = null;

function showDeleteConfirmModal(address, card) {
    cardToDelete = card;
    document.getElementById('deleteConfirmMessage').textContent = `Estàs segur que vols borrar "${address}"?`;
    document.getElementById('deleteConfirmModal').style.display = 'flex';
}

function closeDeleteConfirmModal() {
    document.getElementById('deleteConfirmModal').style.display = 'none';
    cardToDelete = null;
}

function confirmDelete() {
    if (cardToDelete) {
        cardToDelete.remove();
        syncStateFromDOM();
        scheduleSave();
        closeDeleteConfirmModal();
    }
}

document.getElementById('deleteCancelBtn').addEventListener('click', closeDeleteConfirmModal);
document.getElementById('deleteConfirmBtn').addEventListener('click', confirmDelete);

// Close modal on overlay click
document.getElementById('deleteConfirmModal').addEventListener('click', function(e) {
    if (e.target === this) closeDeleteConfirmModal();
});

// ─── INIT ──────────────────────────────────────────────────────────────────
updateControls();
document.addEventListener('DOMContentLoaded', loadData);
