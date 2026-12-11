// The phone app runs the extension's own page. This stands in for the chrome.* parts
// it uses: storage lives in localStorage, there is no background to sync with, and a
// task list arrives from the computer inside a link (lib/handoff.js).
import { unpack } from '../lib/handoff.js';

const VERSION = '1.3.35'; // stamped by tools/release.mjs
const listeners = [];
const KEY = (area) => `cielo:${area}`;
const read = (area) => { try { return JSON.parse(localStorage.getItem(KEY(area))) || {}; } catch { return {}; } };
const write = (area, obj) => { try { localStorage.setItem(KEY(area), JSON.stringify(obj)); } catch {} };
const area = (name) => ({
  async get(keys) {
    const all = read(name);
    if (keys == null) return all;
    return Object.fromEntries([].concat(keys).filter((k) => k in all).map((k) => [k, all[k]]));
  },
  async set(obj) {
    const all = read(name), changes = {};
    for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: all[k], newValue: v }; all[k] = v; }
    write(name, all);
    listeners.forEach((f) => f(changes, name));
  },
  async remove(keys) {
    const all = read(name), changes = {};
    for (const k of [].concat(keys)) if (k in all) { changes[k] = { oldValue: all[k] }; delete all[k]; }
    write(name, all);
    if (Object.keys(changes).length) listeners.forEach((f) => f(changes, name));
  },
});

window.chrome = {
  storage: { sync: area('sync'), local: area('local'), onChanged: { addListener: (f) => listeners.push(f) } },
  runtime: {
    id: 'web',
    getURL: (p) => new URL('../' + p, location.href).href,
    getManifest: () => ({ version: VERSION }),
    // no background here: a refresh comes from the computer (scan the code again)
    sendMessage: async (msg) => (msg?.type === 'detail' ? { error: 'web' } : { ok: true, web: true }),
    onMessage: { addListener() {} },
  },
  permissions: { contains: async () => false, request: async () => false },
  tabs: { create: ({ url }) => window.open(url, '_blank', 'noopener') },
};
document.documentElement.classList.add('web');

// A list from the computer: save it, then drop it from the address bar.
(async () => {
  const data = await unpack(location.hash);
  if (!data) return;
  history.replaceState(null, '', location.pathname + location.search);
  const local = window.chrome.storage.local, sync = window.chrome.storage.sync;
  await local.set({ canvas: data.canvas, skyward: data.skyward, done: data.done || {}, hidden: data.hidden || {}, handoff: data.at });
  if (data.settings) {
    const { settings: cur = {} } = await sync.get('settings');
    await sync.set({ settings: { ...cur, ...data.settings, canvas: { ...(cur.canvas || {}), on: !!data.canvas }, skyward: { ...(cur.skyward || {}), on: !!data.skyward } } });
  }
})();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // a new version takes over: reload once so the page runs it (an old cached copy kept
  // showing old bugs after an update)
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !sessionStorage.cieloReloaded) { sessionStorage.cieloReloaded = 1; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}
