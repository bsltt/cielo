// Drops on the window: raindrop-fx (SardineFish, MIT, lib/vendor/raindrop-fx.js), the
// established WebGL2 rain-on-glass simulation (after Codrops' RainEffect): drops bead, merge,
// run down in streams and leave trails and small droplets behind.
//
// It draws ONLY the water, on its own transparent canvas laid over the scene: its own
// background pass is replaced by a clear, so the valley, the mist, the lightning and the glass
// panes stay the scene's (scene.js), and each drop still refracts the photo behind it.
// The scene says how hard it rains (0..1, plus storm); nothing runs while it is dry, the tab is
// hidden, or motion is reduced. Loaded only the first time it rains (210 KB).

const PRESETS = [
  // [rain amount from, drop spawn interval s, drop size px, tiny droplets/s, droplet size px]
  [0, [0.3, 0.55], [34, 60], 90, [6, 14]],     // drizzle
  [0.6, [0.09, 0.16], [44, 82], 200, [7, 18]], // rain
  [1.2, [0.06, 0.11], [46, 86], 230, [7, 18]],  // storm
];

export function createDrops(after, photoUrl) {
  let fx = null, gl = null, canvas = null, loading = null, on = false, amount = 0, storm = 0, raf = 0, last = 0, total = 0, feeding = false, shown = null;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  async function boot() {
    const { default: RaindropFX } = await import('../lib/vendor/raindrop-fx.js');
    canvas = document.createElement('canvas');
    canvas.className = 'drops';
    canvas.setAttribute('aria-hidden', 'true');
    after.after(canvas);
    size();
    // our own context first: transparent, straight alpha (its compose pass writes rgb + coverage)
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl2');
    fx = new RaindropFX({ canvas, width: canvas.width, height: canvas.height, background: photoUrl, backgroundBlurSteps: 2, mist: false, spawnLimit: 500,
      // softer rim shadow (the default drew a dark outline round each drop) and a small glint
      raindropDiffuseLight: [0.1, 0.1, 0.1], raindropShadowOffset: 0.5, raindropSpecularLight: [0.16, 0.16, 0.16], raindropSpecularShininess: 96 });
    fx.renderer.drawBackground = () => { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
    tune();
    await fx.renderer.loadAssets();
    loop();
  }
  // our own clock: the library steps a fixed 0.03 s per frame (twice as fast at 120 Hz);
  // here a step is the real time since the last frame, so it rains the same at any rate
  function loop(now = performance.now()) {
    raf = 0;
    if (!on || !fx) { last = 0; return; }
    const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60;
    last = now; total += dt;
    fx.update({ dt, total });
    raf = requestAnimationFrame(loop);
  }
  // the drawing buffer at CSS pixels (drops are soft: device pixels would cost 2-4x for nothing)
  function size() {
    if (!canvas) return;
    const w = Math.round(innerWidth), h = Math.round(innerHeight);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w; canvas.height = h;
    fx?.resize(w, h);
  }
  function tune() {
    if (!fx) return;
    const k = amount + storm * .8;
    const p = PRESETS.filter((x) => k >= x[0]).at(-1);
    Object.assign(fx.options, { spawnInterval: p[1], spawnSize: p[2], dropletsPerSeconds: p[3], dropletSize: p[4] });
  }
  function run() {
    const want = amount > .02 && !document.hidden && !calm.matches;
    if (want === on && (fx || !want)) return;
    on = want;
    if (canvas) canvas.style.opacity = want ? '' : '0';
    if (want && !fx) { loading ||= boot().catch((e) => { console.warn('drops:', e); loading = null; on = false; }); return; }
    if (want && fx && !raf) loop();
    if (!want && raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
  }

  addEventListener('resize', size);
  document.addEventListener('visibilitychange', run);
  calm.addEventListener('change', run);
  return {
    // rain 0..1+ (drizzle .3, rain 1), storm 0..1
    set(rain, st = 0) { amount = rain; storm = st; tune(); run(); },
    get active() { return on; },
    // What the drops refract: the scene as it is now (its canvas, just drawn), so a drop over a
    // pane shows the pane, and a storm or the night darkens them; the daylight photo made them white.
    feed(src) {
      if (!fx || !on || feeding) return;
      feeding = true;
      createImageBitmap(src).then((bm) => {
        fx.options.background = bm; fx.renderer.options.background = bm;
        return fx.renderer.reloadBackground().then(() => { shown?.close(); shown = bm; });
      }).catch(() => {}).finally(() => { feeding = false; });
    },
  };
}
