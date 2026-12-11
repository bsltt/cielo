// User settings. Stored in chrome.storage.sync so they follow the Chrome profile.
// Defaults point at Jordan School District; anyone else changes the two URLs.
// Where the phone app (web/) is published. Empty: the phone section says it is not set up yet.
export const WEB_URL = 'https://bsltt.github.io/cielo/web/'; // the phone app (GitHub Pages): the extension hands it the task list in a link

export const DEFAULTS = {
  lang: 'system',       // system (the browser's language; anything without strings falls back to English) | es | en
  accent: '#e9a15b',      // lamp amber
  textScale: 100,         // %
  density: 'cozy',        // cozy | compact
  refresh: 1,             // minutes between Canvas checks while the dashboard is visible
  courseColors: true,     // use the colors you picked in Canvas
  showAnalysis: true,     // grade impact chips on each task
  show: { grades: true, week: false }, // side panels
  clock: true,            // the time, small, next to the capsule
  clockFmt: 'auto',       // auto (the language's way) | 12 | 24
  place: null,            // { name, lat, lon } for the real weather (typed city, rounded)
  hideAbsent: true,       // hide Skyward rows marked Absent (days you were out)
  hidePassive: true,      // hide items with nothing to turn in (attendance, participation)
  bg: {
    type: 'scene',        // scene (the valley) | image (your own)
    effect: 'rain',       // real | rain | drizzle | storm | snow | fog | clouds | clear | still
    url: '',              // image/GIF/video URL, or 'local' = file saved in this browser (kept while the valley shows)
    blur: 0,              // px
    dim: 30,              // % veil over an image
  },
  glass: 60,              // refraction strength 0-100
  canvas: {
    on: true,
    url: 'https://jsd.instructure.com',
    login: 'https://jordandistrict.org/resources/canvas/',
  },
  skyward: {
    on: true,
    url: 'https://skystu.jordan.k12.ut.us/Student/web/fwemnu01.w',
  },
};

export const EFFECTS = ['real', 'rain', 'drizzle', 'storm', 'snow', 'fog', 'clouds', 'clear', 'sunset', 'night', 'still'];
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function fill(saved, base) {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(isObj(saved) ? saved : {})) {
    if (!(k in base)) continue;
    out[k] = isObj(base[k]) && v !== null ? fill(v, base[k]) : v;
  }
  return out;
}

export function withDefaults(saved) {
  const out = fill(saved, DEFAULTS);
  // values from older versions (the animated sky had motion: slow | still)
  if (saved?.bg?.motion === 'still' && !saved.bg.effect) out.bg.effect = 'still';
  if (!EFFECTS.includes(out.bg.effect)) out.bg.effect = 'rain';
  if (!['scene', 'image'].includes(out.bg.type) || !out.bg.url) out.bg.type = 'scene';
  if (!['cozy', 'compact'].includes(out.density)) out.density = 'cozy';
  return out;
}

// A partial change ({ bg: { blur: 4 } }) applied on top of the current settings.
export const applyPatch = (settings, patch) => withDefaults(fill(patch, settings));

export async function getSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  return withDefaults(settings);
}

export const saveSettings = (settings) => chrome.storage.sync.set({ settings });

export const originOf = (url) => { try { return new URL(url).origin; } catch { return null; } };
