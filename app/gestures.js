// Liquid gestures: the controls behave like a soft, slightly elastic material (after Apple's
// Liquid Glass and liquid-glass by Bilal Abdullah Gürşen, MIT).
//   pills    the chosen-option pill and the tab pill glide on a spring and stretch with speed;
//            the option pill can be dragged along its groove
//   switch   the knob can be dragged; held it turns into a clear lens
//   slider   the bead stretches with speed and rubber-bands past the ends
//   scroll   the panes rubber-band at their ends under a wheel or trackpad
// Every value moves on a spring (one shared rAF loop that sleeps at rest); only transform,
// scale, translate and one small custom property per control are written.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// A drag that ends on a control is not a tap: the click the release makes is dropped. Only
// that one: if no click follows (released elsewhere), the next real click is not eaten.
export function eatClick(target = window) {
  const drop = (c) => { c.preventDefault(); c.stopPropagation(); };
  target.addEventListener('click', drop, { capture: true, once: true });
  setTimeout(() => target.removeEventListener('click', drop, true), 0);
}

export const rubber = (x, d = 120, c = .55) => (x * d * c) / (d + c * Math.abs(x));

// ---------- springs ----------
const active = new Set();
let raf = 0, last = 0;
function tick(now) {
  raf = 0;
  const dt = Math.min(.032, (now - last) / 1000 || .016); last = now;
  for (const s of active) {
    for (let i = 0; i < 2; i++) {
      const h = dt / 2;
      for (const k in s.t) { s.v[k] += (s.w * s.w * (s.t[k] - s.x[k]) - 2 * s.z * s.w * s.v[k]) * h; s.x[k] += s.v[k] * h; }
    }
    let rest = true;
    for (const k in s.t) if (Math.abs(s.t[k] - s.x[k]) > .05 || Math.abs(s.v[k]) > .8) rest = false;
    if (rest) { for (const k in s.t) { s.x[k] = s.t[k]; s.v[k] = 0; } active.delete(s); }
    s.draw(s.x, s.v);
  }
  if (active.size) raf = requestAnimationFrame(tick);
}
export class Spring {
  constructor(draw, init, { w = 14, z = .75 } = {}) {
    this.draw = draw; this.x = { ...init }; this.t = { ...init }; this.v = {}; this.w = w; this.z = z;
    for (const k in init) this.v[k] = 0;
    draw(this.x, this.v);
  }
  to(t, o) {
    Object.assign(this.t, t);
    if (o) { this.w = o.w ?? this.w; this.z = o.z ?? this.z; }
    if (calm.matches) return this.set(this.t);
    active.add(this);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  set(x) { Object.assign(this.x, x); Object.assign(this.t, x); for (const k in x) this.v[k] = 0; active.delete(this); this.draw(this.x, this.v); }
}
// speed (px/s) to a stretch: along the motion it lengthens, across it thins (volume kept)
const stretch = (v, k = 4200, max = .2) => Math.min(max, Math.abs(v) / k);

// ---------- pills ----------
// the option pill under a segmented control: x and width in px
export function glideSeg(pill, x, w, animate) {
  if (!pill._sp) pill._sp = new Spring((p, v) => {
    const s = stretch(v.x);
    pill.style.width = `${p.w}px`;
    pill.style.transform = `translateX(${p.x}px) scale(${1 + s}, ${1 - s * .5})`;
  }, { x, w }, { w: 15, z: .62 });
  if (animate) pill._sp.to({ x, w }); else pill._sp.set({ x, w });
}
// the tab pill in the settings nav: y in px
export function glideTab(pill, y, animate) {
  if (!pill._sp) pill._sp = new Spring((p, v) => {
    const s = stretch(v.y, 3600, .24);
    pill.style.transform = `translateY(${p.y}px) scale(${1 - s * .35}, ${1 + s})`;
  }, { y }, { w: 15, z: .66 });
  if (animate) pill._sp.to({ y }); else pill._sp.set({ y });
}

// ---------- the controls inside one container (the settings dialog) ----------
export function liquidControls(box) {
  // a segmented control: drag the pill along its groove; let go and it lands on the nearest option
  let seg = null;
  box.addEventListener('pointerdown', (e) => {
    const sg = e.target.closest?.('.seg'), pill = sg && sg.querySelector('.seg-pill');
    if (!pill?._sp || e.button) return;
    const labs = [...sg.querySelectorAll('label')];
    seg = { sg, pill, labs, x0: e.clientX, px: pill._sp.x.x, id: e.pointerId, moved: false };
  });
  box.addEventListener('pointermove', (e) => {
    if (!seg || e.pointerId !== seg.id) return;
    const dx = e.clientX - seg.x0;
    if (!seg.moved && Math.abs(dx) < 5) return;
    if (!seg.moved) { seg.moved = true; seg.sg.setPointerCapture(e.pointerId); seg.sg.classList.add('drag'); }
    const min = seg.labs[0].offsetLeft - 4, max = seg.labs.at(-1).offsetLeft - 4 + seg.labs.at(-1).offsetWidth - seg.pill._sp.x.w;
    let x = seg.px + dx;
    if (x < min) x = min - rubber(min - x, 60); else if (x > max) x = max + rubber(x - max, 60);
    seg.pill._sp.to({ x }, { w: 40, z: .95 }); // follows the finger closely (the source's drag spring)
  });
  const segUp = (e) => {
    if (!seg || e.pointerId !== seg.id) return;
    const s = seg; seg = null;
    if (!s.moved) return;
    s.sg.classList.remove('drag');
    s.pill._sp.w = 15; s.pill._sp.z = .62;
    const mid = s.pill._sp.x.x + s.pill._sp.x.w / 2 + 4;
    const lab = s.labs.reduce((a, l) => (Math.abs(l.offsetLeft + l.offsetWidth / 2 - mid) < Math.abs(a.offsetLeft + a.offsetWidth / 2 - mid) ? l : a));
    const input = lab.querySelector('input');
    eatClick(s.sg);
    if (!input.checked) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
    else glideSeg(s.pill, lab.offsetLeft - 4, lab.offsetWidth, true);
  };
  box.addEventListener('pointerup', segUp); box.addEventListener('pointercancel', segUp);

  // a switch: drag the knob; past the middle it flips. Held, CSS turns the knob into a lens.
  let sw = null;
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.switch');
    if (!el || e.button) return;
    sw = { el, x0: e.clientX, on: el.checked, id: e.pointerId, moved: false };
    el.classList.add('held');
  });
  box.addEventListener('pointermove', (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x0;
    if (!sw.moved && Math.abs(dx) < 4) return;
    if (!sw.moved) { sw.moved = true; sw.el.setPointerCapture(e.pointerId); sw.el.classList.add('drag'); }
    const span = sw.el.offsetWidth - 34; // knob travel (52 px track, 28 px knob, 3 px each side)
    let x = (sw.on ? span : 0) + dx;
    if (x < 0) x = -rubber(-x, 30); else if (x > span) x = span + rubber(x - span, 30);
    sw.el.style.setProperty('--kx', `${x}px`);
    sw.x = x; sw.span = span;
  });
  const swUp = (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const s = sw; sw = null;
    s.el.classList.remove('held');
    if (!s.moved) return;
    s.el.classList.remove('drag');
    s.el.style.removeProperty('--kx');
    const on = s.x > s.span / 2;
    eatClick(s.el);
    if (on !== s.el.checked) { s.el.checked = on; s.el.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  box.addEventListener('pointerup', swUp); box.addEventListener('pointercancel', swUp);

  // a slider: the bead stretches with its speed and rubber-bands past the ends
  let rs = null;
  box.addEventListener('pointerdown', (e) => {
    const wrap = e.target.closest?.('.rs'), bead = wrap?.querySelector('.rs-thumb');
    if (!bead) return;
    if (!bead._sp) bead._sp = new Spring((p, v) => {
      const s = stretch(v.p * 3, 4200, .26);
      bead.style.scale = s > .002 ? `${1 + s} ${1 - s * .45}` : '';
      wrap.style.setProperty('--over', `${p.o.toFixed(2)}px`);
    }, { p: 0, o: 0 }, { w: 18, z: .7 });
    const inp = wrap.querySelector('.range');
    bead._sp.set({ p: (+inp.value - +inp.min) / (+inp.max - +inp.min) * wrap.offsetWidth, o: 0 });
    rs = { wrap, bead, id: e.pointerId };
  });
  box.addEventListener('input', (e) => {
    const wrap = e.target.closest?.('.rs'), bead = wrap?.querySelector('.rs-thumb');
    if (!bead?._sp) return;
    // the value in px along the track: the spring trails it a touch, its speed is the stretch
    const px = (+e.target.value - +e.target.min) / (+e.target.max - +e.target.min) * wrap.offsetWidth;
    bead._sp.to({ p: px });
  });
  box.addEventListener('pointermove', (e) => {
    if (!rs || e.pointerId !== rs.id || !e.buttons) return;
    const r = rs.wrap.getBoundingClientRect();
    const o = e.clientX < r.left ? -rubber(r.left - e.clientX, 40) : e.clientX > r.right ? rubber(e.clientX - r.right, 40) : 0;
    rs.bead._sp.to({ o });
  });
  const rsUp = (e) => { if (!rs || e.pointerId !== rs.id) return; rs.bead._sp.to({ o: 0 }, { w: 16, z: .55 }); rs = null; };
  addEventListener('pointerup', rsUp); addEventListener('pointercancel', rsUp);
}

// ---------- elastic scroll ends (wheel and trackpad; touch screens bounce on their own) ----------
export function elasticScroll(el) {
  if (!el || el._elastic) return;
  el._elastic = true;
  let acc = 0, idle = 0;
  const sp = new Spring((p) => { el.style.setProperty('--ov', `${p.y.toFixed(2)}px`); if (Math.abs(p.y) < .05) el.style.removeProperty('--ov'); }, { y: 0 }, { w: 13, z: .85 });
  el.addEventListener('wheel', (e) => {
    // nothing to scroll (a short detail): nothing to stretch either
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || calm.matches || el.scrollHeight <= el.clientHeight + 1) return;
    const top = el.scrollTop <= 0, end = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (!((top && d < 0) || (end && d > 0) || acc)) return;
    acc += d * .5;
    if ((acc > 0 && !end) || (acc < 0 && !top)) acc = 0;
    sp.to({ y: -rubber(acc, 60) }, { w: 30, z: 1 }); // a hint of give (≤ ~40 px), never the text sliding away
    clearTimeout(idle);
    idle = setTimeout(() => { acc = 0; sp.to({ y: 0 }, { w: 13, z: .85 }); }, 90);
  }, { passive: true });
}
