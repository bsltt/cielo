// GLSL for scene.js: the photo, the weather and the liquid glass, in one pass.

export const MAX = 12; // panes the shader holds (the scene keeps the dialogs when there are more)

export const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

// Separable Gaussian, 9 taps folded into 5 linear fetches.
export const GAUSS = `#version 300 es
precision mediump float;
uniform sampler2D uSrc; uniform vec2 uDir; uniform vec2 uOut; uniform float uLod;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 d = uDir / uOut;
  vec4 c = textureLod(uSrc, uv, uLod) * .2270270;
  c += (textureLod(uSrc, uv + d * 1.3846154, uLod) + textureLod(uSrc, uv - d * 1.3846154, uLod)) * .3162162;
  c += (textureLod(uSrc, uv + d * 3.2307692, uLod) + textureLod(uSrc, uv - d * 3.2307692, uLod)) * .0702703;
  o = c;
}`;

// The scene shader comes in variants: each weather part compiles in only when a flag asks for
// it. ANGLE on Windows tends to run both sides of a branch, so a still sky would otherwise pay
// for rain, fog, snow and stars it never shows.
export const F = { RAIN: 1, FOG: 2, SNOW: 4, CAP: 8, SKY: 16, NIGHT: 32 };
export const ALL = 63;
export const frag = (m) => `#version 300 es
#define F_RAIN ${m & 1 ? 1 : 0}
#define F_FOG ${m & 2 ? 1 : 0}
#define F_SNOW ${m & 4 ? 1 : 0}
#define F_CAP ${m & 8 ? 1 : 0}
#define F_SKY ${m & 16 ? 1 : 0}
#define F_NIGHT ${m & 32 ? 1 : 0}
precision highp float;
uniform sampler2D uImg, uBlur, uNoise, uWater, uWiped, uFront;
uniform vec2 uCanvas;      // canvas px
uniform vec2 uView;        // CSS px
uniform float uScale;      // canvas px per CSS px
uniform vec4 uCover;       // image uv = p * uCover.xy + uCover.zw (p in CSS px, y down)
uniform float uTime, uRain, uFog, uFrost, uBend, uReveal, uSolid, uBgLod;
uniform float uSnow, uCap;              // snowfall, snow settled on the panels
uniform float uCloud, uStorm, uFlash, uSun, uNight, uDusk, uWind, uDim;
uniform vec3 uHand;        // the pointer anywhere on the window: x, y, presence
uniform vec3 uPtr;         // the pointer over glass: x, y, strength
uniform int uN;
uniform vec4 uRect[${MAX}];   // centre, half size (CSS px)
uniform vec4 uMeta[${MAX}];   // radius, opacity, no snow (1), wet (1: rain lands on it) + 2 when the ground behind is dark
out vec4 o;

const vec3 LUM = vec3(.2126, .7152, .0722);
vec2 cover(vec2 p) { return p * uCover.xy + uCover.zw; }
vec3 photo(vec2 p, float lod) { return textureLod(uImg, cover(p), lod).rgb; }
vec3 soft(vec2 p) { return textureLod(uBlur, cover(p), 0.).rgb; }
float h11(float x) { x = fract(x * .1031); x *= x + 33.33; x *= x + x; return fract(x); }
float h21(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float sdRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }

// One depth layer of snow (L: 0 near, 1 far). Near flakes are big, fast and out of focus;
// far ones small, slow and sharp. Each sways on its own; the wind gusts.
float snowLayer(vec2 p, float t, float L) {
  float sz = mix(130., 24., L);
  vec2 q = p;
  float gust = sin(t * .23) * .6 + sin(t * .51 + 1.3) * .4;
  q.x -= t * mix(18., 6., L) * (1. + uWind) + sin(t * .35 + p.y * .003 + L * 4.) * mix(36., 12., L) * (1. + .5 * gust);
  q.y -= t * mix(64., 15., L);
  vec2 c = q / sz, id = floor(c), f = fract(c);
  float h = h21(id + L * 31.7);
  if (h > mix(.5, .8, L)) return 0.;
  vec2 o = .2 + .6 * vec2(h21(id + 5.3), h21(id + 9.1));
  o.x += sin(t * (.7 + h * 1.3) + h * 6.283) * .17;
  float rad = mix(5.5, 1.1, L) * (.55 + .9 * h21(id + 2.2)) / sz;
  float d = length(f - o);
  return smoothstep(rad, rad * mix(.08, .7, L), d) * mix(.65, .95, L);
}

// Rain falling outside the window, one depth layer (L: 0 near, 1 far): thin streaks, each
// a drop smeared by its own speed, slanting with the wind. Near ones are longer, faster,
// brighter; far ones short and faint.
float rainFall(vec2 p, float t, float L) {
  vec2 q = p;
  q.x += q.y * (.04 + .26 * uWind);
  float cw = mix(9., 4.5, L);
  float col = floor(q.x / cw);
  float h = h21(vec2(col, 13. + L * 31.));
  if (h > mix(.3, .45, L) + .25 * uStorm) return 0.;
  float speed = mix(1500., 650., L) * (.8 + .4 * h);
  float len = mix(140., 45., L) * (.7 + .6 * h21(vec2(col, 3. + L)));
  float cyc = uView.y * (.6 + .8 * h21(vec2(col, 5. + L))) + len * 2.;
  float y = mod(q.y - t * speed - h * 997., cyc);
  if (y > len) return 0.;
  float x = abs(fract(q.x / cw) - (.3 + .4 * h21(vec2(col, 7. + L)))) * cw;
  float w = mix(.5, .25, L);
  return smoothstep(w + .6, 0., x) * pow(sin(y / len * 3.14159), 1.5) * mix(.5, .16, L);
}

// The sky of the photo (bright, high, smooth) is where the weather paints clouds, sun and
// night; the valley keeps its look and only takes the light.
float skyMask(vec2 iu, vec3 sb) { return smoothstep(.52, .26, iu.y) * smoothstep(.5, .74, dot(sb, LUM)); }

// A night sky: round points of light, a few bright and many faint (brightness falls off steeply,
// as real magnitudes do), each sitting at its own spot in its cell. They hold steady; the
// brightest scintillate a few percent, slowly, the way stars do through air, never blink.
float starLayer(vec2 p, float cell, float keep, float t) {
  vec2 id = floor(p / cell), f = fract(p / cell);
  float h = h21(id + cell);
  if (h > keep) return 0.;
  vec2 c = .2 + .6 * vec2(h21(id + 3.1), h21(id + 7.7));
  float mag = pow(h21(id + 11.3), 5.);                 // most faint, a few bright
  float r = (.5 + 1.4 * mag) / cell;
  float d = length(f - c);
  float core = exp(-d * d / (r * r * .5));
  float tw = 1. + .07 * mag * sin(t * (.7 + h * 1.3) + h * 50.);
  return core * (.18 + 1.1 * mag) * tw;
}
float stars(vec2 p, float t) {
  return starLayer(p, 9., .5, t) * .7 + starLayer(p + 37., 23., .45, t) + starLayer(p + 91., 61., .5, t) * 1.3;
}

vec3 skyWeather(vec3 c, vec2 p, vec2 iu, float t, float sm) {
  if (sm < .002) return c;
#if F_SKY
  if (uCloud > .01) {
    vec2 cu = iu * vec2(1.4, 2.8) + vec2(t * .0035 * (1. + 2.5 * uWind), 0.);
    float n = textureLod(uNoise, cu, 0.).r * .55 + textureLod(uNoise, cu * 2.3 + .17, 0.).r * .3 + textureLod(uNoise, cu * 5.1 + .41, 0.).r * .15;
    float cov = smoothstep(1.05 - uCloud * .75, 1.2 - uCloud * .5, n + .3 * uCloud);
    // overcast: the sky goes flat and grey; clouds: lit tops, grey bellies, dark under a storm
    vec3 flat_ = vec3(dot(c, LUM)) * vec3(.93, .955, .99) * (1. - .2 * uCloud - .3 * uStorm);
    c = mix(c, flat_, sm * uCloud * .75);
    vec3 cc = mix(vec3(.985, .98, .97), vec3(.6, .63, .67), smoothstep(.45, .85, n) * (.5 + .5 * uCloud));
    cc *= 1. - .45 * uStorm;
    c = mix(c, cc, sm * cov * .8);
  }
  if (uSun > .01) {
    // the sun sits high by day and low over the ridge at dusk, warmer and wider there
    vec2 d = (iu - mix(vec2(.7, .16), vec2(.64, .36), uDusk)) * vec2(1.7, 1.);
    c += mix(vec3(1., .9, .72), vec3(1., .62, .32), uDusk) * exp(-dot(d, d) * mix(16., 12., uDusk)) * mix(.32, .36, uDusk) * uSun * sm;
  }
  if (uDusk > .01) c = mix(c, c * vec3(1.18, .86, .7) + vec3(.1, .035, 0.), uDusk * sm * .8);
#endif
#if F_NIGHT
  if (uNight > .01) {
    float st = stars(p, t) * (1. - uCloud);
    // the moon: a soft disc with a halo, behind thin cloud when there is some
    // placed on the screen, not on the photo: centred in the open sky between the headline and the
    // clock at any window size, and round whatever the picture's shape
    vec2 mq = (p - vec2(uView.x * .5, min(uView.y * .1, 84.))) / 1000.;
    float md = length(mq), moon = smoothstep(.0215, .0185, md) * (1. - .7 * uCloud);
    float maria = textureLod(uNoise, mq * 9. + .3, 0.).r * .6 + textureLod(uNoise, mq * 23. + .7, 0.).r * .4; // the moon's darker seas
    float milky = smoothstep(.1, .25, md) * smoothstep(.3, 0., abs(iu.y - .1 - (iu.x - .5) * .35)) * (textureLod(uNoise, iu * vec2(3., 6.), 0.).r * .6 + .4) * (1. - uCloud);
    vec3 sky = vec3(.05, .07, .14) + vec3(.07, .075, .1) * milky + st * vec3(.92, .95, 1.) + vec3(.55, .6, .7) * exp(-md * md * 90.) * .22 * (1. - .5 * uCloud) + vec3(.92, .93, .88) * moon * (1. - .28 * smoothstep(.45, .75, maria));
    // now and then a shooting star: a thin streak down the sky, under a second, every 7-16 s
    float T = 11., seg = floor(t / T), lt = t - seg * T - fract(sin(seg * 7.13) * 91.7) * 5.;
    if (lt > 0. && lt < .75 && uCloud < .6) {
      vec2 a = vec2(fract(sin(seg * 12.99) * 437.58) * .8 + .1, fract(sin(seg * 78.23) * 157.31) * .14 + .02) * uView;
      vec2 dir = normalize(vec2(-.85 - fract(sin(seg * 3.7) * 9.1) * .4, .45));
      float k = lt / .75, head = k * uView.x * .22, len = 90. * sin(k * 3.14159);
      vec2 q = p - a; float along = dot(q, dir), across = abs(dot(q, vec2(-dir.y, dir.x)));
      float trail = smoothstep(head - len, head, along) * step(along, head) * smoothstep(1.4, .2, across);
      sky += vec3(.9, .94, 1.) * trail * sin(k * 3.14159) * (1. - uCloud);
    }
    c = mix(c, sky, uNight * sm);
  }
#endif
  return c;
}

// light over everything (valley and glass alike): clouds and storms dim it, dusk warms it,
// night turns it blue, lightning flashes it
vec3 light(vec3 c, float sky) {
  c *= 1. - .14 * uCloud - .2 * uStorm;
  c = mix(c, c * vec3(1.1, .9, .78), uDusk * .35);
  c = mix(c, c * vec3(.28, .33, .5), uNight * (1. - sky));
  c += uFlash * (.25 + .6 * sky) * vec3(.85, .9, 1.);
  c += vec3(.05, .035, .0) * uSun * (1. - sky);
  return c;
}

// A drop of water seen against what is behind it: the view through it is sharp, small
// and upside down, the rim darkens where the surface curves away, a lip of light on top.
vec3 waterLens(vec4 w, vec2 p, float strength, out float cov) {
  const float T = .117;
  cov = 0.;
  if (w.r < .05) return vec3(0.);
  float gF = length(w.yz) + 1e-4;
  cov = smoothstep(-.65, .65, (w.r - T) / gF);
  if (cov <= 0.) return vec3(0.);
  float rL = w.a / w.r;
  float s = clamp((w.r - T) / (1. - T), 0., 1.);
  vec2 slope = w.yz * (rL * .5 / (1. - T)) * inversesqrt(max(s, .02));
  slope /= 1. + length(slope) * .28;
  float big = smoothstep(1.2, 6., rL);
  vec3 lens = photo(p + slope * (22. + rL * 6.), 0.) * 1.04 + .01;     // seen through the drop: flipped, sharp
  float rim = 1. - smoothstep(0., .5, s);
  lens *= 1. - (.05 + .18 * big) * rim * rim * rim;
  vec3 nrm = normalize(vec3(-slope, 1.));
  float spec = pow(max(dot(nrm, normalize(vec3(-.32, -.58, 1.25))), 0.), 140.) * (.3 + .35 * big);
  float bounce = smoothstep(.2, .9, -slope.y / (length(slope) + .2)) * (1. - s) * .14 * big;
  float lip = rim * rim * smoothstep(.1, .8, dot(normalize(-slope + 1e-4), normalize(vec2(-.32, -.58)))) * .16 * big;
  cov *= strength * mix(.55, 1., big);
  return lens + spec + bounce + lip;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uView.y * uScale - gl_FragCoord.y) / uScale;
  vec2 cuv = gl_FragCoord.xy / uCanvas;
  float t = uTime;

  // which panel is this pixel in (the topmost one that holds it), and the shadow they cast
  float sd = 1e5, shadow = 0.; int hit = -1; vec2 lp = vec2(0.); vec2 hb = vec2(0.); float rad = 0., op = 0., wet = 0., dark = 0.;
  float cap = 0., capY = 0., capSh = 0.;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uN) break;
    vec4 R = uRect[i]; vec4 Mt = uMeta[i];
    vec2 q = p - R.xy;
    // far from this pane (past its shadow and snow cap): nothing to add, skip the math
    vec2 qa = abs(q) - R.zw;
    if (max(qa.x, qa.y) > 58. || Mt.y < .002) continue;
    float r = min(Mt.x, min(R.z, R.w));
    float d = sdRR(q, R.zw, r);
    float th = smoothstep(40., 260., 2. * min(R.z, R.w));
    float ds = sdRR(q - vec2(0., 6. + 8. * th), R.zw, r);
    shadow += Mt.y * ((.09 + .05 * th) * (1. - smoothstep(-6., 20. + 22. * th, ds)) + .07 * (1. - smoothstep(0., 6., d)) + .1 * (1. - smoothstep(0., 1.6, d)) * step(0., d)); // iOS 27: a dark hairline just outside the edge
    // a later panel (a dialog) sits above the earlier ones
    bool take = d < .75 ? (sd >= .75 || Mt.y >= op * .6) : (sd >= .75 && d < sd);
    if (take) { sd = d; hit = i; lp = q; hb = R.zw; rad = r; op = Mt.y; wet = mod(Mt.w, 2.); dark = step(1.5, Mt.w); }
#if F_CAP
    if (uCap > .001 && Mt.z < .5 && d > -7. && d < 26. && q.y < R.w * .2) {
      vec2 e1 = vec2(.8, 0.);
      vec2 gn = normalize(vec2(sdRR(q + e1, R.zw, r) - sdRR(q - e1, R.zw, r), sdRR(q + e1.yx, R.zw, r) - sdRR(q - e1.yx, R.zw, r)) + 1e-6);
      float up = smoothstep(.25, .9, -gn.y);
      float fi = float(i);
      float lump = textureLod(uNoise, vec2(q.x / 260. + fi * .31, fi * .17), 0.).r * .55 + textureLod(uNoise, vec2(q.x / 64. + fi * .13, .5 + fi * .07), 0.).r * .3 + textureLod(uNoise, vec2(q.x / 19. + fi * .29, .25 + fi * .11), 0.).r * .15;
      float mid = 1. - .45 * pow(abs(q.x) / max(R.z, 1.), 3.);   // drifts pile up mid-pane, thin out by the corners
      float ht = uCap * Mt.y * (4.6 + 8.5 * th) * (.25 + 1.5 * pow(lump, 1.3)) * up * mid;
      if (ht > .35) {
        float m = (1. - smoothstep(ht - .9, ht + .5, d)) * smoothstep(-1.8, -.2, d);
        if (m > cap) { cap = m; capY = clamp(d / ht, 0., 1.); }
      }
      if (d < 0.) capSh = max(capSh, uCap * up * (1. - smoothstep(0., 7., -d)) * .1);
    }
#endif
  }

  // presence (op) materializes the glass: it covers early and its refraction ramps in with op (Liquid Glass: "materialize, not fade")
  float inside = hit >= 0 ? smoothstep(.75, -.75, sd) * smoothstep(0., .4, op) : 0.;
  vec2 iu = cover(p);
  vec3 sb = soft(p);                       // the blurred photo here: fetched once, used often
  float sky = skyMask(iu, sb);

  // ---- the window (skipped where a panel fully covers it)
  vec3 win = vec3(0.);
  if (inside < .999) {
    float lod = max(mix(4., 0., uReveal), uBgLod); // uBgLod: the blur set for your own background
    // the Background blur: up to two mip levels from the photo, past that the Gaussian copy (mip
    // levels alone go blocky when magnified)
    vec3 base = uReveal > .999 && uBgLod == 0. ? textureLod(uImg, iu, 0.).rgb : photo(p, min(lod, 2.));
    if (uBgLod > 0.) base = mix(base, sb, smoothstep(.5, 4., uBgLod));
    vec3 sharp = skyWeather(base, p, iu, t, sky);
    win = sharp;
    float rainK = min(uRain, 1.);
#if F_RAIN
    if (uRain > .001) {
      float shade = smoothstep(.05, .3, textureLod(uWater, cuv + vec2(-1.2, 2.6) * uScale / uCanvas, 0.).r);
      float wiped = textureLod(uWiped, cuv, 0.).r;
      float mist = rainK * (1. - wiped);
      vec3 fogged = skyWeather(mix(photo(p, max(lod, 3.2)), sb, .4), p, iu, t, sky) * .96 + .05; // the mist sees the same sky
      win = mix(sharp, fogged, mist * (.62 + .12 * uRain));
      win *= 1. - shade * .09 * rainK;
      // the rain itself, falling behind the glass (three depths)
      float rf = (rainFall(p, t, 0.) + rainFall(p + 37., t, .5) + rainFall(p + 91., t, 1.)) * rainK * (.75 + .35 * uStorm);
      win = mix(win, vec3(.86, .89, .93) * (.62 + .5 * dot(win, LUM)), min(rf, 1.) * .42);
      float cov;
      vec3 lens = waterLens(textureLod(uWater, cuv, 0.), p, rainK, cov);
      if (cov > 0.) win = mix(win, skyWeather(lens, p, iu, t, sky), cov); // the drop sees the same sky (dark in a storm)
    }
#endif
    // mist: three drifting layers (far, middle, near), denser low, parting around the hand
#if F_FOG
    float fogK = max(uFog, .15 * rainK + .45 * uSnow + .2 * uStorm);
    if (fogK > .001) {
      float hgt = iu.y;
      float band = smoothstep(.26, .72, hgt);
      float acc = 0.;
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        vec2 f = iu * vec2(1.2 + fk * 1.1, 2.4 + fk * 1.8) + vec2(t * (.005 + .007 * fk) * (1. + 2. * uWind), sin(t * .04 + fk * 2.) * .012);
        float n = textureLod(uNoise, f, 0.).r * .62 + textureLod(uNoise, f * 2.07 + fk * .37, 0.).r * .38;
        acc += smoothstep(.34 - .04 * fk, .8, n) * (.45 + .3 * fk);
      }
      float dens = clamp(acc / 1.5, 0., 1.) * band * fogK;
      if (uHand.z > .001) { vec2 dh = p - uHand.xy; dens *= 1. - .3 * uHand.z * exp(-dot(dh, dh) / (2. * 170. * 170.)); }
      vec3 fogCol = mix(vec3(.985, .965, .91), vec3(.9, .92, .92), smoothstep(.35, .85, hgt));
      win = mix(win, sb, dens * .45);
      win = mix(win, fogCol, dens * .55);
      win = mix(win, fogCol, smoothstep(.7, 1.05, hgt) * uFog * .25);
      if (uFog > .01) {
        // light coming down through the mist in shafts, and the window misting at its corners
        vec2 dir = normalize(vec2(.5, 1.));
        float sh = textureLod(uNoise, vec2(dot(p, vec2(dir.y, -dir.x)) / 560. + t * .003, .37), 0.).r;
        win += vec3(1., .97, .9) * smoothstep(.52, .86, sh) * (1. - smoothstep(.05, .8, hgt)) * uFog * (1. - uNight) * (1. - uStorm) * .13;
        vec2 vq = (p / uView - .5) * vec2(1.1, 1.3);
        float cf = smoothstep(.55, 1.1, length(vq) + (textureLod(uNoise, p / 600. + t * .002, 0.).r - .5) * .3) * uFog;
        win = mix(win, sb * .6 + .38, cf * .55);
      }
    }
#endif
#if F_SNOW
    if (uSnow > .001) {
      float l = dot(win, LUM);
      win = mix(win, vec3(l) * vec3(.95, .985, 1.04) + .03, .28 * uSnow);
      vec2 vq = (p / uView - .5) * vec2(1.15, 1.35);
      float fr = smoothstep(.5, 1.05, length(vq) + (textureLod(uNoise, p / 700., 0.).r - .5) * .25) * uSnow;
      win = mix(win, sb * .7 + .32, fr * .7);
      vec2 sp = p;
      if (uHand.z > .001) { vec2 dh = p - uHand.xy; float k = exp(-dot(dh, dh) / (2. * 80. * 80.)) * uHand.z; sp += dh / (length(dh) + 1.) * k * 16.; }
      float fl = 0.;
      for (int j = 0; j < 5; j++) fl += snowLayer(sp, t, float(j) / 4.);
      win = mix(win, vec3(.985, .99, 1.), min(fl, 1.) * uSnow);
    }
#endif
    win = light(win, sky);
    win *= 1. - min(shadow, .32);
    win *= 1. - uDim * .38;                       // a dialog is open: the window steps back
  }

  // ---- liquid glass
  vec3 glass = vec3(0.);
  if (inside > .001) {
    // Liquid glass after liquid-glass-webgpu (arya3d, MIT, "Re-Creating Apple's Liquid Glass")
    // and liquid-glass (Bilal Abdullah Gürşen, MIT): the pane is a lens whose height rises
    // from its edge as a rounded bevel (t = depth^(1/1.4), h = sqrt(1-(1-t)^2)), so the
    // view through it is pulled in toward the middle near the rim (a small chip magnifies
    // like a drop; a big pane bends a band along its edge). Red and blue bend a little apart,
    // Schlick Fresnel lifts the grazing rim, a one-pixel ring of light runs round the edge with
    // a specular glint on it, and the key light follows the pointer.
    vec2 e2 = vec2(.75, 0.);
    vec2 g = normalize(vec2(sdRR(lp + e2, hb, rad) - sdRR(lp - e2, hb, rad), sdRR(lp + e2.yx, hb, rad) - sdRR(lp - e2.yx, hb, rad)) + 1e-6);
    float e = max(-sd, 0.);                                   // px inside the edge
    float th = smoothstep(36., 96., 2. * min(hb.x, hb.y));    // 0 a chip .. 1 a pane (a card magnified like a drop drew rippled bands)
    float L = min(mix(26., 72., uBend), min(hb.x, hb.y) * .9); // lens_refraction, px (wider bands smeared the photo into streaks)
    float depth = clamp(e / max(L, 1.), 0., 1.);
    float tb = pow(depth, 1. / 1.4);
    float sb2 = sqrt(max(1. - (1. - tb) * (1. - tb), 0.));    // the bevel's height, 0 at the rim .. 1 on top
    float bendEdge = 1. - sb2;
    // a chip scales the view about its centre (the source's radial lookup); a big pane pulls
    // only along its edge normal, by as much as its band is wide
    vec2 off = mix(lp * (sb2 - 1.), -g * pow(bendEdge, 1.6) * L * .6, th);  // bend curve 1.6 (1.55 threw a whole hill into a corner)
    off *= smoothstep(0., 1., op);
    // the bevel's slope gives the surface normal (steep at the rim, flat on top)
    float tb2 = pow(min(depth + .02, 1.), 1. / 1.4);
    float slope = depth < 1. ? (sqrt(max(1. - (1. - tb2) * (1. - tb2), 0.)) - sb2) / .02 * L / 40. : 0.;
    vec3 nrm = normalize(vec3(g * min(slope, 6.) * .55, 1.));
    float facing = max(nrm.z, 0.);
    float fres = .04 + .96 * pow(1. - facing, 5.);            // f0 .04
    float spread = (.006 + .012 * uBend) * (1. - facing * .909) * 90.; // dispersion, px: a hint of colour at the rim, not a rainbow band
    float frost = min(1., mix(.08, .46, uFrost) * mix(.25, 1., smoothstep(.15, .9, depth)) + .08 * th + uSolid) * smoothstep(0., .9, op); // the lens band stays clear, so the bend shows
    vec2 od = normalize(off + 1e-4) * spread;
    float rl = .3 + 2.2 * bendEdge * bendEdge; // crisp through the face, softly blurred where the rim bends (no streaks)
    vec3 sh = vec3(photo(p + off * .99 - od, rl).r, photo(p + off, rl).g, photo(p + off * 1.01 + od, rl).b);
    vec3 bl = vec3(soft(p + off * .98 - od).r, soft(p + off).g, soft(p + off * 1.02 + od).b);
    vec3 c = mix(sh, bl, frost);
    // rain on the pane: water clears frosted glass, so each drop is a clear little window
#if F_RAIN
    if (uRain > .001 && wet > .5) {
      float cov;
      vec3 lens = waterLens(textureLod(uFront, cuv, 0.), p, min(uRain, 1.), cov);
      if (cov > 0.) c = mix(c, lens, cov * .9);
    }
#endif
    c = light(c, .7); // frosted glass stays lit at night, so dark ink still reads on it
    float lum = dot(c, LUM);
    c = mix(vec3(lum), c, 1.2);
    // regular glass: clear, a touch of lift over light ground, a touch of shade over dark ground (the ink flips
    // with it, light meter in scene.js); only the solid end of the slider fills it in
    c = mix(c, vec3(1.), (.06 + .08 * (1. - smoothstep(.2, .85, lum))) * (1. - dark) * (1. - .5 * (1. - depth)) + .3 * uSolid);
    c = mix(c, vec3(.04, .05, .06), .2 * dark * (1. - uSolid));
    // the key light: up-left by default, from the pointer when it is near
    vec3 key = normalize(vec3(.3, -.5, 1.));
    if (uPtr.z > .001) key = normalize(mix(key, vec3(normalize(uPtr.xy - p + 1e-3) * .7, 1.), uPtr.z * .8));
    vec3 hv = normalize(key + vec3(0., 0., 1.));
    // the edge: a crisp line of light, not a glow. It is brightest where the rim faces the key
    // light and on the opposite side (the light passes through the slab and leaves there), dim
    // along the sides, with a small glint where the bevel turns toward the light.
    float ring = exp(-e * e / 1.1);
    vec2 ld = normalize(key.xy + 1e-4);
    float faceL = dot(g, ld);
    float edgeL = ring * (.1 + .62 * pow(max(faceL, 0.), 1.6) + .32 * pow(max(-faceL, 0.), 2.));
    float spec = pow(max(dot(nrm, hv), 0.), 48.) * exp(-e / 3.) * .35;
    // after liquid-glass: a top reflection on a chip (a faint sheen on a big pane), a caustic
    // where the light gathers inside the far rim, and a little shade down the bevel
    float yN = clamp((lp.y + hb.y) / max(2. * hb.y, 1.), 0., 1.);     // 0 top .. 1 bottom
    float topRefl = (.012 + .22 * exp(-yN * 6.)) * mix(1., .15, th);
    float caustic = .07 * smoothstep(.2, .9, -faceL) * exp(-e / 5.);
    c *= 1. - .08 * bendEdge * (1. - uSolid);
    float lit = edgeL + spec + topRefl + caustic;
    c += (1. - c) * lit * (1. - .6 * uSolid);
    c *= 1. + fres * .1 * (1. - uSolid);
    c += ring * uFlash * .6;
    if (uPtr.z > .001) {
      vec2 dp = p - uPtr.xy;
      c += .04 * uPtr.z * exp(-dot(dp, dp) / (2. * 130. * 130.));
    }
    // snowflakes that land on the pane and melt a few seconds later
#if F_SNOW
    if (uSnow > .01) {
      vec2 cell = floor(p / 15.);
      float ph = h21(cell) * 9.;
      float life = floor(t / 9. + ph);
      if (h21(cell + life * 1.7) > .94) {
        float age = fract(t / 9. + ph);
        vec2 c0 = (cell + .5 + (vec2(h21(cell + 3. + life), h21(cell + 5. + life)) - .5) * .6) * 15.;
        float r = 1.1 + 1.7 * h21(cell + 9. + life);
        float m = smoothstep(r, r * .35, length(p - c0)) * smoothstep(0., .06, age) * (1. - smoothstep(.45, 1., age));
        c = mix(c, vec3(.995), m * .85 * uSnow);
      }
    }
#endif
    glass = c;
  }

  vec3 col = mix(win, glass, inside);
  col *= 1. - capSh;
#if F_CAP
  if (cap > .001) {
    vec3 snow = mix(vec3(.74, .8, .89), vec3(.99, .995, 1.), smoothstep(.0, .6, capY));
    snow -= (1. - smoothstep(.0, .25, capY)) * .05;
    snow *= .965 + .05 * textureLod(uNoise, p / 9., 0.).r;            // packed snow is not flat white
    snow += smoothstep(.75, 1., capY) * .03;                           // the crest catches the light
    snow += step(.992, h21(floor(p * .8))) * .12 * smoothstep(.4, 1., capY);
    col = mix(col, light(snow, 0.) , cap);
  }
#endif
  col += (h11(dot(gl_FragCoord.xy, vec2(1., 57.)) + fract(uTime)) - .5) / 255.;
  o = vec4(col, 1.);
}`;
