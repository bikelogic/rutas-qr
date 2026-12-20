// Les credencials OAuth només es conserven a la memòria de la pàgina.
const scannerGoogle = (() => {
    const config = window.BIKELOGIC_CONFIG || {};
    const scopes = [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/userinfo.email',
    ];
    const sessions = new Map();

    function authorize(clientId, session) {
        if (session.token && session.expiresAt > Date.now()) return Promise.resolve(session.token);
        if (session.pending) return session.pending;
        const oauth = window.google?.accounts?.oauth2;
        if (!oauth) return Promise.reject(new Error('No s’ha pogut carregar la connexió amb Google.'));

        session.pending = new Promise((resolve, reject) => {
            const failed = () => reject(new Error('Connexió amb Google incompleta. Revisa els permisos i torna-ho a provar.'));
            oauth.initTokenClient({
                client_id: clientId,
                scope: scopes.join(' '),
                include_granted_scopes: false,
                error_callback({ type } = {}) {
                    if (type === 'popup_failed_to_open') {
                        reject(new Error('El navegador no ha pogut obrir la finestra de Google. Permet les finestres emergents i torna-ho a provar.'));
                    } else if (type === 'popup_closed') {
                        reject(new Error('La finestra de Google s’ha tancat abans d’acabar la connexió.'));
                    } else {
                        failed();
                    }
                },
                callback(result) {
                    if (!result.access_token || !oauth.hasGrantedAllScopes(result, ...scopes)) {
                        failed();
                        return;
                    }
                    session.token = result.access_token;
                    session.expiresAt = Date.now() + Number(result.expires_in) * 1000;
                    resolve(session.token);
                },
            }).requestAccessToken({ prompt: 'select_account' });
        }).finally(() => { session.pending = null; });
        return session.pending;
    }

    async function run(prefix, functionName, request) {
        const clientId = (config[`${prefix}_GOOGLE_CLIENT_ID`] || '').trim();
        const deploymentId = (config[`${prefix}_SCRIPT_DEPLOYMENT_ID`] || '').trim();
        if (!clientId || !deploymentId) {
            throw new Error(`Falta configurar la connexió ${prefix} a runtime-config.js.`);
        }
        if (!sessions.has(clientId)) sessions.set(clientId, {});
        const session = sessions.get(clientId);
        const credential = await authorize(clientId, session);
        const response = await fetch(
            `https://script.googleapis.com/v1/scripts/${encodeURIComponent(deploymentId)}:run`,
            {
                method: 'POST',
                cache: 'no-store',
                headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ function: functionName, parameters: [request] }),
            },
        ).catch(() => {
            throw new Error('No s’ha pogut contactar amb Apps Script. Revisa la connexió i torna-ho a provar.');
        });
        if (response.status === 401) {
            if (session.token === credential) session.token = null;
            throw new Error('La sessió de Google ja no és vàlida. Torna a connectar.');
        }
        if (response.status === 403) {
            if (session.token === credential) session.token = null;
            throw new Error('Google ha denegat l’accés (HTTP 403). Revisa el compte i el desplegament.');
        }
        if (response.status === 429) throw new Error('Google ha limitat les peticions (HTTP 429). Torna-ho a provar més tard.');
        if (!response.ok) throw new Error(`Google no ha confirmat l’operació (HTTP ${response.status}).`);

        const operation = await response.json().catch(() => null);
        const result = operation?.response?.result;
        if (operation?.done !== true || operation.error || typeof result?.ok !== 'boolean') {
            throw new Error('Apps Script no ha confirmat l’operació.');
        }
        if (!result.ok) {
            if (result.status === 'forbidden' && session.token === credential) session.token = null;
            if (request.action === 'loadScanner' && result.message === 'Cal enviar les quatre zones i el seu ordre original.') {
                throw new Error(`L’executable de rutes (…${deploymentId.slice(-8)}) no reconeix loadScanner. Revisa la versió desplegada a Apps Script.`);
            }
            throw new Error(result.message || 'No s’ha pogut completar l’operació.');
        }
        return result;
    }

    return {
        async loadRoutes() {
            const result = await run('REORDER', 'reorderRoutes', { action: 'loadScanner' });
            if (!Array.isArray(result.rows)) throw new Error('Revisa que el desplegament del reordenador sigui l’última versió.');
            return result.rows;
        },
        updateExcess(request) { return run('EXCESOS', 'manageExcess', request); },
    };
})();
