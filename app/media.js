// Your own background file (image, GIF or video), kept in this browser's IndexedDB.
// IndexedDB holds big files as real blobs, so a 20 MB GIF does not bloat settings.
const DB = 'tareas', STORE = 'media', KEY = 'bg';
export const MAX_BYTES = 40 * 1024 * 1024;

let conn = null;
function open() {
  return (conn ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => { conn = null; rej(r.error); };
  }));
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => res(req?.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export const saveBg = (blob) => tx('readwrite', (s) => s.put(blob, KEY));
export const loadBg = () => tx('readonly', (s) => s.get(KEY));
export const clearBg = () => tx('readwrite', (s) => s.delete(KEY));

export const isVideo = (typeOrUrl) => /^video\/|\.(mp4|webm|mov)(\?|#|$)/i.test(typeOrUrl || '');

// Checks a URL really is an image or video before using it as the background.
export function probe(url) {
  return new Promise((res) => {
    const el = isVideo(url) ? document.createElement('video') : new Image();
    const done = (ok) => { el.onload = el.onerror = el.onloadeddata = null; res(ok); };
    if (el instanceof HTMLVideoElement) { el.muted = true; el.onloadeddata = () => done(true); }
    else el.onload = () => done(true);
    el.onerror = () => done(false);
    setTimeout(() => done(false), 12000);
    el.src = url;
  });
}
