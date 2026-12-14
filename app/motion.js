// One motion system for the whole app, on Motion (motion.dev, lib/vendor/motion.js): its
// animate() runs on the Web Animations API, so the browser's compositor moves things even
// while the page is busy, and its springs are turned into a CSS linear() curve up front.
// Every animation starts from the value on screen right now, so a close during an open (or the
// other way round) turns around where it is, never jumps.
//
// Tokens: the three durations and curves of app.css (--t1/--t2/--t3, --ease, --ease-out), for
// the small CSS-like animations started from script (rows in dom.js).
//
// Dialogs (present): only opacity, scale and translate move, as separate properties, so they
// never fight a dialog's own placement (its `transform`) or a finger dragging a sheet.
//   wide screens  grow out of what you tapped, the way One UI opens a card: scale .88 -> 1 with
//                 its origin at the row or button (`from`, a rect read before the DOM changed),
//                 a critically damped spring (no bounce: nothing was thrown); it shrinks back
//                 toward the same point, quicker
//   phones        a sheet rises from the bottom edge on the iOS sheet curve and leaves the same way
import { animate } from '../lib/vendor/motion.js';

let cache = null;
export function motion() {
  if (cache) return cache;
  const cs = getComputedStyle(document.documentElement), ms = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  cache = { t1: calm.matches ? 1 : ms('--t1'), t2: calm.matches ? 1 : ms('--t2'), t3: calm.matches ? 1 : ms('--t3'), ease: cs.getPropertyValue('--ease').trim(), out: cs.getPropertyValue('--ease-out').trim(), calm: calm.matches };
  calm.addEventListener('change', () => { cache = null; }, { once: true });
  return cache;
}

const SHEET = [0.32, 0.72, 0, 1];          // the iOS sheet curve (Vaul)
const OUT = [0.23, 1, 0.32, 1];            // strong ease-out for leaving
const OPEN = { type: 'spring', visualDuration: 0.28, bounce: 0 };

let onMove = null;
export function onMotion(f) { onMove = f; } // the scene: redraw the glass for as long as a dialog moves

// Show or hide a dialog. Resolves true when it lands, false when another call took over.
export function present(el, show, { sheet = false, from = null } = {}) {
  const seq = (el._presSeq = (el._presSeq || 0) + 1);
  const was = el._pres; el._pres = null;
  const moving = !!was; // set only while an animation runs (cleared when it lands)
  was?.stop();
  if (motion().calm) {
    el.style.opacity = show ? '' : '0'; el.style.scale = ''; el.style.translate = '';
    return Promise.resolve(true);
  }
  let keys, opts;
  if (sheet) {
    if (show && !moving) el.style.translate = '0 100%';
    keys = { translate: show ? '0 0' : '0 100%', opacity: 1, scale: 1 };
    opts = show ? { duration: 0.34, ease: SHEET } : { duration: 0.22, ease: SHEET };
  } else {
    if (show && !moving) {
      // the origin: the middle of what was tapped, in the dialog's own box (its rest place)
      const L = el.getBoundingClientRect();
      el.style.transformOrigin = from ? `${(from.left + from.width / 2 - L.left).toFixed(0)}px ${(from.top + from.height / 2 - L.top).toFixed(0)}px` : '';
      el.style.opacity = '0'; el.style.scale = '0.88'; el.style.translate = '0 0';
    }
    keys = show ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.92 };
    opts = show ? OPEN : { duration: 0.16, ease: OUT };
  }
  const a = el._pres = animate(el, keys, opts);
  onMove?.(show ? 440 : 280);
  return a.finished.then(() => {
    if (seq !== el._presSeq) return false;
    el._pres = null;
    // at rest the dialog carries no animation styles: its CSS alone places it
    // (a closed one too: the caller hides it in this same task, before any paint)
    el.style.opacity = ''; el.style.scale = ''; el.style.translate = '';
    return true;
  }, () => false);
}
