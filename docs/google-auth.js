// Només es desa la preferència de connexió. Els tokens es queden en memòria.
const bikeGoogleAuth = (() => {
    const scopes = [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/userinfo.email',
    ];
    const storageKey = clientId => `bikelogic:google-connected:${clientId}`;

    function wasConnected(clientId) {
        try {
            return window.localStorage.getItem(storageKey(clientId)) === '1';
        } catch {
            return false;
        }
    }

    function remember(clientId) {
        try { window.localStorage.setItem(storageKey(clientId), '1'); } catch { /* mode privat */ }
    }

    function forget(clientId) {
        try { window.localStorage.removeItem(storageKey(clientId)); } catch { /* mode privat */ }
    }

    async function requestToken(clientId) {
        const oauth = window.google?.accounts?.oauth2;
        if (!oauth) throw new Error('No s’ha pogut carregar la connexió amb Google. Torna-ho a provar.');

        return new Promise((resolve, reject) => {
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
                    const expiresIn = Number(result.expires_in);
                    if (!result.access_token || !Number.isFinite(expiresIn) || expiresIn <= 0 ||
                        !oauth.hasGrantedAllScopes(result, ...scopes)) {
                        forget(clientId);
                        failed();
                        return;
                    }
                    resolve({ value: result.access_token, expiresAt: Date.now() + expiresIn * 1000 });
                },
            }).requestAccessToken({ prompt: wasConnected(clientId) ? '' : 'select_account' });
        });
    }

    return { requestToken, remember, forget };
})();
