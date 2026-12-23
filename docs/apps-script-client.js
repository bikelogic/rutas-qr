async function callAppsScript(configKey, data) {
    const url = window.BIKELOGIC_CONFIG?.[configKey]?.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url || '')) {
        throw new Error(`Configura ${configKey} amb la URL /exec a runtime-config.js.`);
    }

    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            credentials: 'omit',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify(data),
        });
    } catch {
        throw new Error('No s’ha pogut contactar amb Apps Script. Revisa la connexió i que el desplegament sigui públic.');
    }
    if (response.status === 401 || response.status === 403) {
        throw new Error('Revisa que la web app d’Apps Script admeti qualsevol usuari, inclús sense compte.');
    }
    if (response.status === 429) throw new Error('Google ha limitat les peticions. Torna-ho a provar més tard.');
    if (!response.ok) throw new Error(`Apps Script ha respost amb HTTP ${response.status}.`);

    const result = await response.json().catch(() => null);
    if (typeof result?.ok !== 'boolean') {
        throw new Error('Apps Script no ha confirmat l’operació. Revisa la URL i la versió desplegada.');
    }
    return result;
}
