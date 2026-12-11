// Offline shell for the phone app: everything it needs is cached on install; each
// open serves from the cache at once and refreshes the cache in the background.
const V = 'cielo-web-1.3.31';
const SHELL = [ "./", "./index.html", "./platform.js", "./manifest.webmanifest", "../app/app.js", "../lib/settings.js", "../lib/i18n.js", "../app/motion.js", "../lib/model.js", "../app/scene.js", "../app/rain.js", "../app/shaders.js", "../app/media.js", "../app/settings-ui.js", "../app/dom.js", "../app/scroll.js", "../app/gestures.js", "../app/picker.js", "../app/weather.js", "../lib/handoff.js", "../lib/vendor/qrcode.js", "../app/touch.js", "../app/lens.js", "../app/spring.js", "../app/app.css", "../app/fonts/gsf-450.woff2", "../app/fonts/gsf-560.woff2", "../app/fonts/gsf-660.woff2", "../app/bg/valley-480.webp", "../app/bg/valley-1920.webp", "../app/bg/valley-2880.webp", "../icons/32.png", "../icons/apple-180.png", "../icons/512.png", "../icons/maskable-512.png" ];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const font = url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('gstatic.com');
  if (url.origin !== location.origin && !font) return;
  e.respondWith(caches.open(V).then(async (cache) => {
    const hit = await cache.match(request, { ignoreSearch: url.origin === location.origin });
    const net = fetch(request).then((r) => { if (r.ok || r.type === 'opaque') cache.put(request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
