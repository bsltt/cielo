// Glass scrollbars: the system bar is hidden and a thin pill floats by the scroller's right
// edge instead. It shows while you scroll or hover, fades after a second, can be dragged,
// and the content fades out at an edge where more of it continues (no hard cut).
// Where the browser has scroll-driven animations the pill rides the scroll on the
// compositor (no frame of lag behind the content); its place is only measured on layout.
const root = document.documentElement;
const PAD = 10; // the bar keeps at least this far from the scroller's top and bottom
const SDA = !!globalThis.CSS?.supports?.('animation-timeline: --a');
// A fixed pool of timeline names, declared on the root once: changing the root's timeline-scope
// for each new scroller re-styled the whole page (a dropped frame every time a dialog opened)
const POOL = Array.from({ length: 12 }, (_, i) => `--gs${i + 1}`), free = [...POOL];
if (SDA) root.style.timelineScope = POOL.join(', ');

export function glassScroll(el) {
  if (!el || el._glass) return;
  el._glass = true;
  el.classList.add('gs');
  const bar = document.createElement('div');
  bar.className = 'gs-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.append(bar);
  let hideT = 0, raf = 0, drag = null, over = false, travel = 0, h = 28;
  const name = SDA ? free.shift() || '' : '', sda = !!name; // pool used up: this one measures instead
  if (name) {
    el.style.scrollTimeline = `${name} y`;
    bar.style.animationTimeline = name;
    bar.classList.add('sda');
  }

  const edges = () => {
    const { scrollTop: st, scrollHeight: sh, clientHeight: ch } = el;
    const can = sh > ch + 2;
    el.classList.toggle('more-up', can && st > 2);
    el.classList.toggle('more-down', can && st + ch < sh - 2);
  };
  const place = () => {
    raf = 0;
    if (!el.isConnected) return dispose();
    const { scrollTop: st, scrollHeight: sh, clientHeight: ch } = el;
    const r = el.getBoundingClientRect();
    const blocked = root.classList.contains('modal') && !el.closest('.settings, .layer');
    const can = sh > ch + 2 && r.height > 40 && !blocked && el.offsetParent;
    edges();
    if (!can) { bar.classList.remove('on'); bar.style.visibility = 'hidden'; return; }
    bar.style.visibility = '';
    // on a glass pane the pill sits inside its edge, on the straight part (clear of the
    // rounded corners and of any snow on top); a column of cards gets it in the gutter beside
    const glass = el.classList.contains('glass') || el.closest('.settings, .layer');
    const box = el.classList.contains('glass') ? el : el.closest('.settings, .layer'); // a dialog's pane: clear of the dialog's corners
    const rad = box ? (box._rad ??= parseFloat(getComputedStyle(box).borderTopRightRadius) || 0) : 0;
    const pad = Math.max(PAD, rad * .75);
    const track = r.height - pad * 2;
    h = Math.max(28, track * ch / sh); travel = Math.max(0, track - h);
    const x = glass ? r.right - 10 : r.right + 12 < innerWidth ? r.right + 3 : r.right - 9; // in the glass pane: inside its own 13 px gutter (app.css), never over a row
    bar.style.height = `${h}px`;
    if (sda) {
      bar.style.translate = `${x}px ${r.top + pad}px`;
      bar.style.setProperty('--travel', `${travel}px`);
    } else bar.style.transform = `translate3d(${x}px, ${r.top + pad + travel * (st / (sh - ch))}px, 0)`;
  };
  const update = () => { if (!raf) raf = requestAnimationFrame(place); };
  const show = () => {
    if (sda) edges(); else update();
    bar.classList.add('on');
    clearTimeout(hideT);
    if (!drag && !over) hideT = setTimeout(() => bar.classList.remove('on'), 1100);
  };

  const obs = [];
  const moved = (e) => { if (!sda || e.target !== el) update(); }; // something around it scrolled
  function dispose() {
    bar.remove(); clearTimeout(hideT); obs.forEach((o) => o.disconnect());
    removeEventListener('resize', update); removeEventListener('scroll', moved, { capture: true });
    if (name) free.push(name);
  }
  el.addEventListener('scroll', show, { passive: true });
  // entering the pane only hints the pill (it fades after a beat); it stays while the pointer is on it
  el.addEventListener('pointerenter', () => { update(); show(); });
  bar.addEventListener('pointerenter', () => { over = true; show(); });
  bar.addEventListener('pointerleave', () => { over = false; show(); });
  obs.push(new ResizeObserver(update), new MutationObserver(update), new MutationObserver(update));
  obs[0].observe(el);
  obs[1].observe(el, { childList: true, subtree: true });
  addEventListener('resize', update);
  addEventListener('scroll', moved, { passive: true, capture: true });
  obs[2].observe(root, { attributes: true, attributeFilter: ['class'] });

  // drag the pill: the content follows 1:1 (scaled to the track)
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, st: el.scrollTop };
    bar.classList.add('drag', 'on');
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    el.scrollTop = drag.st + (e.clientY - drag.y) * (el.scrollHeight - el.clientHeight) / Math.max(1, travel);
  });
  const end = () => { if (!drag) return; drag = null; bar.classList.remove('drag'); show(); };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  update();
}
