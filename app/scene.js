// The backdrop and the glass of the interface, in WebGL2, as three layers that only ever read
// the one under them:
//
//   1 background  one photograph (or your own picture or video), cover-fit, drifting slowly
//   2 weather     over it: clouds, sun, night, mist, rain and snow falling, and the water on the
//                 window (drops.js). Layers 1 and 2 are drawn together into one texture: the world.
//   3 interface   every panel registered with setPanels() as a pane of liquid glass, and the big
//                 numbers (glyphs.js). Glass looks at the world texture, sharp and frosted, so
//                 any weather shows through any pane, with nothing to add per effect. The weather
//                 touches the panes too: snow lies on them and can be swept off (snow.js), rain
//                 splashes on the top edge and drips off the bottom one.
//
// The DOM element only carries the content; its opacity is the material's opacity, and its
// on-screen box (transforms included) is the material's shape.
//
// Weather: rain | drizzle | storm | snow | fog | clouds | clear | still, or the real one
// (setWeather): each is a mix of the same ingredients that ease into each other.
//
// Cost: the canvas renders 1:1 up to 1.5 MP and only steps down after seconds of slow frames.
// A resize draws in the same task, so the canvas is never shown cleared. Nothing runs while the
// tab is hidden or the scene is still; with a dialog open the weather runs at half rate.

import { createDrops } from './drops.js';
import { createSnow, COLS } from './snow.js';
import { createGlyphs } from './glyphs.js';
import { MAX, CAP, VERT, GAUSS, world, ui, F, WORLD, UI } from './shaders.js';

const ease = (x) => 1 - Math.pow(1 - x, 4); // close to cubic-bezier(.23,1,.32,1)

export function createScene(canvas, { src, onFail } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) return null;

  const par = gl.getExtension('KHR_parallel_shader_compile');
  const build = (fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); // no status query here: it would wait for the driver
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    return p;
  };
  const finish = (p) => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map((x) => gl.getShaderInfoLog(x)).join(''));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  // Shaders build in the background (KHR_parallel_shader_compile): asking a program's status
  // right away blocks until the driver is done, a stall of a few hundred ms.
  const gauss = { pending: build(GAUSS) };
  const linked = (v) => {
    if (!v.pending) return true;
    if (par && !gl.getProgramParameter(v.pending, par.COMPLETION_STATUS_KHR)) return false;
    const p = v.pending; v.pending = null;
    try { Object.assign(v, finish(p)); } catch (e) {
      // a driver that refuses one mix of weather keeps drawing with the last that worked; with none, the page goes without the scene
      const K = Object.values(kinds).find((k) => k.last); console.warn('scene:', e);
      if (!K) throw e;
      Object.assign(v, Object.values(kinds).find((k) => [...k.made.values()].includes(v)).last);
    }
    return true;
  };
  const settle = async (v) => { while (!linked(v)) await new Promise((r) => setTimeout(r, 16)); };
  // Each layer's shader comes in lean variants, one per mix of weather parts: only the ones the
  // weather in use needs are ever built. While a new one builds, the last one keeps drawing (and
  // frame() holds the change of weather until it is there, so nothing pops in).
  const kinds = { world: { src: world, all: WORLD, made: new Map(), last: null }, ui: { src: ui, all: UI, made: new Map(), last: null } };
  function variant(kind, mask) {
    const K = kinds[kind], m = mask & K.all;
    let v = K.made.get(m);
    if (!v) K.made.set(m, v = { pending: build(K.src(m)) });
    return v;
  }
  const built = (mask) => [variant('world', mask), variant('ui', mask)].every(linked);
  function program(kind, mask) {
    const K = kinds[kind], v = variant(kind, mask);
    return linked(v) ? (K.last = v) : K.last;
  }
  // which weather parts this frame needs (the same thresholds the shader tests)
  const needs = (a = amt, cap = snow.active) => (a.rain > .001 ? F.RAIN : 0)
    | (Math.max(a.fog, .15 * Math.min(a.rain, 1) + .45 * a.snow + .2 * a.storm) > .001 ? F.FOG : 0)
    | (a.snow > .001 ? F.SNOW : 0) | (cap ? F.CAP : 0)
    | (a.cloud > .01 || a.sun > .01 || a.dusk > .01 ? F.SKY : 0) | (a.night > .01 ? F.NIGHT : 0);
  const drops = createDrops(); // the water on the window
  const snow = createSnow(MAX); // the snow on the panes
  const glyphs = createGlyphs(gl); // the numbers
  let numbers = [], lastMask = 0; // numbers: live list of elements; lastMask: the weather parts last drawn

  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = (w, h, levels = 1) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (w, h) => { const t = tex(w, h), fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, fb, w, h }; };

  const plain = (fmt, filter) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, 1, 1, 0, fmt === gl.R8 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return t;
  };
  const dropsTex = plain(gl.RGBA8, gl.LINEAR), capTex = plain(gl.R8, gl.LINEAR);
  // the world (background + weather) at the canvas's size with three mip levels (what a lens
  // blurs a little), and its frosted copy at a quarter of it
  let view = null;
  function worldTarget() {
    if (view?.w === W && view.h === H) return view;
    if (view) for (const T of [view, view.A, view.B]) { gl.deleteFramebuffer(T.fb); gl.deleteTexture(T.t); }
    const t = tex(W, H, Math.min(4, Math.floor(Math.log2(Math.max(W, H))) + 1)), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const bw = Math.max(1, Math.round(W / 4)), bh = Math.max(1, Math.round(H / 4));
    return (view = { t, fb, w: W, h: H, A: target(bw, bh), B: target(bw, bh) });
  }

  // tileable fog noise, made once (value noise, 4 octaves)
  const noiseTex = (() => {
    const S = 128, g = new Float32Array(S * S), out = new Uint8Array(S * S * 4);
    for (let i = 0; i < g.length; i++) g[i] = Math.random();
    const v = (x, y, f) => { // f: lattice cells across the tile
      const c = S / f, xi = Math.floor(x / c), yi = Math.floor(y / c), fx = x / c - xi, fy = y / c - yi;
      const at = (a, b) => g[((b % f) * 31 + (a % f) * 17) % g.length];
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return (at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy;
    };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = v(x, y, 4) * .5 + v(x, y, 8) * .25 + v(x, y, 16) * .15 + v(x, y, 32) * .1;
      out.set([n * 255, 0, 0, 255], (y * S + x) * 4);
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  })();

  let img = null, imgTex = null, blur = null, iw = 1, ih = 1;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Solid panes only when asked for more contrast, or when the Glass slider is at 0. Windows'
  // "transparency effects" switch also reports reduced transparency, and many people turn it off
  // for the taskbar alone; Cielo's own slider is the more specific wish, so it wins.
  const solid = matchMedia('(prefers-contrast: more)');

  // state
  let effect = 'rain', glassK = .6, glassGoal = .6, real = null;
  const KEYS = ['rain', 'fog', 'snow', 'cloud', 'storm', 'sun', 'night', 'dusk', 'wind', 'dim'];
  const amt = Object.fromEntries(KEYS.map((k) => [k, 0])), goal = { ...amt };
  // each effect is a recipe of the same ingredients
  const FX = {
    rain: { rain: 1, cloud: .55 },
    drizzle: { rain: .4, fog: .1, cloud: .6 },
    storm: { rain: 1.6, cloud: 1, storm: 1, wind: 1, fog: .25 },
    snow: { snow: 1, cloud: .55 },
    fog: { fog: 1, cloud: .35 },
    clouds: { cloud: .85, wind: .3 },
    clear: { sun: 1, cloud: .1 },
    sunset: { dusk: .75, sun: .8, cloud: .3, wind: .15 },
    night: { night: 1, cloud: .15 },
    still: {},
  };
  let flash = 0, nextFlash = 0, modal = false, skip = false, skyDark = false, headAt = 0, pageLight = .6;
  let wet = 0; // the window's drops: fade in when the library is ready, out when it dries
  const stir = { x: 0, y: 0 }; // the air the hand drags along (px/s, smoothed)
  const hand = { x: -1e4, y: -1e4, on: 0, ton: 0, vx: 0, vy: 0, at: 0 };
  let panels = [];
  let scale = 1, perf = 1, W = 0, H = 0, vw = 0, vh = 0;
  let running = false, last = 0, clock = 0, revealAt = 0, reveal = 0, lost = false;
  const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, tx: -1e4, ty: -1e4, on: 0, ton: 0 };
  // frame times of the last two seconds, for the resolution ladder
  const dts = new Float32Array(320); let dtN = 0, quiet = 0; // two seconds of frames, up to 160 Hz

  function resize() {
    vw = innerWidth; vh = innerHeight;
    // 1:1 with the screen up to 3.2 megapixels (a 4K screen renders a little under); the
    // ladder below only steps under that after seconds of slow frames, never under .8
    scale = Math.min(devicePixelRatio || 1, 1, Math.sqrt(1.5e6 / (vw * vh))) * perf;
    W = Math.max(1, Math.round(vw * scale)); H = Math.max(1, Math.round(vh * scale));
    dirty = true;
    drops.resize(vw, vh);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;          // this clears the canvas: draw now, not next frame
      if (imgTex && !lost) draw(clock, performance.now());
    }
    quiet = performance.now() + 1500;
    wake();
  }

  // a frosted copy of src in A (B is scratch): rounds of a separable Gaussian, from mip level lod
  function frost(src, A, B, rounds, lod) {
    gl.useProgram(gauss.p);
    gl.viewport(0, 0, A.w, A.h);
    gl.uniform2f(gauss.u.uOut, A.w, A.h);
    gl.uniform1i(gauss.u.uSrc, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < rounds; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb); gl.bindTexture(gl.TEXTURE_2D, i ? A.t : src);
      gl.uniform1f(gauss.u.uLod, i ? 0 : lod); gl.uniform2f(gauss.u.uDir, 1, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.bindTexture(gl.TEXTURE_2D, B.t);
      gl.uniform1f(gauss.u.uLod, 0); gl.uniform2f(gauss.u.uDir, 0, 1); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // A picture on the GPU: the photo itself (with mipmaps) and its frosted copy (a quarter of the
  // size, three Gaussian rounds). The valley is uploaded once; your own video or GIF again for
  // each new frame, into the same textures.
  function upload(st, source, w, h) {
    if (st.w !== w || st.h !== h) {
      if (st.tex) { gl.deleteTexture(st.tex); for (const T of [st.A, st.B]) { gl.deleteFramebuffer(T.fb); gl.deleteTexture(T.t); } }
      st.w = w; st.h = h;
      st.tex = tex(w, h, Math.floor(Math.log2(Math.max(w, h))) + 1);
      const bw = Math.max(1, Math.round(w / 4)), bh = Math.max(1, Math.round(h / 4));
      st.A = target(bw, bh); st.B = target(bw, bh);
    }
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    frost(st.tex, st.A, st.B, 3, 2);
    st.blur = st.A.t;
  }
  const use = (st) => { imgTex = st.tex; blur = st.blur; iw = st.w; ih = st.h; dirty = true; };
  const valley = {}, mine = {};
  let media = null, mediaFresh = false, mediaLod = 0, gifTimer = 0;

  // the shaders the opening weather needs (apply() names it), or nothing to wait for
  const opening = async () => { const m = needs(goal, goal.snow > .01); await Promise.all([settle(gauss), settle(variant('world', m)), settle(variant('ui', m))]); };
  async function load() {
    // decoded off the main thread; an <img>.decode() can wait on a page that is not painting
    [img] = await Promise.all([fetch(src).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })), settle(gauss)]);
    await opening();
    upload(valley, img, img.width, img.height);
    measure(valley, img);
    img.close(); img = null;
    if (!media) use(valley);
  }
  // your own picture or video, drawn by the scene so the glass bends it too
  // The light meter: a 48 x 27 grid of how light the picture is (the valley once; your own
  // picture or video every 1.5 s). The header and every pane read the light behind them from it,
  // with the weather's own light on top, and turn their ink light over dark and dark over light,
  // the way Liquid Glass flips its symbols with what is behind it (never whitening the glass).
  const GW = 48, GH = 27, meter = (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(GW, GH) : Object.assign(document.createElement('canvas'), { width: GW, height: GH })).getContext('2d', { willReadFrequently: true });
  let measuredAt = 0;
  function measure(st, source) {
    try {
      meter.drawImage(source, 0, 0, GW, GH);
      const d = meter.getImageData(0, 0, GW, GH).data, g = new Float32Array(GW * GH);
      for (let i = 0; i < g.length; i++) g[i] = (.2126 * d[i * 4] + .7152 * d[i * 4 + 1] + .0722 * d[i * 4 + 2]) / 255;
      st.lum = g;
    } catch { st.lum = null; }
  }
  // how light the window looks over a box of the screen (CSS px), 0 black .. 1 white
  function lightAt(x0, y0, x1, y1) {
    const g = (imgTex === mine.tex ? mine : valley).lum;
    if (!g) return .6;
    const [ax, ay, bx, by] = coverFor(clock);
    let l = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
      const u = (x0 + (x1 - x0) * (i + .5) / 6) * ax + bx, v = (y0 + (y1 - y0) * (j + .5) / 4) * ay + by;
      l += g[Math.min(GH - 1, Math.max(0, v * GH | 0)) * GW + Math.min(GW - 1, Math.max(0, u * GW | 0))];
    }
    l /= 24;
    // the weather's light: night and storm darken, fog and sun lift
    return l * (1 - .62 * amt.night - .4 * amt.storm - .12 * amt.cloud) + .22 * amt.fog * (1 - l) + .05 * amt.sun;
  }
  // light or dark ink for a part, with a margin so it never flickers between them
  const toneOf = (prev, l) => (prev === 'dark' ? (l > .52 ? 'light' : 'dark') : (l < .42 ? 'dark' : 'light'));
  function grabMedia() {
    if (!media) return;
    const v = media.tagName === 'VIDEO', w = v ? media.videoWidth : media.naturalWidth, h = v ? media.videoHeight : media.naturalHeight;
    if (!w || !h) return;
    try { upload(mine, media, w, h); } catch (e) { console.warn('scene media:', e); return; }
    const now = performance.now(); if (now - measuredAt > 1500 || !mine.lum) { measuredAt = now; measure(mine, media); }
    if (imgTex !== mine.tex) use(mine);
  }

  // Where the photograph sits: cover-fit, focused a little below the middle (the valley),
  // drifting a few pixels over a minute while an effect runs.
  function coverFor(t) {
    const live = liveFx();
    const zoom = 1.04 + (1 - reveal) * .05 + (live ? .012 * (.5 - .5 * Math.cos(t * 2 * Math.PI / 74)) : 0);
    const s = Math.max(vw / iw, vh / ih) * zoom, dw = iw * s, dh = ih * s;
    const fx = .5 + (live ? .012 * Math.sin(t * 2 * Math.PI / 97) : 0) - (ptr.on * (ptr.x / vw - .5)) * .006;
    const fy = .62 - (ptr.on * (ptr.y / vh - .5)) * .006;
    const ox = (vw - dw) * fx, oy = (vh - dh) * fy;
    return [1 / dw, 1 / dh, -ox / dw, -oy / dh];
  }

  // Every frame drawn reads where the panels are now: a panel can move without changing
  // size (the headline grows, a card above it hides), and a glass drawn at the old place
  // shows as an edge cutting through the list. Box reads are cheap when layout is clean;
  // the computed style (opacity, corner radius) is re-read only when something changed.
  const R = new Float32Array(MAX * 4), M = new Float32Array(MAX * 4);
  let dirty = true, moved = true;
  const beds = []; // the panes weather can land on, for snow.js
  const styles = new WeakMap(), ids = new WeakMap();
  let nextId = 1;
  const idOf = (el) => ids.get(el) ?? (ids.set(el, nextId++), nextId - 1);
  // an element's own opacity times its ancestors' (a page that recedes behind a dialog fades its panes)
  const opacityOf = (el) => { let o = 1; for (let a = el; a && a !== document.body; a = a.parentElement) o *= +getComputedStyle(a).opacity; return o; };
  const sized = new ResizeObserver(() => { dirty = true; wake(); });
  const changed = new MutationObserver(() => { dirty = true; kick(); });
  // the nearest ancestor that scrolls (the side column), if any
  function scrollBox(el) {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a).overflowY;
      if (o === 'auto' || o === 'scroll') return a;
    }
    return null;
  }
  function readPanels(now) {
    const fresh = dirty || panelsMoving >= now || animating;
    dirty = false; moved = fresh;
    let n = 0;
    beds.length = 0;
    // more panes than the shader holds: the dialogs keep their glass, the last page panes go
    const room = MAX - panels.filter((p) => p.dialog && !p.el.hidden).length;
    let pages = 0;
    for (const { el, dialog } of panels) {
      if (!el.isConnected || el.hidden) continue;
      if (!dialog && ++pages > room) continue;
      // a glass morph (motion.js) gives the shape on screen; the box is the element's own
      const sh = el._shape;
      const r = sh ? { left: sh.x, top: sh.y, width: sh.w, height: sh.h, right: sh.x + sh.w, bottom: sh.y + sh.h } : el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh) continue;
      let st = styles.get(el);
      if (fresh || !st) {
        const cs = getComputedStyle(el);
        // the corner follows the CSS (it changes between phone and desktop layouts)
        st = { op: cs.visibility === 'hidden' ? 0 : opacityOf(el), rad: parseFloat(cs.borderTopLeftRadius) || 0, box: scrollBox(el) };
        styles.set(el, st);
      }
      // a card scrolled part way out of its column: the glass ends where the column clips it
      let top = r.top, bottom = r.bottom, cut = 0;
      if (st.box) {
        const b = st.box.getBoundingClientRect();
        if (top < b.top) { top = b.top; cut = 1; }
        bottom = Math.min(bottom, b.bottom);
        if (bottom - top < 2) continue;
      }
      const h = bottom - top;
      const op = st.op * (sh ? sh.p : 1), rad = Math.min(sh ? sh.r : st.rad, r.width / 2, h / 2);
      if (op < .005) continue;
      // the box may be scaled by a transform; keep the corner in proportion
      const k = sh ? 1 : el.offsetWidth ? r.width / el.offsetWidth : 1;
      R.set([r.left + r.width / 2, top + h / 2, r.width / 2, h / 2], n * 4);
      // meta: corner, opacity, bare (no weather lands: a dialog, or a pane cut by its column), dark ground
      const t = dialog ? toneOf(st.tone, pageLight * (1 - .38 * amt.dim)) : skyDark ? 'dark' : 'light';
      if (t !== st.tone) { st.tone = t; el.dataset.tone = t; }
      M.set([rad * k, op, cut || dialog ? 1 : 0, st.tone === 'dark' ? 2 : 0], n * 4);
      if (!dialog && !cut && op > .5) beds.push({ id: idOf(el), row: n, x: r.left, y: top, w: r.width, tall: CAP[0] + CAP[1] * Math.max(0, Math.min(1, (Math.min(r.width, h) - 40) / 220)) });
      n++;
    }
    return n;
  }

  const bind = (u, name, unit, t) => { if (!u[name]) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[name], unit); };
  // what both layers know: the view, the time, the weather's light
  function shared(u, t) {
    bind(u, 'uNoise', 2, noiseTex);
    gl.uniform2f(u.uView, vw, vh);
    gl.uniform1f(u.uScale, W / vw);
    gl.uniform1f(u.uTime, t);
    gl.uniform1f(u.uRain, amt.rain); gl.uniform1f(u.uCloud, amt.cloud); gl.uniform1f(u.uStorm, amt.storm); gl.uniform1f(u.uSun, amt.sun);
    gl.uniform1f(u.uNight, amt.night); gl.uniform1f(u.uDusk, amt.dusk); gl.uniform1f(u.uWind, amt.wind); gl.uniform1f(u.uFlash, flash);
  }
  function draw(t, now) {
    const mask = needs(), V = worldTarget();
    lastMask = mask;

    // layers 1 and 2: the world
    const A = program('world', mask), B = program('ui', mask);
    if (!A || !B) return; // the first ones are still building
    const a = A.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, V.fb);
    gl.viewport(0, 0, W, H);
    gl.useProgram(A.p);
    shared(a, t);
    bind(a, 'uImg', 0, imgTex); bind(a, 'uBlur', 1, blur); bind(a, 'uDrops', 3, dropsTex);
    gl.uniform4fv(a.uCover, coverFor(t));
    gl.uniform1f(a.uFog, amt.fog); gl.uniform1f(a.uSnow, amt.snow); gl.uniform1f(a.uWet, wet);
    gl.uniform3f(a.uHand, hand.x, hand.y, hand.on); gl.uniform2f(a.uStir, stir.x, stir.y);
    gl.uniform1f(a.uReveal, reveal);
    gl.uniform1f(a.uBgLod, imgTex === mine.tex ? mediaLod : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const n = readPanels(now), digits = panels.length ? glyphs.read(numbers, moved, opacityOf) : 0;
    if (n || digits) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, V.t); gl.generateMipmap(gl.TEXTURE_2D);
      frost(V.t, V.A, V.B, 2, 2);
    }

    // layer 3: the interface
    const u = B.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(B.p);
    shared(u, t);
    bind(u, 'uWorld', 0, V.t); bind(u, 'uSoft', 1, V.A.t); bind(u, 'uCapT', 3, capTex); bind(u, 'uNumT', 4, glyphs.tex);
    gl.uniform1f(u.uDim, amt.dim);
    gl.uniform1f(u.uFrost, glassK);
    gl.uniform1f(u.uBend, glassK);
    gl.uniform1f(u.uSolid, solid.matches ? 1 : Math.max(0, 1 - glassK / .12) ** 2); // eases in over the last steps of the slider
    gl.uniform3f(u.uPtr, ptr.x, ptr.y, ptr.on);
    gl.uniform1i(u.uN, n);
    gl.uniform4fv(u.uRect, R);
    gl.uniform4fv(u.uMeta, M);
    gl.uniform1i(u.uNumN, digits);
    gl.uniform4fv(u.uNumR, glyphs.rect); gl.uniform4fv(u.uNumA, glyphs.uv); gl.uniform4fv(u.uNumC, glyphs.ink); gl.uniform1fv(u.uNumS, glyphs.size);
    if (u.uClumpN) { gl.uniform1i(u.uClumpN, clumpN); gl.uniform4fv(u.uClump, snow.clumps); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // what the weather layer reads from its simulations, stepped once per frame
  let clumpN = 0, late = false, owed = 0;
  function simulate(dt, live) {
    // while a pane moves, the water (the one cost that is not the scene's own draw) updates every
    // other frame: the frames belong to the pane
    if (panelsMoving > last + 130 && (late = !late)) { owed += dt; return snow.active; }
    dt += owed; owed = 0;
    if (amt.rain > .001 && drops.ready) {
      const still = !live && wet > .99; // reduced motion: the water stays where it is
      if (!still) {
        const surface = drops.step(live ? Math.min(dt, 50) / 1000 : 0);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dropsTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, surface);
      }
    }
    const was = snow.active;
    if (goal.snow > .01 || was) {
      clumpN = snow.step(live ? dt : 0, beds, goal.snow > .01, { x: live ? hand.x : -1e4, y: hand.y });
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, capTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, COLS, MAX, 0, gl.RED, gl.UNSIGNED_BYTE, snow.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
    return snow.active;
  }

  // One frame; returns whether anything still moves.
  let panelsMoving = 0;
  function frame(now) {
    const dt = last ? Math.min(now - last, 100) : 16.7;
    last = now;
    const live = liveFx();
    if (live) clock += dt / 1000;
    let busy = live;
    // effects cross-fade
    const k = calm.matches ? 1 : 1 - Math.exp(-dt / 900);
    // (once the shader that can draw both the old weather and the new one is there)
    const set = built(needs() | needs(goal, goal.snow > .01));
    if (!set) busy = true;
    for (const key of KEYS) {
      if (!set && key !== 'dim') continue;
      const kk = key === 'dim' ? (calm.matches ? 1 : 1 - Math.exp(-dt / 140)) : k;
      const d = goal[key] - amt[key];
      if (Math.abs(d) > .002) { amt[key] += d * kk; busy = true; } else amt[key] = goal[key];
    }
    // a dark sky (night, a storm): the header text over the photo turns light
    // the header sits on the picture itself: its ink follows the light behind it (light meter)
    // One tone for the whole page (header and panes alike, so nothing mismatches), from the light of the
    // whole window; dialogs read the same window dimmed behind them
    if (now - headAt > 250) {
      headAt = now; pageLight = lightAt(0, 0, vw, vh);
      const dk = toneOf(skyDark ? 'dark' : 'light', pageLight) === 'dark';
      if (dk !== skyDark) { skyDark = dk; document.documentElement.classList.toggle('sky-dark', dk); dirty = true; }
    }
    // lightning: now and then a double flash in a storm
    if (amt.storm > .3 && live) {
      // far-off lightning: a soft glow in the clouds every 20-45 s, not a camera flash
      if (now > nextFlash) { nextFlash = now + 8000 + Math.random() * 14000; flash = .4 + Math.random() * .2; }
      else if (flash > 0) { flash = Math.max(0, flash - dt / 520); if (flash < .14 && flash > .13 && Math.random() < .55) flash = .3; } // the flicker of a real strike
    } else flash = 0;
    // the glass strength glides to the slider (about 250 ms), never steps
    if (glassK !== glassGoal) { glassK += (glassGoal - glassK) * (calm.matches ? 1 : 1 - Math.exp(-dt / 70)); if (Math.abs(glassGoal - glassK) < .002) glassK = glassGoal; busy = true; }
    // the photo comes into focus once (600 ms)
    if (revealAt && reveal < 1) { reveal = calm.matches ? 1 : ease(Math.min(1, (now - revealAt) / 600)); busy = true; }
    // the pointer light: a critically damped spring, so it trails the hand a touch
    if (ptr.ton || ptr.on > .001) {
      const st = Math.min(dt, 32) / 1000, K = 247, D = 31.4; // response .4 s, damping 1 (Apple's move spring)
      if (ptr.x < -9e3) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
      ptr.vx += (K * (ptr.tx - ptr.x) - D * ptr.vx) * st; ptr.vy += (K * (ptr.ty - ptr.y) - D * ptr.vy) * st;
      ptr.x += ptr.vx * st; ptr.y += ptr.vy * st;
      ptr.on += (ptr.ton - ptr.on) * (1 - Math.exp(-dt / 160));
      if (Math.abs(ptr.tx - ptr.x) + Math.abs(ptr.ty - ptr.y) > .3 || Math.abs(ptr.ton - ptr.on) > .002) busy = true;
      else if (!ptr.ton) ptr.on = 0;
    }
    if (panelsMoving > now) busy = true;
    hand.on += (hand.ton - hand.on) * (1 - Math.exp(-dt / 220));
    // the air follows the hand, and settles in half a second once it stops
    if (now - hand.at > 60) hand.vx = hand.vy = 0;
    const ak = 1 - Math.exp(-dt / (Math.abs(hand.vx) + Math.abs(hand.vy) > 1 ? 90 : 380));
    stir.x += (Math.max(-900, Math.min(900, hand.vx)) - stir.x) * ak; stir.y += (Math.max(-900, Math.min(900, hand.vy)) - stir.y) * ak;
    // the drops show with the rain, but never before they are there
    const wg = drops.ready ? Math.min(1, amt.rain * 1.6) : 0;
    if (Math.abs(wg - wet) > .004) { wet += (wg - wet) * (calm.matches || !revealAt ? 1 : 1 - Math.exp(-dt / 350)); busy = true; } else wet = wg;
    adapt(dt, live, now);
    if (mediaFresh) { mediaFresh = false; grabMedia(); }
    if (simulate(dt, live)) busy = true;
    draw(clock, now);
    return busy;
  }

  // Dynamic resolution, slow to act: every two seconds look at the median frame against the
  // display's own frame (60, 90, 120 Hz alike). A third slower steps the canvas
  // down, never under .7; back within the frame steps back up. Seconds right after a resize, a tab switch or a
  // dialog are ignored: they are slow for reasons that pass.
  let spent = 0, before = 0, capped = false, hz = 16.7;
  function adapt(dt, live, now) {
    if (capped || !live || document.hidden || dt > 70 || now < quiet || modal) return;
    if (dtN < dts.length) dts[dtN++] = dt;
    if ((spent += dt) < 2000) return;
    const sorted = Float32Array.from(dts.subarray(0, dtN)).sort(), med = sorted[dtN >> 1];
    // the display's own frame (8.3 ms at 120 Hz, 16.7 at 60): the fastest frames we got
    hz = Math.max(4, sorted[Math.floor(dtN * .1)]);
    spent = 0; dtN = 0;
    if (before && med > before * .92) {
      // the last step down bought nothing: put it back and stop trying
      perf = Math.min(1, perf + .1); resize();
      capped = true; return;
    }
    before = 0;
    if (med > hz * 1.32) {
      before = med;
      if (perf > .7) { perf = Math.max(.7, perf - .1); resize(); }
      else before = 0;
    } else if (med < hz * 1.08 && perf < 1) { perf = Math.min(1, perf + .1); resize(); }
  }


  // One loop at a time: a frame request that outlives a hidden tab is cancelled, never
  // left to run beside a new one (two loops would step the rain twice per frame).
  let raf = 0;
  let animating = false;
  let animAt = -1e9;
  function loop(now) {
    raf = 0;
    // asking for every animation on the page is not free (~50 ms over the entrance): every 100 ms is enough
    if (now - animAt > 100) { animAt = now; animating = document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity); }
    if (!running) return;
    if (lost || !imgTex) { running = false; return; }
    // a dialog is open: the weather behind it keeps going at half rate
    if (modal && amt.dim > .98 && (skip = !skip)) { raf = requestAnimationFrame(loop); return; }
    if (last && now - last < 6 && panelsMoving < now && !animating) { raf = requestAnimationFrame(loop); return; } // the weather runs at the display's rate (120 Hz too); only past ~160 Hz does it skip
    if (frame(now)) raf = requestAnimationFrame(loop);
    else running = false;
  }
  function wake() {
    if (running || document.hidden || lost || !imgTex) return;
    running = true; last = 0;
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function sleep() { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } }

  addEventListener('resize', () => { dirty = true; capped = false; resize(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep(); else { dirty = true; quiet = performance.now() + 1500; panelsMoving = performance.now() + 400; wake(); } });
  calm.addEventListener('change', () => api.setEffect(effect));
  solid.addEventListener('change', wake);
  // the light only matters over glass: wake for the pointer only there
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const over = panels.some(({ el }) => el.contains(e.target));
    ptr.tx = e.clientX; ptr.ty = e.clientY; ptr.ton = over ? 1 : 0;
    if (over || ptr.on > .001) wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { ptr.ton = 0; hand.ton = 0; wake(); });
  // The hand on the window: flakes are carried along and the mist parts, drops lean away and the
  // heavy ones run, and snow on a pane is swept off.
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && !e.buttons) return;
    const now = performance.now(), dx = e.clientX - hand.x, dy = e.clientY - hand.y, ms = now - hand.at;
    hand.x = e.clientX; hand.y = e.clientY; hand.at = now;
    const near = Math.abs(dx) + Math.abs(dy) < 300;
    if (near && ms > 0) { const k = 1000 / Math.max(ms, 4); hand.vx = dx * k; hand.vy = dy * k; }
    // behind an open dialog the window is out of reach
    hand.ton = panels.some((p) => p.dialog && p.el.contains(e.target)) ? 0 : 1;
    if (near && hand.ton && goal.rain > .2 && !calm.matches) drops.push(hand.x, hand.y, dx, dy);
  }, { passive: true });
  // panels that move or fade (an entrance, a card that hides) keep the frames coming
  const kick = (ms = 120) => { panelsMoving = Math.max(panelsMoving, performance.now() + ms); wake(); };
  const shell = document.querySelector('.shell');
  if (shell) new MutationObserver(kick).observe(shell, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
  // a fade or entrance of a pane (or of the page around it) is read every frame for as long as it runs:
  // a stale opacity for even one frame drew the glass brighter or clearer than the pane (the flicker)
  const span = (e) => { let end = 0; for (const a of e.target.getAnimations?.() || []) { const t = a.effect?.getComputedTiming(); if (t && Number.isFinite(t.endTime)) end = Math.max(end, t.endTime - (a.currentTime || 0)); } return Math.min(2000, end + 60); };
  for (const ev of ['transitionrun', 'animationstart', 'transitionend', 'animationend']) addEventListener(ev, (e) => {
    // only a pane itself or what holds it changes its glass for the whole run; a row inside a pane needs one frame
    if (panels.some(({ el }) => e.target.contains?.(el))) kick(ev.endsWith('end') ? 120 : Math.max(120, span(e)));
    else if (panels.some(({ el }) => el.contains(e.target))) kick();
  }, true);
  addEventListener('scroll', (e) => { const t = e.target; if (t === document || panels.some(({ el }) => t !== el && t.contains?.(el))) kick(); }, { passive: true, capture: true });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; sleep(); onFail?.(); });

  let water = null; // a promise while the rain is loading
  function apply() {
    const mix = effect === 'real' ? (real ? { ...FX[real.fx] || {}, ...real } : FX.clouds) : FX[effect];
    for (const key of KEYS) if (key !== 'dim') goal[key] = +mix[key] || 0;
    // before the page shows there is nothing to ease from: it opens in its weather
    if (!revealAt) for (const key of KEYS) amt[key] = goal[key];
    const m = needs(goal, goal.snow > .01); variant('world', m); variant('ui', m); // start building the shaders the new weather settles on
    water = drops.set(goal.rain, goal.storm);
    wake();
  }
  // still = nothing moves: the loop sleeps once the mix has settled
  const liveFx = () => effect !== 'still' && !calm.matches;

  resize();
  const ready = Promise.resolve().then(load).then(() => true, (e) => { console.warn('scene:', e); onFail?.(); return false; });

  const api = {
    ready,
    // everything the first picture needs: the photo, the shaders and (if it rains) the water
    settled: () => Promise.all([ready, water]).then(([ok]) => ok),
    // rain | drizzle | storm | snow | fog | clouds | clear | still | real
    setEffect(name) {
      effect = name === 'real' || FX[name] ? name : 'rain';
      apply();
    },
    // the real weather (weather.js): { fx, rain, cloud, storm, snow, fog, wind, night, dusk }
    setWeather(wx) { real = wx; if (effect === 'real') apply(); },
    // a dialog opened or closed: the window steps back, the weather runs at half rate
    setModal(on) { modal = !!on; goal.dim = on ? 1 : 0; quiet = performance.now() + 1500; dirty = true; panelsMoving = performance.now() + 340; wake(); },
    kick(ms = 120) { panelsMoving = Math.max(panelsMoving, performance.now() + ms); wake(); },
    setGlass(v, now) { glassGoal = Math.max(0, Math.min(1, v / 100)); if (now) glassK = glassGoal; wake(); },
    // panes in drawing order (later ones above): elements, or { el, dialog: true } for a dialog
    setPanels(list) {
      sized.disconnect(); changed.disconnect();
      panels = list.filter(Boolean).map((p) => (p instanceof Element ? { el: p, dialog: false } : p)).filter((p) => p.el);
      for (const { el } of panels) { sized.observe(el); changed.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] }); }
      dirty = true; kick();
    },
    // a live list of elements whose text is drawn as glass (their own fill goes transparent)
    setNumbers(list) { numbers = list; dirty = true; kick(); },
    // el: a loaded <img> or <video> (null: back to the valley); blurPx: the Background blur setting
    setMedia(el, blurPx = 0) {
      clearInterval(gifTimer); gifTimer = 0;
      if (media?.tagName === 'VIDEO' && media.cancelVideoFrameCallback) media.cancelVideoFrameCallback(media._vfc);
      media = el;
      mediaLod = blurPx > 0 ? Math.log2(1 + blurPx * scale * 1.6) : 0;
      measuredAt = 0; mine.lum = null;
      if (!el) { if (valley.tex) use(valley); wake(); return; }
      grabMedia(); wake();
      if (el.tagName === 'VIDEO') {
        // a new frame from the video: upload it at the next frame drawn
        const next = () => { if (media !== el) return; mediaFresh = true; wake(); el._vfc = el.requestVideoFrameCallback(next); };
        if (el.requestVideoFrameCallback) el._vfc = el.requestVideoFrameCallback(next);
        else gifTimer = setInterval(() => { mediaFresh = true; wake(); }, 33);
      } else if (el.dataset.animated) {
        gifTimer = setInterval(() => { if (!document.hidden) { mediaFresh = true; wake(); } }, 66); // an animated GIF has no frame event
      }
    },
    setMediaBlur(px) { mediaLod = px > 0 ? Math.log2(1 + px * scale * 1.6) : 0; wake(); },
    reveal(instant) { if (!revealAt) { revealAt = instant ? -1e9 : performance.now(); } wake(); },
    get scale() { return scale; },
    get variant() { return lastMask; },
    _drops: drops, _snow: snow,
    // dev: one frame drawn synchronously at a given time, for measuring
    _frame: (t, keep) => { if (imgTex) { if (!keep) last = 0; frame(t); } },
  };
  return api;
}
