// A colour picker of our own (the browser's native one is a grey system box): a glass popover
// with a saturation/brightness field, a hue track, a hex field and, where the browser has it,
// a dropper. It grows out of the swatch that opened it on a spring and leaves the same way.
// Pointer drags track 1:1; arrows move by a step (Shift: ten).
import { Spring, rubber } from './gestures.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export function hexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return null;
  const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
export function hsvToHex({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

export function openPicker({ anchor, host, value, L, onInput, onDone }) {
  host.querySelector('.cpick')?._close?.(false);
  let hsv = hexToHsv(value) || { h: 30, s: .6, v: .9 };
  const el = document.createElement('div');
  el.className = 'cpick';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', L.custom);
  el.innerHTML = `
    <div class="cp-sv" role="slider" tabindex="0" aria-label="${L.pickSV}"><i class="cp-dot"></i></div>
    <div class="cp-hue" role="slider" tabindex="0" aria-label="${L.pickHue}" aria-valuemin="0" aria-valuemax="360"><i class="cp-knob"></i></div>
    <div class="cp-row">
      <label class="cp-field"><span class="cp-prev"></span><input class="cp-hex" type="text" spellcheck="false" autocomplete="off" maxlength="7" aria-label="Hex"></label>
      ${'EyeDropper' in window ? `<button type="button" class="icon-btn cp-eye" aria-label="${L.pickEye}" title="${L.pickEye}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4.5l5 5M17 2.5l4.5 4.5-3 3-4.5-4.5zM14.5 7.5L5 17v2h2l9.5-9.5"/></svg></button>` : ''}
      <button type="button" class="btn small primary cp-done">${L.pickDone}</button>
    </div>`;
  host.append(el);
  const sv = el.querySelector('.cp-sv'), dot = el.querySelector('.cp-dot'), hue = el.querySelector('.cp-hue'), knob = el.querySelector('.cp-knob');
  const hex = el.querySelector('.cp-hex'), prev = el.querySelector('.cp-prev');

  // place it under the swatch (above if there is no room), its origin on the swatch
  const a = anchor.getBoundingClientRect(), hb = host.getBoundingClientRect();
  const w = 268, h = 300;
  let left = clamp(a.left + a.width / 2 - w / 2 - hb.left, 12, hb.width - w - 12), top = a.bottom - hb.top + 10;
  if (top + h > hb.height - 8) top = Math.max(8, a.top - hb.top - h - 10);
  el.style.left = `${left}px`; el.style.top = `${top}px`;
  el.style.transformOrigin = `${a.left + a.width / 2 - hb.left - left}px ${a.top + a.height / 2 - hb.top - top}px`;
  const grow = new Spring((p) => { el.style.opacity = Math.min(1, p.k * 1.6).toFixed(3); el.style.transform = `scale(${(.6 + .4 * p.k).toFixed(4)})`; }, { k: 0 }, { w: 16, z: .68 });
  grow.to({ k: 1 });

  const paint = (from) => {
    const c = hsvToHex(hsv);
    sv.style.setProperty('--hue', `hsl(${hsv.h} 100% 50%)`);
    dot.style.translate = `${(hsv.s * 100).toFixed(2)}cqw ${((1 - hsv.v) * 100).toFixed(2)}cqh`;
    knob.style.translate = `${(hsv.h / 360 * 100).toFixed(2)}cqw 0`;
    el.style.setProperty('--c', c);
    prev.style.background = c;
    sv.setAttribute('aria-valuetext', `${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`);
    hue.setAttribute('aria-valuenow', Math.round(hsv.h));
    if (from !== 'hex') hex.value = c;
    onInput(c);
  };
  paint();

  // drags: 1:1 inside, the knob leans a little past the edge and springs back on release
  const drag = (zone, fn) => {
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault(); zone.setPointerCapture(e.pointerId); zone.focus({ preventScroll: true }); zone.classList.add('held');
      const move = (ev) => { const r = zone.getBoundingClientRect(); fn((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height); paint(); };
      move(e);
      zone.onpointermove = move;
      zone.onpointerup = zone.onpointercancel = () => { zone.onpointermove = null; zone.classList.remove('held'); };
    });
  };
  drag(sv, (x, y) => { hsv.s = clamp(x); hsv.v = 1 - clamp(y); });
  drag(hue, (x) => { hsv.h = clamp(x) * 360; });
  sv.addEventListener('keydown', (e) => {
    const k = e.shiftKey ? .1 : .01, m = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, k], ArrowDown: [0, -k] }[e.key];
    if (!m) return; e.preventDefault(); hsv.s = clamp(hsv.s + m[0]); hsv.v = clamp(hsv.v + m[1]); paint();
  });
  hue.addEventListener('keydown', (e) => {
    const k = e.shiftKey ? 30 : 3, d = { ArrowLeft: -k, ArrowDown: -k, ArrowRight: k, ArrowUp: k }[e.key];
    if (d == null) return; e.preventDefault(); hsv.h = (hsv.h + d + 360) % 360; paint();
  });
  hex.addEventListener('input', () => { const v = hex.value.startsWith('#') ? hex.value : '#' + hex.value; const n = hexToHsv(v); if (n) { hsv = n; paint('hex'); } });
  el.querySelector('.cp-eye')?.addEventListener('click', async () => {
    try { const r = await new window.EyeDropper().open(); const n = hexToHsv(r.sRGBHex); if (n) { hsv = n; paint(); } } catch { /* cancelled */ }
  });

  let done = false;
  function close(keep = true) {
    if (done) return; done = true;
    removeEventListener('pointerdown', outside, true);
    el.removeEventListener('keydown', keys);
    grow.to({ k: 0 }, { w: 22, z: 1 });
    setTimeout(() => el.remove(), 260);
    onDone(keep ? hsvToHex(hsv) : null);
    anchor.focus?.({ preventScroll: true });
  }
  el._close = close;
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(false); }
    else if (e.key === 'Enter' && e.target === hex) { e.preventDefault(); close(true); }
  };
  el.addEventListener('keydown', keys);
  el.querySelector('.cp-done').addEventListener('click', () => close(true));
  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(true); };
  setTimeout(() => addEventListener('pointerdown', outside, true));
  requestAnimationFrame(() => sv.focus({ preventScroll: true }));
  void rubber;
  return el;
}
