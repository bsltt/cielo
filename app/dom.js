import { motion } from './motion.js';
// Small DOM helpers shared by the dashboard and the settings panel.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const settle = (anim, ms) => Promise.race([anim.finished.catch(() => {}), new Promise((r) => setTimeout(r, ms + 120))]);
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Keeps Tab inside an open dialog.
export function trapFocus(e, box) {
  const f = $$('button, a[href], input, select, textarea, summary', box).filter((x) => !x.disabled && x.offsetParent);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
  else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
}

// A dialog (settings or a task's details) is open: the page behind is inert and
// does not animate, so nothing behind can paint over it or move under it.
export const dialogOpen = () => document.documentElement.classList.contains('modal');
export function setModal(on) {
  document.documentElement.classList.toggle('modal', on);
  document.querySelector('.shell').inert = on;
  dispatchEvent(new CustomEvent('cielo:modal', { detail: on }));
}

// Runs a DOM change so nothing jumps (FLIP): every row ([data-vt]) still on screen glides from
// where it was to where it is now, new rows fade in. Real elements move, never pictures of them (a View
// Transition animated snapshots while the scene's glass had already jumped: text outside its pane).
// A change during another just starts from wherever things are.
export function transition(change) {
  if (calm.matches || document.hidden) return Promise.resolve(change());
  const was = new Map($$('[data-vt]').map((el) => [el.dataset.vt, el.getBoundingClientRect()]));
  const after = () => {
    const M = motion(), vh = innerHeight;
    for (const el of $$('[data-vt]')) {
      const b = el.getBoundingClientRect();
      if (b.bottom < 0 || b.top > vh || !b.height) continue;
      const a = was.get(el.dataset.vt);
      if (!a) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.t2, easing: M.out }); continue; }
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) + Math.abs(dy) > .5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: M.t3, easing: M.out, composite: 'add' });
    }
  };
  const r = change();
  return r?.then ? r.then((v) => { after(); return v; }) : (after(), Promise.resolve(r));
}
