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

// Only what the phone shows: open work from the last weeks and the next ones, course
// names and colors, what you marked done or hidden, and how the page looks.
const KEEP = ['key', 'id', 'source', 'src', 'title', 'course', 'courseId', 'color', 'due', 'missing', 'status', 'points', 'url', 'kind', 'types', 'absent', 'category', 'submitted', 'graded', 'score', 'late'];
const pick = (o) => Object.fromEntries(KEEP.filter((k) => o[k] != null && o[k] !== '').map((k) => [k, o[k]]));

export async function pack({ canvas, skyward, done = {}, hidden = {} }, settings) {
  const now = Date.now(), from = now - 21 * 864e5, to = now + 40 * 864e5;
  const recent = (i) => !i.due || (Date.parse(i.due) > from && Date.parse(i.due) < to) || i.missing || i.status === 'missing';
  const data = {
    v: 1, at: now,
    canvas: canvas ? { at: canvas.at, items: (canvas.items || []).filter(recent).map(pick), courses: (canvas.courses || []).map((c) => ({ id: c.id, name: c.name, color: c.color })) } : null,
    skyward: skyward ? { at: skyward.at, items: (skyward.items || []).map(pick) } : null,
    done, hidden,
    settings: settings && { lang: settings.lang, accent: settings.accent, textScale: settings.textScale, density: settings.density, courseColors: settings.courseColors, hideAbsent: settings.hideAbsent, hidePassive: settings.hidePassive, glass: settings.glass, bg: { ...settings.bg, type: 'scene', url: '' } },
  };
  return 'd=' + b64u(await squeeze(JSON.stringify(data), 'in'));
}

export async function unpack(hash) {
  const m = /[#&]d=([\w-]+)/.exec(hash || '');
  if (!m) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(await squeeze(unb64u(m[1]), 'out')));
    return data?.v === 1 ? data : null;
  } catch { return null; }
}
