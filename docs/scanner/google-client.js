const scannerGoogle = (() => {
    const config = window.BIKELOGIC_CONFIG || {};
    const sessions = new Map();

    function authorize(clientId, session) {
        if (session.token?.expiresAt > Date.now()) return Promise.resolve(session.token.value);
        if (session.pending) return session.pending;
        session.pending = bikeGoogleAuth.requestToken(clientId).then(token => {
            session.token = token;
            return token.value;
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
            if (session.token?.value === credential) session.token = null;
            throw new Error('La sessió de Google ja no és vàlida. Torna a connectar.');
        }
        if (response.status === 403) {
            if (session.token?.value === credential) {
                session.token = null;
                bikeGoogleAuth.forget(clientId);
            }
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
            if (result.status === 'forbidden' && session.token?.value === credential) {
                session.token = null;
                bikeGoogleAuth.forget(clientId);
            }
            if (request.action === 'loadScanner' && result.message === 'Cal enviar les quatre zones i el seu ordre original.') {
                throw new Error(`L’executable de rutes (…${deploymentId.slice(-8)}) no reconeix loadScanner. Revisa la versió desplegada a Apps Script.`);
            }
            throw new Error(result.message || 'No s’ha pogut completar l’operació.');
        }
        if (session.token?.value === credential) bikeGoogleAuth.remember(clientId);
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
