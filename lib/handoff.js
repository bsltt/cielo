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

// Only what the phone shows: open work, the fields a row needs, course names and colors, and
// how the page looks. It has to fit in one QR code (2,953 bytes at most), so links are kept
// as paths under one shared origin, and when a long list still doesn't fit, the furthest-off
// tasks are left out first (the newest scan brings them once they come closer).
const KEEP = ['key', 'id', 'source', 'title', 'course', 'courseId', 'due', 'missing', 'status', 'points', 'url', 'kind', 'absent', 'category', 'submitted', 'graded', 'late'];
const QR_MAX = 2900;
const pick = (o, origin) => Object.fromEntries(KEEP.filter((k) => o[k] != null && o[k] !== '' && o[k] !== false)
  .map((k) => [k, k === 'url' && origin && String(o.url).startsWith(origin) ? String(o.url).slice(origin.length) : o[k]]));
const urgency = (i) => (i.missing || i.status === 'missing' ? -1e15 : 0) + (i.due ? Math.abs(Date.parse(i.due) - Date.now()) : 1e14);

export async function pack({ canvas, skyward, done = {}, hidden = {} }, settings, max = QR_MAX) {
  const now = Date.now(), from = now - 21 * 864e5, to = now + 40 * 864e5;
  const open = (i) => !done[i.key] && !hidden[i.key] && !i.submitted && !i.graded && (!i.due || (Date.parse(i.due) > from && Date.parse(i.due) < to) || i.missing || i.status === 'missing');
  const origin = (canvas?.items || []).map((i) => /^https?:\/\/[^/]+/.exec(i.url || '')?.[0]).find(Boolean) || '';
  const all = [...(canvas?.items || []).filter(open).map((i) => ['c', i]), ...(skyward?.items || []).filter(open).map((i) => ['s', i])].sort((a, b) => urgency(a[1]) - urgency(b[1]));
  const used = new Set(all.map(([, i]) => i.courseId));
  const make = (n) => {
    const keep = all.slice(0, n);
    return {
      v: 1, at: now, origin,
      canvas: canvas ? { at: canvas.at, items: keep.filter(([w]) => w === 'c').map(([, i]) => pick(i, origin)), courses: (canvas.courses || []).filter((c) => used.has(c.id)).map((c) => ({ id: c.id, name: c.name, color: c.color })) } : null,
      skyward: skyward ? { at: skyward.at, items: keep.filter(([w]) => w === 's').map(([, i]) => pick(i)) } : null,
      done: {}, hidden: {}, left: all.length - n,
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
    if (data?.v !== 1) return null;
    if (data.origin) for (const i of data.canvas?.items || []) if (i.url?.startsWith('/')) i.url = data.origin + i.url;
    return data;
  } catch { return null; }
}
