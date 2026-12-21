function ejecutarRutasEnLaNube() {
  const ui = SpreadsheetApp.getUi();
  try {
    const url = urlJobBikeLogic();
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(1000)) {
      ui.alert('Ya hay otra solicitud de cálculo en curso.');
      return;
    }
    let message;
    try {
      const last = ultimaEjecucionBikeLogic(url);
      if (last && !last.completionTime) {
        message = 'Ya hay un cálculo en curso. Puedes consultar su estado desde el Sheets.';
      } else {
        solicitarCloudRunBikeLogic(`${url}:run`, 'post');
        message = 'Solicitud enviada. Usa el botón de estado para saber cuándo puedes utilizar las rutas.';
      }
    } finally {
      lock.releaseLock();
    }
    ui.alert(message);
  } catch (error) {
    ui.alert(error.message);
  }
}

function consultarRutasEnLaNube() {
  const ui = SpreadsheetApp.getUi();
  try {
    const execution = ultimaEjecucionBikeLogic(urlJobBikeLogic());
    if (!execution) {
      ui.alert('Todavía no hay ningún cálculo lanzado en la nube.');
      return;
    }
    if (!execution.completionTime) {
      ui.alert('El último cálculo sigue en curso.');
      return;
    }
    const finished = Utilities.formatDate(new Date(execution.completionTime), 'Europe/Madrid', 'dd/MM/yyyy HH:mm');
    const succeeded = execution.conditions?.some(condition =>
      condition.type === 'Completed' && condition.state === 'CONDITION_SUCCEEDED');
    ui.alert(succeeded
      ? `Las rutas se publicaron correctamente. El cálculo terminó el ${finished}.`
      : `El cálculo terminó con incidencias el ${finished}. Consulta los registros del trabajo en Cloud Run.`);
  } catch (error) {
    ui.alert(error.message);
  }
}

function urlJobBikeLogic() {
  const properties = PropertiesService.getScriptProperties();
  const resource = properties.getProperty('BIKELOGIC_CLOUD_JOB')?.trim() ?? '';
  if (!/^projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/jobs\/[a-z0-9-]+$/.test(resource)) {
    throw new Error('Configura BIKELOGIC_CLOUD_JOB con el nombre completo del trabajo de Cloud Run.');
  }
  const spreadsheetId = properties.getProperty('BIKELOGIC_CLOUD_SPREADSHEET_ID')?.trim();
  if (!spreadsheetId || SpreadsheetApp.getActiveSpreadsheet().getId() !== spreadsheetId) {
    throw new Error('Este botón pertenece al Sheets configurado para el cálculo. Revisa BIKELOGIC_CLOUD_SPREADSHEET_ID.');
  }
  return `https://run.googleapis.com/v2/${resource}`;
}

function ultimaEjecucionBikeLogic(url) {
  const { executions } = solicitarCloudRunBikeLogic(`${url}/executions?pageSize=1`, 'get');
  return executions?.[0];
}

function solicitarCloudRunBikeLogic(url, method) {
  const options = {
    method,
    headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },
    muteHttpExceptions: true,
  };
  if (method === 'post') {
    options.contentType = 'application/json';
    options.payload = '{}';
  }
  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  if (status === 401 || status === 403) {
    throw new Error('Cloud Run ha denegado la solicitud. Revisa la autorización de Google y los permisos del trabajo.');
  }
  if (status === 404) throw new Error('Cloud Run no encuentra el trabajo configurado en BIKELOGIC_CLOUD_JOB.');
  if (status < 200 || status >= 300) throw new Error(`Cloud Run devolvió un error HTTP ${status}.`);
  return JSON.parse(response.getContentText());
}
