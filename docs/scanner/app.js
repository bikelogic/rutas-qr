const RUNTIME_CFG = window.BIKELOGIC_CONFIG || {};

// URL pública del Google Sheet en formato CSV (per mostrar les direccions ordenades)
const SHEET_CSV_URL = (RUNTIME_CFG.SHEET_CSV_URL || '').trim();

// ========== CONFIGURACIÓ API EXCESOS ==========
const EXCESOS_API_URL = (RUNTIME_CFG.EXCESOS_API_URL || '').trim();

let sheetData = [];
let isScanning = false;
let lastScannedCode = '';
let scanHistory = [];
let isShowingResult = false;
let html5QrCode = null;

// Sistema de validación - códigos de 10 dígitos se aceptan con menos lecturas
let codeBuffer = [];
const REQUIRED_READS_10_DIGITS = 2; // Solo 2 lecturas para códigos de 10 dígitos
const REQUIRED_READS_OTHER = 3; // 3 lecturas para otros códigos
const CODE_BUFFER_TIMEOUT = 2000;
let bufferResetTimer = null;

// Cargar datos del Google Sheets al iniciar
document.addEventListener('DOMContentLoaded', () => {
    loadSheetData();
    
    // Configurar event listeners para los botones principales
    document.getElementById('startBtn').addEventListener('click', startScanner);
    document.getElementById('stopBtn').addEventListener('click', stopScanner);
    document.getElementById('torchBtn').addEventListener('click', toggleTorch);
    document.getElementById('manualBtn').addEventListener('click', openManualInput);
    document.getElementById('excesoBtn').addEventListener('click', openExcesoModal);
    document.getElementById('deleteExcesoBtn').addEventListener('click', openDeleteExcesoModal);
    document.getElementById('refreshBtn').addEventListener('click', loadSheetData);
    
    // Event listeners para modal manual
    document.getElementById('manualCancelBtn').addEventListener('click', closeManualInput);
    document.getElementById('manualSubmitBtn').addEventListener('click', submitManualCode);
    
    // Event listeners para modal de exceso
    document.getElementById('excesoCancelBtn').addEventListener('click', closeExcesoModal);
    document.getElementById('excesoSubmitBtn').addEventListener('click', submitExceso);
    document.getElementById('excesoScanBtn').addEventListener('click', startExcesoScanner);
    document.getElementById('excesoStopBtn').addEventListener('click', stopExcesoScanner);
    document.getElementById('excesoSearchBtn').addEventListener('click', searchExcesoBarcode);
    document.getElementById('btnDelivery').addEventListener('click', () => selectTipo('DELIVERY'));
    document.getElementById('btnBooking').addEventListener('click', () => selectTipo('BOOKING'));
    
    // Event listeners para modal de borrar exceso
    document.getElementById('deleteExcesoCancelBtn').addEventListener('click', closeDeleteExcesoModal);
    document.getElementById('deleteExcesoSubmitBtn').addEventListener('click', executeDeleteExceso);
    document.getElementById('deleteExcesoScanBtn').addEventListener('click', startDeleteExcesoScanner);
    document.getElementById('deleteExcesoStopBtn').addEventListener('click', stopDeleteExcesoScanner);
    document.getElementById('deleteExcesoSearchBtn').addEventListener('click', confirmDeleteExceso);
});

async function loadSheetData() {
    const statusEl = document.getElementById('status');

    if (!SHEET_CSV_URL) {
        statusEl.textContent = '❌ Falta configurar SHEET_CSV_URL a docs/runtime-config.js';
        statusEl.className = 'status error';
        return;
    }

    statusEl.textContent = '⏳ Cargando datos de Google Sheets...';
    statusEl.className = 'status loading';

    try {
        const response = await fetch(SHEET_CSV_URL);
        if (!response.ok) {
            throw new Error('Error al cargar el CSV');
        }
        const csvText = await response.text();
        
        // Debug: mostrar las primeras líneas del CSV
        console.log('=== CSV RAW (primeras 500 chars) ===');
        console.log(csvText.substring(0, 500));
        
        sheetData = parseCSV(csvText);
        
        statusEl.textContent = `✅ Datos cargados: ${sheetData.length} filas`;
        statusEl.className = 'status success';
        
        document.getElementById('lastUpdate').textContent = 
            `Última actualización: ${new Date().toLocaleString('es-ES')}`;
        
        console.log('=== DATOS PARSEADOS ===');
        console.log('Total filas:', sheetData.length);
        console.log('Primeras 5 filas:', sheetData.slice(0, 5));
        
        // Mostrar todos los valores únicos de la primera columna (para debug)
        const col1Values = sheetData.map(row => row[0]).filter(v => v);
        console.log('Valores columna 1:', col1Values.slice(0, 20));
        
    } catch (error) {
        console.error('Error cargando datos:', error);
        statusEl.textContent = '❌ Error al cargar datos. Intenta recargar.';
        statusEl.className = 'status error';
    }
}

function parseCSV(csvText) {
    const lines = csvText.split('\n');
    const data = [];
    
    for (let i = 0; i < lines.length; i++) {
        const row = parseCSVLine(lines[i]);
        if (row.length > 0) {
            data.push(row);
        }
    }
    
    return data;
}

function parseCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        
        if (char === '"') {
            inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
            result.push(current.trim());
            current = '';
        } else {
            current += char;
        }
    }
    result.push(current.trim());
    
    return result;
}

function searchInSheet(barcode) {
    const scannedCodeEl = document.getElementById('scannedCode');
    const rowNumEl = document.getElementById('rowNum');
    const colNumEl = document.getElementById('colNum');
    const cellContentEl = document.getElementById('cellContent');
    const statusEl = document.getElementById('status');
    
    scannedCodeEl.textContent = barcode;
    scannedCodeEl.className = 'value searching';
    
    // Normalizar el código de barras (quitar espacios, convertir a string)
    const normalizedBarcode = barcode.toString().trim().toLowerCase();
    
    // Debug: mostrar qué estamos buscando
    console.log('Buscando código:', barcode);
    console.log('Código normalizado:', normalizedBarcode);
    console.log('Total filas en datos:', sheetData.length);
    
    // Columnas de códigos de barras: H=7, K=10, N=13, Q=16 (índices 0-based)
    const columnasCodigos = [7, 10, 13, 16]; // H, K, N, Q
    // Columnas de direcciones: G=6, J=9, M=12, P=15
    const columnasDirecciones = {
        7: 6,   // H (códigos Indust) -> G (direcciones Indust)
        10: 9,   // K (códigos Centre) -> J (direcciones Centre)
        13: 12, // N (códigos Mirasol) -> M (direcciones Mirasol)
        16: 15  // Q (códigos sin_zona) -> P (direcciones sin_zona)
    };
    const coloresColumnas = {
        7: '#6366f1',   // H = Índigo (Indust/Fàbriques)
        10: '#f59e0b',   // K = Ámbar (Centre)
        13: '#10b981',  // N = Verde (Mirasol)
        16: '#ef4444'   // Q = Rojo (sin_zona/Altres)
    };
    const nombresZonas = {
        7: 'Fàbriques',
        10: 'Centre',
        13: 'Mirasol',
        16: 'Altres'
    };
    
    // Buscar solo en las columnas de códigos de barras (H, K, N, Q)
    for (let rowIndex = 0; rowIndex < sheetData.length; rowIndex++) {
        const row = sheetData[rowIndex];
        
        for (const colIndex of columnasCodigos) {
            if (colIndex >= row.length) continue;
            
            const cellValue = row[colIndex].toString().trim();
            if (!cellValue) continue;
            
            const normalizedCell = cellValue.toLowerCase();
            
            // Múltiples estrategias de búsqueda (el código puede estar separado por comas)
            const codigos = normalizedCell.split(',').map(c => c.trim());
            const encontrado = codigos.some(codigo => {
                const exactMatch = codigo === normalizedBarcode;
                const codigoContainsBarcode = codigo.includes(normalizedBarcode);
                const barcodeContainsCodigo = normalizedBarcode.includes(codigo) && codigo.length > 3;
                const numericMatch = parseInt(normalizedBarcode) === parseInt(codigo) && !isNaN(parseInt(normalizedBarcode));
                return exactMatch || codigoContainsBarcode || barcodeContainsCodigo || numericMatch;
            });
            
            if (encontrado) {
                // ¡Encontrado! - Mostrar número de fila -1 (porque la fila 1 es cabecera)
                const displayRow = rowIndex; // rowIndex ya es 0-based, la fila 2 del sheet es rowIndex 1
                const displayCol = getColumnLetter(colIndex + 1);
                const color = coloresColumnas[colIndex];
                const zona = nombresZonas[colIndex];
                
                // Obtener la dirección de la columna correspondiente
                const colDireccion = columnasDirecciones[colIndex];
                const direccion = row[colDireccion] ? row[colDireccion].toString().trim() : 'Dirección no disponible';
                
                // Mostrar el número de fila con el color correspondiente
                rowNumEl.textContent = displayRow;
                rowNumEl.style.color = color;
                colNumEl.textContent = zona;
                colNumEl.style.color = color;
                scannedCodeEl.className = 'value found';
                scannedCodeEl.style.color = color;
                
                cellContentEl.innerHTML = `✅ <strong>${zona}</strong> - Posición ${displayRow}<div class="address-info">📍 ${direccion}</div>`;
                cellContentEl.style.display = 'block';
                cellContentEl.style.color = color;
                
                statusEl.textContent = `✅ ${zona} - Posición ${displayRow}`;
                statusEl.className = 'status success';
                statusEl.style.color = color;
                
                // Añadir al historial con la dirección
                addToHistory(barcode, displayRow, zona, color, direccion);
                
                // Vibrar para feedback (patrón de éxito)
                if (navigator.vibrate) {
                    navigator.vibrate([100, 50, 100, 50, 200]);
                }
                
                // Bloquear nuevos escaneos por 3 segundos para que se vea el resultado
                isShowingResult = true;
                setTimeout(() => {
                    isShowingResult = false;
                    statusEl.textContent = '🔍 Escaneando... Apunta al código de barras';
                    statusEl.className = 'status success';
                    statusEl.style.color = '';
                }, 3000);
                
                console.log('¡Encontrado en fila', displayRow, 'zona', zona);
                return true;
            }
        }
    }
    
    // No encontrado - Mostrar debug info
    console.log('No encontrado. Mostrando primeras 5 filas de datos:');
    sheetData.slice(0, 5).forEach((row, i) => {
        console.log(`Fila ${i + 1}:`, row);
    });
    
    rowNumEl.textContent = '-';
    rowNumEl.style.color = '';
    colNumEl.textContent = '-';
    colNumEl.style.color = '';
    scannedCodeEl.className = 'value not-found';
    scannedCodeEl.style.color = '';
    cellContentEl.innerHTML = `❌ Código "${barcode}" no encontrado<br><small>Datos cargados: ${sheetData.length} filas</small>`;
    cellContentEl.style.display = 'block';
    cellContentEl.style.color = '';
    
    statusEl.textContent = `❌ Código no encontrado`;
    statusEl.className = 'status error';
    statusEl.style.color = '';
    
    // NO agregar al historial cuando no se encuentra
    
    // Vibrar para feedback (patrón de error)
    if (navigator.vibrate) {
        navigator.vibrate([200, 100, 200]);
    }
    
    // Bloquear nuevos escaneos por 3 segundos
    isShowingResult = true;
    setTimeout(() => {
        isShowingResult = false;
        statusEl.textContent = '🔍 Escaneando... Apunta al código de barras';
        statusEl.className = 'status success';
    }, 3000);
    
    return false;
}

function getColumnLetter(colNum) {
    let letter = '';
    while (colNum > 0) {
        const remainder = (colNum - 1) % 26;
        letter = String.fromCharCode(65 + remainder) + letter;
        colNum = Math.floor((colNum - 1) / 26);
    }
    return letter;
}

function addToHistory(code, row, zona, color = '#00ff88', direccion = '') {
    const historyList = document.getElementById('historyList');
    
    // Limpiar mensaje inicial si es el primer escaneo
    if (scanHistory.length === 0) {
        historyList.innerHTML = '';
    }
    
    scanHistory.unshift({ code, row, zona, color, direccion, time: new Date() });
    
    // Mantener solo los últimos 10
    if (scanHistory.length > 10) {
        scanHistory.pop();
    }
    
    // Renderizar historial - solo mostrar encontrados
    historyList.innerHTML = scanHistory.map(item => `
        <div class="history-item">
            <div>
                <div class="code" style="font-weight: 600; margin-bottom: 4px;">${item.code}</div>
                <div style="font-size: 0.85rem; opacity: 0.8;">${item.direccion}</div>
            </div>
            <span class="pos" style="color: ${item.color}; font-weight: 600;">${item.zona} - ${item.row}</span>
        </div>
    `).join('');
}

function startScanner() {
    if (isScanning) return;
    
    const statusEl = document.getElementById('status');
    statusEl.textContent = '📷 Iniciando cámara...';
    statusEl.className = 'status loading';

    // Crear instancia de html5-qrcode
    html5QrCode = new Html5Qrcode("interactive");
    
    const config = {
        fps: 20,
        // Sin qrbox - escanea toda la imagen para mayor flexibilidad
        aspectRatio: 1.777778,
        formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E
        ],
        experimentalFeatures: {
            useBarCodeDetectorIfSupported: true
        },
        rememberLastUsedCamera: true,
        disableFlip: false
    };

    html5QrCode.start(
        { facingMode: "environment" },
        config,
        onScanSuccess,
        onScanFailure
    ).then(() => {
        isScanning = true;
        document.getElementById('startBtn').disabled = true;
        document.getElementById('stopBtn').disabled = false;
        document.getElementById('scanLine').style.display = 'block';
        statusEl.textContent = '🔍 Escaneando... Apunta al código de barras';
        statusEl.className = 'status success';
        
        // Inicializar el track de video para la linterna después de un breve delay
        setTimeout(() => {
            initTorchSupport();
        }, 500);
    }).catch((err) => {
        console.error('Error iniciando cámara:', err);
        statusEl.textContent = '❌ Error al acceder a la cámara. Permite el acceso.';
        statusEl.className = 'status error';
    });
}

// Inicializar soporte de linterna
function initTorchSupport() {
    try {
        const videoElement = document.querySelector('#interactive video');
        if (videoElement && videoElement.srcObject) {
            videoTrack = videoElement.srcObject.getVideoTracks()[0];
            
            if (videoTrack) {
                const capabilities = videoTrack.getCapabilities ? videoTrack.getCapabilities() : {};
                console.log('Track de video obtenido:', videoTrack.label);
                console.log('Capacidades:', JSON.stringify(capabilities));
                
                // Habilitar botón de linterna
                document.getElementById('torchBtn').disabled = false;
                
                if (capabilities.torch) {
                    console.log('✅ Linterna soportada');
                } else {
                    console.log('⚠️ Torch no reportado en capacidades');
                }
            }
        } else {
            console.log('Video element no encontrado, reintentando...');
            setTimeout(initTorchSupport, 300);
        }
    } catch (err) {
        console.error('Error inicializando linterna:', err);
    }
}

function onScanSuccess(decodedText, decodedResult) {
    // Evitar escaneos mientras se muestra el resultado
    if (isShowingResult) return;
    
    // Limpiar código
    const cleanCode = decodedText.replace(/[^0-9A-Za-z]/g, '');
    
    // Solo aceptar códigos de exactamente 10 dígitos numéricos
    const is10Digits = /^\d{10}$/.test(cleanCode);
    
    if (!is10Digits) {
        // Ignorar códigos que no sean exactamente 10 dígitos
        console.log(`Código ignorado: ${cleanCode} (longitud: ${cleanCode.length}, debe ser 10 dígitos)`);
        return;
    }
    
    console.log(`Detectado: ${cleanCode} (${cleanCode.length} chars, válido)`);
    
    // Procesar código válido de 10 dígitos
    addToCodeBuffer(cleanCode, true);
}

function onScanFailure(error) {
    // Ignorar errores de escaneo silenciosamente (ocurren constantemente mientras busca)
}

// Sistema de validación con múltiples lecturas
function addToCodeBuffer(code, is10Digits) {
    if (bufferResetTimer) {
        clearTimeout(bufferResetTimer);
    }
    
    codeBuffer.push(code);
    
    // Límite del buffer
    if (codeBuffer.length > 10) {
        codeBuffer = codeBuffer.slice(-10);
    }
    
    // Contar ocurrencias
    const counts = {};
    codeBuffer.forEach(c => {
        counts[c] = (counts[c] || 0) + 1;
    });
    
    // Determinar cuántas lecturas se requieren
    const requiredReads = is10Digits ? REQUIRED_READS_10_DIGITS : REQUIRED_READS_OTHER;
    
    // Buscar código validado
    for (const [detectedCode, count] of Object.entries(counts)) {
        const isThisCode10Digits = /^\d{10}$/.test(detectedCode);
        const threshold = isThisCode10Digits ? REQUIRED_READS_10_DIGITS : REQUIRED_READS_OTHER;
        
        if (count >= threshold && detectedCode !== lastScannedCode) {
            console.log(`✅ Código validado: ${detectedCode} (${count}/${threshold} lecturas)`);
            
            lastScannedCode = detectedCode;
            codeBuffer = [];
            
            searchInSheet(detectedCode);
            
            setTimeout(() => {
                lastScannedCode = '';
            }, 3000);
            return;
        }
    }
    
    // Mostrar progreso
    const maxCount = Math.max(...Object.values(counts));
    const maxCode = Object.keys(counts).find(k => counts[k] === maxCount);
    const isMax10 = /^\d{10}$/.test(maxCode);
    const threshold = isMax10 ? REQUIRED_READS_10_DIGITS : REQUIRED_READS_OTHER;
    
    if (maxCount >= 1) {
        const statusEl = document.getElementById('status');
        const progress = Math.round((maxCount / threshold) * 100);
        statusEl.textContent = `🔍 Detectando: ${maxCode} (${Math.min(progress, 99)}%)`;
    }
    
    bufferResetTimer = setTimeout(() => {
        if (codeBuffer.length > 0) {
            console.log('Buffer reseteado');
            codeBuffer = [];
            const statusEl = document.getElementById('status');
            if (!isShowingResult) {
                statusEl.textContent = '🔍 Escaneando... Apunta al código de barras';
            }
        }
    }, CODE_BUFFER_TIMEOUT);
}

function stopScanner() {
    if (!isScanning || !html5QrCode) return;
    
    // Apagar linterna si está encendida
    if (isTorchOn) {
        isTorchOn = false;
        document.getElementById('torchBtn').classList.remove('torch-on');
    }
    videoTrack = null;
    
    html5QrCode.stop().then(() => {
        isScanning = false;
        html5QrCode = null;
        
        document.getElementById('startBtn').disabled = false;
        document.getElementById('stopBtn').disabled = true;
        document.getElementById('torchBtn').disabled = true;
        document.getElementById('torchBtn').classList.remove('torch-on');
        document.getElementById('scanLine').style.display = 'none';
        
        const statusEl = document.getElementById('status');
        statusEl.textContent = 'Cámara detenida. Presiona "Iniciar Cámara" para continuar.';
        statusEl.className = 'status';
    }).catch(err => {
        console.error('Error deteniendo cámara:', err);
    });
}

// Función para activar/desactivar la linterna
let isTorchOn = false;
let videoTrack = null;

async function toggleTorch() {
    if (!isScanning) {
        console.log('Cámara no activa');
        return;
    }
    
    const torchBtn = document.getElementById('torchBtn');
    
    // Si no tenemos el track, intentar obtenerlo
    if (!videoTrack) {
        const videoElement = document.querySelector('#interactive video');
        if (videoElement && videoElement.srcObject) {
            videoTrack = videoElement.srcObject.getVideoTracks()[0];
        }
    }
    
    if (!videoTrack) {
        console.error('No se pudo obtener el track de video');
        return;
    }
    
    try {
        // Toggle el estado
        const newTorchState = !isTorchOn;
        
        console.log('Intentando poner linterna:', newTorchState);
        
        // Aplicar el constraint
        await videoTrack.applyConstraints({
            advanced: [{ torch: newTorchState }]
        });
        
        isTorchOn = newTorchState;
        torchBtn.classList.toggle('torch-on', isTorchOn);
        console.log('✅ Linterna:', isTorchOn ? 'ENCENDIDA' : 'APAGADA');
        
    } catch (err) {
        console.error('Error controlando linterna:', err.name, err.message);
        
        // Verificar capacidades
        if (videoTrack.getCapabilities) {
            const caps = videoTrack.getCapabilities();
            console.log('Capacidades torch:', caps.torch);
        }
    }
}

// Limpiar al cerrar
window.addEventListener('beforeunload', () => {
    if (isScanning && html5QrCode) {
        html5QrCode.stop();
    }
});

// ========== ENTRADA MANUAL DE CÓDIGO DE BARRAS ==========

function openManualInput() {
    const modal = document.getElementById('manualModal');
    const input = document.getElementById('manualCodeInput');
    modal.style.display = 'flex';
    input.value = '';
    input.focus();
}

function closeManualInput() {
    const modal = document.getElementById('manualModal');
    modal.style.display = 'none';
}

function submitManualCode() {
    const input = document.getElementById('manualCodeInput');
    const code = input.value.trim();
    
    if (code.length === 0) {
        input.style.borderColor = '#ef4444';
        input.placeholder = 'Introduce un código válido';
        setTimeout(() => {
            input.style.borderColor = '';
            input.placeholder = 'Ej: 1234567890';
        }, 2000);
        return;
    }
    
    // Validar longitud 10
    if (code.length !== 10 || !/^\d{10}$/.test(code)) {
        input.style.borderColor = '#ef4444';
        input.placeholder = 'El código debe tener 10 dígitos';
        setTimeout(() => {
            input.style.borderColor = '';
            input.placeholder = 'Ej: 1234567890';
        }, 2000);
        return;
    }
    
    // Cerrar modal
    closeManualInput();
    
    // Buscar el código
    console.log('Búsqueda manual:', code);
    searchInSheet(code);
}

// Cerrar modal con Escape o clic fuera
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeManualInput();
    }
    if (e.key === 'Enter' && document.getElementById('manualModal').style.display === 'flex') {
        submitManualCode();
    }
});

document.addEventListener('click', (e) => {
    const modal = document.getElementById('manualModal');
    if (e.target === modal) {
        closeManualInput();
    }
    const excesoModal = document.getElementById('excesoModal');
    if (e.target === excesoModal) {
        closeExcesoModal();
    }
});

// ========== FUNCIONALIDAD EXCESO DE PESO/VOLUMEN ==========

let excesoHtml5QrCode = null;
let excesoScanning = false;
let excesoData = {
    barcode: '',
    pcs: '',
    customer: '',
    tipo: 'DELIVERY'
};

function openExcesoModal() {
    const modal = document.getElementById('excesoModal');
    modal.style.display = 'flex';
    resetExcesoForm();
}

function closeExcesoModal() {
    const modal = document.getElementById('excesoModal');
    modal.style.display = 'none';
    stopExcesoScanner();
    resetExcesoForm();
}

function resetExcesoForm() {
    // Reset paso 1
    document.getElementById('excesoBarcode').value = '';
    document.getElementById('excesoBarcodeResult').style.display = 'none';
    
    // Reset paso 2
    document.getElementById('excesoStep2').style.display = 'none';
    document.getElementById('excesoPeso').value = '';
    document.getElementById('excesoLargo').value = '';
    document.getElementById('excesoAncho').value = '';
    document.getElementById('excesoAlto').value = '';
    
    // Reset campos manuales
    document.getElementById('excesoManualPcs').value = '';
    document.getElementById('excesoManualCustomer').value = '';
    document.getElementById('excesoManualFields').style.display = 'none';
    document.querySelector('.exceso-info-found').style.display = 'block';
    
    // Reset tipo
    selectTipo('DELIVERY');
    
    // Reset status
    document.getElementById('excesoStatus').style.display = 'none';
    
    // Deshabilitar botón submit
    document.getElementById('excesoSubmitBtn').disabled = true;
    
    // Reset data
    excesoData = {
        barcode: '',
        pcs: '',
        customer: '',
        tipo: 'DELIVERY'
    };
}

function selectTipo(tipo) {
    excesoData.tipo = tipo;
    
    const btnDelivery = document.getElementById('btnDelivery');
    const btnBooking = document.getElementById('btnBooking');
    
    if (tipo === 'DELIVERY') {
        btnDelivery.classList.add('active');
        btnBooking.classList.remove('active');
    } else {
        btnDelivery.classList.remove('active');
        btnBooking.classList.add('active');
    }
}

async function startExcesoScanner() {
    if (excesoScanning) return;
    
    document.getElementById('excesoScanBtn').style.display = 'none';
    document.getElementById('excesoStopBtn').style.display = 'block';
    
    excesoHtml5QrCode = new Html5Qrcode("excesoScanner");
    
    const config = {
        fps: 15,
        aspectRatio: 2.0,
        formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E
        ]
    };
    
    try {
        await excesoHtml5QrCode.start(
            { facingMode: "environment" },
            config,
            (decodedText) => {
                const cleanCode = decodedText.replace(/[^0-9A-Za-z]/g, '');
                // Validar que sea exactamente 10 dígitos
                if (/^\d{10}$/.test(cleanCode)) {
                    document.getElementById('excesoBarcode').value = cleanCode;
                    stopExcesoScanner();
                    searchExcesoBarcode();
                }
            },
            () => {} // Ignorar errores de escaneo
        );
        excesoScanning = true;
    } catch (err) {
        console.error('Error iniciando escáner exceso:', err);
        document.getElementById('excesoScanBtn').style.display = 'block';
        document.getElementById('excesoStopBtn').style.display = 'none';
    }
}

async function stopExcesoScanner() {
    if (!excesoScanning || !excesoHtml5QrCode) return;
    
    try {
        await excesoHtml5QrCode.stop();
    } catch (e) {
        console.log('Error parando escáner:', e);
    }
    
    excesoScanning = false;
    excesoHtml5QrCode = null;
    
    document.getElementById('excesoScanBtn').style.display = 'block';
    document.getElementById('excesoStopBtn').style.display = 'none';
}

async function searchExcesoBarcode() {
    const barcode = document.getElementById('excesoBarcode').value.trim();
    const resultEl = document.getElementById('excesoBarcodeResult');
    
    if (!barcode) {
        resultEl.textContent = '❌ Introdueix un codi de barres';
        resultEl.className = 'barcode-result error';
        resultEl.style.display = 'block';
        return;
    }
    
    // Validar longitud 10
    if (barcode.length !== 10 || !/^\d{10}$/.test(barcode)) {
        resultEl.textContent = '❌ El codi ha de tenir 10 dígits';
        resultEl.className = 'barcode-result error';
        resultEl.style.display = 'block';
        
        // Vibrar error
        if (navigator.vibrate) {
            navigator.vibrate([200, 100, 200]);
        }
        return;
    }
    
    resultEl.textContent = '⏳ Buscant...';
    resultEl.className = 'barcode-result loading';
    resultEl.style.display = 'block';
    
    // Buscar localment al CSV ja carregat (columna A=codi, B=PCS, C=Customer)
    const result = searchBarcodeInLocalData(barcode);
    
    if (result.found) {
        // Codi trobat localment
        excesoData.barcode = result.barcode;
        excesoData.pcs = result.pcs;
        excesoData.customer = result.customer;
        
        resultEl.textContent = '✅ Codi trobat!';
        resultEl.className = 'barcode-result success';
        
        // Mostrar pas 2 amb dades trobades
        document.getElementById('excesoFoundCode').textContent = result.barcode;
        document.getElementById('excesoFoundPcs').textContent = result.pcs || '-';
        document.getElementById('excesoFoundCustomer').textContent = result.customer || '-';
        
        // Ocultar camps manuals i mostrar info trobada
        document.getElementById('excesoManualFields').style.display = 'none';
        document.querySelector('.exceso-info-found').style.display = 'block';
        
        document.getElementById('excesoStep2').style.display = 'block';
        document.getElementById('excesoSubmitBtn').disabled = false;
        
        // Vibrar èxit
        if (navigator.vibrate) {
            navigator.vibrate([100, 50, 100]);
        }
    } else {
        // Codi NO trobat - permetre entrada manual
        excesoData.barcode = barcode;
        excesoData.pcs = '';  // Es omplirà manualment
        excesoData.customer = '';  // Es omplirà manualment
        
        resultEl.textContent = '⚠️ Codi no trobat - Introdueix dades manualment';
        resultEl.className = 'barcode-result warning';
        
        // Mostrar camps manuals i ocultar info trobada
        document.getElementById('excesoFoundCode').textContent = barcode;
        document.querySelector('.exceso-info-found').style.display = 'none';
        document.getElementById('excesoManualFields').style.display = 'block';
        
        // Netejar camps manuals
        document.getElementById('excesoManualPcs').value = '';
        document.getElementById('excesoManualCustomer').value = '';
        
        document.getElementById('excesoStep2').style.display = 'block';
        document.getElementById('excesoSubmitBtn').disabled = false;
        
        // Vibrar advertència
        if (navigator.vibrate) {
            navigator.vibrate([200, 100, 200]);
        }
    }
}

/**
 * Busca un codi de barres a les dades locals (CSV carregat)
 * Columna A (índex 0) = Codi de barres
 * Columna B (índex 1) = PCS
 * Columna C (índex 2) = Customer
 */
function searchBarcodeInLocalData(barcode) {
    if (!sheetData || sheetData.length === 0) {
        return { found: false, error: 'No hi ha dades carregades' };
    }
    
    const normalizedBarcode = barcode.toString().trim().toLowerCase();
    
    // Buscar a partir de la fila 1 (índex 1, perquè la 0 és capçalera)
    for (let i = 1; i < sheetData.length; i++) {
        const row = sheetData[i];
        if (!row[0]) continue;
        
        const cellValue = row[0].toString().trim();
        const normalizedCell = cellValue.toLowerCase();
        
        // Coincidència exacta
        if (normalizedCell === normalizedBarcode) {
            return {
                found: true,
                barcode: cellValue,
                pcs: row[1] ? row[1].toString().trim() : '',
                customer: row[2] ? row[2].toString().trim() : '',
                row: i + 1
            };
        }
        
        // Buscar si hi ha múltiples codis separats per coma
        if (cellValue.includes(',')) {
            const codigos = normalizedCell.split(',').map(c => c.trim());
            if (codigos.includes(normalizedBarcode)) {
                return {
                    found: true,
                    barcode: cellValue,
                    pcs: row[1] ? row[1].toString().trim() : '',
                    customer: row[2] ? row[2].toString().trim() : '',
                    row: i + 1
                };
            }
        }
    }
    
    return { found: false };
}

async function submitExceso() {
    const peso = document.getElementById('excesoPeso').value;
    const largo = document.getElementById('excesoLargo').value;
    const ancho = document.getElementById('excesoAncho').value;
    const alto = document.getElementById('excesoAlto').value;
    const statusEl = document.getElementById('excesoStatus');
    
    // Si los campos manuales están visibles, validarlos y usarlos
    const manualFieldsVisible = getComputedStyle(document.getElementById('excesoManualFields')).display !== 'none';
    if (manualFieldsVisible) {
        const manualPcs = document.getElementById('excesoManualPcs').value.trim();
        const manualCustomer = document.getElementById('excesoManualCustomer').value.trim();
        
        if (!manualPcs || !manualCustomer) {
            statusEl.textContent = '❌ Omple PCS i Customer';
            statusEl.className = 'exceso-status error';
            statusEl.style.display = 'block';
            return;
        }
        
        // Actualizar excesoData con los valores manuales
        excesoData.pcs = manualPcs;
        excesoData.customer = manualCustomer;
    }
    
    // Validar campos de peso y dimensiones
    if (!peso || !largo || !ancho || !alto) {
        statusEl.textContent = '❌ Omple tots els camps';
        statusEl.className = 'exceso-status error';
        statusEl.style.display = 'block';
        return;
    }
    
    statusEl.textContent = '⏳ Afegint excés...';
    statusEl.className = 'exceso-status loading';
    statusEl.style.display = 'block';

    if (!EXCESOS_API_URL) {
        statusEl.textContent = '❌ Falta EXCESOS_API_URL a docs/runtime-config.js';
        statusEl.className = 'exceso-status error';
        return;
    }
    
    // Deshabilitar botón mientras se envía
    document.getElementById('excesoSubmitBtn').disabled = true;
    
    try {
        // Usar FormData per evitar problemes de CORS amb Google Apps Script
        const formData = new URLSearchParams();
        formData.append('action', 'addExceso');
        formData.append('barcode', excesoData.barcode);
        formData.append('pcs', excesoData.pcs);
        formData.append('customer', excesoData.customer);
        formData.append('tipo', excesoData.tipo);
        formData.append('peso', peso);
        formData.append('largo', largo);
        formData.append('ancho', ancho);
        formData.append('alto', alto);
        
        const response = await fetch(EXCESOS_API_URL, {
            method: 'POST',
            body: formData
        });
        
        const responseText = await response.text();
        console.log('Resposta del servidor:', responseText);
        
        let result;
        try {
            result = JSON.parse(responseText);
        } catch (parseError) {
            console.error('Error parsejant JSON:', parseError);
            statusEl.textContent = `❌ Error: Resposta no vàlida del servidor`;
            statusEl.className = 'exceso-status error';
            document.getElementById('excesoSubmitBtn').disabled = false;
            return;
        }
        
        if (result.success) {
            statusEl.textContent = `✅ ${result.message}`;
            statusEl.className = 'exceso-status success';
            
            // Vibrar éxito
            if (navigator.vibrate) {
                navigator.vibrate([100, 50, 100, 50, 200]);
            }
            
            // Cerrar modal después de 2 segundos
            setTimeout(() => {
                closeExcesoModal();
            }, 2000);
        } else {
            statusEl.textContent = `❌ ${result.error || 'Error desconegut'}`;
            statusEl.className = 'exceso-status error';
            document.getElementById('excesoSubmitBtn').disabled = false;
        }
    } catch (error) {
        console.error('Error enviando exceso:', error);
        statusEl.textContent = '❌ Error de connexió';
        statusEl.className = 'exceso-status error';
        document.getElementById('excesoSubmitBtn').disabled = false;
    }
}

// Manejar Enter en el input de exceso
document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        const excesoModal = document.getElementById('excesoModal');
        if (excesoModal.style.display === 'flex') {
            if (document.activeElement.id === 'excesoBarcode') {
                e.preventDefault();
                searchExcesoBarcode();
            }
        }
        const deleteExcesoModal = document.getElementById('deleteExcesoModal');
        if (deleteExcesoModal.style.display === 'flex') {
            if (document.activeElement.id === 'deleteExcesoBarcode') {
                e.preventDefault();
                confirmDeleteExceso();
            }
        }
    }
});

// ========== FUNCIONALIDAD BORRAR EXCESO ==========

let deleteExcesoHtml5QrCode = null;
let deleteExcesoScanning = false;
let deleteExcesoBarcode = '';

function openDeleteExcesoModal() {
    const modal = document.getElementById('deleteExcesoModal');
    modal.style.display = 'flex';
    resetDeleteExcesoForm();
}

function closeDeleteExcesoModal() {
    const modal = document.getElementById('deleteExcesoModal');
    modal.style.display = 'none';
    stopDeleteExcesoScanner();
    resetDeleteExcesoForm();
}

function resetDeleteExcesoForm() {
    document.getElementById('deleteExcesoBarcode').value = '';
    document.getElementById('deleteExcesoStatus').style.display = 'none';
    document.getElementById('deleteExcesoSubmitBtn').disabled = true;
    deleteExcesoBarcode = '';
}

async function startDeleteExcesoScanner() {
    if (deleteExcesoScanning) return;
    
    document.getElementById('deleteExcesoScanBtn').style.display = 'none';
    document.getElementById('deleteExcesoStopBtn').style.display = 'block';
    
    deleteExcesoHtml5QrCode = new Html5Qrcode("deleteExcesoScanner");
    
    const config = {
        fps: 15,
        aspectRatio: 2.0,
        formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E
        ]
    };
    
    try {
        await deleteExcesoHtml5QrCode.start(
            { facingMode: "environment" },
            config,
            (decodedText) => {
                const cleanCode = decodedText.replace(/[^0-9A-Za-z]/g, '');
                // Validar que sea exactamente 10 dígitos
                if (/^\d{10}$/.test(cleanCode)) {
                    document.getElementById('deleteExcesoBarcode').value = cleanCode;
                    stopDeleteExcesoScanner();
                    confirmDeleteExceso();
                }
            },
            () => {} // Ignorar errores de escaneo
        );
        deleteExcesoScanning = true;
    } catch (err) {
        console.error('Error iniciando escáner borrar exceso:', err);
        document.getElementById('deleteExcesoScanBtn').style.display = 'block';
        document.getElementById('deleteExcesoStopBtn').style.display = 'none';
    }
}

async function stopDeleteExcesoScanner() {
    if (!deleteExcesoScanning || !deleteExcesoHtml5QrCode) return;
    
    try {
        await deleteExcesoHtml5QrCode.stop();
    } catch (e) {
        console.log('Error parando escáner:', e);
    }
    
    deleteExcesoScanning = false;
    deleteExcesoHtml5QrCode = null;
    
    document.getElementById('deleteExcesoScanBtn').style.display = 'block';
    document.getElementById('deleteExcesoStopBtn').style.display = 'none';
}

function confirmDeleteExceso() {
    const barcode = document.getElementById('deleteExcesoBarcode').value.trim();
    const statusEl = document.getElementById('deleteExcesoStatus');
    
    if (!barcode) {
        statusEl.textContent = '❌ Introdueix un codi de barres';
        statusEl.className = 'exceso-status error';
        statusEl.style.display = 'block';
        document.getElementById('deleteExcesoSubmitBtn').disabled = true;
        return;
    }
    
    // Validar longitud 10
    if (barcode.length !== 10 || !/^\d{10}$/.test(barcode)) {
        statusEl.textContent = '❌ El codi ha de tenir 10 dígits';
        statusEl.className = 'exceso-status error';
        statusEl.style.display = 'block';
        document.getElementById('deleteExcesoSubmitBtn').disabled = true;
        
        // Vibrar error
        if (navigator.vibrate) {
            navigator.vibrate([200, 100, 200]);
        }
        return;
    }
    
    deleteExcesoBarcode = barcode;
    statusEl.textContent = `⚠️ S'esborrarà l'excés amb codi: ${barcode}`;
    statusEl.className = 'exceso-status warning';
    statusEl.style.display = 'block';
    document.getElementById('deleteExcesoSubmitBtn').disabled = false;
    
    // Vibrar para feedback
    if (navigator.vibrate) {
        navigator.vibrate([100]);
    }
}

async function executeDeleteExceso() {
    if (!deleteExcesoBarcode) {
        return;
    }
    
    const statusEl = document.getElementById('deleteExcesoStatus');
    const submitBtn = document.getElementById('deleteExcesoSubmitBtn');
    
    statusEl.textContent = '⏳ Esborrant excés...';
    statusEl.className = 'exceso-status loading';
    statusEl.style.display = 'block';
    submitBtn.disabled = true;

    if (!EXCESOS_API_URL) {
        statusEl.textContent = '❌ Falta EXCESOS_API_URL a docs/runtime-config.js';
        statusEl.className = 'exceso-status error';
        submitBtn.disabled = false;
        return;
    }
    
    try {
        const formData = new URLSearchParams();
        formData.append('action', 'deleteExceso');
        formData.append('barcode', deleteExcesoBarcode);
        
        const response = await fetch(EXCESOS_API_URL, {
            method: 'POST',
            body: formData
        });
        
        const responseText = await response.text();
        console.log('Resposta del servidor (delete):', responseText);
        
        let result;
        try {
            result = JSON.parse(responseText);
        } catch (parseError) {
            console.error('Error parsejant JSON:', parseError);
            statusEl.textContent = '❌ Error: Resposta no vàlida del servidor';
            statusEl.className = 'exceso-status error';
            submitBtn.disabled = false;
            return;
        }
        
        if (result.success) {
            statusEl.textContent = `✅ ${result.message}`;
            statusEl.className = 'exceso-status success';
            
            // Vibrar éxito
            if (navigator.vibrate) {
                navigator.vibrate([100, 50, 100, 50, 200]);
            }
            
            // Cerrar modal después de 2 segundos
            setTimeout(() => {
                closeDeleteExcesoModal();
            }, 2000);
        } else {
            statusEl.textContent = `❌ ${result.error || 'Error desconegut'}`;
            statusEl.className = 'exceso-status error';
            submitBtn.disabled = false;
            
            // Vibrar error
            if (navigator.vibrate) {
                navigator.vibrate([200, 100, 200]);
            }
        }
    } catch (error) {
        console.error('Error borrando exceso:', error);
        statusEl.textContent = '❌ Error de connexió';
        statusEl.className = 'exceso-status error';
        submitBtn.disabled = false;
    }
}

// Cerrar modal delete con clic fuera
document.addEventListener('click', (e) => {
    const deleteModal = document.getElementById('deleteExcesoModal');
    if (e.target === deleteModal) {
        closeDeleteExcesoModal();
    }
});
