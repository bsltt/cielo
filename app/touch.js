// Phone gestures (touch only, narrow screens): drag a sheet down to close it, swipe
// the settings sideways to change tab.
//
// While the finger is down the sheet IS the finger (transform written directly, no
// easing); on release a spring takes over, seeded with the finger's speed. A fast
// flick closes even over a short distance. The scrim fades with the sheet, from the
// same number. Pulling the wrong way meets resistance instead of a wall.
import { calm } from './dom.js';

const narrow = matchMedia('(max-width: 720px)');
const NO_DRAG = 'button, a, input, select, textarea, label, summary, [contenteditable], [data-no-drag], .seg';

// A spring on one number, in Apple's terms: response (s, how fast it gets there) and
// damping ratio (1 = no overshoot). Starts from where the thing is now, at the speed
// the finger left it (px/ms). Returns a cancel.
function spring(from, to, v, write, done, { response = .3, damping = 1 } = {}) {
  if (calm.matches) { write(to); done?.(); return () => {}; }
  const w = 2 * Math.PI / response, K = w * w, D = 2 * damping * w;
  let x = from, vel = v * 1000, last = performance.now(), id;
  const tick = (now) => {
    const dt = Math.min(.032, (now - last) / 1000); last = now;
    vel += (-K * (x - to) - D * vel) * dt; x += vel * dt;
    if (Math.abs(x - to) < .5 && Math.abs(vel) < 20) { write(to); done?.(); return; }
    write(x); id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

// Follows the finger and keeps the last ~100 ms of samples for the release speed.
function tracker() {
  const pts = [];
  return {
    add(x, y) { const t = performance.now(); pts.push({ x, y, t }); while (pts.length > 2 && t - pts[0].t > 100) pts.shift(); },
    v() { if (pts.length < 2) return { x: 0, y: 0 }; const a = pts[0], b = pts.at(-1), dt = Math.max(1, b.t - a.t); return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt }; },
  };
}
// past the edge: follows less the further you pull (Apple's rubber band)
const rubber = (over, dim = 400, c = .55) => -(Math.abs(over) * dim * c) / (dim + c * Math.abs(over));
// where a flick would come to rest if nothing stopped it (scroll deceleration)
const project = (v, rate = .998) => v * rate / (1 - rate); // v in px/ms

// el: the sheet. scroller: its scrolling part (a drag starts only when it is at the top).
// close(): the app's own close, told the sheet is already off screen.
export function sheetDrag(el, scroller, close) {
  const scrim = document.getElementById('scrim');
  let start = null, y = 0, stop = () => {}, axis = null;
  const write = (v) => {
    y = v;
    el.style.transform = `translate3d(0, ${v}px, 0)`;
    scrim.style.opacity = String(Math.max(0, 1 - v / el.offsetHeight));
  };
  const reset = () => { el.style.transform = ''; el.style.transition = ''; scrim.style.opacity = ''; };

  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !narrow.matches || start) return;
    if (e.target.closest(NO_DRAG)) return;
    const sc = scroller();
    if (sc && sc.contains(e.target) && sc.scrollTop > 0) return; // the list scrolls first
    stop();
    start = { x: e.clientX, y: e.clientY, from: y, id: e.pointerId, t: tracker() };
    start.t.add(e.clientX, e.clientY);
    axis = null;
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return; // a second finger is ignored
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!axis) {
      if (Math.hypot(dx, dy) < 6) return;
      axis = Math.abs(dy) > Math.abs(dx) && dy > 0 ? 'y' : 'other';
      if (axis !== 'y') { start = null; return; }
      el.setPointerCapture(e.pointerId);
      el.style.transition = 'none';
    }
    start.t.add(e.clientX, e.clientY);
    const d = start.from + dy;
    write(d < 0 ? rubber(d) : d);
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const v = start.t.v().y; start = null;
    if (axis !== 'y') return;
    const h = el.offsetHeight;
    // decide by where the throw is heading, not where the finger let go
    if (y + project(v) > h * .5 && y > 8) {
      stop = spring(y, h, Math.max(v, .4), write, () => { close(); requestAnimationFrame(reset); y = 0; }, { response: .3, damping: 1 });
    } else {
      stop = spring(y, 0, v, write, reset, { response: .3, damping: .8 }); // thrown back: a little give
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// Sideways swipes over the settings content move to the next or previous tab.
// The content follows the finger a little, then the next tab slides in from that side.
export function tabSwipe(box, pane) {
  let start = null, axis = null, stop = () => {};
  const write = (x) => { const p = pane(); if (p) p.style.transform = x ? `translate3d(${x}px, 0, 0)` : ''; };
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !narrow.matches) return;
    if (!pane()?.contains(e.target) || e.target.closest('input[type=range], .seg, [data-no-drag]')) return;
    stop();
    start = { x: e.clientX, y: e.clientY, id: e.pointerId, t: tracker() }; axis = null;
  });
  box.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!axis) {
      if (Math.hypot(dx, dy) < 8) return;
      axis = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'other';
      if (axis !== 'x') { start = null; return; }
    }
    start.t.add(e.clientX, e.clientY);
    write(dx * .5);
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, v = start.t.v().x; start = null;
    if (axis !== 'x') return;
    const tabs = [...box.querySelectorAll('.tab')], i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const land = dx + project(v, .99);
    const dir = land < -70 ? 1 : land > 70 ? -1 : 0;
    const next = tabs[i + dir];
    if (!dir || !next) { stop = spring(dx * .5, 0, v * .5, write); return; }
    next.click();
    next.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
    stop = spring(dir * 60, 0, 0, write); // the new tab comes in from the side the finger went
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
}
