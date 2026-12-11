// Springs for the glass controls, after liquid-glass (Bilal Abdullah Gürşen, MIT) and Apple's
// Liquid Glass: under the mouse a control swells a little, its width and height on two
// springs of their own so it settles like a drop; pressed (mouse or finger) it swells a bit
// more; held and dragged it leans after the finger like something soft (a rubber band: the
// further you pull, the less it follows) and springs back with a small wobble on release.
// Jelly: it deforms from where you hold it. The swell grows around your finger (the origin
// is the grab point), a pull stretches it along the pull and thins it across (its volume
// stays), and the side you hold leads: grab the top and pull sideways and the top goes
// further than the bottom (a skew from the grab point). All of it comes from the same
// lean spring, so the wobble on release is one motion.
// Only `scale`, `translate`, `transform` (skew) and `transform-origin` are written
// (compositor; the CSS :active transforms are off while this runs) and the loop sleeps at rest.
// Reduced motion: not installed; the CSS :active press stays.
import { rubber, eatClick } from './gestures.js';
const SWELL = '.btn, .fx, .bgcard, .dcard, .icon-btn, .sync';
// What leans when held and pulled is not a list: it is whatever you grabbed. The control or row
// under the finger if there is one (button, link, label, fold, list row), else the nearest block
// of content (a heading, a bar, a figure). Panes, scrollers and anything big stay put, and
// controls that drag on their own (sliders, segmented pickers, the look preview) are left alone.
const UNIT = 'li, button, a, label, summary, [role="button"], [role="tab"]';
const OWN = '.prev-list, .seg, .rs, input, textarea, select, [contenteditable], .cpick .cp-sv, .cpick .cp-hue';
function leanOf(t) {
  if (!(t instanceof Element) || t.closest(OWN)) return null;
  const big = innerWidth * innerHeight * .2;
  const small = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height < big && r.width > 0; };
  const unit = t.closest(UNIT);
  if (unit && small(unit) && !unit.disabled) return unit;
  for (let el = t; el && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (cs.display === 'inline' || cs.display === 'contents' || cs.position === 'absolute') continue; // a fill or glint inside a part moves with its part
    if (/auto|scroll/.test(cs.overflowY) || !small(el)) return null;
    return el;
  }
  return null;
}
const HX = [17, .42], HY = [12, .34], PRESS = [16, .6], FOLLOW = [26, .92], BACK = [12, .4]; // follow: a soft lag like jelly; back: a few slow wobbles // omega (rad/s), damping ratio

export function installSprings() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  document.documentElement.classList.add('sp');
  const live = new Map();
  let raf = 0, last = 0, held = null;

  const state = (el) => {
    let s = live.get(el);
    if (!s) {
      const r = el.getBoundingClientRect();
      s = { w: Math.max(r.width, 1), h: Math.max(r.height, 1), swell: el.matches(SWELL), x: 1, y: 1, vx: 0, vy: 0, ox: 0, oy: 0, vox: 0, voy: 0, tox: 0, toy: 0, hover: 0, press: 0,
        gx: 0, gy: 0, px: r.width / 2, py: r.height / 2 }; // grab point (-.5..5 of the box) and transform origin (px)
      live.set(el, s); el.style.willChange = 'scale, translate, transform'; // its own layer while it moves: no repaint per frame
    }
    return s;
  };
  const goal = (s) => !s.swell ? [1, 1] : s.press
    ? [1 + Math.min(.08 * s.w, 10) / s.w, 1 + Math.min(.1 * s.h, 7) / s.h]
    : s.hover ? [1 + Math.min(.04 * s.w, 6) / s.w, 1 + Math.min(.06 * s.h, 4) / s.h] : [1, 1];
  const int = (x, v, t, [w, z], h) => { v += (w * w * (t - x) - 2 * z * w * v) * h; return [x + v * h, v]; };
  const step = (now) => {
    raf = 0;
    const dt = Math.min(.032, (now - last) / 1000 || .016); last = now;
    let more = false;
    for (const [el, s] of live) {
      const [tx, ty] = goal(s);
      const follow = s === held?.s;
      for (let i = 0; i < 2; i++) { // two half steps: stiff springs stay stable at 30 fps
        const h = dt / 2;
        [s.x, s.vx] = int(s.x, s.vx, tx, s.press ? PRESS : HX, h);
        [s.y, s.vy] = int(s.y, s.vy, ty, s.press ? PRESS : HY, h);
        [s.ox, s.vox] = int(s.ox, s.vox, s.tox, follow ? FOLLOW : BACK, h);
        [s.oy, s.voy] = int(s.oy, s.voy, s.toy, follow ? FOLLOW : BACK, h);
      }
      const rest = Math.abs(tx - s.x) + Math.abs(ty - s.y) < 4e-4 && Math.abs(s.vx) + Math.abs(s.vy) < 2e-3
        && Math.abs(s.tox - s.ox) + Math.abs(s.toy - s.oy) < .05 && Math.abs(s.vox) + Math.abs(s.voy) < .5;
      if (rest && tx === 1 && ty === 1 && !s.tox && !s.toy && !s.hover && !s.press) {
        el.style.scale = el.style.translate = el.style.willChange = el.style.transform = el.style.transformOrigin = ''; live.delete(el); continue;
      }
      const ox = rest ? s.tox : s.ox, oy = rest ? s.toy : s.oy;
      // stretch along the pull, thinner across it (volume kept), and the held side leads
      // the point you hold follows the pull (translate, about the grab point); the far side lags at
      // about a quarter of it, so the body between stretches; a body too short behind the grab stretches less
      const far = (o, g, size) => Math.max(o > 0 ? g : size - g, size * .35);
      const ax = Math.min(.3, .75 * Math.abs(ox) / far(ox, s.px, s.w)), ay = Math.min(.3, .75 * Math.abs(oy) / far(oy, s.py, s.h));
      const sx = (rest ? tx : s.x) * (1 + ax) / Math.sqrt(1 + ay), sy = (rest ? ty : s.y) * (1 + ay) / Math.sqrt(1 + ax);
      // the origin is the grab point, so the far side lags: skew against the pull on the side away from it
      const kx = Math.max(-5, Math.min(5, ox * s.gy * 40 / s.h)), ky = Math.max(-5, Math.min(5, oy * s.gx * 40 / s.w));
      el.style.scale = `${sx.toFixed(4)} ${sy.toFixed(4)}`;
      el.style.translate = `${ox.toFixed(2)}px ${oy.toFixed(2)}px`;
      el.style.transform = Math.abs(kx) + Math.abs(ky) > .02 ? `skew(${kx.toFixed(2)}deg, ${ky.toFixed(2)}deg)` : '';
      if (!rest) more = true;
    }
    if (more) raf = requestAnimationFrame(step);
  };
  const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
  const pick = (t, sel) => { const el = t?.closest?.(sel); return el && !el.disabled && !el.closest('.prev-list, .seg, .rs') ? el : null; };

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || !fine.matches) return;
    const el = pick(e.target, SWELL); if (!el) return;
    const s = state(el); if (!s.hover) { s.hover = 1; go(); }
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const el = pick(e.target, SWELL); if (!el || el.contains(e.relatedTarget)) return;
    const s = live.get(el); if (s) { s.hover = 0; if (held?.s !== s) s.press = 0; go(); }
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const el = leanOf(e.target); if (!el) return;
    const s = state(el); s.press = 1;
    // the swell grows around the finger: move the origin there without a jump (the offset
    // the move would cause goes into the lean spring, which eases it out)
    const r = el.getBoundingClientRect(), k = r.width / s.w || 1;
    const px = Math.max(0, Math.min(s.w, (e.clientX - r.left) / k)), py = Math.max(0, Math.min(s.h, (e.clientY - r.top) / k));
    s.ox += (px - s.px) * (s.x - 1); s.oy += (py - s.py) * (s.y - 1);
    s.px = px; s.py = py; s.gx = px / s.w - .5; s.gy = py / s.h - .5;
    el.style.transformOrigin = `${px.toFixed(1)}px ${py.toFixed(1)}px`;
    held = { el, s, x0: e.clientX, y0: e.clientY, id: e.pointerId, drag: false };
    go();
  }, { passive: true });
  // held and dragged: lean after the finger, a little (a quarter of the pull, rubber-banded)
  addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id || !e.buttons) return;
    // a pull, not a text selection: the page stops selecting for as long as it lasts
    if (!held.drag && Math.hypot(e.clientX - held.x0, e.clientY - held.y0) > 4) { held.drag = true; document.documentElement.classList.add('pulling'); getSelection()?.removeAllRanges(); }
    // a soft pull with a limit: the further you drag, the less it gives (never more than lx / ly px)
    const S = held.s, lx = Math.max(14, Math.min(48, S.w * .08)), ly = Math.max(10, Math.min(30, S.h * .4));
    S.tox = rubber((e.clientX - held.x0) * .7, lx / .55);
    S.toy = rubber((e.clientY - held.y0) * .7, ly / .55);
    go();
  }, { passive: true });
  // a real drag (past 8 px) is a gesture, not a click: the click it would end in is dropped
  const up = (e) => {
    if (held && e?.type === 'pointerup' && Math.hypot(e.clientX - held.x0, e.clientY - held.y0) > 8) eatClick();
    for (const s of live.values()) { s.press = 0; s.tox = s.toy = 0; } held = null; go();
    document.documentElement.classList.remove('pulling');
  };
  addEventListener('pointerup', up, { passive: true });
  addEventListener('pointercancel', up, { passive: true });
  addEventListener('blur', () => { for (const s of live.values()) { s.press = 0; s.hover = 0; s.tox = s.toy = 0; } held = null; go(); });
  return true;
}
