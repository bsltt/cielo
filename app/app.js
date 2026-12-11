// Dashboard page. Reads what the service worker stored, draws it, and writes back
// only your own marks (done / hidden / collapsed) and your settings.
import { getSettings, saveSettings, withDefaults, applyPatch } from '../lib/settings.js';
import { T, LANG, setLang } from '../lib/i18n.js';
import { motion, glassMorph, shapeOf, SPRINGS, onMotionFrame } from './motion.js';
import { DAY, mergeSources, visibleItems, kindOf, impactOf, courseOutlook, groupItems, GROUPS, weekLoad, dueLabel, agoLabel, niceCourse, norm, isFinished } from '../lib/model.js';
import { createScene } from './scene.js';
import { loadBg, isVideo } from './media.js';
import { createSettings } from './settings-ui.js';
import { $, $$, esc, calm, settle, trapFocus, transition, setModal } from './dom.js';
import { sheetDrag, tabSwipe } from './touch.js';
import { glassScroll } from './scroll.js';
import { installLens } from './lens.js';
import { installSprings } from './spring.js';
import { elasticScroll } from './gestures.js';
import { startWeather, describe } from './weather.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const root = document.documentElement;

let S = withDefaults();
const data = { canvas: null, skyward: null, done: {}, hidden: {}, collapsed: { done: true } };
let view = { items: [], by: {}, now: Date.now(), models: {}, byKey: new Map() };
let scene = null, mediaKey = null, mediaUrl = null, syncing = false, poll = 0, pollEvery = 0;
const seen = new Map(); // key -> status at the last render, to notice a submission
const fresh = new Set();
const undo = [];

const ICON = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  out: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/></svg>',
  copy: '<svg class="ico" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3"/><path d="M15.5 8.5V6.5a2.5 2.5 0 0 0-2.5-2.5H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/></svg>',
  ok: '<svg class="ok" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

// Only touch the DOM when the markup really changed (keeps hover, focus and animations).
const setHTML = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
const pct = (v) => `${(Math.round(v * 10) / 10).toLocaleString(LANG)}%`;
const hash = (s) => { let h = 0; for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
const colorOf = (it) => (S.courseColors && /^#[0-9a-f]{3,8}$/i.test(it.color || '') ? it.color : `oklch(.74 .1 ${parseInt(hash(norm(it.course)), 36) % 360})`);
const rowOf = (key) => $(`.task[data-key="${CSS.escape(key)}"]`);

// ---------- look ----------
function applyLook() {
  setLang(S.lang);
  root.dataset.density = S.density;
  const image = S.bg.type === 'image' && !!S.bg.url;
  root.dataset.bg = image ? 'image' : 'scene';
  if (image) grain(); // only your own image wears grain: made the first time it is needed
  const st = root.style;
  st.setProperty('--accent', S.accent);
  st.setProperty('--scale', S.textScale / 100);
  st.setProperty('--bg-blur', `${S.bg.blur}px`);
  scene?.setMediaBlur(S.bg.blur);
  st.setProperty('--bg-dim', S.bg.dim / 100);
  glassLook(S.glass);
  clock();
  if (scene) {
    scene.setEffect(image ? 'still' : S.bg.effect); // your own image covers the valley, so it rests
  }
  weather();
  panels();
  $('.skip').textContent = T.skip;
  $('#settingsBtn').setAttribute('aria-label', T.s.title);
  $('#settingsBtn').title = `${T.s.title} (,)`;
}

// the glass strength (0-100): the scene and the CSS both glide to it (about 250 ms), so a
// change is never a step; the CSS side writes once a frame, only while it moves. Near 0 the panes fade to frosted-solid, the same curve as the shader.
let glassG = null, glassC = null, glassRaf = 0, glassT = 0;
function glassLook(g) {
  const first = glassG === null;
  scene?.setGlass(g, first);
  glassG = g;
  if (first || matchMedia('(prefers-reduced-motion: reduce)').matches) glassC = g;
  const frame = (now) => {
    glassRaf = 0;
    const dt = Math.min(48, now - (glassT || now - 16)); glassT = now;
    glassC += (glassG - glassC) * (1 - Math.exp(-dt / 70)); // glides like the shader (about 250 ms)
    if (Math.abs(glassG - glassC) < .2) glassC = glassG;
    root.style.setProperty('--glass-k', (glassC / 100).toFixed(3));
    root.style.setProperty('--solid', (Math.max(0, 1 - glassC / 12) ** 2).toFixed(3)); // the shader's curve (uSolid): no snap at 0
    if (glassC !== glassG) glassRaf = requestAnimationFrame(frame); else glassT = 0;
  };
  glassRaf ||= requestAnimationFrame(frame);
}

let bgSeq = 0;
async function applyBackground(force) {
  applyLook();
  const key = S.bg.type === 'image' ? S.bg.url : '';
  if (!force && key === mediaKey) return;
  mediaKey = key;
  const my = ++bgSeq; // calls overlap (settings, storage echo, a new file): the latest wins
  const box = $('#media');
  if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
  const fail = () => { box.replaceChildren(); scene?.setMedia(null); root.dataset.bg = 'scene'; scene?.setEffect(S.bg.effect); panels(); };
  if (!key) { box.replaceChildren(); scene?.setMedia(null); return; }
  let src = key, type = key;
  if (key === 'local') {
    const blob = await loadBg().catch(() => null);
    if (my !== bgSeq) return;
    if (!blob) return fail();
    src = mediaUrl = URL.createObjectURL(blob);
    type = blob.type;
  }
  const el = document.createElement(isVideo(type) ? 'video' : 'img');
  if (el.tagName === 'VIDEO') Object.assign(el, { muted: true, loop: true, autoplay: !calm.matches, playsInline: true });
  else { el.alt = ''; el.decoding = 'async'; }
  el.onerror = () => { if (my === bgSeq) fail(); }; // a replaced background's late error is ignored
  if (el.tagName === 'IMG' && /gif/i.test(type)) el.dataset.animated = '1';
  // the scene draws it (and bends it in the glass) once it can: the first frame of a video, a decoded picture
  const ready = () => { if (my === bgSeq) scene?.setMedia(el, S.bg.blur); };
  if (el.tagName === 'VIDEO') el.addEventListener('loadeddata', ready, { once: true });
  else el.addEventListener('load', ready, { once: true });
  el.src = src;
  box.replaceChildren(el);
}

// Film grain, drawn once (a 140 px tile), on a CPU canvas: reading a GPU canvas back stalled the
// page for ~70 ms at every start, for a texture only your own background uses.
function grain() {
  if (grain.done) return; grain.done = true;
  const c = document.createElement('canvas');
  c.width = c.height = 140;
  const g = c.getContext('2d', { willReadFrequently: true }), img = g.createImageData(140, 140);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  root.style.setProperty('--noise', `url(${c.toDataURL()})`);
}

// ---------- data -> view ----------
function compute() {
  const now = Date.now();
  const all = mergeSources(S.canvas.on ? data.canvas : null, S.skyward.on ? data.skyward : null);
  const models = data.canvas?.grades?.models || {};
  const colors = new Map((data.canvas?.courses || []).map((c) => [norm(c.name), c.color]));
  const items = visibleItems(all, { hidden: data.hidden, hideAbsent: S.hideAbsent, hidePassive: S.hidePassive });
  for (const it of items) {
    it.impact = impactOf(it, models); // also drives priority, even when the chips are off
    it.color ||= colors.get(norm(it.course)) || null;
  }
  return { items, by: groupItems(items, now, data.done), now, models, byKey: new Map(items.map((i) => [i.key, i])) };
}

// A Canvas item went from missing/to-do to turned in: say so once and let it glow.
function notice(items) {
  const first = !seen.size;
  for (const it of items) {
    const was = seen.get(it.key);
    if (!first && (was === 'missing' || was === 'todo') && (it.status === 'submitted' || it.status === 'graded')) {
      fresh.add(it.key);
      toast(T.toast.submitted(it.title));
      setTimeout(() => fresh.delete(it.key), 2400);
    }
    seen.set(it.key, it.status);
  }
}

function render() {
  view = compute();
  if (data.canvas?.at) notice(view.items);
  const a = document.activeElement, fk = a?.closest?.('.task')?.dataset.key, fa = a?.dataset?.act;
  drawHeader();
  drawList();
  drawSide();
  if (fk && !a.isConnected) $(`.task[data-key="${CSS.escape(fk)}"] [data-act="${fa}"]`)?.focus({ preventScroll: true });
}
let queued = 0;
const later = () => { if (!queued) queued = setTimeout(() => { queued = 0; transition(render); }, 30); };

// ---------- real weather ----------
// Only while the "Real" effect is on and a city is set; the scene eases into what it reports.
let stopWx = null, wxKey = '', wxNow = null, wxErr = false;
function weather() {
  const on = S.bg.effect === 'real' && S.place && S.bg.type !== 'image';
  const key = on ? `${S.place.lat},${S.place.lon}` : '';
  if (key === wxKey) return;
  wxKey = key; stopWx?.(); stopWx = null; wxNow = null;
  wxErr = false;
  if (on) stopWx = startWeather(S.place, (m) => { wxErr = !m; if (m) { wxNow = m; scene?.setWeather(m); } settingsUI.weatherChanged(); });
}

// ---------- clock ----------
// Hours and minutes, ticked on the minute (no seconds: nothing moves while you work).
let clockT = 0;
function clock() {
  clearTimeout(clockT);
  const el = $('#clock');
  el.hidden = !S.clock;
  root.classList.toggle("has-clock", !!S.clock); // a class, not :root:has(#clock): that re-styled the whole page on every change
  if (!S.clock) return;
  const d = new Date();
  const h12 = S.clockFmt === '12' ? { hour12: true } : S.clockFmt === '24' ? { hour12: false } : {};
  const parts = new Intl.DateTimeFormat(LANG, { hour: 'numeric', minute: '2-digit', ...h12 }).formatToParts(d);
  const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const period = parts.find((p) => p.type === 'dayPeriod')?.value;
  el.dateTime = d.toISOString();
  const date = d.toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long' });
  el.innerHTML = `<span class="t">${esc(main)}${period ? `<small>${esc(period)}</small>` : ''}</span><span class="d">${esc(date)}</span>`;
  clockT = setTimeout(clock, 60500 - (Date.now() % 60000));
}

// ---------- header ----------
let lastStat = '';
function drawHeader() {
  const { by, now } = view, d = new Date(now);
  const date = d.toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long' });
  // the date lives under the clock; with the clock off (or on a phone) it stays here
  $('#greet').innerHTML = `${esc(T.hello[Math.floor(d.getHours() / 6)])}<span class="gd"> · ${esc(date)}</span>`;
  const m = by.missing.length, t = by.today.length;
  const stat = (n, label, cls = '') => `<span class="stat ${cls}"><b>${n}</b>${esc(label)}</span>`;
  setHTML($('#headline'), !data.canvas && !data.skyward ? esc(root.classList.contains('web') ? T.webWaiting : T.waiting)
    : m || t ? (m ? stat(m, T.stat.missing, 'hot') : '') + (t ? stat(t, T.stat.today) : '')
    : `<span class="stat calm">${esc(T.stat.clear)}</span><span class="soft">${esc(T.calm)}</span>`);
  if (lastStat && lastStat !== m + '|' + t) $$('#headline .stat b').forEach((b) => b.classList.add('bump'));
  lastStat = m + '|' + t;
  $('#headline').setAttribute('aria-label', !data.canvas && !data.skyward ? (root.classList.contains('web') ? T.webWaiting : T.waiting) : T.head(m, t));
  document.title = m + t ? `(${m + t}) Cielo` : 'Cielo';
  drawSync();
}

function drawSync() {
  const btn = $('#sync'), c = data.canvas, now = Date.now();
  const bad = S.canvas.on && c?.error === 'auth', warn = S.canvas.on && c?.error && !bad;
  btn.dataset.state = syncing || (S.canvas.on && !c) ? 'busy' : bad ? 'bad' : warn || data.skyward?.partial ? 'warn' : 'ok';
  const ago = agoLabel(c?.at, now, LANG);
  $('#ago').textContent = syncing ? T.syncing : bad ? T.aside.signedOut : warn ? T.error : ago;
  btn.setAttribute('aria-label', `${T.sync}. ${T.updated(ago)}`);
  btn.title = `${T.sync} (R)`;
}

// ---------- the list ----------
function gainChip(it) {
  if (!S.showAnalysis || !it.impact) return '';
  const c = niceCourse(it.course), miss = it.status === 'missing';
  const long = miss ? T.gainTitle(it.impact, c) : T.worthTitle(it.impact, c);
  return `<span class="gain" title="${esc(long)}"><span aria-hidden="true">${esc(miss ? T.gain(it.impact) : T.worth(it.impact))}</span><span class="sr">${esc(long)}</span></span>`;
}

function row(it, g, i, first) {
  const done = g === 'done', kind = kindOf(it);
  const tags = (kind === 'paper' ? `<span class="tag">${esc(T.kind[kind])}</span>` : '')
    + (done && isFinished(it) && !data.done[it.key] ? `<span class="tag">${esc(T.d.st[it.status])}</span>` : '');
  const due = g === 'missing' ? 'hot' : g === 'today' ? 'soon' : '';
  return `<li class="task${done ? ' is-done' : ''}${first ? ' first' : ''}${fresh.has(it.key) ? ' fresh' : ''}" data-key="${esc(it.key)}" data-vt="r${hash(it.key)}" style="--i:${i}">
    <button class="check${done ? ' on' : ''}" type="button" data-act="done" aria-pressed="${done}" aria-label="${esc(done ? T.undo : T.markDone)}: ${esc(it.title)}">${ICON.check}</button>
    <button class="open" type="button" data-act="detail" aria-haspopup="dialog">
      <span class="r-title" title="${esc(it.title)}">${esc(it.title)}</span>
      <span class="r-meta">${first ? `<span class="first-tag">${esc(T.first)}</span>` : ''}${it.course ? `<i class="dot" style="--c:${colorOf(it)}"></i><span class="course" title="${esc(it.course)}">${esc(niceCourse(it.course))}</span>` : ''}${tags}</span>
    </button>
    <span class="r-side">${g === 'missing' ? gainChip(it) : ''}<span class="r-due ${due}">${esc(dueLabel(it.due, view.now, LANG))}</span>${it.url ? `<a class="go" href="${esc(it.url)}" target="_blank" rel="noopener" aria-label="${esc(T.open)}: ${esc(it.title)}" tabindex="-1">${ICON.out}</a>` : ''}</span>
  </li>`;
}

function drawList() {
  const box = $('#list'), { by } = view;
  const groups = GROUPS.filter((g) => by[g].length);
  if (!groups.length) {
    setHTML(box, data.canvas || data.skyward ? `<p class="empty-note">${esc(T.calm)}</p>` : '');
    return;
  }
  let i = 0, firstDone = false;
  setHTML(box, groups.map((g) => {
    const closed = !!data.collapsed[g];
    const rows = closed ? '' : by[g].map((it) => {
      const first = !firstDone && g !== 'done';
      firstDone = true;
      return row(it, g, i++, first);
    }).join('');
    if (closed) firstDone ||= g !== 'done';
    // avoid-ai-design-ignore: SD5 (the group name carries its status color: Missing, Today…)
    return `<section class="group g-${g}${closed ? ' closed' : ''}" aria-labelledby="h-${g}" data-vt="g-${g}">
      <h2 class="g-h" id="h-${g}"><button class="g-head" type="button" data-group="${g}" aria-expanded="${!closed}" aria-controls="l-${g}">${ICON.chev}<span class="name">${esc(T.groups[g])}</span><span class="sub">${esc(T.sub[g] || '')}</span><span class="n">${by[g].length}</span></button></h2>
      <ol class="rows" id="l-${g}">${rows}</ol>
    </section>`;
  }).join(''));
}

// ---------- side ----------
function drawSide() {
  const side = $('#side'), { items, now, models } = view;
  if (!side.children.length) {
    side.innerHTML = '<section class="card glass" id="cGrades"></section><section class="card glass" id="cWeek"></section><section class="card glass" id="cSrc"></section>';
    $$('.card', side).forEach((c, i) => c.style.setProperty('--i', i));
  }

  const g = $('#cGrades');
  g.hidden = !S.show.grades || !data.canvas?.courses;
  if (!g.hidden) {
    const rows = courseOutlook(data.canvas.courses, models, items).sort((a, b) => b.gain - a.gain || a.now - b.now);
    const bar = (v) => Math.max(0, Math.min(100, v));
    setHTML(g, `<h3>${esc(T.aside.grades)}</h3><p class="hint">${esc(T.aside.gradesSub)}</p>` + (rows.length
      ? `<div class="outlook">${rows.map((c) => `<div class="ol-row" style="--c:${colorOf({ color: c.color, course: c.name })}">
          <a class="name" href="${esc(c.url)}" target="_blank" rel="noopener" title="${esc(niceCourse(c.name))}">${esc(niceCourse(c.name))}</a>
          <span class="ol-bar" aria-hidden="true"><span class="pot" style="--w:${bar(c.potential)}"></span><span class="cur" style="--w:${bar(c.now)}"></span></span>
          <span class="now">${pct(c.now)}</span>${c.gain > 0.05 ? `<span class="to" title="${esc(pct(c.potential))}"><span class="sr">, ${esc(pct(c.potential))}</span><span aria-hidden="true">+${esc((Math.round((c.potential - c.now) * 10) / 10).toLocaleString(LANG))}</span></span>` : '<span class="to none"></span>'}
        </div>`).join('')}</div><p class="fine">${esc(T.aside.approx)}</p>`
      : `<p class="hint">${esc(T.aside.none)}</p>`));
  }

  const w = $('#cWeek');
  w.hidden = !S.show.week;
  if (!w.hidden) {
    // the next seven days at a glance: how many things are due each day, the busiest
    // one called out in words, and each day's titles one hover away
    const wk = weekLoad(items, now, data.done), max = Math.max(1, ...wk.map((d) => d.n));
    const total = wk.reduce((a, d) => a + d.n, 0), peak = wk.reduce((a, d) => (d.n > a.n ? d : a), wk[0]);
    const dayName = (t, long) => new Date(t).toLocaleDateString(LANG, { weekday: long ? 'long' : 'short' }).replace('.', '');
    const titles = (d) => d.items.map((it) => '• ' + it.title).join('\n');
    const sum = !total ? T.aside.weekFree : T.aside.weekSum(total, peak.n > 1 ? dayName(peak.day, true) : '', peak.n);
    setHTML(w, `<h3>${esc(T.aside.week)}</h3><p class="hint">${esc(sum)}</p><div class="week" role="list">${wk.map((d, i) => {
      const day = new Date(d.day), busy = d.n && d === peak && d.n > 1;
      return `<div class="day${i === 0 ? ' today' : ''}${busy ? ' peak' : ''}${d.n ? '' : ' free'}" role="listitem" title="${esc(d.n ? titles(d) : T.aside.free)}">
        <b aria-hidden="true">${d.n || '·'}</b><span class="bar" style="--h:${d.n ? Math.round(14 + (d.n / max) * 44) : 4}px" aria-hidden="true"></span>
        <span class="dn" aria-hidden="true">${esc(i === 0 ? T.aside.todayShort : dayName(d.day))}<small>${day.getDate()}</small></span>
        <span class="sr">${esc(dayName(d.day, true))}: ${d.n}</span></div>`;
    }).join('')}</div>`);
  }

  // Connections only show up when one needs you; otherwise the sync capsule says it all.
  const c = data.canvas, sky = data.skyward;
  const auth = S.canvas.on && c?.error === 'auth', cErr = S.canvas.on && c?.error && !auth;
  // Skyward is only read while you look at it: after five days its list is probably out of date
  const skyOld = !!sky?.at && Date.now() - sky.at > 5 * DAY;
  const skyNeeds = S.skyward.on && (!sky?.at || sky.partial || skyOld);
  const src = $('#cSrc');
  src.hidden = !auth && !cErr && !skyNeeds;
  if (!src.hidden) {
    const sText = !sky?.at ? `${T.aside.never}. ${T.aside.skyHint}` : sky.partial ? T.aside.skyPartial(sky.items.length, sky.count) : T.aside.skyOld(agoLabel(sky.at, Date.now(), LANG));
    setHTML(src, `<h3>${esc(T.aside.sources)}</h3>
      ${auth || cErr ? `<div class="src-row"><i class="led ${auth ? 'bad' : 'warn'}"></i><span class="what">${esc(T.aside.canvas)}<small>${esc(auth ? T.aside.signedOut : T.aside.canvasErr(c.error))}</small></span>${auth ? `<a class="btn small primary" href="${esc(S.canvas.login)}" target="_blank" rel="noopener">${esc(T.aside.signIn)}</a>` : `<button class="btn small" type="button" data-act="retry">${esc(T.aside.retry)}</button>`}</div>` : ''}
      ${skyNeeds ? `<div class="src-row"><i class="led warn"></i><span class="what">${esc(T.aside.skyward)}<small>${esc(sText)}</small></span><a class="btn small" href="${esc(S.skyward.url)}" target="_blank" rel="noopener">${esc(T.aside.openSky)}</a></div>` : ''}`);
  }
  $('.layout').classList.toggle('solo', $$('.card', side).every((x) => x.hidden));
  panels();
}

// On a wide screen the page does not scroll (the list and the side scroll inside
// their panels), so the panels stay put and the scene draws their glass exactly
// under them. A narrow screen scrolls the page; there the panels keep CSS glass,
// which the compositor moves with the scroll in the same frame.
const wide = matchMedia('(min-width: 900px) and (min-height: 560px)'); // same as the app layout in app.css
let sceneOn = false;
function panels() {
  const gl = sceneOn && wide.matches; // your own background too: the scene draws it (scene.setMedia)
  root.classList.toggle('gl-glass', gl);
  // the dialogs last: they sit above the page, and their glass is drawn above its glass
  scene?.setPanels(gl ? [$('#capsule'), $('#list'), ...$$('.card:not([hidden])'), { el: $('#layer'), dialog: true }, { el: $('#settings'), dialog: true }] : []);
}
// A dialog pushes the page back (it dims and recedes) instead of blurring it every frame.
function back(on) { root.classList.toggle('back', on); scene?.setModal(on); }
addEventListener('cielo:modal', (e) => back(e.detail));
wide.addEventListener('change', panels);
// the list and the side column end on the same line: the list is at least as tall as the cards beside
// it (measured, so it follows whatever cards are shown), never shorter with its groups folded
{
  const side = $('.side'), lay = $('.layout');
  const ro = side && lay && new ResizeObserver(() => {
    const last = [...side.children].filter((c) => !c.hidden && c.offsetParent).at(-1);
    lay.style.setProperty('--side-h', last ? `${Math.round(last.getBoundingClientRect().bottom - side.getBoundingClientRect().top)}px` : '0px');
  });
  if (ro) for (const el of [side, ...side.children]) ro.observe(el);
}

// A row's hover light follows the mouse (set on the row only: its few children are all that
// restyle), at most once a frame, never while the list scrolls (the hover is off then anyway).
let lightE = null;
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (!lightE) requestAnimationFrame(() => {
    const ev = lightE; lightE = null;
    const row = ev.target.closest?.('.task');
    if (!row || row.closest('.scrolling')) return;
    const r = row.getBoundingClientRect();
    row.style.setProperty('--mx', `${Math.round(ev.clientX - r.left)}px`);
    row.style.setProperty('--my', `${Math.round(ev.clientY - r.top)}px`);
  });
  lightE = e;
}, { passive: true });

// ---------- marks ----------
const mineLocal = new Set();
async function setMark(kind, key, val) {
  const next = { ...data[kind] };
  if (val == null) delete next[key]; else next[key] = val;
  data[kind] = next;
  mineLocal.add(kind + JSON.stringify(next));
  await chrome.storage.local.set({ [kind]: next });
}

const busy = new Set();
const once = (fn) => async (key) => {
  if (busy.has(key)) return;
  busy.add(key);
  try { await fn(key); } finally { busy.delete(key); }
};
const toggleDone = once(async (key) => {
  const it = view.byKey.get(key);
  if (!it) return;
  const was = data.done[key];
  if (!was && isFinished(it)) return toast(T.toast.already);
  const el = rowOf(key);
  if (!was && el && !calm.matches) { $('.check', el)?.classList.add('on'); await wait(260); }
  await setMark('done', key, was ? null : Date.now());
  undo.push({ kind: 'done', key, prev: was ?? null });
  await transition(render);
  toast(was ? T.toast.undone : T.toast.done, was ? null : { label: T.undo, fn: undoLast });
});

const hide = once(async (key) => {
  const it = view.byKey.get(key);
  if (!it || data.hidden[key]) return;
  await setMark('hidden', key, { t: Date.now(), title: it.title, course: niceCourse(it.course) });
  undo.push({ kind: 'hidden', key, prev: null });
  await transition(render);
  toast(T.toast.hidden, { label: T.undo, fn: undoLast });
});

let undoing = false;
async function undoLast() {
  if (undoing) return;
  const u = undo.pop();
  if (!u) return;
  undoing = true;
  try {
  await setMark(u.kind, u.key, u.prev);
  await transition(render);
  toast(T.toast.undone);
  } finally { undoing = false; }
}

async function toggleGroup(g) {
  data.collapsed = { ...data.collapsed, [g]: !data.collapsed[g] };
  transition(render);
  await chrome.storage.local.set({ collapsed: data.collapsed });
}

// ---------- toast + screen reader notes ----------
let toastT = 0;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="btn small" type="button">${esc(action.label)}</button>` : ''}`;
  if (action) $('button', el).onclick = () => { el.classList.remove('show'); action.fn(); };
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), action ? 6000 : 3400);
}
const announce = (msg) => { const n = $('#sr'); n.textContent = ''; setTimeout(() => { n.textContent = msg; }, 30); };

// ---------- detail layer ----------
const ALLOWED = new Set(['P', 'BR', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'U', 'A', 'BLOCKQUOTE', 'CODE', 'PRE', 'SPAN', 'DIV', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'HR', 'SUB', 'SUP']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'TEMPLATE', 'LINK', 'META', 'SVG', 'MATH', 'IMG', 'VIDEO', 'AUDIO', 'NOSCRIPT']);

// Canvas descriptions are teacher HTML. Keep the text and simple formatting, drop
// everything else (scripts, styles, attributes, embeds). Links open in a new tab.
function clean(html, base) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const walk = (node) => {
    for (const el of [...node.children]) {
      const tag = el.tagName.toUpperCase(); // <svg>, <math> and what is inside them stay lowercase
      if (DROP.has(tag)) { el.remove(); continue; }
      walk(el);
      if (/^H[1-6]$/.test(tag)) {
        const p = doc.createElement('p'), b = doc.createElement('strong');
        b.append(...el.childNodes); p.append(b); el.replaceWith(p);
        continue;
      }
      if (!ALLOWED.has(tag)) { el.replaceWith(...el.childNodes); continue; }
      const href = el.getAttribute('href');
      for (const a of [...el.attributes]) el.removeAttribute(a.name);
      if (el.tagName === 'A' && href) {
        let u = null;
        try { u = new URL(href, base); } catch {}
        if (u && /^https?:$/.test(u.protocol)) { el.href = u.href; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
      }
    }
  };
  walk(doc.body);
  return doc.body.textContent.trim() ? doc.body.innerHTML : '';
}

const when = (iso) => new Date(iso).toLocaleString(LANG, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function facts(it, det) {
  const f = [], now = Date.now();
  const add = (label, value, cls = '') => f.push(`<div class="fact ${cls}"><b>${esc(value)}</b><span>${esc(label)}</span></div>`);
  const st = data.done[it.key] ? 'done' : it.status;
  add(T.d.due, dueLabel(it.due, now, LANG), st === 'missing' ? 'hot' : ''); // the status is the chip by the title
  const pts = det?.points ?? it.points;
  if (pts != null) add(T.d.points, pts.toLocaleString(LANG));
  if (S.showAnalysis && it.impact) add(T.d.impact, st === 'missing' ? T.gain(it.impact) : T.worth(it.impact), 'acc');
  if (det?.attempts != null) add(T.d.attempts, det.attempts < 0 ? T.d.unlimited : det.attempts);
  if (det?.timeLimit) add(T.d.timeLimit, `${det.timeLimit} min`);
  if (det?.questions) add(T.d.questions, det.questions);
  if (det?.lockAt) add(T.d.locks, when(det.lockAt), det.locked || new Date(det.lockAt) - now < 2 * DAY ? 'hot' : '');
  else if (det?.locked) add(T.d.status, T.d.locked, 'hot');
  if (it.category) add(T.d.category, it.category);
  const types = (det?.types?.length ? det.types : it.types) || [];
  if (types.length) add(T.d.how, types.map((t) => T.d.types[t] || t).join(', '));
  return f.join('');
}

const copyBtn = (what, label, icon) => icon
  ? `<button class="icon-btn copy" type="button" data-act="copy" data-what="${what}" title="${esc(label)}" aria-label="${esc(label)}">${ICON.copy}${ICON.ok}<span class="sr">${esc(label)}</span></button>`
  : `<button class="btn small quiet copy" type="button" data-act="copy" data-what="${what}">${ICON.copy}${ICON.ok}<span>${esc(label)}</span></button>`;

function layerHTML(it) {
  const skyOnly = !it.sources?.includes('canvas');
  const from = it.sources?.length > 1 ? T.d.from.both : T.d.from[it.sources?.[0] || 'canvas'];
  const st = data.done[it.key] ? 'done' : it.status;
  return `<div class="content">
    <div class="scroll">
      <div class="row1"><span class="t-course"><i style="--c:${colorOf(it)}"></i><span>${esc(niceCourse(it.course))}</span></span><span class="chip st-${esc(st)}">${esc(T.d.st[st] || st)}</span><span class="badge">${esc(from)}</span><span class="acts">${copyBtn('title', T.d.copyTitle, true)}<button class="icon-btn x" type="button" data-act="close" aria-label="${esc(T.s.close)}">${ICON.x}</button></span></div>
      <h2 id="layerTitle">${esc(it.title)}</h2>
      <div class="facts" id="facts">${facts(it, null)}</div>
      ${it.absent ? `<p class="note">${esc(T.d.absent)}</p>` : ''}
      ${it.skyLate && st === 'submitted' ? `<p class="note soft">${esc(T.d.skyLate)}</p>` : ''}
      <div class="desc-head"><h3>${esc(T.d.instructions)}</h3>${skyOnly ? '' : copyBtn('desc', T.d.copyText)}</div>
      <div class="desc" id="desc">${skyOnly ? `<p class="muted">${esc(T.d.skyOnly)}</p>` : '<div class="shimmer"></div><div class="shimmer" style="width:82%"></div><div class="shimmer" style="width:64%"></div>'}</div>
    </div>
    <div class="bar">
      ${skyOnly && it.courseId && S.canvas.on ? `<a class="btn primary" href="${esc(`${S.canvas.url.replace(/\/+$/, '')}/courses/${it.courseId}/assignments`)}" target="_blank" rel="noopener">${esc(T.d.openCourse)}${ICON.out}</a>` : ''}
      ${it.url && !(skyOnly && it.courseId && S.canvas.on) ? `<a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(skyOnly ? T.d.openSkyward : T.d.openCanvas)}${ICON.out}</a>` : ''}
      <button class="btn" type="button" data-act="done">${esc(data.done[it.key] ? T.undo : T.markDone)}</button>
      <span class="more">${skyOnly && it.courseId && S.canvas.on && it.url ? `<a class="btn quiet" href="${esc(it.url)}" target="_blank" rel="noopener">Skyward${ICON.out}</a>` : ''}<button class="btn quiet" type="button" data-act="hide">${esc(T.hide)}</button></span>
    </div>
  </div>`;
}

let layerKey = null, layerLast = null, layerBusy = null;

// The layer grows out of the task you clicked and shrinks back into it.
// Interruptible: a close that starts while the open still plays (or the other way round)
// starts from where the layer is on screen now, never from its end state. A close holds its
// last frame (fill) until the layer is hidden, so it never flashes back open for a frame.
const phone = matchMedia('(max-width: 720px)');
function morph(layer, from, closing) {
  const live = layer._anim?.playState === 'running';
  const now = live ? { transform: getComputedStyle(layer).transform, opacity: +getComputedStyle(layer).opacity } : null;
  layer._anim?.cancel(); layer._fade?.cancel();
  const content = layer.querySelector('.content');
  let anim;
  if (phone.matches) {
    // on a phone the detail is a sheet: it rises from the bottom edge and leaves the same way
    layer.style.translate = ''; layer.style.scale = ''; layer._shape = null;
    const up = { transform: 'translate3d(0, 0, 0)' }, down = { transform: 'translate3d(0, 100%, 0)' };
    const M = motion(), duration = closing ? M.t2 : M.t3;
    anim = layer.animate([now ? { transform: now.transform } : closing ? up : down, closing ? down : up],
      { duration, easing: M.ease, fill: closing ? 'forwards' : 'none' });
  } else {
    // Wide screens: the glass grows out of the row it came from and shrinks back into it (motion.js)
    layer._anim?.cancel();
    const src = from;
    return glassMorph(layer, closing ? { to: src || 'shrink', p: 0, spring: SPRINGS.close } : { from: src, to: 'full', p: 1, spring: SPRINGS.open, content });
  }
  layer._anim = anim;
  scene?.kick(anim.effect.getTiming().duration + 60); // the glass under it follows every frame
  return settle(anim, anim.effect.getTiming().duration);
}
async function openDetail(key, from) {
  const it = view.byKey.get(key);
  if (!it) return;
  const src = shapeOf(from); // measured before the DOM changes: after, it forced a full style and layout pass (120 ms)
  // a close still playing is caught where it is: morph() starts from the layer's place on screen
  const layer = $('#layer'), scrim = $('#scrim');
  layerKey = key;
  layerLast = document.activeElement;
  layer.innerHTML = layerHTML(it);
  layer.style.pointerEvents = '';
  layer.hidden = false;
  scrim.hidden = false;
  setModal(true);
  requestAnimationFrame(() => scrim.classList.add('open'));
  glassScroll($('.scroll', layer)); elasticScroll($('.scroll', layer)); // the content is new each time: so is its bar (the old one cleans itself up)
  const landed = morph(layer, src);
  $('.x', layer).focus({ preventScroll: true });
  if (!it.sources?.includes('canvas') || !it.url) return;

  // the details are asked for now, but go in once the glass has landed: a layout in mid-flight dropped frames
  const [res] = await Promise.all([chrome.runtime.sendMessage({ type: 'detail', url: it.url }).catch((e) => ({ error: String(e) })), landed]);
  if (layerKey !== key) return;
  const desc = $('#desc', layer);
  // the details arrive after the layer is up: it grows to fit them smoothly (no jump), the text fades in
  reflow(layer, () => {
    if (!res || res.error) { desc.innerHTML = `<p class="muted">${esc(T.d.noDesc)}</p>`; return; }
    setHTML($('#facts', layer), facts(it, res));
    const html = clean(res.description, it.url);
    desc.innerHTML = html || `<p class="muted">${esc(T.d.noDesc)}</p>`;
    if (!html) $('[data-what="desc"]', layer)?.remove();
    if (res.comments?.length) desc.insertAdjacentHTML('afterend', talkHTML(res.comments));
  }, desc);
}
// Teacher comments, folded by default (one line: how many, and who wrote last); open stays open
const talkHTML = (list) => `<details class="talk"${localStorage.cieloTalk === '1' ? ' open' : ''}><summary><h3>${esc(T.d.comments)}</h3><span class="n">${list.length}</span><span class="last">${esc(list.at(-1).self ? T.d.you : list.at(-1).by)}: ${esc(list.at(-1).text.slice(0, 80))}</span></summary><div class="msgs">${list.map((c) => `<div class="msg${c.self ? ' me' : ''}"><div class="who"><b>${esc(c.self ? T.d.you : c.by)}</b>${c.at ? `<span>${esc(agoLabel(Date.parse(c.at), Date.now(), LANG))}</span>` : ''}</div><p>${esc(c.text)}</p></div>`).join('')}</div></details>`;
// a fold inside a dialog opens and closes through reflow(): the dialog resizes smoothly, never jumps
document.addEventListener('click', (e) => {
  const sum = e.target.closest?.('#layer details > summary, #settings details > summary');
  if (!sum) return;
  e.preventDefault();
  const d = sum.parentElement, box = d.closest('#layer, #settings');
  reflow(box, () => { d.open = !d.open; }, d.open ? null : [...d.children].find((c) => c !== sum));
  if (d.matches('.talk')) localStorage.cieloTalk = d.open ? '1' : '0';
});
// Any change of a dialog's content: the box moves to its new size over 260 ms instead of jumping
// (an added transform, so it composes with whatever animation it already has), the new part fades in.
function reflow(box, change, fresh) {
  const a = box.getBoundingClientRect();
  change();
  const b = box.getBoundingClientRect(), dy = a.top - b.top;
  if (calm.matches || box.hidden) return;
  const M = motion();
  if (Math.abs(dy) > .5) box.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: M.t2, easing: M.ease, composite: 'add' });
  fresh?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.t2, easing: M.out });
  scene?.kick(M.t2 + 60);
}

// flung: the sheet was dragged off screen already; nothing left to animate
function closeDetail(flung) {
  const layer = $('#layer'), scrim = $('#scrim');
  if (layer.hidden || !layerKey) return layerBusy;
  const key = layerKey, home = shapeOf(rowOf(key)); // measured before anything changes
  layerKey = null;
  scrim.classList.remove('open');
  layer.style.pointerEvents = 'none'; // leaving: clicks go through it to the page (to open the next task)
  if ($('#settings').hidden) setModal(false); // the page comes forward (and takes clicks) while the detail leaves
  const target = rowOf(key);
  layerBusy = (flung === true ? Promise.resolve() : morph(layer, home, true)).then(() => {
    layerBusy = null;
    if (layerKey) return; // opened again while it was leaving
    layer.hidden = true;
    layer._anim?.cancel(); layer._fade?.cancel(); // the held last frame goes with it
    if ($('#settings').hidden) scrim.hidden = true;
    const back = layerLast?.isConnected ? layerLast : target && $('.open', target);
    back?.focus?.({ preventScroll: true, focusVisible: root.classList.contains('kbd') }); // a ring only for keyboard users
  });
  return layerBusy;
}

// Clipboard API first; the old execCommand path covers pages without clipboard permission.
async function writeClip(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  return ok;
}

// Copy: the icon turns into a check, a ring spreads from the button and the copied text glows once.
async function copy(btn) {
  const layer = $('#layer');
  const target = btn.dataset.what === 'desc' ? $('#desc', layer) : $('#layerTitle', layer);
  if (!(await writeClip(target.innerText.trim()))) return toast(T.toast.copyFail);
  btn.focus({ preventScroll: true });
  const label = $('span', btn), was = btn._label || (btn._label = label.textContent);
  btn.classList.remove('done');
  target.classList.remove('flash-copy');
  void btn.offsetWidth;
  btn.classList.add('done');
  target.classList.add('flash-copy');
  label.textContent = T.toast.copied;
  announce(T.toast.copied);
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.classList.remove('done'); label.textContent = was; }, 1600);
}

$('#layer').addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, key = layerKey;
  if (act === 'close') closeDetail();
  else if (act === 'copy') copy(el);
  else if (act === 'done' && key) {
    if (!data.done[key] && isFinished(view.byKey.get(key) || {})) return toast(T.toast.already);
    await closeDetail();
    toggleDone(key);
  } else if (act === 'hide' && key) { await closeDetail(); hide(key); }
});

// ---------- keyboard ----------
function move(dir, from) {
  const all = $$('.task .open');
  if (!all.length) return false;
  const i = all.indexOf(from.closest?.('.task')?.querySelector('.open'));
  const next = all[i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + dir))];
  next.focus({ preventScroll: true });
  next.closest('.task').scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
  return true;
}

document.addEventListener('keydown', (e) => {
  if (settingsUI.keydown(e)) return;
  const layer = $('#layer');
  if (layerKey) { // open (a closing layer no longer takes keys)
    if (e.key === 'Escape') { e.preventDefault(); closeDetail(); }
    else if (e.key === 'Tab') trapFocus(e, layer);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, textarea, select, [contenteditable]')) return;
  const key = e.target.closest?.('.task')?.dataset.key;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (move(e.key === 'ArrowDown' ? 1 : -1, e.target)) e.preventDefault(); return; }
  const k = e.key.toLowerCase();
  if (k === 'r') sync();
  else if (k === ',') settingsUI.open();
  else if (k === 'x' && key) toggleDone(key);
  else if (k === 'h' && key) hide(key);
  else if (k === 'z') undoLast();
  else return;
  e.preventDefault();
});

// ---------- clicks ----------
document.addEventListener('click', (e) => {
  if (e.target.closest('#layer, #settings')) return;
  if (e.target.id === 'scrim') { closeDetail(); settingsUI.close(); return; }
  const head = e.target.closest('.g-head');
  if (head) return toggleGroup(head.dataset.group);
  if (e.target.closest('#sync, [data-act="retry"]')) return sync();
  if (e.target.closest('#settingsBtn')) return settingsUI.open();
  const el = e.target.closest('[data-act]');
  const key = el?.closest('.task')?.dataset.key;
  if (!key) return;
  if (el.dataset.act === 'detail') openDetail(key, el.closest('.task'));
  else if (el.dataset.act === 'done') toggleDone(key);
});

// ---------- sync ----------
async function sync() {
  if (syncing) return;
  syncing = true;
  drawSync();
  try { await chrome.runtime.sendMessage({ type: 'sync' }); } catch {}
  syncing = false;
  drawSync();
  const b = $('#sync');
  b.classList.remove('landed');
  void b.offsetWidth;
  b.classList.add('landed');
}

function schedule() {
  if (pollEvery === S.refresh) return;
  pollEvery = S.refresh;
  clearInterval(poll);
  poll = setInterval(() => { if (!document.hidden && S.canvas.on) sync(); }, S.refresh * 6e4);
}
const stale = () => S.canvas.on && (!data.canvas?.at || Date.now() - data.canvas.at > 45e3);

// ---------- settings ----------
// Look-only changes skip the page snapshot: the colors and the scene ease on their own.
const LOOK = ['accent', 'glass', 'textScale', 'bg'];
async function update(patch) {
  S = applyPatch(S, patch);
  if (Object.keys(patch).every((k) => LOOK.includes(k))) await applyBackground();
  else await transition(async () => { await applyBackground(); render(); });
  schedule();
  mine.add(JSON.stringify(S));
  await saveSettings(S);
}
const mine = new Set(); // settings this page wrote, so their echo is ignored

let installEv = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; });
const install = async () => { if (!installEv) return false; installEv.prompt(); const r = await installEv.userChoice.catch(() => null); installEv = null; return r?.outcome === 'accepted'; };
// A slider being dragged: only what it changes on screen, every frame (no save, no re-render);
// the save happens once, when it is let go. One place, whatever the slider.
function preview(p) {
  const st = root.style;
  if ('glass' in p) glassLook(p.glass);
  if ('accent' in p) st.setProperty('--accent', p.accent);
  if ('textScale' in p) st.setProperty('--scale', p.textScale / 100);
  if ('blur' in p) { st.setProperty('--bg-blur', `${p.blur}px`); scene?.setMediaBlur(p.blur); }
  if ('dim' in p) st.setProperty('--bg-dim', p.dim / 100);
}
const settingsUI = createSettings({ canInstall: () => !!installEv, install, weatherNow: () => (wxNow ? describe(wxNow, LANG) : ''), weatherFailed: () => wxErr && !wxNow, S: () => S, data: () => data, handoff: () => ({ items: view.items, courses: data.canvas?.courses || [], done: data.done || {}, canvasAt: data.canvas?.at, skywardAt: data.skyward?.at }), update, applyBackground, toast, setMark, render, sync, preview });
// the first Settings open was the slow one (160 ms): build it while nothing else is going on
// after the entrance has played (never during it), in the next idle time
setTimeout(() => (self.requestIdleCallback || ((f) => setTimeout(f, 50)))(() => settingsUI.prewarm(), { timeout: 4000 }), 1600);

// ---------- CSS liquid glass (phones, dialogs, toast) ----------
installLens();
installSprings();
// a press-and-drag is a gesture, not a native drag of a link or picture, and a right click or
// long press on a control opens nothing; text you can read (the detail) keeps both
const readable = (t) => t?.closest?.('input, textarea, [contenteditable="true"], .desc, .layer h2');
document.addEventListener('dragstart', (e) => { if (!readable(e.target.nodeType === 3 ? e.target.parentElement : e.target)) e.preventDefault(); });
document.addEventListener('contextmenu', (e) => { if (!readable(e.target) && !String(getSelection())) e.preventDefault(); });

// ---------- scrolling ----------
for (const el of [$('#list'), $('.side')]) {
  glassScroll(el);
  let t = 0; // hover stays off until the scroll settles (app.css: .scrolling)
  el.addEventListener('scroll', () => { if (!t) el.classList.add('scrolling'); clearTimeout(t); t = setTimeout(() => { t = 0; el.classList.remove('scrolling'); }, 140); }, { passive: true });
}

// ---------- phone gestures ----------
sheetDrag($('#layer'), () => $('#layer .scroll'), () => closeDetail(true));
sheetDrag($('#settings'), () => $('#settings .pane'), () => settingsUI.close());
tabSwipe($('#settings'), () => $('#settings .pane'));

// ---------- live updates ----------
chrome.storage.onChanged.addListener((ch, area) => {
  // another open dashboard changed the settings (our own saves echo back here too: skip those)
  if (area === 'sync' && ch.settings) {
    const next = withDefaults(ch.settings.newValue);
    const key = JSON.stringify(next);
    if (mine.delete(key)) return;
    if (key !== JSON.stringify(S)) { S = next; applyBackground(); schedule(); later(); }
  }
  if (area === 'local') {
    for (const k of ['canvas', 'skyward']) if (k in ch) data[k] = ch[k].newValue || null;
    let theirs = ['canvas', 'skyward'].some((k) => k in ch);
    for (const k of ['done', 'hidden', 'collapsed']) {
      if (!(k in ch) || mineLocal.delete(k + JSON.stringify(ch[k].newValue || {}))) continue;
      data[k] = ch[k].newValue || {}; theirs = true;
    }
    if (theirs) later();
  }
});

// back online: catch up at once instead of at the next poll
addEventListener('online', () => { if (stale()) sync(); });

// 'System' language: follow the browser when its language changes
addEventListener('languagechange', () => { if (S.lang === 'system') { applyLook(); later(); } });

document.addEventListener('visibilitychange', () => {
  const v = $('#media video');
  if (document.hidden) { v?.pause(); clearTimeout(clockT); return; }
  clock();
  if (v && !calm.matches) v.play().catch(() => {});
  render();
  if (stale()) sync();
});
setInterval(() => {
  if (document.hidden) return;
  render(); // relative times ("in 20 min")
}, 30e3);

// ---------- boot ----------
// Unpacked copy with newer files on disk (a new release copied in): reload the
// extension so its background updates too; it reopens this page by itself.
async function freshen() {
  if (location.protocol !== 'chrome-extension:' || chrome.runtime.getManifest().update_url) return false;
  try {
    const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (disk.version === chrome.runtime.getManifest().version) return false;
    // never a reload loop: at most one self-reload every two minutes
    const { freshenAt = 0 } = await chrome.storage.local.get('freshenAt');
    if (Date.now() - freshenAt < 120e3) return false;
    await chrome.storage.local.set({ freshenAt: Date.now() });
    await chrome.storage.local.set({ reopen: Date.now() });
    chrome.runtime.reload();
    return true;
  } catch { return false; }
}

(async function boot() {
  if (await freshen()) return;
  const sr = document.createElement('div');
  sr.id = 'sr'; sr.className = 'sr'; sr.setAttribute('aria-live', 'polite');
  document.body.append(sr);
  const [s, local] = await Promise.all([getSettings(), chrome.storage.local.get(['canvas', 'skyward', 'done', 'hidden', 'collapsed'])]);
  S = s;
  Object.assign(data, {
    canvas: local.canvas || null, skyward: local.skyward || null,
    done: local.done || {}, hidden: local.hidden || {}, collapsed: local.collapsed || { done: true },
  });
  // 1920 px covers screens up to about 1600 CSS px at this render scale; bigger ones get the 2880 px file
  const big = innerWidth * Math.min(devicePixelRatio || 1, 1.25) > 1920;
  scene = createScene($('#scene'), { src: new URL(`bg/valley-${big ? 2880 : 1920}.webp`, import.meta.url).href, onFail: () => { sceneOn = false; root.classList.remove('has-scene'); root.classList.add('no-scene'); panels(); } });
  onMotionFrame(() => scene?.kick(50)); // a glass shape moved this frame: the scene redraws it
  if (location.pathname.includes('/dev/')) window.__cielo = { get scene() { return scene; } }; // dev page only
  await applyBackground(true);
  render();
  // the photo comes into focus, then the page settles onto it; a slow GPU never holds the page back
  // the page shows once the photo and the typeface are ready (never later than 700 ms): no font swap, no pop
  const [gl] = await Promise.all([Promise.race([scene?.ready ?? false, wait(1200).then(() => null)]), Promise.race([document.fonts.ready, wait(1200)])]);
  // a late scene fades in over the page that is already up: the panes keep their CSS glass until the
  // scene's own glass is fully on screen (dropping it at once left them bare for a moment: the flash)
  const start = (late) => {
    root.classList.add('has-scene'); scene.reveal(late);
    const on = () => { sceneOn = true; root.classList.remove('no-scene'); panels(); };
    if (late && !calm.matches) setTimeout(on, 340); else on();
  };
  if (gl) start(false);
  else { root.classList.add('no-scene'); scene?.ready.then((ok) => { if (ok) start(true); }); } // late: the photo is already up, no second reveal
  // the page shows on the frame after the scene has drawn the photo (it showed one frame early, on bare ground)
  if (gl) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  document.body.classList.remove('boot');
  document.body.classList.add('entering');
  setTimeout(() => document.body.classList.remove('entering'), 800);
  schedule();
  if (stale()) sync();
})();
