// Snow lying on the panels. Each pane keeps its own line of depths along its top edge (COLS
// samples, 0..1): it fills slowly and unevenly while it snows, slides down where it gets
// steeper than snow can stand, melts when the weather changes, and a hand passing through it
// sweeps it off in clumps that fall. The scene reads the depths as one small texture (a row
// per pane) and the clumps as a list, and shades both (shaders.js).
export const COLS = 256, CLUMPS = 24;
const FILL = 45, MELT = 3;      // seconds to fill, to melt
const REPOSE = .9;              // steepest slope that stands (height / width)

export function createSnow(rows) {
  const data = new Uint8Array(COLS * rows), beds = new Map(), clumps = new Float32Array(CLUMPS * 4);
  let pieces = [], last = null, any = false;

  // how deep this pane's bed gets at each point: drifts of a few sizes, never a flat strip
  function bed() {
    const want = new Float32Array(COLS), a = [0, 1, 2, 3].map(() => Math.random() * 6.28), f = [1.3, 3.1, 7.7, 17].map((x) => x * (.8 + Math.random() * .4));
    for (let i = 0; i < COLS; i++) {
      const u = i / (COLS - 1), n = .5 + .25 * Math.sin(u * 6.28 * f[0] + a[0]) + .14 * Math.sin(u * 6.28 * f[1] + a[1]) + .08 * Math.sin(u * 6.28 * f[2] + a[2]) + .03 * Math.sin(u * 6.28 * f[3] + a[3]);
      want[i] = (.34 + .66 * Math.max(0, n)) * (1 - .45 * Math.pow(Math.abs(u * 2 - 1), 3));
    }
    // a pane met while it snows has had snow on it for a while
    return { want, d: want.map((x) => x * .6) };
  }

  return {
    data, clumps,
    get active() { return any || pieces.length > 0; },
    // list: the panes drawn this frame [{ id, row, x, y (top left), w, tall (bed height, px) }],
    // falling: does it snow, hand: { x, y } of the pointer
    step(dt, list, falling, hand) {
      any = false;
      const s = Math.min(dt, 50) / 1000;
      // the stroke since the last frame, in short steps, so a fast hand leaves no gaps
      const path = [];
      if (hand.x > -9e3) {
        const from = last || hand, dx = hand.x - from.x, dy = hand.y - from.y, len = Math.hypot(dx, dy);
        if (len > .5 && len < 600) for (let k = 1, n = Math.min(24, Math.ceil(len / 8)); k <= n; k++) path.push([from.x + dx * k / n, from.y + dy * k / n]);
        hand = { x: hand.x, y: hand.y, vx: dx / Math.max(s, .008), vy: dy / Math.max(s, .008) };
        last = { x: hand.x, y: hand.y };
      } else last = null;

      const seen = new Set();
      for (const P of list) {
        seen.add(P.id);
        let B = beds.get(P.id);
        if (!B) { if (!falling) { data.fill(0, P.row * COLS, (P.row + 1) * COLS); continue; } beds.set(P.id, B = bed()); }
        const { d, want } = B, col = P.w / COLS;
        for (let i = 0; i < COLS; i++) {
          if (falling) { if (d[i] < want[i]) d[i] = Math.min(want[i], d[i] + s / FILL); }
          else d[i] = Math.max(0, d[i] - s / MELT);
        }
        // the hand: it takes what it touches, the rest slumps in
        let took = 0, at = 0;
        for (const [x, y] of path) {
          const c = (x - P.x) / col;
          if (c < -6 || c > COLS + 6 || y > P.y + 10 || y < P.y - P.tall - 12) continue;
          const r = Math.max(2, 15 / col);
          for (let i = Math.max(0, Math.floor(c - r)); i <= Math.min(COLS - 1, c + r); i++) {
            const k = 1 - ((i - c) / r) ** 2, cut = d[i] * Math.max(0, k) * .75;
            d[i] -= cut; took += cut * col * P.tall; at = x;
          }
        }
        if (took > 14) {
          const n = Math.min(2, 1 + Math.floor(took / 90));
          for (let k = 0; k < n && pieces.length < CLUMPS; k++) pieces.push({
            x: at + (Math.random() - .5) * 18, y: P.y - P.tall * .4, r: Math.min(6, 1.6 + Math.sqrt(took / n) * .35 * (.7 + Math.random() * .6)),
            vx: Math.max(-260, Math.min(260, hand.vx * .22)) + (Math.random() - .5) * 60, vy: Math.max(-160, Math.min(60, hand.vy * .15)) - 30 - Math.random() * 50, a: 1,
          });
        }
        // angle of repose: steeper than this, it slides to the lower side
        const step = REPOSE * col / P.tall;
        for (let pass = 0; pass < 3; pass++) for (let i = 1; i < COLS; i++) {
          const diff = d[i] - d[i - 1];
          if (Math.abs(diff) > step) { const m = (Math.abs(diff) - step) * .25 * Math.sign(diff); d[i] -= m; d[i - 1] += m; }
        }
        let top = 0;
        for (let i = 0, o = P.row * COLS; i < COLS; i++) { data[o + i] = d[i] * 255; if (d[i] > top) top = d[i]; }
        if (top > .004) any = true; else if (!falling) beds.delete(P.id);
      }
      for (const id of beds.keys()) if (!seen.has(id) && !falling) beds.delete(id);

      // clumps in the air: gravity, a little drag, crumbling as they go
      for (const c of pieces) { c.vy += 900 * s; c.vx *= 1 - 1.6 * s; c.x += c.vx * s; c.y += c.vy * s; c.a -= s * 1.15; c.r *= 1 - .55 * s; }
      pieces = pieces.filter((c) => c.a > 0 && c.y < innerHeight + 20);
      clumps.fill(0);
      pieces.forEach((c, i) => clumps.set([c.x, c.y, c.r, c.a], i * 4));
      return pieces.length;
    },
  };
}
