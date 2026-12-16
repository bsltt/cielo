// Water on the window: raindrop-fx (SardineFish, MIT, lib/vendor/raindrop-fx.js), the
// established WebGL2 rain-on-glass simulation (after Codrops' RainEffect): drops bead, merge,
// run down in streams and leave trails and small droplets behind.
//
// It never reaches the page by itself. It draws only the SHAPE of the water (rg: which way the
// surface faces, b: size, a: coverage) on a canvas of its own, and scene.js reads that as a
// texture in its weather layer, where each drop bends the real background and takes its light.
// So the drops sit behind the interface, and every glass pane shows them like the rest.
//
// The scene calls step() once per frame it draws: nothing runs on its own clock. The library
// (210 KB) loads the first time it rains.

const PRESETS = [
  // [rain amount from, drop spawn interval s, drop size px, tiny droplets/s, droplet size px]
  [0, [0.3, 0.55], [34, 60], 90, [6, 14]],     // drizzle
  [0.6, [0.09, 0.16], [44, 82], 200, [7, 18]], // rain
  [1.2, [0.05, 0.09], [46, 90], 260, [7, 18]], // storm
];
const WARM = 9; // seconds of rain already on the window when it first shows
const surface = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

export function createDrops() {
  let fx = null, gl = null, canvas = null, loading = null, amount = 0, storm = 0, total = 0, w = 0, h = 0;

  async function boot() {
    const { default: RaindropFX } = await import('../lib/vendor/raindrop-fx.js');
    canvas = surface(w, h);
    // our own context first: straight alpha, so the surface data survives where coverage is low
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    const blank = surface(2, 2); blank.getContext('2d').fillRect(0, 0, 2, 2); // its background is never drawn: the scene has it
    const f = new RaindropFX({ canvas, width: w, height: h, background: blank, backgroundBlurSteps: 1, mist: false, spawnLimit: 500, xShifting: [0, 0.05] });
    f.renderer.drawBackground = () => { gl.clearColor(.5, .5, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
    // its collision grid is one flat list: a cell past the right edge read the first cell of the next row
    const sim = f.simulator, gridAt = sim.gridAt.bind(sim);
    sim.gridAt = (x, y) => (x < 0 || x >= Math.ceil(f.options.width / sim.gridSize) ? undefined : gridAt(x, y));
    await f.renderer.loadAssets();
    Object.assign(f.options, recipe());
    sim.resize();
    // the window has been out in the rain for a while: it never starts dry and fills up in view
    // (in short slices, so the page never stalls while it opens)
    for (let i = 0, t = performance.now(); i < WARM * 30; i++) {
      total += 1 / 30; sim.update({ dt: 1 / 30, total });
      if (performance.now() - t > 8) { await new Promise((r) => setTimeout(r)); t = performance.now(); }
    }
    if (f.options.width !== w || f.options.height !== h) { canvas.width = w; canvas.height = h; f.resize(w, h); sim.resize(); } // resized while it loaded
    fx = f; tune();
    f.renderer.drawDroplet({ dt: WARM / 2, total });
    step(1 / 60);
  }
  const recipe = () => {
    const k = amount + storm * .4, p = PRESETS.filter((x) => k >= x[0]).at(-1);
    return { spawnInterval: p[1], spawnSize: p[2], dropletsPerSeconds: p[3], dropletSize: p[4] };
  };
  function tune() {
    if (!fx) return;
    Object.assign(fx.options, recipe());
    fx.simulator.resize(); // its grid's cell follows the drop size
  }
  // dt in seconds (real time: the library's own loop steps a fixed .03 s, twice too fast at 120 Hz)
  function step(dt) {
    if (!fx) return null;
    total += dt;
    fx.update({ dt, total });
    // it only removes drops that fall out of the bottom: one that left by a side, or that a
    // smaller window left outside, stayed forever and used up the limit
    for (const d of fx.simulator.raindrops) if (d.pos.x < -60 || d.pos.x > w + 60 || d.pos.y > h + 120) d.destroied = true;
    return canvas;
  }

  return {
    // rain 0..1+ (drizzle .4, rain 1), storm 0..1. Returns a promise while the water is not ready to show
    set(rain, st = 0) {
      if (rain <= .02) return null; // dry: the scene fades the water out and stops asking for it
      amount = rain; storm = st; tune();
      if (!fx) loading ||= boot().catch((e) => { console.warn('drops:', e); fx = null; });
      return fx ? null : loading;
    },
    get ready() { return !!fx; },
    // CSS pixels: drops are soft, device pixels would cost 2-4x for nothing
    resize(nw, nh) {
      if (nw === w && nh === h) return;
      w = nw; h = nh;
      if (!fx) return;
      canvas.width = w; canvas.height = h;
      fx.resize(w, h); fx.simulator.resize();
    },
    step,
    // the hand passing at (x, y) with velocity (px per event): drops near it lean away, and the
    // heavy ones let go and run
    push(x, y, vx, vy) {
      if (!fx) return;
      const R2 = 64 * 64, Y = h - y; // its y points up
      for (const d of fx.simulator.raindrops) {
        const ex = d.pos.x - x, ey = d.pos.y - Y, e2 = ex * ex + ey * ey;
        if (e2 > R2) continue;
        const f = 1 - e2 / R2;
        d.pos.x += (vx * .12 + Math.sign(ex) * .6) * f;
        d.velocity.y -= (60 + Math.max(0, vy) * 10) * f;
        d.resistance *= 1 - .8 * f;
      }
    },
    get count() { return fx ? fx.simulator.raindrops.length : 0; },
    get all() { return fx ? fx.simulator.raindrops : []; },
  };
}
