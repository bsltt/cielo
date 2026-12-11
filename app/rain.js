// Rain on the window, simulated instead of tiled.
//
// Drops live on the CPU (a few hundred, no speckle of tiny droplets: it read as noise):
// they bead up where they land, sit, grow when they swallow a neighbour, creep and
// then run down the glass in fits and starts. A running drop never falls quite
// straight: it leans with the glass, wanders where the glass is dry or wet, and
// its teardrop turns to follow its path. It leaves small drops and a clear stripe
// in the condensation behind it.
//
// Each frame the drops are drawn as soft metaballs into a half-float "water"
// target: R = field (sum of falloffs), GB = its gradient, A = field-weighted
// radius. Where the field crosses a threshold there is water, so drops that
// touch merge into one irregular body instead of overlapping circles. The scene
// shader turns the field into a height, the height into a lens.
//
// A second target keeps the "wiped" mask: trails write into it and it fogs back
// over a few seconds. A third ("front") holds the water on the panels' own glass:
// drops land on the panes, bead, slide down them and fall off the bottom edge.

const DROP_VS = `#version 300 es
layout(location=1) in vec4 iA;   // x, y (CSS px), r (CSS px), seed
layout(location=2) in vec4 iB;   // stretch x, stretch y, tail, strength
layout(location=3) in vec2 iC;   // x: heading (rad, 0 = straight down); y: spare
uniform vec2 uView;
uniform float uPad;
out vec2 vQ; out vec4 vB; out float vR; out float vS; out vec2 vRot;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 ext = vec2(iB.x * (1. + iB.z * .6), iB.y * (1. + iB.z)) * uPad;
  vQ = c * ext; vB = iB; vR = iA.z; vS = iA.w;
  vRot = vec2(cos(iC.x), sin(iC.x));
  // local y (the drop's way down) turned onto its heading
  vec2 l = vQ * iA.z;
  vec2 w = vec2(vRot.x * l.x + vRot.y * l.y, -vRot.y * l.x + vRot.x * l.y);
  vec2 p = iA.xy + w;
  gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.);
}`;

// Field falloff f = (1 - d²/1.96)³; at d = 1 (the drop's edge) f = .117 = threshold.
const DROP_FS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vB; in float vR; in float vS; in vec2 vRot;
uniform int uMode;   // 0 water field, 1 wipe mask
out vec4 o;
void main() {
  vec2 q = vQ / vB.xy;
  float tail = vB.z;
  float up = max(0., -q.y);                          // y is down: up is behind a falling drop
  q.y = q.y < 0. ? q.y / (1. + tail) : q.y * (1. + tail * .15);
  q.x *= 1. + up * tail * 1.1;                       // the tail narrows
  float a = atan(q.y, q.x), s = vS * 6.2831;
  float wob = 1. + .075 * sin(2. * a + s) + .05 * sin(3. * a + s * 2.3) + .028 * sin(5. * a + s * 4.1);
  wob *= 1. - .06 * max(q.y, 0.);                    // gravity flattens the bottom a little
  float d2 = dot(q, q) / (wob * wob);
  float k = 1. - d2 / 1.96;
  if (k <= 0.) discard;
  float f = k * k * k;
  if (uMode == 1) { o = vec4(smoothstep(.04, .2, f) * vB.w); return; }
  // gradient in CSS px (ellipse and taper folded in, the wobble ignored), turned back to the screen
  vec2 g = -6. * k * k / 1.96 * q / (vR * vB.xy * vec2(1. + up * tail * 1.1, q.y < 0. ? 1. + tail : 1.));
  g = vec2(vRot.x * g.x + vRot.y * g.y, -vRot.y * g.x + vRot.x * g.y);
  o = vec4(f, g, vR * f) * vB.w;
}`;

const FILL_FS = `#version 300 es
precision mediump float;
uniform float uA;
out vec4 o;
void main() { o = vec4(0., 0., 0., uA); }`;

const FILL_VS = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const chance = (p) => Math.random() < p;
const F = 10; // floats per instance

export function createRain(gl) {
  if (!gl.getExtension('EXT_color_buffer_float')) return null;

  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  let dp, fp;
  try { dp = prog(DROP_VS, DROP_FS); fp = prog(FILL_VS, FILL_FS); } catch (e) { console.warn('rain:', e); return null; }
  const du = { view: gl.getUniformLocation(dp, 'uView'), pad: gl.getUniformLocation(dp, 'uPad'), mode: gl.getUniformLocation(dp, 'uMode') };
  const fu = { a: gl.getUniformLocation(fp, 'uA') };

  const CAP = 3200;
  const inst = new Float32Array(CAP * F);
  const vao = gl.createVertexArray();
  const ib = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, ib);
  gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.STREAM_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, F * 4, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F * 4, 16); gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, F * 4, 32); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);

  const target = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t, fb: gl.createFramebuffer(), w: 0, h: 0 };
  };
  const water = target(), wiped = target(), front = target();
  const alloc = (T, w, h, fmt) => {
    gl.bindTexture(gl.TEXTURE_2D, T.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, fmt === gl.RGBA16F ? gl.RGBA : gl.RED, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.t, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    T.w = w; T.h = h;
  };

  // ---- simulation (CSS px, time in 60 Hz frames) -------------------------------
  let vw = 0, vh = 0, k = 1, area = 1, q = 1;
  let minR = 6, maxR = 22;
  let drops = [];
  let wipes = [], hand = [], push = [];
  let warmed = false;
  // intensity: .4 drizzle (small drops, few runners), 1 rain, 1.45 a storm (big, fast, slanted)
  let I = 1, wind = 0;
  // the panels as surfaces (CSS px boxes) and the water on them
  let surf = [], surfArea = 0, pd = [], pdAcc = 0;
  const PMAX = 180;

  function drop(o) {
    return {
      x: 0, y: 0, r: minR, momentum: 0, momentumX: 0, spreadX: 0, spreadY: 0, lastSpawn: 0, nextSpawn: rnd(minR, maxR * 1.5),
      parent: null, isNew: true, killed: false, shrink: 0, seed: Math.random(), grow: 1,
      lean: rnd(-.09, .09) + rnd(-.04, .04), // this pane leans a touch; each drop finds its own line
      ang: 0, ...o,
    };
  }
  function step(ts) {

    const next = [];
    // new drops: a calm, steady rain; they bead up over a few frames instead of popping in
    if (chance(.22 * ts * area * (I < .6 ? .35 : I * I)) && drops.length < 380 * q) {
      const r = minR * .55 + Math.pow(Math.random(), 3) * (maxR - minR * .55) * (I < .6 ? .45 : Math.min(1.15, I));
      next.push(drop({ x: rnd(vw), y: rnd(-.05 * vh, .95 * vh), r, momentum: rnd(.5), spreadX: .35, spreadY: .2, grow: 0 }));
    }

    // a grid over the drops so every neighbour is found, not only the next few in a sorted list
    const cell = maxR * 2.2, cw = Math.ceil(vw / cell) + 2;
    const grid = new Map();
    for (const d of drops) {
      const c = Math.floor(d.x / cell) + 1 + (Math.floor(d.y / cell) + 1) * cw;
      (grid.get(c) || grid.set(c, []).get(c)).push(d);
    }

    const dR = maxR - minR;
    for (const d of drops) {
      if (d.killed) continue;
      if (d.grow < 1) d.grow = Math.min(1, d.grow + .12 * ts);
      // heavier drops start to creep
      if (chance((d.r - minR * .8) * (.15 / dR) * ts)) d.momentum += rnd((d.r / maxR) * 4);
      if (d.r <= minR * .7 && chance(.04 * ts)) d.shrink += .008;
      d.r -= d.shrink * ts;
      if (d.r <= .4) { d.killed = true; continue; }

      const moving = d.momentum > 0;
      if (moving) {
        // shed water behind: not every time, not evenly spaced
        d.lastSpawn += d.momentum * ts;
        if (d.lastSpawn > d.nextSpawn) {
          if (drops.length < 520 * q && chance(.72)) {
            const cr = d.r * (.12 + Math.pow(Math.random(), 1.7) * .38);
            next.push(drop({ x: d.x + rnd(-d.r, d.r) * .25, y: d.y - d.r * rnd(.1, .5), r: cr, spreadY: Math.min(.6, d.momentum * .06), parent: d, lean: d.lean }));
            d.r = Math.sqrt(Math.max(.16, d.r * d.r - cr * cr * .9)); // the water it left behind is water it no longer has
          }
          d.lastSpawn = 0;
          d.nextSpawn = rnd(minR * .6, maxR * 1.7) - d.momentum * 1.3 + (maxR - d.r);
        }
        // the path wanders: wet glass pulls, dry glass holds
        if (chance(.18 * ts)) d.momentumX += rnd(-1, 1) * Math.min(1.4, d.momentum * .12);
        // a running drop leaves a thin film: it gets smaller the further it goes, and a small
        // one runs out of weight and stops, while a heavy one keeps falling faster
        d.r -= .006 * k * Math.min(d.momentum, 20) * ts;
        if (d.r < minR * .55) d.momentum *= Math.pow(.9, ts);
        const vy = d.momentum * k * .8 * (.65 + .55 * Math.min(1, d.r / maxR)), vx = (d.lean + wind * .28) * vy + d.momentumX;
        d.y += vy * ts; d.x += vx * ts;
        // the teardrop turns to follow its path, a little behind it
        const want = Math.atan2(vx, Math.max(vy, .01));
        d.ang += (Math.max(-.6, Math.min(.6, want)) - d.ang) * Math.min(1, .25 * ts);
        if (d.y > vh + d.r * 3 || d.x < -d.r * 3 || d.x > vw + d.r * 3) d.killed = true;
      } else {
        d.ang *= Math.pow(.85, ts); // at rest it hangs straight again
      }
      d.spreadX *= Math.pow(.5, ts);
      d.spreadY *= Math.pow(.7, ts);

      // swallow smaller neighbours it touches; the merged drop sits at their centre of mass
      if ((moving || d.isNew) && !d.killed) {
        const gx = Math.floor(d.x / cell) + 1, gy = Math.floor(d.y / cell) + 1;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const list = grid.get(gx + ox + (gy + oy) * cw);
          if (!list) continue;
          for (const e of list) {
            if (e === d || e.killed || d.r < e.r || d.parent === e || e.parent === d) continue;
            const ex = e.x - d.x, ey = e.y - d.y;
            if (ex * ex + ey * ey < ((d.r + e.r) * (.68 + d.momentum * .012)) ** 2) {
              const a1 = d.r * d.r, a2 = e.r * e.r * .85;
              d.x += ex * a2 / (a1 + a2) * .5; d.y += ey * a2 / (a1 + a2) * .5;
              d.r = Math.min(maxR, Math.sqrt(a1 + a2));
              d.momentumX += ex * .06; d.spreadX = Math.max(d.spreadX, .15); d.spreadY = 0;
              e.killed = true;
              d.momentum = Math.max(e.momentum, Math.min(40, d.momentum + d.r * .05 + 1));
            }
          }
        }
      }
      d.isNew = false;
      d.momentum -= Math.max(1, minR * .5 - d.momentum) * .1 * ts;
      if (d.momentum < 0) d.momentum = 0;
      d.momentumX *= Math.pow(.82, ts);
      if (!d.killed) {
        next.push(d);
        if (moving) { wipes.push(d.x, d.y, d.r * .8, d.momentum, d.ang); }
      }
    }
    // a hand on the glass: wipes the mist, pushes drops down
    for (let i = 0; i < hand.length; i += 3) {
      const x = hand[i], y = hand[i + 1], r = hand[i + 2];
      for (const d of next) {
        const ex = d.x - x, ey = d.y - y;
        if (ex * ex + ey * ey < (r + d.r) ** 2) { d.momentum = Math.max(d.momentum, 6 + d.r * .25); d.momentumX += ex * .03; }
      }
      wipes.push(x, y, r, 0, 0);
    }
    hand = [];
    // the pointer passing by: drops lean away from it (nothing disappears)
    for (let i = 0; i < push.length; i += 4) {
      const x = push[i], y = push[i + 1], vx = push[i + 2], vy = push[i + 3], R2 = 60 * 60;
      for (const d of next) {
        const ex = d.x - x, ey = d.y - y, e2 = ex * ex + ey * ey;
        if (e2 > R2) continue;
        const f = 1 - e2 / R2;
        d.momentumX += (vx * .06 + ex * .01) * f;
        if (d.r > minR * .7) d.momentum += Math.max(0, vy) * .05 * f + .6 * f;
      }
      for (const d of pd) {
        const ex = d.x - x, ey = d.y - y;
        if (ex * ex + ey * ey < R2) { d.vx += vx * .04; d.v += .3; }
      }
    }
    push = [];
    stepPanels(ts);
    drops = next.filter((d) => !d.killed);
  }

  // ---- water on the panels ----------------------------------------------------
  // Drops land on the panes (more on bigger ones), bead, and once heavy enough slide down
  // the glass, gathering the beads they meet. At the bottom edge a drop hangs, swells and
  // lets go. Each drop belongs to a surface; a surface that goes away takes its water with it.
  function stepPanels(ts) {
    if (!surf.length) { pd.length = 0; return; }
    pdAcc += .07 * ts * I * (surfArea / (1600 * 900)) * 12;
    while (pdAcc >= 1 && pd.length < PMAX) {
      pdAcc--;
      let a = Math.random() * surfArea, si = 0;
      while (si < surf.length - 1 && (a -= surf[si].a) > 0) si++;
      const S = surf[si];
      pd.push({ s: S.id, x: rnd(S.x0 + 6, S.x1 - 6), y: rnd(S.y0 + 4, S.y1 - 6), r: (1.6 + Math.pow(Math.random(), 2.2) * 4.6) * k * (I < .6 ? .65 : 1), v: 0, vx: 0, g: 0, seed: Math.random(), hang: 0, ang: 0 });
    }
    if (pdAcc > 1) pdAcc = 1;
    const byId = new Map(surf.map((S) => [S.id, S]));
    for (const d of pd) {
      const S = byId.get(d.s);
      if (!S) { d.dead = 1; continue; }
      if (d.g < 1) d.g = Math.min(1, d.g + .06 * ts);
      const heavy = d.r > 4.4 * k;
      if (heavy) d.v = Math.min(3.2 * k, d.v + .018 * ts * (d.r / (4.4 * k)));
      else d.v *= Math.pow(.9, ts);
      d.vx *= Math.pow(.9, ts);
      if (heavy && chance(.05 * ts)) d.vx += rnd(-.2, .2);
      d.y += d.v * ts; d.x += (d.vx + wind * d.v * .25) * ts;
      d.ang += (Math.max(-.5, Math.min(.5, Math.atan2(d.vx + wind * d.v * .25, Math.max(d.v, .01)))) - d.ang) * .2;
      d.x = Math.max(S.x0 + d.r, Math.min(S.x1 - d.r, d.x));
      if (d.v > .2) d.r -= .004 * k * ts;                // a film stays behind
      const bottom = S.y1 - d.r * .55;
      if (d.y >= bottom) {                              // hangs on the edge, swells, lets go
        d.y = bottom; d.v = 0; d.hang += ts;
        if (d.hang > 40 + d.seed * 120 || d.r > 6.4 * k) d.dead = 1;
      }
      if (d.r < .5) d.dead = 1;
    }
    // a sliding drop swallows the beads it meets
    for (let i = 0; i < pd.length; i++) {
      const a = pd[i];
      if (a.dead || a.v < .2) continue;
      for (let j = 0; j < pd.length; j++) {
        const b = pd[j];
        if (i === j || b.dead || b.s !== a.s || b.r > a.r) continue;
        const ex = b.x - a.x, ey = b.y - a.y;
        if (ex * ex + ey * ey < (a.r + b.r) ** 2 * .6) { a.r = Math.min(7 * k, Math.sqrt(a.r * a.r + b.r * b.r * .9)); b.dead = 1; }
      }
    }
    pd = pd.filter((d) => !d.dead);
  }

  function warm() {
    // the window has been out in the rain for a while already
    for (let i = 0; i < 420; i++) step(1);
    for (const d of drops) d.grow = 1;
    wipes = [];
    warmed = true;
  }

  // ---- drawing ----------------------------------------------------------------
  function stamps(mode, strength) {
    let n = 0;
    const put = (x, y, r, s, sx, sy, tail, w, ang) => {
      if (n >= CAP) return;
      const o = n++ * F;
      inst[o] = x; inst[o + 1] = y; inst[o + 2] = r; inst[o + 3] = s;
      inst[o + 4] = sx; inst[o + 5] = sy; inst[o + 6] = tail; inst[o + 7] = w;
      inst[o + 8] = ang; inst[o + 9] = 0;
    };
    if (mode === 0) {
      for (const d of drops) {
        const g = d.grow, e = g * (2 - g); // ease out
        put(d.x, d.y, d.r * (.55 + .45 * e), d.seed, d.spreadX + 1, (d.spreadY + 1) * 1.08, Math.min(.6, d.momentum * .04), strength * Math.min(1, e * 1.6), d.ang);
      }
    } else if (mode === 1) {
      for (let i = 0; i < wipes.length; i += 5) put(wipes[i], wipes[i + 1], wipes[i + 2], 0, 1, 1.3, Math.min(.6, wipes[i + 3] * .04), 1, wipes[i + 4]);
    } else {
      for (const d of pd) { const e = d.g * (2 - d.g); put(d.x, d.y, d.r * (.6 + .4 * e), d.seed, 1, 1 + Math.min(.5, d.v * .15), Math.min(.45, d.v * .12), strength * e, d.ang); }
    }
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * F); }
    return n;
  }

  function draw(dt, strength, fogBack) {
    gl.bindVertexArray(vao);
    gl.useProgram(dp);
    gl.uniform2f(du.view, vw, vh);
    gl.uniform1f(du.pad, 1.42);
    gl.enable(gl.BLEND);

    // the wiped mask: fog creeps back, fresh trails clear it
    gl.bindFramebuffer(gl.FRAMEBUFFER, wiped.fb);
    gl.viewport(0, 0, wiped.w, wiped.h);
    if (fogBack) {
      gl.useProgram(fp);
      gl.uniform1f(fu.a, 1 - Math.exp(-dt / 5200));
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(vao);
      gl.useProgram(dp);
    }
    let n = stamps(1);
    if (n) {
      gl.uniform1i(du.mode, 1);
      gl.blendEquation(gl.MAX);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    wipes = [];

    // the water itself
    gl.bindFramebuffer(gl.FRAMEBUFFER, water.fb);
    gl.viewport(0, 0, water.w, water.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    n = stamps(0, strength);
    if (n) {
      gl.uniform1i(du.mode, 0);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    // the water on the panels
    gl.bindFramebuffer(gl.FRAMEBUFFER, front.fb);
    gl.viewport(0, 0, front.w, front.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    n = stamps(2, strength);
    if (n) {
      gl.uniform1i(du.mode, 0);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  return {
    water: water.t, wiped: wiped.t, front: front.t,
    // view size in CSS px and the screen's px ratio (not the adaptive render scale:
    // the water keeps its targets, and so its trails, while the canvas resolution moves)
    resize(w, h, dpr) {
      if (vw && warmed && (w !== vw || h !== vh)) {
        // keep the water where it is on the glass, stretched to the new window
        const sx = w / vw, sy = h / vh;
        for (const d of drops) { d.x *= sx; d.y *= sy; }
      }
      vw = w; vh = h;
      k = Math.max(.6, Math.min(1.3, Math.sqrt(w * h / (1600 * 900))));
      area = (w * h) / (1600 * 900);
      minR = 6 * k; maxR = 22 * k;
      // the water is a smooth field (drops are soft blobs summed), so it holds up at about
      // 0.7 texel per CSS px and costs half the fill of a 1:1 target
      const s = .7 * Math.min(1, Math.sqrt(1.4e6 / (w * h)));
      const ww = Math.max(1, Math.round(w * s)), hh = Math.max(1, Math.round(h * s));
      if (ww !== water.w || hh !== water.h) { alloc(water, ww, hh, gl.RGBA16F); alloc(wiped, ww, hh, gl.R16F); alloc(front, ww, hh, gl.RGBA16F); }
    },
    // a press on the glass here (CSS px): the mist clears along the stroke
    touch(x, y, r) { if (hand.length < 60) hand.push(x, y, r); },
    // the pointer passing at (x, y) with velocity (px/frame): drops lean away
    nudge(x, y, vx, vy) { if (push.length < 40) push.push(x, y, vx, vy); },
    // 0.4 drizzle .. 1 rain .. 1.45 storm; wind -1..1
    setIntensity(v, w = 0) { I = Math.max(.2, Math.min(1.6, v)); wind = w; },
    // panel boxes the rain lands on: [{ id (stable per pane), x0, y0, x1, y1 (visible box), ax, ay (the pane's corner) }]
    setSurfaces(list) {
      const was = new Map(surf.map((S) => [S.id, S]));
      for (const S of list) {
        const o = was.get(S.id);
        if (!o || (o.ax === S.ax && o.ay === S.ay)) continue;
        const dx = S.ax - o.ax, dy = S.ay - o.ay;
        for (const d of pd) if (d.s === S.id) { d.x += dx; d.y += dy; }
      }
      surf = list; surfArea = list.reduce((a, S) => a + (S.a = (S.x1 - S.x0) * (S.y1 - S.y0)), 0);
    },
    setQuality(v) { q = Math.max(.4, Math.min(1, v)); },
    // dt in ms; frozen: draw what is there without moving it (reduced motion)
    update(dt, strength, frozen) {
      if (!warmed) warm();
      if (!frozen) step(Math.min(dt, 50) / 16.667);
      draw(frozen ? 0 : dt, strength, !frozen);
    },
    get count() { return drops.length + pd.length; },
    _debug: () => ({ drops, inst, water, wiped }),
  };
}
