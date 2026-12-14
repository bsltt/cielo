// The backdrop: one photograph seen through a rainy window, and the liquid glass
// of the dashboard panels, drawn together in a single WebGL2 pass.
//
//   photo   "Misty Green Valley" (Super Visuals backgrounds library), cover-fit,
//           with a slow drift so the scene breathes
//   effect  rain  simulated drops on a misted window (rain.js): they land, merge, run
//                 down in fits and starts and wipe the condensation; each one is a
//                 lens that shows the valley small and upside down
//           fog   low mist drifting through the valley
//           still the photo alone; nothing is drawn after it settles
//   glass   every panel registered with setPanels() is drawn here, under its DOM
//           element: blurred and lifted material, edges that bend the scene like a
//           thick lens (with a little dispersion), a rim lit from above, a soft
//           shadow, and a light that follows the pointer. The DOM element only
//           carries the content; its opacity is the material's opacity, and its
//           on-screen box (transforms included) is the material's shape.
//
//   weather rain | drizzle | storm | snow | fog | clouds | clear | still, or the real weather
//           (setWeather): each is a mix of the same ingredients (rain intensity, mist, snow,
//           cloud cover, storm, sun, night, dusk, wind) that ease into each other. Clouds,
//           sun and night only touch the sky of the photo; the valley takes the light.
//
// Cost: the blur is computed once at load; the canvas renders 1:1 up to 3.2 MP and only
// steps down after two seconds of slow frames (rain detail goes first). A resize draws in
// the same task, so the canvas is never shown cleared. Nothing runs while the tab is
// hidden or the scene is still; with a dialog open the weather runs at half rate.

import { createRain } from './rain.js';
import { createDrops } from './drops.js';
import { MAX, VERT, GAUSS, frag, F, ALL } from './shaders.js';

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
  // The opening shaders build in the background too (KHR_parallel_shader_compile): asking a
  // program's status right away blocks until the driver is done, which was the stall of a
  // few hundred ms when the page opened. load() waits for them alongside the photo.
  const full = { pending: build(frag(ALL)) }, gauss = { pending: build(GAUSS) };
  const settle = async (v) => {
    while (par && !gl.getProgramParameter(v.pending, par.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 16));
    Object.assign(v, finish(v.pending)); v.pending = null;
  };
  const compiled = Promise.all([settle(full), settle(gauss)]);
  // Lean variants of the scene shader, one per mix of weather parts in use, built in the
  // background (KHR_parallel_shader_compile); until one is linked the full shader draws.
  const variants = new Map([[ALL, full]]); let lastMask = ALL;
  function program(m) {
    let v = variants.get(m);
    if (!v) { v = { pending: build(frag(m)) }; variants.set(m, v); }
    if (v.pending) {
      if (par && !gl.getProgramParameter(v.pending, par.COMPLETION_STATUS_KHR)) return full;
      try { Object.assign(v, finish(v.pending)); } catch (e) { console.warn('scene:', e); v.p = full.p; v.u = full.u; }
      v.pending = null;
    }
    return v;
  }
  // which weather parts this frame needs (the same thresholds the shader tests)
  const needs = (a = amt, cap = capAmt) => (a.rain > .001 && rain ? F.RAIN : 0)
    | (Math.max(a.fog, .15 * Math.min(a.rain, 1) + .45 * a.snow + .2 * a.storm) > .001 ? F.FOG : 0)
    | (a.snow > .001 ? F.SNOW : 0) | (cap > .001 ? F.CAP : 0)
    | (a.cloud > .01 || a.sun > .01 || a.dusk > .01 ? F.SKY : 0) | (a.night > .01 ? F.NIGHT : 0);
  const rain = createRain(gl); // null without half-float targets: rain falls back to fog
  const drops = rain ? createDrops(canvas, src) : null; // the water on the window (drops.js, over this canvas)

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
  let fedAt = 0, flash = 0, nextFlash = 0, modal = false, skip = false, skyDark = false, headAt = 0, pageLight = .6;
  let capAmt = 0; // snow settled on the panels: builds up while it snows, melts when it stops
  const hand = { x: -1e4, y: -1e4, on: 0, ton: 0, lx: -1e4, ly: -1e4 };
  let panels = [];
  let scale = 1, perf = 1, W = 0, H = 0, vw = 0, vh = 0;
  let running = false, last = 0, clock = 0, revealAt = 0, reveal = 0, lost = false;
  const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, tx: -1e4, ty: -1e4, on: 0, ton: 0 };
  // frame times of the last two seconds, for the resolution ladder
  const dts = new Float32Array(320); let dtN = 0, quiet = 0, rq = 1; // two seconds of frames, up to 160 Hz

  function resize() {
    vw = innerWidth; vh = innerHeight;
    // 1:1 with the screen up to 3.2 megapixels (a 4K screen renders a little under); the
    // ladder below only steps under that after seconds of slow frames, never under .8
    scale = Math.min(devicePixelRatio || 1, 1, Math.sqrt(1.5e6 / (vw * vh))) * perf;
    W = Math.max(1, Math.round(vw * scale)); H = Math.max(1, Math.round(vh * scale));
    dirty = true;
    rain?.resize(vw, vh, devicePixelRatio);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;          // this clears the canvas: draw now, not next frame
      if (imgTex && !lost) draw(clock, performance.now());
    }
    quiet = performance.now() + 1500;
    wake();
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
    const { A, B } = st, bw = A.w, bh = A.h;
    gl.useProgram(gauss.p);
    gl.viewport(0, 0, bw, bh);
    gl.uniform2f(gauss.u.uOut, bw, bh);
    gl.uniform1i(gauss.u.uSrc, 0);
    gl.activeTexture(gl.TEXTURE0);
    let src0 = st.tex, lod = 2;
    for (let i = 0; i < 3; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb); gl.bindTexture(gl.TEXTURE_2D, src0);
      gl.uniform1f(gauss.u.uLod, lod); gl.uniform2f(gauss.u.uDir, 1, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.bindTexture(gl.TEXTURE_2D, B.t);
      gl.uniform1f(gauss.u.uLod, 0); gl.uniform2f(gauss.u.uDir, 0, 1); gl.drawArrays(gl.TRIANGLES, 0, 3);
      src0 = A.t; lod = 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    st.blur = A.t;
  }
  const use = (st) => { imgTex = st.tex; blur = st.blur; iw = st.w; ih = st.h; dirty = true; };
  const valley = {}, mine = {};
  let media = null, mediaFresh = false, mediaLod = 0, gifTimer = 0;

  async function load() {
    // decoded off the main thread; an <img>.decode() can wait on a page that is not painting
    [img] = await Promise.all([fetch(src).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })), compiled]);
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
  let count = 0, dirty = true;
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
    dirty = false;
    let n = 0;
    const wet = [];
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
      // meta: corner, opacity, no snow settles (a dialog, or a pane cut by its column), rain lands (not on dialogs)
      const t = dialog ? toneOf(st.tone, pageLight * (1 - .38 * amt.dim)) : skyDark ? 'dark' : 'light';
      if (t !== st.tone) { st.tone = t; el.dataset.tone = t; }
      M.set([rad * k, op, cut || dialog ? 1 : 0, (dialog ? 0 : 1) + (st.tone === 'dark' ? 2 : 0)], n * 4);
      if (!dialog && op > .5) wet.push({ id: idOf(el), x0: r.left, y0: top, x1: r.right, y1: bottom, ax: r.left, ay: r.top });
      n++;
    }
    rain?.setSurfaces(wet);
    return (count = n);
  }

  function draw(t, now) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    const mask = needs(); const main = program(mask); lastMask = main === full ? -mask - 1 : mask;
    gl.useProgram(main.p);
    const u = main.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, imgTex); gl.uniform1i(u.uImg, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, blur); gl.uniform1i(u.uBlur, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(u.uNoise, 2);
    if (rain) {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, rain.water); gl.uniform1i(u.uWater, 3);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, rain.wiped); gl.uniform1i(u.uWiped, 4);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, rain.front); gl.uniform1i(u.uFront, 5);
    }
    gl.uniform2f(u.uCanvas, W, H);
    gl.uniform2f(u.uView, vw, vh);
    gl.uniform1f(u.uScale, W / vw);
    gl.uniform4fv(u.uCover, coverFor(t));
    gl.uniform1f(u.uTime, t);
    gl.uniform1f(u.uRain, amt.rain);
    gl.uniform1f(u.uFog, amt.fog);
    gl.uniform1f(u.uSnow, amt.snow);
    gl.uniform1f(u.uCloud, amt.cloud); gl.uniform1f(u.uStorm, amt.storm); gl.uniform1f(u.uSun, amt.sun);
    gl.uniform1f(u.uNight, amt.night); gl.uniform1f(u.uDusk, amt.dusk); gl.uniform1f(u.uWind, amt.wind);
    gl.uniform1f(u.uDim, amt.dim); gl.uniform1f(u.uFlash, flash);
    gl.uniform1f(u.uCap, capAmt);
    gl.uniform3f(u.uHand, hand.x, hand.y, hand.on);
    gl.uniform1f(u.uFrost, glassK);
    gl.uniform1f(u.uBend, glassK);
    gl.uniform1f(u.uReveal, reveal);
    if (u.uBgLod) gl.uniform1f(u.uBgLod, imgTex === mine.tex ? mediaLod : 0);
    gl.uniform1f(u.uSolid, solid.matches ? 1 : Math.max(0, 1 - glassK / .12) ** 2); // eases in over the last steps of the slider
    gl.uniform3f(u.uPtr, ptr.x, ptr.y, ptr.on);
    const n = readPanels(now);
    gl.uniform1i(u.uN, n);
    gl.uniform4fv(u.uRect, R);
    gl.uniform4fv(u.uMeta, M);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
    for (const key of KEYS) {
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
    // snow builds up on the panels over about a minute and melts in a few seconds
    const capGoal = goal.snow;
    if (capGoal && calm.matches) capAmt = 1;
    else if (capGoal && live) capAmt = Math.min(1, capAmt + dt / 60000);
    else if (!capGoal && capAmt > 0) { capAmt = Math.max(0, capAmt - dt / 2500); busy = true; }
    hand.on += (hand.ton - hand.on) * (1 - Math.exp(-dt / 220));
    adapt(dt, live, now);
    if (mediaFresh) { mediaFresh = false; grabMedia(); }
    // drops.js has the window's drops while it runs: ours only drain
    if (rain && amt.rain > .001) { rain.setIntensity(drops?.active ? 0 : amt.rain, amt.wind); rain.update(dt, Math.min(1, amt.rain), !live); }
    draw(clock, now);
    if (drops?.active && now - fedAt > 1200) { fedAt = now; drops.feed(canvas); }
    return busy;
  }

  // Dynamic resolution, slow to act: every two seconds look at the median frame against the
  // display's own frame (60, 90, 120 Hz alike). A third slower steps the rain detail down
  // first, then the canvas, never under .7; back within the frame steps back up. Seconds right after a resize, a tab switch or a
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
      if (perf < 1) { perf = Math.min(1, perf + .1); resize(); } else rq = Math.min(1, rq + .25);
      rain?.setQuality(rq); capped = true; return;
    }
    before = 0;
    if (med > hz * 1.32) {
      before = med;
      if (rq > .5) rq = Math.max(.5, rq - .25);
      else if (perf > .7) { perf = Math.max(.7, perf - .1); resize(); }
      else before = 0;
    } else if (med < hz * 1.08) {
      if (perf < 1) { perf = Math.min(1, perf + .1); resize(); }
      else if (rq < 1) rq = Math.min(1, rq + .25);
    }
    rain?.setQuality(rq);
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
  // The hand on the window: flakes step aside and the mist parts; passing over the rain
  // nudges the drops (nothing disappears); pressing and dragging wipes the mist away.
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && !e.buttons) return;
    const vx = e.clientX - hand.x, vy = e.clientY - hand.y;
    hand.x = e.clientX; hand.y = e.clientY;
    const bare = !e.target.closest?.('button, a, input, label') && !panels.some((p) => p.dialog && p.el.contains(e.target));
    hand.ton = bare ? 1 : 0;
    if (!rain || goal.rain < .2 || calm.matches || !bare) { hand.lx = -1e4; return; }
    if (Math.abs(vx) + Math.abs(vy) < 80) rain.nudge(hand.x, hand.y, vx, vy);
    const pressing = e.buttons & 1 && !e.target.closest?.('.glass');
    if (!pressing) { hand.lx = -1e4; return; }
    const r = e.pointerType === 'touch' ? 30 : 26;
    if (hand.lx < -9e3) { hand.lx = hand.x; hand.ly = hand.y; }
    const dx = hand.x - hand.lx, dy = hand.y - hand.ly, len = Math.hypot(dx, dy);
    if (len < r * .45) return;
    const steps = Math.min(12, Math.ceil(len / (r * .45)));
    for (let i = 1; i <= steps; i++) rain.touch(hand.lx + dx * i / steps, hand.ly + dy * i / steps, r);
    hand.lx = hand.x; hand.ly = hand.y;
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

  function apply() {
    let mix = effect === 'real' ? (real ? { ...FX[real.fx] || {}, ...real } : FX.clouds) : FX[effect];
    // no rain simulation (WebGL without float targets): the rain shows as mist instead
    if (!rain && mix.rain) mix = { ...mix, fog: Math.max(mix.fog || 0, .8), rain: 0 };
    for (const key of KEYS) if (key !== 'dim') goal[key] = +mix[key] || 0;
    program(needs(goal, goal.snow)); // start building the shader the new weather settles on
    drops?.set(goal.rain, goal.storm); fedAt = 0;
    wake();
  }
  // still = nothing moves: the loop sleeps once the mix has settled
  const liveFx = () => effect !== 'still' && !calm.matches;

  resize();
  const ready = load().then(() => true, (e) => { console.warn('scene:', e); onFail?.(); return false; });

  const api = {
    ready,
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
    _rain: rain,
    // dev: one frame drawn synchronously at a given time, for measuring
    _frame: (t, keep) => { if (imgTex) { if (!keep) last = 0; frame(t); } },
  };
  return api;
}
