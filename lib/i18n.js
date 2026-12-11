// UI text. Add a language by copying one block.
const pct = (v) => (Math.round(v * 10) / 10).toLocaleString();
const STRINGS = {
  es: {
    hello: ['Buenas noches', 'Buenos días', 'Buenas tardes', 'Buenas noches'],
    head: (m, t) => (m && t ? `${m} missing y ${t} para hoy.` : m ? `${m} missing.` : t ? `${t} para hoy.` : 'Todo al día.'),
    calm: 'Nada urgente. Buen momento para adelantar algo.',
    stat: { missing: 'missing', today: 'para hoy', clear: 'Todo al día' },
    waiting: 'Conectando con Canvas…', webWaiting: 'Escanea el código desde tu computadora',
    groups: { missing: 'Missing', today: 'Hoy', tomorrow: 'Mañana', week: 'Esta semana', later: 'Más adelante', nodate: 'Sin fecha', done: 'Hechas' },
    sub: { missing: 'Atrasadas que todavía puedes entregar', today: 'Vencen antes de medianoche', done: 'Últimos 10 días' },
    first: 'Lo primero', open: 'Abrir', details: 'Detalles', markDone: 'Marcar hecha', undo: 'Deshacer',
    kind: { paper: 'En papel', tool: 'Herramienta externa', none: 'Sin entrega' },
    gain: (v) => `+${pct(v)}%`, gainTitle: (v, c) => `Si la entregas, tu nota en ${c} sube cerca de ${pct(v)} puntos`,
    worth: (v) => `vale ${pct(v)}%`, worthTitle: (v, c) => `Vale cerca de ${pct(v)}% de tu nota en ${c}`,
    graded: 'calificada',
    toast: {
      done: 'Marcada como hecha', undone: 'De vuelta en la lista', hidden: 'Oculta. La recuperas en Ajustes → Ocultas.',
      submitted: (t) => `Entregada en Canvas: ${t}`, already: 'Canvas ya la tiene como entregada', copied: 'Copiado', copyFail: 'No se pudo copiar',
      bgSaved: 'Fondo listo', bgFail: 'No pude guardar ese archivo en este navegador.', bgBad: 'No pude cargar eso. Usa un link directo que termine en .gif, .jpg, .png, .webp o .mp4.',
      bgBig: 'Muy pesado (máximo 40 MB)', bgGone: 'Fondo quitado: vuelve el valle', bgType: 'Ese archivo no es imagen ni video', perm: 'Chrome no dio permiso', connected: 'Conectado',
    },
    aside: {
      grades: 'Tu nota', gradesSub: 'Ahora y si entregas lo que falta', none: 'Canvas aún no tiene notas.',
      week: 'Tus próximos 7 días', weekFree: 'Nada vence esta semana.', free: 'Libre', todayShort: 'hoy',
      weekSum: (n, day, k) => `${n} ${n === 1 ? 'entrega' : 'entregas'}${day ? `. El día más cargado: ${day} (${k})` : ''}. Pasa el mouse por un día para ver qué.`,
      sources: 'Conexiones', canvas: 'Canvas', skyward: 'Skyward',
      signedOut: 'sin sesión', signIn: 'Entrar', openSky: 'Abrir', skyHint: 'Gradebook → Show All para leer tus missing',
      skyPartial: (a, b) => `Solo ${a} de ${b}. Pulsa Show All.`, skyOld: (a) => `Leído ${a}. Ábrelo para ponerlo al día.`, retry: 'Reintentar', canvasErr: (e) => (e === 'offline' ? 'Sin conexión' : e === 'timeout' ? 'Tardó demasiado' : `No respondió (${e})`), never: 'aún no leído', approx: 'Cálculo aproximado con los pesos de Canvas.',
    },
    sync: 'Actualizar', updated: (a) => `Actualizado ${a}`, syncing: 'Actualizando…', error: 'Canvas no respondió',
    d: {
      openCanvas: 'Abrir en Canvas', openCourse: 'Buscar en Canvas', openSkyward: 'Abrir Skyward', due: 'Entrega', points: 'Puntos', status: 'Estado',
      attempts: 'Intentos', unlimited: 'Sin límite', locks: 'Se cierra', timeLimit: 'Tiempo', questions: 'Preguntas',
      instructions: 'Instrucciones', how: 'Cómo se entrega', skyOnly: 'Skyward solo da el título, la clase y la fecha. Las instrucciones están en Canvas o con tu profe.',
      category: 'Categoría', impact: 'Efecto en tu nota', noDesc: 'Canvas no tiene instrucciones para esta tarea.',
      locked: 'Cerrada en Canvas', copyTitle: 'Copiar título', copyText: 'Copiar instrucciones', copy: 'Copiar',
      st: { missing: 'Missing', todo: 'Pendiente', submitted: 'Entregada · sin nota', graded: 'Calificada', done: 'Hecha' },
      skyLate: 'Skyward todavía la marca missing. Se quita sola cuando tu profe ponga la nota.', comments: 'Comentarios', you: 'Tú',
      absent: 'Skyward te marca Absent ese día', from: { canvas: 'Canvas', skyward: 'Skyward', both: 'Canvas y Skyward' },
      types: { online_upload: 'Subir archivo', online_text_entry: 'Escribir texto', online_url: 'Enviar link', online_quiz: 'Quiz', discussion_topic: 'Discusión', external_tool: 'Herramienta externa', on_paper: 'En papel', none: 'Nada que entregar', media_recording: 'Grabación' },
    },
    s: {
      title: 'Ajustes', close: 'Cerrar',
      install: 'Instalar Cielo', installHint: 'Queda en tu pantalla de inicio como una app, a pantalla completa.', installIos: 'En Safari: botón Compartir → Agregar a inicio.', installed: 'Instalada ✓',
      phone: 'En tu teléfono', phoneHint: 'Escanea el código con la cámara del teléfono: abre Cielo con tus tareas de ahora y la puedes agregar a la pantalla de inicio. Para ponerla al día, vuelve a escanear.', phoneShow: 'Mostrar código', phoneCopy: 'Copiar enlace', phoneOff: 'La app del teléfono todavía no está publicada.',
      tabs: { scene: 'Fondo', look: 'Apariencia', tasks: 'Tareas', sources: 'Conexiones', hidden: 'Ocultas', keys: 'Atajos' },
      effect: 'Clima', effects: { real: 'Real', rain: 'Lluvia', drizzle: 'Llovizna', storm: 'Tormenta', snow: 'Nieve', fog: 'Niebla', clouds: 'Nublado', clear: 'Despejado', sunset: 'Atardecer', night: 'Noche', still: 'Quieto' },
      city: 'Tu ciudad', cityPh: 'Ej.: Madrid', cityFind: 'Buscar', cityNone: 'No encontré esa ciudad', wxWait: 'Buscando el clima…', wxFail: 'Sin conexión con el clima. Reintento en 2 min.', cityOff: 'Sin conexión: no pude buscar la ciudad.', wxNeedCity: 'Escribe tu ciudad para ver su clima de verdad.',
      valley: 'Valle', yours: 'Tu fondo', yoursNone: 'Agrega una imagen, GIF o video', replace: 'Cambiar', fromLink: 'Desde un link', kinds: { image: 'Imagen', gif: 'GIF', video: 'Video', link: 'Link' }, dropHere: 'Suelta para usarlo de fondo',
      lk: { sample: 'Ensayo: capítulo 4', sampleCourse: 'Inglés 10', sampleDue: 'hoy', sample2: 'Laboratorio 7', sampleCourse2: 'Química', sampleDue2: 'mañana', colors: ['Ámbar', 'Coral', 'Rosa', 'Salvia', 'Cielo', 'Arena'], custom: 'Tu color', auto: 'Auto' },
      pick: { pickSV: 'Saturación y brillo', pickHue: 'Tono', pickEye: 'Tomar un color de la pantalla', pickDone: 'Listo' },
      solid: 'Sólido', clock: 'Reloj',
      accent: 'Color de acento', text: 'Tamaño de texto', density: 'Densidad', densities: { cozy: 'Cómoda', compact: 'Compacta' },
      glass: 'Vidrio',
      lang: 'Idioma', langSystem: 'Sistema', image: 'Tu propia imagen, GIF o video',
      drop: 'Suelta una imagen, GIF o video aquí', orUrl: 'O pega un link directo',
      use: 'Usar', remove: 'Quitar', blur: 'Desenfoque', dim: 'Velo',
      refresh: 'Revisar Canvas cada', minutes: (n) => `${n} min`,
      hidePassive: 'Ocultar lo que no se entrega', hidePassiveHint: 'Asistencia, participación, check-ins: el profe pone esa nota.',
      hideAbsent: 'Ocultar missing de días Absent', hideAbsentHint: 'Skyward marca "Unexcused Absent" en esas tareas.',
      showHead: 'Qué se muestra', showGrades: 'Panel “Tu nota”', showWeek: 'Panel “Tus próximos 7 días”',
      showAnalysis: 'Efecto en tu nota en cada tarea', courseColors: 'Usar los colores de cursos de Canvas',
      canvasUrl: 'Dirección de Canvas', canvasLogin: 'Página para iniciar sesión', skywardUrl: 'Login de Skyward',
      connect: 'Conectar', privacy: 'Todo queda en este navegador. De Skyward solo se lee la lista Missing Assignments, nada más.',
      hiddenNone: 'No has ocultado nada.', restore: 'Recuperar', reset: 'Restablecer todo',
    },
    keys: [['↑ ↓ ← →', 'Moverte entre tareas'], ['Enter', 'Abrir detalles'], ['X', 'Marcar hecha'], ['H', 'No cuenta (ocultar)'], ['Z', 'Deshacer'], ['R', 'Actualizar'], [',', 'Ajustes'], ['Esc', 'Cerrar']],
    hide: 'No cuenta',
    skip: 'Saltar a las tareas',
  },
  en: {
    hello: ['Good evening', 'Good morning', 'Good afternoon', 'Good evening'],
    head: (m, t) => (m && t ? `${m} missing and ${t} due today.` : m ? `${m} missing.` : t ? `${t} due today.` : 'All caught up.'),
    calm: 'Nothing urgent. A good moment to get ahead.',
    stat: { missing: 'missing', today: 'due today', clear: 'All caught up' },
    waiting: 'Connecting to Canvas…', webWaiting: 'Scan the code from your computer',
    groups: { missing: 'Missing', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Later', nodate: 'No date', done: 'Done' },
    sub: { missing: 'Late work you can still turn in', today: 'Due before midnight', done: 'Last 10 days' },
    first: 'Start here', open: 'Open', details: 'Details', markDone: 'Mark done', undo: 'Undo',
    kind: { paper: 'On paper', tool: 'Outside tool', none: 'Nothing to turn in' },
    gain: (v) => `+${pct(v)}%`, gainTitle: (v, c) => `Turning it in raises your ${c} grade by about ${pct(v)} points`,
    worth: (v) => `worth ${pct(v)}%`, worthTitle: (v, c) => `Worth about ${pct(v)}% of your ${c} grade`,
    graded: 'graded',
    toast: {
      done: 'Marked done', undone: 'Back on the list', hidden: 'Hidden. Bring it back in Settings → Hidden.',
      submitted: (t) => `Turned in on Canvas: ${t}`, already: 'Canvas already has it as turned in', copied: 'Copied', copyFail: "Couldn't copy",
      bgSaved: 'Background set', bgFail: "Couldn't save that file in this browser.", bgBad: "Couldn't load that. Use a direct link ending in .gif, .jpg, .png, .webp or .mp4.",
      bgBig: 'Too big (40 MB max)', bgGone: 'Background removed: back to the valley', bgType: 'That file is not an image or video', perm: 'Chrome did not grant access', connected: 'Connected',
    },
    aside: {
      grades: 'Your grades', gradesSub: 'Now, and if you turn in what is missing', none: 'No Canvas grades yet.',
      week: 'Your next 7 days', weekFree: 'Nothing due this week.', free: 'Free', todayShort: 'today',
      weekSum: (n, day, k) => `${n} due${day ? `. Busiest: ${day} (${k})` : ''}. Hover a day to see what.`,
      sources: 'Connections', canvas: 'Canvas', skyward: 'Skyward',
      signedOut: 'signed out', signIn: 'Sign in', openSky: 'Open', skyHint: 'Gradebook → Show All to read your missing work',
      skyPartial: (a, b) => `Only ${a} of ${b}. Press Show All.`, skyOld: (a) => `Read ${a}. Open it to bring it up to date.`, retry: 'Retry', canvasErr: (e) => (e === 'offline' ? 'No connection' : e === 'timeout' ? 'Took too long' : `Did not answer (${e})`), never: 'not read yet', approx: 'Estimated from Canvas group weights.',
    },
    sync: 'Refresh', updated: (a) => `Updated ${a}`, syncing: 'Refreshing…', error: 'Canvas did not answer',
    d: {
      openCanvas: 'Open in Canvas', openCourse: 'Find in Canvas', openSkyward: 'Open Skyward', due: 'Due', points: 'Points', status: 'Status',
      attempts: 'Attempts', unlimited: 'Unlimited', locks: 'Locks', timeLimit: 'Time', questions: 'Questions',
      instructions: 'Instructions', how: 'How to turn in', skyOnly: 'Skyward only gives the title, class and date. The instructions are in Canvas or with your teacher.',
      category: 'Category', impact: 'Effect on your grade', noDesc: 'Canvas has no instructions for this one.',
      locked: 'Locked in Canvas', copyTitle: 'Copy title', copyText: 'Copy instructions', copy: 'Copy',
      st: { missing: 'Missing', todo: 'To do', submitted: 'Turned in · not graded', graded: 'Graded', done: 'Done' },
      skyLate: 'Skyward still marks it missing. That clears once your teacher grades it.', comments: 'Comments', you: 'You',
      absent: 'Skyward marks you absent that day', from: { canvas: 'Canvas', skyward: 'Skyward', both: 'Canvas and Skyward' },
      types: { online_upload: 'File upload', online_text_entry: 'Text entry', online_url: 'Website link', online_quiz: 'Quiz', discussion_topic: 'Discussion', external_tool: 'Outside tool', on_paper: 'On paper', none: 'Nothing to turn in', media_recording: 'Recording' },
    },
    s: {
      title: 'Settings', close: 'Close',
      install: 'Install Cielo', installHint: 'It sits on your home screen like an app, full screen.', installIos: 'In Safari: the Share button → Add to Home Screen.', installed: 'Installed ✓',
      phone: 'On your phone', phoneHint: 'Scan the code with your phone camera: it opens Cielo with your tasks as they are now, and you can add it to your home screen. To bring it up to date, scan again.', phoneShow: 'Show code', phoneCopy: 'Copy link', phoneOff: 'The phone app is not published yet.',
      tabs: { scene: 'Background', look: 'Look', tasks: 'Tasks', sources: 'Connections', hidden: 'Hidden', keys: 'Shortcuts' },
      effect: 'Weather', effects: { real: 'Real', rain: 'Rain', drizzle: 'Drizzle', storm: 'Storm', snow: 'Snow', fog: 'Fog', clouds: 'Cloudy', clear: 'Clear', sunset: 'Sunset', night: 'Night', still: 'Still' },
      city: 'Your city', cityPh: 'e.g. Chicago', cityFind: 'Find', cityNone: "Couldn't find that city", wxWait: 'Getting the weather…', wxFail: "Can't reach the weather. Retrying in 2 min.", cityOff: "No connection: couldn't look up the city.", wxNeedCity: 'Type your city to see its real weather.',
      valley: 'Valley', yours: 'Yours', yoursNone: 'Add an image, GIF or video', replace: 'Change', fromLink: 'From a link', kinds: { image: 'Image', gif: 'GIF', video: 'Video', link: 'Link' }, dropHere: 'Drop to use it as the background',
      lk: { sample: 'Essay: chapter 4', sampleCourse: 'English 10', sampleDue: 'today', sample2: 'Lab 7 data tables', sampleCourse2: 'Chemistry', sampleDue2: 'tomorrow', colors: ['Amber', 'Coral', 'Rose', 'Sage', 'Sky', 'Sand'], custom: 'Your color', auto: 'Auto' },
      pick: { pickSV: 'Saturation and brightness', pickHue: 'Hue', pickEye: 'Pick a color from the screen', pickDone: 'Done' },
      solid: 'Solid', clock: 'Clock',
      accent: 'Accent color', text: 'Text size', density: 'Density', densities: { cozy: 'Cozy', compact: 'Compact' },
      glass: 'Glass',
      lang: 'Language', langSystem: 'System', image: 'Your own image, GIF or video',
      drop: 'Drop an image, GIF or video here', orUrl: 'Or paste a direct link',
      use: 'Use', remove: 'Remove', blur: 'Blur', dim: 'Veil',
      refresh: 'Check Canvas every', minutes: (n) => `${n} min`,
      hidePassive: 'Hide work with nothing to turn in', hidePassiveHint: 'Attendance, participation, check-ins: the teacher enters those.',
      hideAbsent: 'Hide missing work from Absent days', hideAbsentHint: 'Skyward marks those "Unexcused Absent".',
      showHead: 'What shows', showGrades: '“Your grades” panel', showWeek: '“Your next 7 days” panel',
      showAnalysis: 'Grade effect on each task', courseColors: 'Use your Canvas course colors',
      canvasUrl: 'Canvas address', canvasLogin: 'Sign-in page', skywardUrl: 'Skyward login',
      connect: 'Connect', privacy: 'Everything stays in this browser. From Skyward only the Missing Assignments list is read.',
      hiddenNone: 'Nothing hidden.', restore: 'Restore', reset: 'Reset everything',
    },
    keys: [['↑ ↓ ← →', 'Move between tasks'], ['Enter', 'Open details'], ['X', 'Mark done'], ['H', "Doesn't count (hide)"], ['Z', 'Undo'], ['R', 'Refresh'], [',', 'Settings'], ['Esc', 'Close']],
    hide: "Doesn't count",
    skip: 'Skip to tasks',
  },
};

// The chosen language: 'system' follows the browser (es-MX -> es, pt-BR -> en); any code we
// have no strings for falls back the same way, so dates, numbers and words always agree.
export function resolveLang(pref) {
  const want = pref && pref !== 'system' ? [pref] : (globalThis.navigator?.languages || [globalThis.navigator?.language || 'en']);
  for (const l of want) { const k = String(l).toLowerCase().split('-')[0]; if (STRINGS[k]) return k; }
  return 'en';
}
export let T = STRINGS.es;
export let LANG = 'es';
export function setLang(pref) {
  LANG = resolveLang(pref);
  T = STRINGS[LANG];
  if (globalThis.document) document.documentElement.lang = LANG;
  return LANG;
}
export const LANGS = [['system', null], ['es', 'Español'], ['en', 'English']];
