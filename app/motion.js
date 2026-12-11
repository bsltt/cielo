// One motion system for the whole app.
//
// Tokens: the three durations and curves of app.css (--t1/--t2/--t3, --ease, --ease-out), for
// the small CSS-like animations started from script.
//
// Springs: everything that moves as an object (a dialog, a pane, a pill) moves on a physical
// spring, not a timed curve, the way Liquid Glass does on iOS: it starts from where it is now
// with the speed it has now, so a quick close-then-open just turns around, and a second tap
// mid-flight never restarts or jumps. Presets are the springs measured on iOS 27 captures
// (open: omega 17 rad/s, damping .76; close: omega 18, damping .86), damped a hair more for big
// panes so they land without a visible wobble.
//
// Glass morph: a dialog is not scaled up from nothing; its glass shape grows out of the control
// that opened it (the row, the settings button) and shrinks back into it, its corners following,
// while it "materializes": the shader ramps its refraction in with the presence value instead of
// fading a flat picture. The element itself never moves or scales (the text is laid out once, at
// its real size); only its visible shape (clip-path) does, and the scene reads the same shape.

let cache = null;
export function motion() {
  if (cache) return cache;
  const cs = getComputedStyle(document.documentElement), ms = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  cache = { t1: calm.matches ? 1 : ms('--t1'), t2: calm.matches ? 1 : ms('--t2'), t3: calm.matches ? 1 : ms('--t3'), ease: cs.getPropertyValue('--ease').trim(), out: cs.getPropertyValue('--ease-out').trim(), calm: calm.matches };
  calm.addEventListener('change', () => { cache = null; }, { once: true });
  return cache;
}

export const SPRINGS = {
  open: { omega: 17, zeta: .95 },   // big panes: under a pixel of overshoot, so nothing re-settles after it lands
  close: { omega: 18, zeta: 1 },
  presence: { omega: 24, zeta: 1 },
};

// one value on a damped spring (semi-implicit Euler, sub-stepped: stable at any frame rate)
class Spring {
  constructor(x) { this.x = x; this.v = 0; this.to = x; this.cfg = SPRINGS.open; }
  set(to, cfg) { this.to = to; this.cfg = cfg; }
  step(dt) {
    const { omega: w, zeta: z } = this.cfg;
    for (let n = Math.ceil(dt / 4), h = dt / n / 1000; n > 0; n--) {
      this.v += (-2 * z * w * this.v - w * w * (this.x - this.to)) * h;
      this.x += this.v * h;
    }
    return Math.abs(this.x - this.to) > .3 || Math.abs(this.v) > 3;
  }
  snap() { this.x = this.to; this.v = 0; }
}

const live = new Set();
let raf = 0, last = 0, onFrame = null;
export function onMotionFrame(f) { onFrame = f; } // the scene: redraw the glass while shapes move
function loop(now) {
  const dt = last ? Math.min(40, now - last) : 16.7; last = now; raf = 0;
  for (const m of live) {
    let moving = false;
    for (const k of KEYS) if (m[k].step(k === 'p' ? dt * 1 : dt)) moving = true;
    paint(m);
    if (!moving) { for (const k of KEYS) m[k].snap(); paint(m); live.delete(m); if (!m.leaving) m.el.classList.remove("morphing"); m.done?.(true); m.done = null; } // a leaving one stays flat: it is about to be hidden (re-enabling its lenses for that last frame cost 250 ms)
  }
  onFrame?.();
  if (live.size) raf = requestAnimationFrame(loop); else last = 0;
}
const KEYS = ['x', 'y', 'w', 'h', 'r', 'p'];

// The shape on screen. Where the scene draws the glass (gl-glass), the shape is only numbers the
// shader reads (el._shape): the element itself never moves or scales, so its text is drawn once, at
// its real size, and the GPU only redraws the scene (scaling the panel re-drew its text at every
// scale: the dropped frames on an Intel HD 630). Without the scene, the panel itself is moved and
// scaled on the compositor. Either way the content fades in only when the shape is nearly its own
// size (it never shows stretched or spilling out), and is the first thing to go.
function paint(m) {
  const { el } = m, L = m.box;
  const x = m.x.x, y = m.y.x, w = Math.max(1, m.w.x), h = Math.max(1, m.h.x), r = Math.max(0, m.r.x), p = Math.min(1, Math.max(0, m.p.x));
  const sx = w / L.width, sy = h / L.height;
  if (m.full() || m.gl) { el.style.translate = ''; el.style.scale = ''; }
  else { el.style.transformOrigin = '0 0'; el.style.translate = `${(x - L.left).toFixed(2)}px ${(y - L.top).toFixed(2)}px`; el.style.scale = `${sx.toFixed(4)} ${sy.toFixed(4)}`; }
  el._shape = { x, y, w, h, r, p };
  const near = Math.min(sx, sy);
  const c = m.leaving ? Math.min(1, Math.max(0, (p - .75) / .25)) : Math.min(1, Math.max(0, (near - .94) / .05)) * Math.min(1, p / .6);
  if (m.content) { m.content.style.opacity = c < 1 ? c.toFixed(3) : ''; m.content.style.visibility = c <= 0 && !m.gl ? 'hidden' : ''; }
}

// Move el's glass shape to `to` ({x, y, w, h, r} in px, or 'full' for its own box) with presence
// p (1 there, 0 gone). `from` is used only when nothing is moving yet. Resolves true when it
// lands, false when another call took over.
export function glassMorph(el, { from, to = 'full', p = 1, p0, spring = SPRINGS.open, content = el.firstElementChild } = {}) {
  let m = el._morph;
  const box = () => { const t = el.style.translate, k = el.style.scale; el.style.translate = ''; el.style.scale = ''; const b = el.getBoundingClientRect(); el.style.translate = t; el.style.scale = k; return b; };
  if (!m || !live.has(m)) {
    const L = box(), radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    // nothing moving: an open starts at `from` (or a little inside its box), a close starts at its full box
    const leaving = to !== 'full';
    const f = leaving ? { x: L.left, y: L.top, w: L.width, h: L.height, r: radius } : from || { x: L.left + L.width * .04, y: L.top + 12, w: L.width * .92, h: L.height * .92, r: radius };
    m = el._morph = { el, content, radius };
    m.x = new Spring(f.x); m.y = new Spring(f.y); m.w = new Spring(f.w); m.h = new Spring(f.h); m.r = new Spring(f.r ?? radius); m.p = new Spring(el._shape?.p ?? p0 ?? (leaving ? 1 : 0));
  }
  m.box = box(); m.content = content; m.leaving = p < .5; m.gl = document.documentElement.classList.contains('gl-glass');
  const B = m.box;
  const T = to === 'full' ? { x: B.left, y: B.top, w: B.width, h: B.height, r: m.radius }
    : to === 'shrink' ? { x: B.left + B.width * .06, y: B.top + B.height * .04 + 10, w: B.width * .88, h: B.height * .88, r: m.radius } : to;
  m.full = () => to === 'full' && !live.has(m);
  for (const k of ['x', 'y', 'w', 'h', 'r']) m[k].set(T[k], spring);
  m.p.set(p, SPRINGS.presence);
  m.done?.(false);
  if (motion().calm) { for (const k of KEYS) m[k].snap(); paint(m); live.delete(m); el._shape = to === 'full' ? null : el._shape; return Promise.resolve(true); }
  live.add(m); el.classList.add("morphing"); // one flat layer while it moves (see app.css)
  raf ||= requestAnimationFrame(loop);
  return new Promise((res) => { m.done = (ok) => { if (ok && to === 'full') { el.style.translate = ''; el.style.scale = ''; el._shape = null; if (m.content) { m.content.style.opacity = ''; m.content.style.visibility = ''; } } res(ok); }; });
}

// the box of an element that a morph grows from (a row, a button), with its corner
export function shapeOf(el) {
  if (!el?.isConnected || !el.offsetParent) return null;
  const b = el.getBoundingClientRect(), r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  return { x: b.left, y: b.top, w: b.width, h: b.height, r: Math.min(r, b.height / 2) };
}
