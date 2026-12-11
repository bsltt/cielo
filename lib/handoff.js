// Carries the task list from the extension to the phone app inside a link: the
// data rides after the "#", compressed, so it never reaches any server. No chrome.* here.
const b64u = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function squeeze(text, way) {
  const stream = new Blob([text]).stream().pipeThrough(way === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The phone gets the PC's own list, already merged and filtered (`items`, the rows the page
// shows): it never re-merges Canvas with Skyward from partial data, so both count the same.
// It has to fit in one QR code (2,953 bytes at most): links travel as paths under one shared
// origin, and when a long list still doesn't fit, the furthest-off tasks are left out first.
const KEEP = ['key', 'source', 'sources', 'title', 'course', 'courseId', 'color', 'due', 'missing', 'status', 'points', 'url', 'kind', 'types', 'absent', 'category', 'skyLate'];
const QR_MAX = 2900;
const pick = (o, origin) => Object.fromEntries(KEEP.filter((k) => o[k] != null && o[k] !== '' && o[k] !== false && !(Array.isArray(o[k]) && !o[k].length))
  .map((k) => [k, k === 'url' && origin && String(o.url).startsWith(origin) ? String(o.url).slice(origin.length) : o[k]]));
const urgency = (i) => (i.status === 'missing' || i.missing ? -1e15 : 0) + (i.due ? Math.abs(Date.parse(i.due) - Date.now()) : 1e14);

export async function pack({ items = [], courses = [], done = {}, canvasAt, skywardAt }, settings, max = QR_MAX) {
  const now = Date.now(), from = now - 21 * 864e5, to = now + 40 * 864e5;
  const open = (i) => !done[i.key] && i.status !== 'submitted' && i.status !== 'graded'
    && (!i.due || (Date.parse(i.due) > from && Date.parse(i.due) < to) || i.status === 'missing' || i.missing);
  const origin = items.map((i) => /^https?:\/\/[^/]+/.exec(i.url || '')?.[0]).find(Boolean) || '';
  const all = items.filter(open).sort((a, b) => urgency(a) - urgency(b));
  const make = (n) => {
    const keep = all.slice(0, n), used = new Set(keep.map((i) => i.courseId));
    return {
      v: 2, at: now, origin, left: all.length - n,
      canvas: { at: canvasAt || now, items: keep.map((i) => pick(i, origin)), courses: courses.filter((c) => used.has(c.id)).map((c) => ({ id: c.id, name: c.name, color: c.color })) },
      skyward: skywardAt ? { at: skywardAt, items: [] } : null,
      done: {}, hidden: {},
      settings: settings && { lang: settings.lang, accent: settings.accent, density: settings.density, hideAbsent: settings.hideAbsent, hidePassive: settings.hidePassive },
    };
  };
  let n = all.length, out;
  for (;;) {
    out = 'd=' + b64u(await squeeze(JSON.stringify(make(n)), 'in'));
    if (out.length <= max || n === 0) break;
    n = Math.max(0, Math.floor(n * Math.min(.95, max / out.length)));
  }
  return out;
}

export async function unpack(hash) {
  const m = /[#&]d=([\w-]+)/.exec(hash || '');
  if (!m) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(await squeeze(unb64u(m[1]), 'out')));
    if (data?.v !== 1 && data?.v !== 2) return null;
    if (data.origin) for (const i of data.canvas?.items || []) if (i.url?.startsWith('/')) i.url = data.origin + i.url;
    return data;
  } catch { return null; }
}
