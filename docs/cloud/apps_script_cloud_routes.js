const BIKELOGIC_PROFILE_SHEET = 'Perfils de ruta';
const BIKELOGIC_PROFILE_ZONES = ['Indust', 'Centre', 'Mirasol'];
const BIKELOGIC_PROFILE_HEADERS = ['Perfil', 'Indústria', 'Centre', 'Mira-sol'];
const BIKELOGIC_ZONE_LABELS = { Indust: 'Indústria / Fàbriques', Centre: 'Centre', Mirasol: 'Mira-sol' };
const BIKELOGIC_DEFAULT_LINES_PROPERTY = 'BIKELOGIC_DEFAULT_ROUTE_LINES';
// Punts dels tres CSV «Poligons i Rutes- Linea» per crear el perfil inicial.
const BIKELOGIC_DEFAULT_PROFILE = {
  name: 'Habitual',
  lines: {
    Indust: [
      [41.4778318, 2.0906786], [41.4798975, 2.0916979], [41.4782096, 2.0948844],
      [41.475774, 2.0954101], [41.477888, 2.0980279], [41.4768029, 2.0992403],
      [41.4749825, 2.0973893], [41.4734193, 2.0975983], [41.4741106, 2.0917404],
      [41.4763936, 2.0906031], [41.4748662, 2.0895088], [41.4750351, 2.0877385],
      [41.4763534, 2.0894229], [41.477957, 2.0874971], [41.4799947, 2.0876956],
      [41.477052, 2.0839024], [41.4789972, 2.0785809], [41.4798252, 2.0796216],
      [41.478949, 2.0821858], [41.4815693, 2.0854259], [41.4833858, 2.0838809],
      [41.4851058, 2.0869279], [41.4836591, 2.0898032], [41.4824534, 2.0892453],
    ],
    Centre: [
      [41.4727853, 2.0803203], [41.4716887, 2.0811679], [41.4709492, 2.0808031],
      [41.4712305, 2.0823588], [41.4720746, 2.0829596], [41.4712386, 2.0838072],
      [41.471403, 2.0849831], [41.4727776, 2.0837493], [41.4730389, 2.0823331],
      [41.4742969, 2.0821828], [41.4752053, 2.0821185], [41.4759689, 2.0844788],
      [41.4732439, 2.0854659], [41.4731313, 2.0916886], [41.4719737, 2.0921499],
      [41.4713789, 2.0965488], [41.4696263, 2.0953686], [41.4701408, 2.0901544],
      [41.469912, 2.0875286], [41.4706195, 2.0863055], [41.469402, 2.0830998],
      [41.4687267, 2.0816193], [41.4677137, 2.0829925], [41.4620055, 2.0834646],
      [41.4667168, 2.0863399], [41.4678584, 2.088829], [41.4657682, 2.0910821],
      [41.4612658, 2.0879922], [41.4574707, 2.0901594], [41.4551549, 2.0902023],
      [41.4543669, 2.0850954], [41.4561681, 2.0774565], [41.4601401, 2.0742378],
      [41.4628417, 2.0762548], [41.4629703, 2.0791302], [41.4664756, 2.080761],
      [41.4676977, 2.0793447], [41.4698139, 2.0786225], [41.4726637, 2.0788907],
      [41.4753245, 2.0802533], [41.477535, 2.077378], [41.4767553, 2.0769488],
      [41.4760801, 2.0782363], [41.4754531, 2.0768844], [41.4743599, 2.0779573],
    ],
    Mirasol: [
      [41.4787426, 2.0717292], [41.4793213, 2.0697122], [41.4776976, 2.0676952],
      [41.4761221, 2.0671802], [41.4742572, 2.0667939], [41.4726816, 2.0668798],
      [41.4710095, 2.0672231], [41.4696268, 2.067266], [41.4706236, 2.0639186],
      [41.4700448, 2.0619016], [41.4720385, 2.0610433], [41.4710417, 2.0588975],
      [41.4716205, 2.0561939], [41.4724565, 2.0545202], [41.4722957, 2.0513444],
      [41.4743215, 2.0494561], [41.4737106, 2.0445209], [41.4718134, 2.0417743],
      [41.4697554, 2.0375686], [41.4661538, 2.036367], [41.4676973, 2.0417314],
      [41.4699805, 2.0455938], [41.4664432, 2.0467096], [41.4689193, 2.0512157],
      [41.4666683, 2.0549493], [41.4657035, 2.0593267], [41.4664432, 2.0624595],
      [41.467215, 2.066279], [41.4636453, 2.0670085], [41.4617479, 2.0695405],
      [41.4644493, 2.0723729], [41.4667004, 2.0755487], [41.4684048, 2.0729308],
      [41.4695625, 2.0716863], [41.4699483, 2.0755058], [41.4712828, 2.0761924],
      [41.4722957, 2.07336], [41.4729871, 2.0705276], [41.474418, 2.0751195],
      [41.475688, 2.0722442], [41.4768616, 2.0712571], [41.4773922, 2.0741325],
      [41.4824561, 2.071815], [41.4852692, 2.0639615], [41.4905896, 2.0616012],
      [41.486748, 2.0539623], [41.4822149, 2.0486837], [41.4786783, 2.0469241],
      [41.478434, 2.056464], [41.4781446, 2.0619571], [41.4778392, 2.0647895],
    ],
  },
};

// Prueba de solo lectura para el editor. No abre diálogos ni inicia el trabajo.
function comprobarAccesoRutasBikeLogic() {
  const scopes = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizedScopes();
  if (scopes) {
    const permisos = ['cloud-platform', 'script.container.ui', 'script.external_request', 'spreadsheets.currentonly'];
    for (const permiso of permisos) {
      const concedido = scopes.includes(`https://www.googleapis.com/auth/${permiso}`);
      console.log(`${permiso} — ${concedido ? 'concedido' : 'no aparece entre los permisos concedidos'}`);
    }
  }
  ultimaEjecucionBikeLogic(urlJobBikeLogic());
  console.log('Consulta de Cloud Run correcta. No se ha iniciado ningún cálculo.');
}

function ejecutarRutasEnLaNube() {
  const ui = SpreadsheetApp.getUi();
  try {
    urlJobBikeLogic();
    const dialog = HtmlService.createHtmlOutputFromFile('route_profiles').setWidth(900).setHeight(630);
    ui.showModalDialog(dialog, 'Perfils de ruta');
  } catch (error) {
    ui.alert(error.message);
  }
}

function cargarPerfilesBikeLogic() {
  urlJobBikeLogic();
  return conBloqueoDePerfiles_(() => leerPerfilesBikeLogic_(hojaDePerfilesBikeLogic_()));
}

function guardarLineasPredeterminadasBikeLogic(selection) {
  urlJobBikeLogic();
  return conBloqueoDePerfiles_(() => {
    const { options } = leerPerfilesBikeLogic_(hojaDePerfilesBikeLogic_());
    const { selected } = seleccionarLineasBikeLogic_(options, selection);
    PropertiesService.getScriptProperties().setProperty(BIKELOGIC_DEFAULT_LINES_PROPERTY, JSON.stringify(selected));
    return 'Línies predeterminades desades per a aquest full.';
  });
}

function guardarLineasBikeLogic(zone, archivos) {
  urlJobBikeLogic();
  if (!BIKELOGIC_PROFILE_ZONES.includes(zone)) throw new Error('Tria una zona de repartiment.');
  if (!Array.isArray(archivos) || !archivos.length) throw new Error('Selecciona com a mínim un CSV.');
  return conBloqueoDePerfiles_(() => {
    const hoja = hojaDePerfilesBikeLogic_();
    const { options } = leerPerfilesBikeLogic_(hoja);
    const names = new Set(options[zone].map(line => line.name.toLowerCase()));
    const rows = archivos.map(file => {
      const name = String(file?.name ?? '').trim();
      if (!name || name.length > 80 || /^[=']/u.test(name) || /[\r\n]/u.test(name)) {
        throw new Error('El nom de cada línia ha de tenir entre 1 i 80 caràcters.');
      }
      if (names.has(name.toLowerCase())) throw new Error(`Ja hi ha una línia «${name}» en aquesta zona.`);
      names.add(name.toLowerCase());
      const points = leerLineaCsvBikeLogic_(String(file?.text ?? ''), BIKELOGIC_ZONE_LABELS[zone]);
      const value = JSON.stringify(points);
      if (value.length > 50000) throw new Error(`La línia «${name}» és massa gran per desar-la al full.`);
      return [name, ...BIKELOGIC_PROFILE_ZONES.map(column => column === zone ? value : '')];
    });
    hoja.getRange(hoja.getLastRow() + 1, 1, rows.length, BIKELOGIC_PROFILE_HEADERS.length).setValues(rows);
    SpreadsheetApp.flush();
    return leerPerfilesBikeLogic_(hoja);
  });
}

function eliminarLineaBikeLogic(zone, name, lineShown) {
  urlJobBikeLogic();
  const index = BIKELOGIC_PROFILE_ZONES.indexOf(zone);
  if (index < 0) throw new Error('Tria una zona de repartiment.');

  return conBloqueoDePerfiles_(() => {
    const sheet = hojaDePerfilesBikeLogic_();
    const rows = leerFilasDePerfilesBikeLogic_(sheet);
    const { options } = leerPerfilesBikeLogic_(sheet, rows);
    const line = options[zone].find(option => option.name === name);
    if (!line || JSON.stringify(line.points) !== lineShown) {
      throw new Error('La línia ha canviat. Torna a obrir el selector abans d’eliminar-la.');
    }
    const remaining = options[zone].filter(option => option.name !== name);
    if (!remaining.length) throw new Error('Cada zona ha de conservar com a mínim una línia.');

    const rowIndex = rows.findIndex(row => String(row[0]) === name && row[index + 1]);
    const hasOtherZones = rows[rowIndex].slice(1).some((value, i) => i !== index && value);
    const range = hasOtherZones ? sheet.getRange(rowIndex + 2, index + 2, 1, 1)
      : sheet.getRange(rowIndex + 2, 1, 1, BIKELOGIC_PROFILE_HEADERS.length);
    range.clearContent();

    const properties = PropertiesService.getScriptProperties();
    const defaults = JSON.parse(properties.getProperty(BIKELOGIC_DEFAULT_LINES_PROPERTY) || '{}');
    if (defaults[zone] === name) {
      defaults[zone] = remaining[0].name;
      properties.setProperty(BIKELOGIC_DEFAULT_LINES_PROPERTY, JSON.stringify(defaults));
    }
    SpreadsheetApp.flush();
    return leerPerfilesBikeLogic_(sheet);
  });
}

function iniciarCalculoConPerfilBikeLogic(selection, lineasMostradas) {
  const url = urlJobBikeLogic();
  return conBloqueoDePerfiles_(() => {
    const last = ultimaEjecucionBikeLogic(url);
    const properties = PropertiesService.getScriptProperties();
    const requested = Number(properties.getProperty('BIKELOGIC_CLOUD_LAST_REQUEST'));
    const lastFinished = Date.parse(last?.completionTime ?? '');
    if ((last && !last.completionTime) || (Date.now() - requested < 45000 && !(lastFinished >= requested))) {
      throw new Error('Ja hi ha un càlcul en curs. Pots consultar-ne l’estat des del full.');
    }
    const hoja = hojaDePerfilesBikeLogic_();
    const { options } = leerPerfilesBikeLogic_(hoja);
    const { lines, selected } = seleccionarLineasBikeLogic_(options, selection);
    if (JSON.stringify(lines) !== lineasMostradas) {
      throw new Error('Una línia ha canviat. Torna a obrir el selector per veure les línies actuals.');
    }
    const name = BIKELOGIC_PROFILE_ZONES.map(zone => `${BIKELOGIC_ZONE_LABELS[zone]}: ${selected[zone]}`).join(' · ');
    hoja.getRange('F2').setValue(serializarPerfilBikeLogic_({ name, lines, selection: selected }));
    SpreadsheetApp.flush();
    const requestedAt = Date.now();
    solicitarCloudRunBikeLogic(`${url}:run`, 'post');
    properties.setProperty('BIKELOGIC_CLOUD_LAST_REQUEST', String(requestedAt));
    return 'Càlcul sol·licitat amb les tres línies seleccionades. Consulta’n l’estat des del full.';
  });
}

function conBloqueoDePerfiles_(action) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Hi ha una altra operació en curs. Torna-ho a provar.');
  try {
    return action();
  } finally {
    lock.releaseLock();
  }
}

function hojaDePerfilesBikeLogic_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(BIKELOGIC_PROFILE_SHEET);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(BIKELOGIC_PROFILE_SHEET);
    sheet.getRange('A1:D2').setValues([
      BIKELOGIC_PROFILE_HEADERS,
      [BIKELOGIC_DEFAULT_PROFILE.name, ...BIKELOGIC_PROFILE_ZONES.map(zone => JSON.stringify(BIKELOGIC_DEFAULT_PROFILE.lines[zone]))],
    ]);
    sheet.getRange('F1').setValue('Perfil enviat a Cloud Run');
    sheet.setFrozenRows(1);
  }
  const [headers] = sheet.getRange('A1:D1').getValues();
  if (headers.some((value, i) => value !== BIKELOGIC_PROFILE_HEADERS[i])) {
    throw new Error('Ja existeix un full «Perfils de ruta» amb unes altres capçaleres. Canvia-li el nom abans de continuar.');
  }
  return sheet;
}

function leerFilasDePerfilesBikeLogic_(sheet) {
  return sheet.getRange(2, 1, Math.max(sheet.getLastRow() - 1, 1), BIKELOGIC_PROFILE_HEADERS.length).getValues();
}

function leerPerfilesBikeLogic_(sheet, rows = leerFilasDePerfilesBikeLogic_(sheet)) {
  const options = Object.fromEntries(BIKELOGIC_PROFILE_ZONES.map(zone => [zone, []]));
  for (const [name, ...data] of rows) {
    if (!name) continue;
    for (const [i, zone] of BIKELOGIC_PROFILE_ZONES.entries()) {
      if (!data[i]) continue;
      try {
        const points = JSON.parse(data[i]);
        validarLineaBikeLogic_(points, BIKELOGIC_ZONE_LABELS[zone]);
        options[zone].push({ name: String(name), points });
      } catch (error) {
        throw new Error(`La línia «${name}» de ${BIKELOGIC_ZONE_LABELS[zone]} no és vàlida. ${error.message}`);
      }
    }
  }
  const snapshot = sheet.getRange('F2').getValue();
  const previous = snapshot ? JSON.parse(snapshot) : null;
  const stored = PropertiesService.getScriptProperties().getProperty(BIKELOGIC_DEFAULT_LINES_PROPERTY);
  const defaults = stored ? JSON.parse(stored) : null;
  const selected = Object.fromEntries(BIKELOGIC_PROFILE_ZONES.map(zone => {
    const preferred = [defaults?.[zone], previous?.selection?.[zone] ?? previous?.name];
    const name = preferred.find(candidate => options[zone].some(line => line.name === candidate));
    return [zone, name ?? options[zone][0]?.name ?? ''];
  }));
  return { options, selected };
}

function seleccionarLineasBikeLogic_(options, selection) {
  const lines = {};
  const selected = {};
  for (const zone of BIKELOGIC_PROFILE_ZONES) {
    const line = options[zone].find(option => option.name === selection?.[zone]);
    if (!line) throw new Error(`Tria una línia disponible per a ${BIKELOGIC_ZONE_LABELS[zone]}.`);
    lines[zone] = line.points;
    selected[zone] = line.name;
  }
  return { lines, selected };
}

function leerLineaCsvBikeLogic_(text, zone) {
  const [header, ...rows] = Utilities.parseCsv(text.replace(/^\uFEFF/u, ''));
  const index = header?.findIndex(value => value.trim().toUpperCase() === 'WKT');
  if (index == null || index < 0) throw new Error(`El CSV de ${zone} ha de contenir una columna WKT.`);
  const points = rows.filter(row => row.some(value => value.trim())).flatMap(row => {
    const geometry = row[index]?.trim().match(/^(POINT|LINESTRING)\s*\(([^()]*)\)$/iu);
    if (!geometry) throw new Error(`El CSV de ${zone} ha de contenir punts POINT o línies LINESTRING.`);
    const coordinates = geometry[1].toUpperCase() === 'POINT' ? [geometry[2]] : geometry[2].split(',');
    return coordinates.map(pair => {
      const match = pair.trim().match(/^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/u);
      if (!match) throw new Error(`El CSV de ${zone} conté coordenades WKT incorrectes.`);
      return [Number(match[2]), Number(match[1])];
    });
  });
  validarLineaBikeLogic_(points, zone);
  return points;
}

function validarLineaBikeLogic_(points, zone) {
  if (!Array.isArray(points) || points.some(point => !Array.isArray(point) || point.length !== 2
    || !point.every(Number.isFinite) || Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180)) {
    throw new Error(`La línia de ${zone} conté coordenades incorrectes.`);
  }
  if (new Set(points.map(point => point.join(','))).size < 2) {
    throw new Error(`La línia de ${zone} necessita com a mínim dos punts diferents.`);
  }
}

function serializarPerfilBikeLogic_(perfil) {
  const snapshot = JSON.stringify(perfil);
  if (snapshot.length > 50000) throw new Error('El perfil és massa gran per desar-lo en una cel·la de Sheets.');
  return snapshot;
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
    const operation = method === 'post' ? 'iniciar el cálculo' : 'consultar la última ejecución';
    const prefix = `Cloud Run (HTTP ${status}) al ${operation}.`;
    if (status === 401) throw new Error(`${prefix} Vuelve a autorizar Apps Script con la cuenta de rutas.`);
    let details;
    try {
      details = JSON.parse(response.getContentText())?.error?.details;
    } catch {
      // No mostrar respuestas sin procesar en la hoja.
    }
    const reason = Array.isArray(details) && details.find(detail => detail?.reason)?.reason;
    if (reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT') {
      throw new Error(`${prefix} Revisa que cloud-platform figure en appsscript.json y esté autorizado en Apps Script.`);
    }
    if (reason === 'SERVICE_DISABLED') {
      throw new Error(`${prefix} Revisa que la API de Cloud Run esté habilitada en el proyecto de Apps Script.`);
    }
    const permission = method === 'post' ? 'run.jobs.run' : 'run.executions.list';
    throw new Error(`${prefix} Revisa la cuenta de Sheets y los permisos del trabajo (${permission}).`);
  }
  if (status === 404) throw new Error('Cloud Run no encuentra el trabajo configurado en BIKELOGIC_CLOUD_JOB.');
  if (status < 200 || status >= 300) throw new Error(`Cloud Run devolvió un error HTTP ${status}.`);
  return JSON.parse(response.getContentText());
}
