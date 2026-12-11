import { glassMorph, shapeOf, SPRINGS } from './motion.js';
// Settings: one glass panel with tabs on the left. Every change applies live.
import { DEFAULTS, EFFECTS, originOf, WEB_URL } from '../lib/settings.js';
import { T, LANGS, LANG } from '../lib/i18n.js';
import { saveBg, clearBg, loadBg, probe, isVideo, MAX_BYTES } from './media.js';
import { $, $$, esc, trapFocus, setModal } from './dom.js';
import { glassScroll } from './scroll.js';
import { glideSeg, glideTab, liquidControls, elasticScroll } from './gestures.js';
import { openPicker } from './picker.js';
import { findCity } from './weather.js';
const X = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ACCENTS = ['#e9a15b', '#e7806b', '#de8aa0', '#8fbf8a', '#7fa8d8', '#cdb79a'];
const ICONS = {
  scene: '<path d="M3 19l6-9 4 5 3-4 5 8z"/><circle cx="16.5" cy="6.5" r="2"/>',
  look: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  tasks: '<path d="M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h10"/>',
  sources: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  hidden: '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.6 6.6C4.3 8.2 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1"/>',
  keys: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

export function createSettings(ctx) {
  const box = $('#settings'), scrim = $('#scrim');
  let tab = 'scene', lastFocus = null, previewUrl = null, closing = 0, focusT = 0, closeSeq = 0;
  const S = () => ctx.S();

  const seg = (name, value, opts) => `<span class="seg" role="radiogroup"><i class="seg-pill" aria-hidden="true"></i>${opts.map(([v, l]) =>
    `<label><input type="radio" name="${name}" value="${v}"${String(value) === String(v) ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</span>`;
  // the pill under the chosen option glides to the new one on a spring, stretching with its
  // speed (gestures.js); a redraw places it without motion
  function segPills(animate) {
    for (const sg of $$('.seg', box)) {
      const on = $('input:checked + span', sg), pill = $('.seg-pill', sg);
      if (!on || !pill) continue;
      const lab = on.parentElement; // the label is the positioned box: measure it, not the span
      glideSeg(pill, lab.offsetLeft - 4, lab.offsetWidth, animate);
    }
  }
  const sw = (name, on, title, hint) => `<label class="row"><span class="txt">${esc(title)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><input class="switch" type="checkbox" name="${name}"${on ? ' checked' : ''}></label>`;

  const folds = { link: false, hidden: false };
  const fold = (key, title, body, n) => `<details class="fold" data-fold="${key}"${folds[key] ? ' open' : ''}><summary><svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>${esc(title)}${n ? `<span class="n">${n}</span>` : ''}</summary><div class="fold-body">${body}</div></details>`;
  // a slider with its value beside the label; --p paints the filled part of the track
  const FMT = { glass: (v) => (+v ? `${v}%` : T.s.solid), bgBlur: (v) => `${v} px`, bgDim: (v) => `${v}%`, textScale: (v) => `${v}%` };
  const range = (name, label, min, max, step, value, hint = '') => `<div class="rng"><div class="rng-head"><label class="lbl" for="${name}">${label}</label><output for="${name}" id="${name}Out">${FMT[name](value)}</output></div>${hint}
      <span class="rs" style="--p:${((value - min) / (max - min)) * 100}"><span class="rs-track"><span class="rs-fill"></span></span><span class="rs-thumb"></span>
      <input class="range" id="${name}" type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}"></span></div>`;
  const FX_ICON = {
    real: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>',
    rain: '<path d="M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.4A3.3 3.3 0 0 1 17 15z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/>',
    drizzle: '<path d="M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.4A3.3 3.3 0 0 1 17 15z"/><path d="M9 19h.01M12.5 20.5h.01M16 19h.01"/>',
    storm: '<path d="M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.4A3.3 3.3 0 0 1 17 14z"/><path d="M12.5 14l-2 3.5h3l-2 3.5"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5L12 6l2.5-1.5M9.5 19.5L12 18l2.5 1.5"/>',
    fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
    clouds: '<path d="M7 18a4.5 4.5 0 0 1 .4-9 5.5 5.5 0 0 1 10.6 1.6A3.8 3.8 0 0 1 17.5 18z"/>',
    clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
    sunset: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0"/><path d="M12 6.5v2.5M5.3 9.8l1.6 1.6M18.7 9.8l-1.6 1.6M7 21.5h10"/>',
    night: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/><path d="M17 3.5v2M16 4.5h2"/>',
    still: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 16l5-5 4 4 2.5-2.5 5.5 5"/>',
  };
  const fxIcon = (k) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FX_ICON[k]}</svg>`;
  const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const FILE = '<input type="file" id="bgFile" accept="image/*,video/mp4,video/webm">';

  const panes = {
    scene() {
      const s = S(), t = T.s, b = s.bg;
      const has = !!b.url, own = b.type === 'image' && has;
      return `<section class="bg-sec">
          <div class="bgpick" role="radiogroup" aria-label="${t.tabs.scene}">
            <label class="bgcard"><input type="radio" name="bgType" value="scene"${own ? '' : ' checked'}><span class="pic valley"></span><span class="cap">${t.valley}<small>${esc(t.effects[b.effect])}</small></span></label>
            ${has ? `<label class="bgcard"><input type="radio" name="bgType" value="image"${own ? ' checked' : ''}><span class="pic" id="thumb"></span><span class="cap">${t.yours}<small id="bgMeta">${b.url === 'local' ? '' : t.kinds.link}</small></span></label>`
              : `<label class="bgcard add">${FILE}<span class="pic">${PLUS}</span><span class="cap">${t.yours}<small>${t.yoursNone}</small></span></label>`}
          </div>
          ${has ? `<div class="bg-acts"><label class="btn small">${FILE}${t.replace}</label><button class="btn small quiet" type="button" data-act="bg-clear">${t.remove}</button></div>` : ''}
          ${fold('link', t.fromLink, `<div class="field"><input type="url" id="bgUrl" placeholder="https://…/fondo.gif" value="${b.url && b.url !== 'local' ? esc(b.url) : ''}" aria-label="${t.orUrl}" spellcheck="false"><button class="btn" type="button" data-act="bg-url">${t.use}</button></div>`)}
        </section>
        ${own ? `<section class="two">${range('bgBlur', t.blur, 0, 30, 1, b.blur)}${range('bgDim', t.dim, 0, 85, 1, b.dim)}</section>`
          : `<section><span class="lbl">${t.effect}</span><div class="fxgrid" role="radiogroup" aria-label="${t.effect}">${EFFECTS.map((k) => `<label class="fx fx-${k}"><input type="radio" name="effect" value="${k}"${b.effect === k ? ' checked' : ''}>${fxIcon(k)}<span>${esc(t.effects[k])}</span></label>`).join('')}</div>
            ${b.effect === 'real' ? `<div class="wx"><label class="lbl" for="city">${t.city}</label><div class="field"><input type="text" id="city" value="${esc(s.place?.name || '')}" placeholder="${esc(t.cityPh)}" autocomplete="address-level2" spellcheck="false"><button class="btn" type="button" data-act="city">${t.cityFind}</button></div>
              <p class="wx-now" id="wxNow" aria-live="polite">${esc(s.place ? (ctx.weatherNow() ? `${s.place.name}: ${ctx.weatherNow()}` : t.wxWait) : t.wxNeedCity)}</p></div>` : ''}</section>`}`;
    },
    look() {
      const s = S(), t = T.s, L = t.lk;
      const now = new Date(), fmt = (h12) => new Intl.DateTimeFormat(LANG, { hour: 'numeric', minute: '2-digit', ...(h12 == null ? {} : { hour12: h12 }) }).format(now);
      // the preview is a real task row, so it shows the color, size and density exactly
      const prev = `<div class="look-prev" aria-hidden="true"><ul class="prev-list">
          <li class="task first"><span class="check"></span><span class="open"><span class="r-title">${esc(L.sample)}</span><span class="r-meta"><span class="first-tag">${esc(T.first)}</span><i class="dot" style="--c:oklch(.7 .12 30)"></i><span class="course">${esc(L.sampleCourse)}</span></span></span><span class="r-side"><span class="r-due soon">${esc(L.sampleDue)} ${esc(fmt())}</span></span></li>
          <li class="task"><span class="check"></span><span class="open"><span class="r-title">${esc(L.sample2)}</span><span class="r-meta"><i class="dot" style="--c:oklch(.7 .1 220)"></i><span class="course">${esc(L.sampleCourse2)}</span></span></span><span class="r-side"><span class="r-due">${esc(L.sampleDue2)}</span></span></li>
        </ul></div>`;
      const sw = ACCENTS.map((c, i) => `<label class="sw" title="${esc(L.colors[i])}"><input type="radio" name="accent" value="${c}" aria-label="${esc(L.colors[i])}"${s.accent === c ? ' checked' : ''}><i style="--sw:${c}">${CHECK}</i></label>`).join('');
      const custom = !ACCENTS.includes(s.accent);
      const dens = (v, lines) => `<label class="dcard"><input type="radio" name="density" value="${v}"${s.density === v ? ' checked' : ''}><span class="glyph" aria-hidden="true">${lines}</span><span>${t.densities[v]}</span></label>`;
      return `<section class="first">${prev}</section>
        <section>${range('glass', t.glass, 0, 100, 5, s.glass)}</section>
        <section><span class="lbl">${t.accent}</span><div class="swatches">${sw}
          <span class="sw custom${custom ? ' on' : ''}" title="${esc(L.custom)}"><button type="button" class="pick-btn" data-act="pick" aria-haspopup="dialog" aria-label="${esc(L.custom)}"></button><input type="hidden" name="accentCustom" value="${esc(s.accent)}"><i style="--sw:${custom ? s.accent : 'conic-gradient(from 90deg, #e7806b, #e9a15b, #8fbf8a, #7fa8d8, #de8aa0, #e7806b)'}">${custom ? CHECK : PLUS}</i></span></div></section>
        <section><div class="aa">${range('textScale', t.text, 90, 120, 5, s.textScale)}</div></section>
        <section><span class="lbl">${t.density}</span><div class="dpick">${dens('cozy', '<i></i><i></i><i></i>')}${dens('compact', '<i></i><i></i><i></i><i></i><i></i>')}</div></section>
        <section><div class="row"><span class="txt">${t.clock}</span><input class="switch" type="checkbox" name="clock"${s.clock ? ' checked' : ''}></div>
          ${s.clock ? `<div style="margin-top:10px">${seg('clockFmt', s.clockFmt, [['auto', L.auto], ['12', fmt(true)], ['24', fmt(false)]])}</div>` : ''}</section>
        <section class="last"><span class="lbl">${t.lang}</span>${seg('lang', s.lang, LANGS.map(([v, l]) => [v, l || t.langSystem]))}</section>`;
    },
    tasks() {
      const s = S(), t = T.s, list = Object.entries(ctx.data().hidden || {});
      const hiddenList = list.map(([k, v]) => `<div class="hidden-item"><span>${esc(v.title || k)}<small>${esc(v.course || '')}</small></span><button class="btn small" type="button" data-act="unhide" data-key="${esc(k)}">${t.restore}</button></div>`).join('');
      return `<section><div class="row"><span class="txt">${t.refresh}</span>${seg('refresh', s.refresh, [1, 5, 15].map((n) => [n, t.minutes(n)]))}</div></section>
        <section>${sw('hidePassive', s.hidePassive, t.hidePassive, t.hidePassiveHint)}${sw('hideAbsent', s.hideAbsent, t.hideAbsent, t.hideAbsentHint)}</section>
        <section><span class="lbl">${t.showHead}</span>${sw('showGrades', s.show.grades, t.showGrades)}${sw('showWeek', s.show.week, t.showWeek)}${sw('showAnalysis', s.showAnalysis, t.showAnalysis)}${sw('courseColors', s.courseColors, t.courseColors)}</section>
        <section class="last">${fold('hidden', t.tabs.hidden, hiddenList || `<p class="hint" style="margin:0">${t.hiddenNone}</p>`, list.length)}
          <button class="btn quiet" type="button" data-act="reset" style="margin-top:14px">${t.reset}</button></section>`;
    },
    sources() {
      const s = S(), t = T.s;
      return `<section>${sw('canvasOn', s.canvas.on, 'Canvas')}
          <label class="lbl" for="canvasUrl">${t.canvasUrl}</label>
          <div class="field"><input type="url" id="canvasUrl" value="${esc(s.canvas.url)}" spellcheck="false"><button class="btn" type="button" data-act="connect" data-src="canvas">${t.connect}</button></div>
          <label class="lbl" for="canvasLogin" style="margin-top:14px">${t.canvasLogin}</label>
          <div class="field"><input type="url" id="canvasLogin" name="canvasLogin" value="${esc(s.canvas.login)}" spellcheck="false"></div></section>
        <section>${sw('skywardOn', s.skyward.on, 'Skyward')}
          <label class="lbl" for="skywardUrl">${t.skywardUrl}</label>
          <div class="field"><input type="url" id="skywardUrl" value="${esc(s.skyward.url)}" spellcheck="false"><button class="btn" type="button" data-act="connect" data-src="skyward">${t.connect}</button></div></section>
        ${document.documentElement.classList.contains('web') ? installSec(t) : `<section><span class="lbl">${t.phone}</span><p class="hint" style="margin:0 0 12px">${WEB_URL ? t.phoneHint : t.phoneOff}</p>
          ${WEB_URL ? `<div class="phone"><button class="btn" type="button" data-act="phone">${t.phoneShow}</button><button class="btn quiet" type="button" data-act="phone-copy">${t.phoneCopy}</button></div><div class="qr" id="phoneQr" hidden></div>` : ''}</section>`}
        <p class="hint ver">Cielo ${chrome.runtime.getManifest().version}</p>
        <section><p class="hint" style="margin:0">${t.privacy}</p></section>`;
    },
    keys() {
      return `<section><div class="keys">${T.keys.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div></section>`;
    },
  };

  // the web app: a button where the browser can install it, the Safari steps where it cannot
  function installSec(t) {
    const done = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!done && !ctx.canInstall?.() && !ios) return '';
    return `<section><span class="lbl">${t.install}</span><p class="hint" style="margin:0 0 12px">${done ? t.installed : ctx.canInstall?.() ? t.installHint : t.installIos}</p>
      ${!done && ctx.canInstall?.() ? `<button class="btn primary" type="button" data-act="install">${t.install}</button>` : ''}</section>`;
  }

  // The phone app gets the list inside the link (after the #): nothing goes to a server.
  async function phone(copy) {
    const { pack } = await import('../lib/handoff.js');
    const url = WEB_URL + '#' + await pack(ctx.handoff(), S(), 2953 - WEB_URL.length - 1);
    if (copy) { await navigator.clipboard.writeText(url).then(() => ctx.toast(T.s.phoneCopy + ' ✓'), () => {}); return; }
    const { default: qrcode } = await import('../lib/vendor/qrcode.js');
    const q = qrcode(0, 'L'); q.addData(url, 'Byte');
    try { q.make(); } catch (e) { console.warn('qr:', e); ctx.toast(T.s.phoneOff); return; } // never silently: pack() keeps it under the limit
    // whole CSS pixels a module (≥ 2) and whole device pixels too: a crisp code, no blurry edges
    const n = q.getModuleCount(), m = Math.max(2, Math.round(200 / (n + 4))), px = m * Math.ceil(devicePixelRatio || 1), size = (n + 4) * px;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#14201a';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 2) * px, (y + 2) * px, px, px);
    c.style.setProperty('--qr-w', `${(n + 4) * m}px`);
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', T.s.phone);
    const box2 = $('#phoneQr', box); box2.replaceChildren(c); box2.hidden = false;
    box2.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); // it opens below the fold: bring it up
  }

  function draw(focusSel) {
    const t = T.s;
    if (!$('nav', box) || box.dataset.lang !== LANG) {
      box.dataset.lang = LANG;
      box.innerHTML = `<nav aria-label="${t.title}"><h2 id="settingsTitle">${t.title}</h2><span class="pill" aria-hidden="true"></span>
          ${Object.keys(panes).map((k) => `<button class="tab" type="button" role="tab" data-tab="${k}">${icon(k)}${t.tabs[k]}</button>`).join('')}
        </nav>
        <div class="pane" role="tabpanel"></div>`;
    }
    for (const b of $$('.tab', box)) b.setAttribute('aria-selected', b.dataset.tab === tab);
    const pane = $('.pane', box), keep = pane.dataset.tab === tab ? pane.scrollTop : 0;
    glassScroll(pane); elasticScroll(pane);
    // a redraw of the same tab (a color picked, a switch flipped) must not replay the entrance
    if (pane.dataset.tab === tab) pane.classList.remove('in');
    pane.innerHTML = `<div class="pane-head"><h3>${t.tabs[tab]}</h3><button class="icon-btn" type="button" data-act="close" aria-label="${t.close}">${X}</button></div>${panes[tab]()}`;
    if (pane.dataset.tab !== tab) { pane.dataset.tab = tab; pane.classList.remove('in'); void pane.offsetWidth; pane.classList.add('in'); }
    pane.scrollTop = keep;
    movePill();
    if (tab === 'scene') showThumb();
    segPills(false);
    // focus comes back to the control after a redraw; its ring only shows if you came by keyboard
    if (focusSel) $(focusSel, box)?.focus({ preventScroll: true, focusVisible: kbd });
  }
  function movePill(animate = true) {
    const sel = $('.tab[aria-selected="true"]', box), pill = $('.pill', box);
    if (sel && pill) glideTab(pill, sel.offsetTop, animate);
  }

  async function showThumb() {
    const el = $('#thumb', box), b = S().bg;
    if (!el) return;
    let src = b.url, type = b.url;
    if (b.url === 'local') {
      const blob = await loadBg().catch(() => null);
      if (!blob) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      src = previewUrl = URL.createObjectURL(blob); type = blob.type;
      const k = T.s.kinds, kind = isVideo(type) ? k.video : /gif/.test(type) ? k.gif : k.image;
      const meta = $('#bgMeta', box);
      if (meta) { meta.textContent = `${kind} · ${(blob.size / 1048576).toFixed(blob.size < 1048576 ? 2 : 1)} MB`; if (blob.name) meta.title = blob.name; }
    }
    // a small still: a full photo (or a playing video) in a card made the Look tab stutter
    if (isVideo(type)) {
      const m = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'metadata', src: src + '#t=0.1' });
      el.replaceChildren(m); return;
    }
    try {
      const bmp = await createImageBitmap(await (await fetch(src)).blob(), { resizeWidth: 360, resizeQuality: 'medium' });
      const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
      c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
      el.replaceChildren(c);
    } catch {
      el.replaceChildren(Object.assign(document.createElement('img'), { alt: '', decoding: 'async', src }));
    }
  }

  async function useFile(file) {
    if (!file) return;
    if (!/^(image|video)\//.test(file.type)) return ctx.toast(T.toast.bgType);
    if (file.size > MAX_BYTES) return ctx.toast(T.toast.bgBig);
    try {
      await saveBg(file);
      await ctx.update({ bg: { type: 'image', url: 'local' } });
      await ctx.applyBackground(true); // same key ('local') when one file replaces another
    } catch { return ctx.toast(T.toast.bgFail); }
    ctx.toast(T.toast.bgSaved);
    draw('input[name="bgType"][value="image"]');
  }

  async function findCityNow() {
    const input = $('#city', box), name = input?.value.trim();
    if (!name) return input?.focus();
    let place;
    try { place = await findCity(name, LANG); } catch { ctx.toast(T.s.cityOff); return input.focus(); }
    if (!place) { ctx.toast(T.s.cityNone); return input.focus(); }
    await ctx.update({ place });
    draw('#city');
  }

  async function connect(btn) {
    const src = btn.dataset.src;
    const input = $(src === 'canvas' ? '#canvasUrl' : '#skywardUrl', box);
    const url = input.value.trim();
    const origin = originOf(url);
    if (!origin || !origin.startsWith('https://')) { input.focus(); return ctx.toast('https://…'); }
    const ok = await chrome.permissions.request({ origins: [origin + '/*'] }); // Chrome asks for that one site
    if (!ok) return ctx.toast(T.toast.perm);
    await ctx.update(src === 'canvas' ? { canvas: { url: origin, on: true } } : { skyward: { url, on: true } });
    ctx.toast(T.toast.connected);
    if (src === 'canvas') ctx.sync();
  }

  box.addEventListener('toggle', (e) => { const d = e.target; if (d.matches?.('details[data-fold]')) folds[d.dataset.fold] = d.open; }, true);
  box.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('.tab[data-tab]'); // the pane carries data-tab too: only a tab button switches
    if (tabBtn) { if (tab !== tabBtn.dataset.tab) { tab = tabBtn.dataset.tab; draw(); } return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'close') close();
    else if (act === 'pick') {
      const sw = el.closest('.sw'), hid = $('input[name="accentCustom"]', sw), dot = $('i', sw), was = S().accent;
      openPicker({ anchor: el, host: box, value: was, L: { ...T.s.lk, ...T.s.pick },
        onInput: (c) => { document.documentElement.style.setProperty('--accent', c); dot.style.setProperty('--sw', c); },
        onDone: (c) => {
          if (c && c !== was) { hid.value = c; hid.dispatchEvent(new Event('change', { bubbles: true })); }
          else { document.documentElement.style.setProperty('--accent', was); if (!sw.classList.contains('on')) dot.style.removeProperty('--sw'); }
        } });
    }
    else if (act === 'connect') connect(el);
    else if (act === 'city') findCityNow();
    else if (act === 'phone' || act === 'phone-copy') phone(act === 'phone-copy');
    else if (act === 'install') { if (await ctx.install?.()) draw(); }
    else if (act === 'unhide') { await ctx.setMark('hidden', el.dataset.key, null); ctx.render(); draw(); }
    else if (act === 'reset') { await ctx.update(structuredClone(DEFAULTS)); await clearBg().catch(() => {}); await ctx.applyBackground(true); draw(); }
    else if (act === 'bg-clear') { await clearBg().catch(() => {}); await ctx.update({ bg: { type: 'scene', url: '' } }); await ctx.applyBackground(true); ctx.toast(T.toast.bgGone); draw('input[name="bgType"][value="scene"]'); }
    else if (act === 'bg-url') {
      const url = $('#bgUrl', box).value.trim();
      if (!/^https:\/\//.test(url)) { $('#bgUrl', box).focus(); return ctx.toast(T.toast.bgBad); }
      el.disabled = true;
      const ok = await probe(url);
      el.disabled = false;
      if (!ok) return ctx.toast(T.toast.bgBad);
      await ctx.update({ bg: { type: 'image', url } });
      await ctx.applyBackground(true);
      ctx.toast(T.toast.bgSaved);
      draw();
    }
  });

  box.addEventListener('change', async (e) => {
    const { name, value, checked, id } = e.target;
    if (id === 'bgFile') return useFile(e.target.files?.[0]);
    if (name === 'bgType') { await ctx.update({ bg: { type: value } }); draw(`input[name="bgType"][value="${value}"]`); return; }
    if (name === 'clock') { await ctx.update({ clock: checked }); draw('input[name="clock"]'); return; }
    if (name === 'clockFmt') return ctx.update({ clockFmt: value });
    if (name === 'effect') { await ctx.update({ bg: { effect: value } }); draw(`input[name="effect"][value="${value}"]`); }
    else if (name === 'accent' || name === 'accentCustom') { await ctx.update({ accent: value }); draw(`input[name="${name}"]${name === 'accent' ? `[value="${value}"]` : ''}`); }
    else if (name === 'density') { await ctx.update({ density: value }); }
    else if (name === 'textScale') ctx.update({ textScale: +value });
    else if (name === 'glass') ctx.update({ glass: +value });
    else if (name === 'lang') {
      // the words fade out, change, and fade back in place: same tab, same scroll
      const R = document.documentElement, st = $('.pane', box).scrollTop;
      R.classList.add('lang-fade', 'relang');
      await new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150));
      await ctx.update({ lang: value }); draw(`input[name="lang"][value="${value}"]`);
      $('.pane', box).scrollTop = st;
      requestAnimationFrame(() => { R.classList.remove('relang'); setTimeout(() => R.classList.remove('lang-fade'), 260); });
    }
    else if (name === 'bgBlur' || name === 'bgDim') ctx.update({ bg: { [name === 'bgBlur' ? 'blur' : 'dim']: +value } });
    else if (name === 'refresh') ctx.update({ refresh: +value });
    else if (['hidePassive', 'hideAbsent', 'showAnalysis', 'courseColors'].includes(name)) ctx.update({ [name]: checked });
    else if (name === 'canvasOn') ctx.update({ canvas: { on: checked } });
    else if (name === 'skywardOn') ctx.update({ skyward: { on: checked } });
    else if (name === 'canvasLogin') ctx.update({ canvas: { login: value.trim() } });
    else if (name === 'showGrades') ctx.update({ show: { grades: checked } });
    else if (name === 'showWeek') ctx.update({ show: { week: checked } });
  });

  // live preview while dragging sliders and the color picker
  box.addEventListener('input', (e) => {
    const { name, value } = e.target;
    if (e.target.matches('.range')) {
      const { min, max } = e.target, wrap = e.target.parentElement;
      wrap.style.setProperty('--p', ((value - min) / (max - min)) * 100);
      const txt = FMT[name]?.(value) ?? value;
      const out = $(`#${name}Out`, box); if (out) out.textContent = txt;
    }
    const key = { accentCustom: 'accent', textScale: 'textScale', glass: 'glass', bgBlur: 'blur', bgDim: 'dim' }[name];
    if (key) ctx.preview({ [key]: key === 'accent' ? value : +value }); // the page follows the slider every frame
  });

  let kbd = false;
  addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) { kbd = true; document.documentElement.classList.add('kbd'); } }, true);
  addEventListener('pointerdown', () => { kbd = false; document.documentElement.classList.remove('kbd'); }, true);

  // a slider: pressing shows the value above the bead; moving while pressed tracks 1:1
  box.addEventListener('pointerdown', (e) => { const w = e.target.closest?.('.rs'); if (w) w.classList.add('held'); });
  box.addEventListener('pointermove', (e) => { const w = e.target.closest?.('.rs.held'); if (w && e.buttons) w.classList.add('drag'); });
  const letGo = () => { for (const w of $$('.rs.held', box)) w.classList.remove('held', 'drag'); };
  addEventListener('pointerup', letGo); addEventListener('pointercancel', letGo);
  box.addEventListener('change', (e) => { if (e.target.matches?.('.seg input')) segPills(true); });
  liquidControls(box);

  // drag and drop + paste for your own background
  // the whole Background pane takes a dropped file, not only the small card
  const zone = () => { const z = tab === 'scene' ? $('.pane', box) : null; if (z) z.dataset.drop = T.s.dropHere; return z; };
  box.addEventListener('dragover', (e) => { const z = zone(); if (z && e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); z.classList.add('over'); } });
  box.addEventListener('dragleave', (e) => { const z = zone(); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
  box.addEventListener('drop', (e) => { const z = zone(); if (!z) return; e.preventDefault(); z.classList.remove('over'); useFile(e.dataTransfer.files?.[0]); });
  document.addEventListener('paste', (e) => {
    if (box.hidden || tab !== 'scene' || e.target.matches?.('input[type="url"]')) return;
    const file = [...(e.clipboardData?.files || [])][0];
    if (file) { e.preventDefault(); useFile(file); }
  });

  const wide = matchMedia('(min-width: 721px)');
  function open(which) {
    if (which) tab = which;
    lastFocus = document.activeElement;
    const src = shapeOf($('#settingsBtn')); // before the DOM changes (a measure after forces a full layout)
    draw();
    clearTimeout(closing); closeSeq++;
    box.hidden = false; scrim.hidden = false;
    movePill(false); segPills(false); // measured once the panel is laid out (offsets are 0 while hidden)
    setModal(true);
    void box.offsetWidth; // start the entrance now, not on a frame a background tab may never get
    box.classList.add('open'); scrim.classList.add('open');
    // wide screens: the glass grows out of the settings button (motion.js); a phone keeps its sheet
    if (wide.matches) glassMorph(box, { from: src, to: 'full', p: 1, spring: SPRINGS.open, content: box });
    focusT = setTimeout(() => $(`[data-tab="${tab}"]`, box)?.focus(), 60);
  }
  function close() {
    if (box.hidden) return;
    const home = shapeOf($('#settingsBtn'));
    box.classList.remove('open'); scrim.classList.remove('open');
    clearTimeout(closing); clearTimeout(focusT);
    const alone = $('#layer').hidden;
    if (alone) setModal(false); // the page takes focus back now, while the panel fades out
    const me = ++closeSeq;
    const hide = () => { if (me !== closeSeq || box.classList.contains('open')) return; box.hidden = true; if (alone && $('#layer').hidden) scrim.hidden = true; };
    if (wide.matches) glassMorph(box, { to: home || 'shrink', p: 0, spring: SPRINGS.close, content: box }).then((ok) => ok && hide());
    else Promise.all(box.getAnimations().map((a) => a.finished)).then(hide, hide);
    closing = setTimeout(hide, 900); // a background tab may never finish them
    (lastFocus?.isConnected ? lastFocus : $('#settingsBtn')).focus?.({ preventScroll: true, focusVisible: document.documentElement.classList.contains('kbd') });
  }
  function keydown(e) {
    if (box.hidden || !box.classList.contains('open')) return false; // a closing panel no longer takes keys
    if (e.key === 'Escape') { const p = $('.cpick', box); if (p) p._close(false); else close(); return true; }
    if (e.key === 'Tab') { trapFocus(e, box); return true; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.matches('.tab')) {
      e.preventDefault();
      const tabs = $$('.tab', box), i = tabs.indexOf(e.target);
      tabs[(i + (e.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length].click();
      return true;
    }
    return true;
  }

  // the real weather arrived: refresh the status line in place
  function weatherChanged() {
    const el = $('#wxNow', box), p = S().place;
    if (el && p) el.textContent = ctx.weatherNow() ? `${p.name}: ${ctx.weatherNow()}` : ctx.weatherFailed() ? T.s.wxFail : T.s.wxWait;
  }

  // built once while the page is idle, so the first open only has to show it
  // in two idle slices (build, then lay out), so neither is a long task
  function prewarm() {
    if (!box.hidden || $('nav', box)) return;
    draw();
    const idle = self.requestIdleCallback || ((f) => setTimeout(f, 50));
    idle(() => {
      if (!box.hidden) return;
      // lay it out once, unseen: styles, fonts and the pill measures are ready for the real open
      box.style.visibility = 'hidden'; box.hidden = false;
      movePill(false); segPills(false); void box.offsetWidth;
      box.hidden = true; box.style.visibility = '';
      for (const im of $$('img', box)) im.decode?.().catch(() => {});
    }, { timeout: 3000 });
  }

  return { open, close, keydown, weatherChanged, prewarm };
}
