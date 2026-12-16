// Numbers made of liquid glass. The page keeps the real text (it lays out, is read aloud and
// selected as always, only its fill is transparent); here each one is drawn off screen in its
// own font and turned into a distance field: how far each point is from the edge of the digit.
// The scene reads a bevel from that, the same way it does from a panel's rounded box.
const SS = 2, PAD = 10;         // samples per CSS px, CSS px around the ink
export const GLYPHS = 3;        // numbers the shader holds

// exact squared distance to the nearest zero of f (Felzenszwalb & Huttenlocher), one line
function line(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s;
    do { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k > -1);
    v[++k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; d[q] = (q - v[j]) ** 2 + f[v[j]]; }
}
function distance(grid, w, h) {
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n + 1), z = new Float64Array(n + 2);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = grid[y * w + x]; line(f, h, d, v, z); for (let y = 0; y < h; y++) grid[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = grid[y * w + x]; line(f, w, d, v, z); for (let x = 0; x < w; x++) grid[y * w + x] = d[x]; }
}

// the text of an element as signed distances in CSS px (+ inside), with the box it covers,
// relative to the element's own box
function field(el, cs) {
  const size = parseFloat(cs.fontSize), ew = el.offsetWidth, eh = el.offsetHeight;
  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  const w = (ew + PAD * 2) * SS | 0, h = (Math.ceil(size * 1.1) + PAD * 2) * SS | 0;
  cv.width = w; cv.height = h;
  g.scale(SS, SS);
  g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  const m = g.measureText(el.textContent), asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
  const base = (eh - asc - desc) / 2 + asc;        // where the line box puts the baseline
  const top = base - size * .86;                   // figures rise about .72em: the field starts a little above
  g.fillText(el.textContent, PAD, PAD + base - top);
  const px = g.getImageData(0, 0, w, h).data, N = w * h, out = new Float64Array(N), inn = new Float64Array(N), sd = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = px[i * 4 + 3] / 255; // the soft edge pixels place the outline between samples
    out[i] = a >= 1 ? 0 : a <= 0 ? 1e10 : Math.max(0, .5 - a) ** 2;
    inn[i] = a <= 0 ? 0 : a >= 1 ? 1e10 : Math.max(0, a - .5) ** 2;
  }
  distance(out, w, h); distance(inn, w, h);
  for (let i = 0; i < N; i++) sd[i] = (Math.sqrt(inn[i]) - Math.sqrt(out[i])) / SS;
  // two light blurs: the field's ridges (the middle of a stroke, the corners) turn into curves
  const tmp = new Float32Array(N);
  for (let k = 0; k < 2; k++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; tmp[i] = (sd[i] * 2 + sd[x ? i - 1 : i] + sd[x < w - 1 ? i + 1 : i]) / 4; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; sd[i] = (tmp[i] * 2 + tmp[y ? i - w : i] + tmp[y < h - 1 ? i + w : i]) / 4; }
  }
  return { w, h, sd, box: [-PAD, top - PAD, w / SS, h / SS], size };
}

export function createGlyphs(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([-99]));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const rect = new Float32Array(GLYPHS * 4), uv = new Float32Array(GLYPHS * 4), ink = new Float32Array(GLYPHS * 4), size = new Float32Array(GLYPHS);
  let key = '', fields = [], styles = [];
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const seen = new Map(); // a computed colour as 0..1 rgb, worked out once per colour (reading pixels back is slow)
  const rgb = (c) => {
    if (!seen.has(c)) { if (seen.size > 64) seen.clear(); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); seen.set(c, [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x / 255)); }
    return seen.get(c);
  };
  return {
    tex, rect, uv, ink, size,
    // els: the numbers on the page now; fresh: styles may have changed; opacity(el) 0..1
    read(els, fresh, opacity) {
      const list = [...els].slice(0, GLYPHS).filter((el) => el.offsetWidth);
      if (fresh || styles.length !== list.length || styles.some((s, i) => s.el !== list[i])) {
        styles = list.map((el) => { const cs = getComputedStyle(el); return { el, cs, color: rgb(cs.color), o: opacity(el) }; });
        const k = styles.map(({ el, cs }) => [el.textContent, cs.font || cs.fontSize + cs.fontFamily, cs.letterSpacing, el.offsetWidth, el.offsetHeight].join('|')).join('§');
        if (k !== key) {
          key = k;
          fields = styles.map(({ el, cs }) => field(el, cs));
          if (fields.length) {
            // one texture, the numbers one under the other
            const W = Math.max(...fields.map((f) => f.w)), H = fields.reduce((a, f) => a + f.h, 0), all = new Float32Array(W * H).fill(-99);
            let y = 0;
            fields.forEach((f, i) => {
              for (let r = 0; r < f.h; r++) all.set(f.sd.subarray(r * f.w, (r + 1) * f.w), (y + r) * W);
              uv.set([.5 / W, (y + .5) / H, (f.w - .5) / W, (y + f.h - .5) / H], i * 4);
              y += f.h;
            });
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, W, H, 0, gl.RED, gl.FLOAT, all);
          }
        }
      }
      list.forEach((el, i) => {
        const r = el.getBoundingClientRect(), k = r.width / el.offsetWidth, b = fields[i].box; // k: a transform scales it
        rect.set([r.left + b[0] * k, r.top + b[1] * k, b[2] * k, b[3] * k], i * 4);
        ink.set([...styles[i].color, styles[i].o], i * 4);
        size[i] = fields[i].size * k;
      });
      return list.length;
    },
  };
}
