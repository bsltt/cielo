// GLSL for scene.js, in three layers, each reading only the one under it:
//   WORLD  the photo and everything the weather does to it (sky, mist, falling rain and snow,
//          water on the window), drawn to a texture
//   frost  that texture, softly blurred (GAUSS)
//   UI     the interface: liquid glass panes, glass numbers, and the weather that touches them
//          (snow lying on top, rain splashing on the edge). Glass only ever looks at the world
//          texture, so whatever the weather is, every pane shows it, bent and frosted.

import { CLUMPS } from './snow.js';
import { GLYPHS } from './glyphs.js';

export const CAP = [7, 11]; // how deep snow gets on a chip, and how much more on a big pane (CSS px)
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

// Both layers come in variants: each weather part compiles in only when a flag asks for
// it. ANGLE on Windows tends to run both sides of a branch, so a still sky would otherwise pay
// for rain, fog, snow and stars it never shows.
export const F = { RAIN: 1, FOG: 2, SNOW: 4, CAP: 8, SKY: 16, NIGHT: 32 };
export const WORLD = F.RAIN | F.FOG | F.SNOW | F.SKY | F.NIGHT; // the flags each layer looks at
export const UI = F.RAIN | F.CAP;
const common = (m) => `#version 300 es
#define F_RAIN ${m & 1 ? 1 : 0}
#define F_FOG ${m & 2 ? 1 : 0}
#define F_SNOW ${m & 4 ? 1 : 0}
#define F_CAP ${m & 8 ? 1 : 0}
#define F_SKY ${m & 16 ? 1 : 0}
#define F_NIGHT ${m & 32 ? 1 : 0}
precision highp float;
uniform sampler2D uNoise;
uniform vec2 uView;        // CSS px
uniform float uScale;      // canvas px per CSS px
uniform float uTime, uRain, uCloud, uStorm, uFlash, uSun, uNight, uDusk, uWind;
out vec4 o;

const vec3 LUM = vec3(.2126, .7152, .0722);
float h11(float x) { x = fract(x * .1031); x *= x + 33.33; x *= x + x; return fract(x); }
float h21(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }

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
vec2 here() { return vec2(gl_FragCoord.x, uView.y * uScale - gl_FragCoord.y) / uScale; } // CSS px, y down
float dither() { return (h11(dot(gl_FragCoord.xy, vec2(1., 57.)) + fract(uTime)) - .5) / 255.; }
`;

export const world = (m) => common(m) + `
uniform sampler2D uImg, uBlur, uDrops;
uniform vec4 uCover;       // image uv = p * uCover.xy + uCover.zw (p in CSS px, y down)
uniform float uFog, uSnow, uReveal, uBgLod, uWet;
uniform vec3 uHand;        // the pointer on the window: x, y, presence
uniform vec2 uStir;        // how it moves (px/s, smoothed): the air it drags along
vec2 cover(vec2 p) { return p * uCover.xy + uCover.zw; }
vec3 photo(vec2 p, float lod) { return textureLod(uImg, cover(p), lod).rgb; }
vec3 soft(vec2 p) { return textureLod(uBlur, cover(p), 0.).rgb; }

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

// Rain falling outside, one depth layer (L: 0 near, 1 far): a drop smeared by its own speed
// into a hair of light. Every layer leans the same way, the way the wind blows.
float rainFall(vec2 p, float t, float L) {
  vec2 q = p;
  q.x -= q.y * (.012 + .13 * uWind);
  float cw = mix(13., 4.5, L);
  float col = floor(q.x / cw);
  float h = h21(vec2(col, 13. + L * 31.));
  if (h > mix(.3, .5, L) * (.6 + .4 * min(uRain, 1.5)) + .2 * uStorm) return 0.;
  float speed = mix(1900., 800., L) * (.85 + .3 * h);
  float len = mix(150., 40., L) * (.7 + .6 * h21(vec2(col, 3. + L)));
  float cyc = uView.y * (.6 + .8 * h21(vec2(col, 5. + L))) + len * 2.;
  float fall = q.y - t * speed - h * 997.;
  float y = mod(fall, cyc);
  if (y > len) return 0.;
  float pass = floor(fall / cyc);                          // each pass takes its own line, so no column repeats
  float x = abs(fract(q.x / cw) - (.2 + .6 * h21(vec2(col, pass + 7. + L)))) * cw;
  float w = mix(.55, .25, L);
  return smoothstep(w + .6, 0., x) * pow(sin(y / len * 3.14159), 1.5) * mix(.75, .22, L);
}

// Snow falling, one depth layer (L: 0 near, 1 far). A flake is a clump of crystals, so its
// outline is a few lobes that turn as it falls; it swings from side to side on its own beat and
// the wind carries it in gusts. Near ones are big, quick and out of focus (wide, soft, thin),
// the middle ones sharp, the far ones a fine dust. Returns coverage.
float snowFall(vec2 p, float t, float L) {
  float sz = mix(150., 17., pow(L, .8));
  vec2 q = p;
  float gust = sin(t * .23) * .6 + sin(t * .51 + 1.3) * .4;
  q.x -= t * mix(20., 6., L) * (1. + 2.5 * uWind) + sin(t * .35 + p.y * .003 + L * 4.) * mix(34., 9., L) * (1. + .5 * gust);
  q.y -= t * mix(92., 20., L);
  q += L * 431.;
  vec2 c = q / sz, id = floor(c), f = fract(c);
  float h = h21(id + L * 31.7);
  if (h > mix(.34, .74, L)) return 0.;
  vec2 ctr = .24 + .52 * vec2(h21(id + 5.3), h21(id + 9.1));
  float beat = t * (.8 + h * 1.6) + h * 40.;
  ctr += vec2(sin(beat) * .14, cos(beat * 2.) * .03);      // a falling leaf's swing
  float rad = mix(5.2, .75, pow(L, .6)) * (.6 + .8 * h21(id + 2.2));
  vec2 d = (f - ctr) * sz;
  float focus = smoothstep(.0, .35, L);                    // 0 blurred .. 1 sharp
  float a = h * 6.283 + sin(beat * .7) * 1.4;
  d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
  d.y *= 1. + .35 * sin(beat * 1.3);                       // it tumbles: seen flat, then on edge
  // three lobes melted into one (a smooth minimum): a ragged blob, never a drawn shape
  float k = 5. / rad;
  float body = -log(exp(-k * length(d)) + .6 * exp(-k * length(d - vec2(rad * .55, rad * .2))) + .5 * exp(-k * length(d + vec2(rad * .4, -rad * .5)))) / k;
  float outer = rad * mix(1.15, .95, focus) + .45;
  return smoothstep(outer, min(rad * mix(-.1, .3, focus), outer - 1.1), body) * mix(.45, .95, focus);
}

void main() {
  vec2 p = here();
  float t = uTime;
  vec2 iu = cover(p);
  vec3 sb = soft(p);                       // the blurred photo here: fetched once, used often
  float sky = skyMask(iu, sb);
  float lod = max(mix(4., 0., uReveal), uBgLod); // uBgLod: the blur set for your own background
  // the Background blur: up to two mip levels from the photo, past that the Gaussian copy (mip
  // levels alone go blocky when magnified)
  vec3 win = uReveal > .999 && uBgLod == 0. ? textureLod(uImg, iu, 0.).rgb : photo(p, min(lod, 2.));
  if (uBgLod > 0.) win = mix(win, sb, smoothstep(.5, 4., uBgLod));
  win = skyWeather(win, p, iu, t, sky);
  float rainK = min(uRain, 1.);
#if F_RAIN
  // rain between here and there takes the contrast out of the distance
  win = mix(win, skyWeather(sb, p, iu, t, sky) * .97 + .02, rainK * (.22 + .1 * uStorm) * smoothstep(1., .3, iu.y));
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
  }
#endif
  win = light(win, sky);

  // ---- what falls through the air, lit by the same sky
  float lum = dot(win, LUM), day = 1. - .55 * uNight - .25 * uStorm;
#if F_RAIN
  if (uRain > .001) {
    // sheets of heavier rain sweeping past
    float sheet = textureLod(uNoise, vec2((p.x - p.y * (.1 + .2 * uWind)) / 620. - t * .05, p.y / 1500. - t * .55), 0.).r;
    win = mix(win, sb * .55 * day + .33 * day, smoothstep(.45, .8, sheet) * (.05 * rainK + .2 * uStorm));
    float rf = rainFall(p, t, 0.) + rainFall(p + 37., t, .4) + rainFall(p + 91., t, .7) + rainFall(p + 143., t, 1.);
    // a streak carries the light of the whole sky: pale over the hills, barely there over the sky
    win = mix(win, vec3(.87, .9, .94) * day, min(rf, 1.) * rainK * (.5 - .28 * smoothstep(.5, .85, lum)));
  }
#endif
#if F_SNOW
  if (uSnow > .001) {
    vec2 sp = p;
    if (uHand.z > .001) {
      // the hand drags the air: flakes around it are carried along its way and curl in behind it
      vec2 dh = p - uHand.xy; float k = exp(-dot(dh, dh) / (2. * 95. * 95.)) * uHand.z;
      sp -= uStir * .11 * k + vec2(-dh.y, dh.x) * k * length(uStir) * .0007;
      sp -= dh / (length(dh) + 8.) * k * 14.;
    }
    // against a bright sky a flake is the darker one, against the hills it shines
    vec3 flake = mix(vec3(1.), vec3(.72, .74, .77), smoothstep(.7, .95, lum) * .7) * day;
    float far = 0.;
    for (int j = 0; j < 4; j++) far = max(far, snowFall(sp, t, 1. - float(j) * .2));
    win = mix(win, flake * .97, far * uSnow * .9);
    float near = max(snowFall(sp, t, .22), snowFall(sp, t, 0.));
    win = mix(win, flake, near * uSnow);
  }
#endif
  // ---- water on the window (drops.js): each drop is a small wide lens, so the view in it is
  // the whole valley upside down; it darkens where it curves away and catches the sky on top
#if F_RAIN
  if (uWet > .001) {
    vec4 d = textureLod(uDrops, p / uView, 0.);
    if (d.a > .01) {
      vec2 n = vec2(d.x - .5, .5 - d.y) * 2.;
      vec2 q = clamp(p - n * .5 * (d.z * .6 + .4) * uView, vec2(0.), uView), qu = cover(q);
      vec3 qb = soft(q);
      float qs = skyMask(qu, qb);
      vec3 c = light(skyWeather(mix(photo(q, 2.), qb, .35), q, qu, t, qs), qs) * 1.05;
      float slope = min(length(n), 1.);
      c *= 1. - .46 * smoothstep(.3, .95, slope);
      vec3 N = normalize(vec3(n, .75));
      c += pow(max(dot(N, normalize(vec3(-.42, -.62, 1.))), 0.), 70.) * .75 * day;       // the sky's glint
      c += smoothstep(.25, .9, n.y) * .1 * day;                                         // light gathered at the foot
      win = mix(win, c, d.a * uWet);
    }
  }
#endif
  o = vec4(win + dither(), 1.);
}`;

export const ui = (m) => common(m) + `
uniform sampler2D uWorld, uSoft, uCapT, uNumT;
uniform float uFrost, uBend, uSolid, uDim;
uniform vec3 uPtr;         // the pointer over glass: x, y, strength
uniform int uN;
uniform vec4 uRect[${MAX}];   // centre, half size (CSS px)
uniform vec4 uMeta[${MAX}];   // radius, opacity, bare (1: no weather lands on it), 2 when the ground behind is dark
uniform int uNumN;
uniform vec4 uNumR[${GLYPHS}], uNumA[${GLYPHS}], uNumC[${GLYPHS}]; // box (CSS px), its part of uNumT, colour + opacity
uniform float uNumS[${GLYPHS}];  // font size
uniform int uClumpN;
uniform vec4 uClump[${CLUMPS}];  // snow falling off a pane: x, y, radius, opacity
float sdRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec2 wuv(vec2 p) { return vec2(p.x, uView.y - p.y) / uView; }
vec3 world(vec2 p, float lod) { return textureLod(uWorld, wuv(p), lod).rgb; }
vec3 frosted(vec2 p) { return textureLod(uSoft, wuv(p), 0.).rgb; }

#if F_RAIN
// Rain meeting a pane. On the top edge: a hit throws two or three droplets up and flattens into
// a short bright film; along the bottom: water gathers, hangs, and lets go. q is from the pane's
// centre, b its half size. Returns how much water is at this pixel.
float edgeRain(vec2 q, vec2 b, float r, float fi, float t) {
  float lim = b.x - r * .55, w = 0., up = -(q.y + b.y);
  if (up > -1.5 && up < 18. && abs(q.x) < lim + 12.) {
    // each stretch of edge takes one hit at a time, well inside its own cell
    float cw = 34., c = floor(q.x / cw), h = h21(vec2(c, fi * 7. + 3.));
    float per = mix(.95, .42, uStorm) + h * .6, tt = t / per + h * 17., n = floor(tt), s = fract(tt) * per; // s: seconds since the hit
    float hn = h21(vec2(c + n * 1.7, fi + n * .37)), x0 = (c + .38 + .24 * h21(vec2(n, c + 9.))) * cw;
    if (s < .34 && hn < .4 + .5 * min(uRain, 1.3) && abs(x0) < lim) {
      float f = s / .34, x = q.x - x0;
      w += exp(-pow(x / (2. + 8. * f), 2.)) * smoothstep(1.3, .2, abs(up - .3)) * (1. - f) * .9;
      float side = x < 0. ? -1. : 1., hj = h21(vec2(hn * 91. + side, c));   // one droplet to each side, one up
      float rr = mix(1.15, .55, f) * (.7 + .5 * hj);
      vec2 a = vec2((side * (20. + 16. * hj) + uWind * 8.) * s, (62. + 58. * hj) * s - 330. * s * s);
      vec2 m = vec2((hn - .5) * 16. * s, (88. + 40. * hn) * s - 330. * s * s);
      w += (smoothstep(rr + .55, rr - .45, length(vec2(x, up) - a)) * step(0., a.y) + smoothstep(rr + .45, rr - .55, length(vec2(x, up) - m)) * step(0., m.y)) * (1. - f * f * .6);
    }
  }
  float dn = q.y - b.y;
  if (dn > -2.5 && dn < 52. && abs(q.x) < lim) {
    float cw = 96., c = floor(q.x / cw), h = h21(vec2(c, fi * 5. + 1.));
    float per = mix(7., 3.2, min(uRain, 1.5) / 1.5) + h * 4., tt = t / per + h * 11., n = floor(tt), f = fract(tt);
    float x0 = (c + .2 + .6 * h21(vec2(n + 2., c))) * cw;
    if (abs(x0) < lim - 4.) {
      vec2 d = vec2(q.x - x0, dn);
      float grow = smoothstep(0., .8, f), s = max(0., f - .86) * per;
      float rr = 2.7 * grow;
      if (s <= 0.) { d.x *= mix(.55, 1., smoothstep(-1., rr, dn)); w += smoothstep(rr + .5, rr - .5, length(d - vec2(0., rr * .35))) * step(-.4, dn); }
      else { d.y -= rr * .35 + 450. * s * s; d.y /= 1. + min(s * 7., 1.4); w += smoothstep(2.5, 1.4, length(d)) * smoothstep(52., 24., dn); }
    }
  }
  return min(w, 1.);
}
#endif

#if F_CAP
// Snow lying or falling: lit from the upper left, blue in its own shade, with light leaking
// through where it is thin, a grain you can see and a few crystals that flash.
vec3 snowLit(vec2 p, vec3 n, float thin) {
  vec2 gr = vec2(textureLod(uNoise, p / 23., 0.).r - textureLod(uNoise, (p + vec2(1.6, 0.)) / 23., 0.).r, textureLod(uNoise, p / 23., 0.).r - textureLod(uNoise, (p + vec2(0., 1.6)) / 23., 0.).r);
  float g1 = h21(floor(p * 1.5));
  n = normalize(n + vec3(gr * .7 + (g1 - .5) * .12, 0.));
  float l = dot(n, normalize(vec3(-.42, -.78, .46))) * .5 + .5;      // wrapped: snow scatters
  vec3 c = mix(vec3(.7, .765, .86), vec3(1., .995, .985), smoothstep(.1, .82, l));
  c += vec3(.05, .07, .1) * thin;
  float tw = h21(floor(p * 1.1) + 40.);
  c += step(.988, tw) * pow(.5 + .5 * sin(uTime * (1. + tw * 2.) + tw * 900. + uPtr.x * .05), 12.) * .5 * l;
  return light(c, 0.);
}
#endif

void main() {
  vec2 p = here();
  float t = uTime;

  // which panel is this pixel in (the topmost one that holds it), and the shadow they cast
  float sd = 1e5, shadow = 0.; int hit = -1; vec2 lp = vec2(0.); vec2 hb = vec2(0.); float rad = 0., op = 0., dark = 0.;
  float cap = 0., capSh = 0., water = 0.; vec3 capN = vec3(0., 0., 1.); float capThin = 0., near = 1e5; int on = -1;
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
    if (take) { sd = d; hit = i; lp = q; hb = R.zw; rad = r; op = Mt.y; dark = step(1.5, Mt.w); }
#if F_RAIN || F_CAP
    // the pane whose weather reaches this pixel: the nearest one it can land on
    if (Mt.z < .5 && abs(d) < near) { near = abs(d); on = i; }
#endif
  }
#if F_RAIN || F_CAP
  // weather on that pane. Worked out once, outside the loop: a compiler that unrolls the loop
  // (D3D's does) would otherwise build all of it MAX times, which took it many seconds
  if (on >= 0) {
    vec4 R = uRect[on], Mt = uMeta[on];
    vec2 q = p - R.xy;
    float fi = float(on), r = min(Mt.x, min(R.z, R.w)), d = sdRR(q, R.zw, r), th = smoothstep(40., 260., 2. * min(R.z, R.w));
#if F_RAIN
    water = edgeRain(q, R.zw, r, fi, t) * Mt.y * min(uRain, 1.);
#endif
#if F_CAP
    if (d > -8. && d < 30. && q.y < R.w * .2) {
      vec2 e1 = vec2(.8, 0.);
      vec2 gn = normalize(vec2(sdRR(q + e1, R.zw, r) - sdRR(q - e1, R.zw, r), sdRR(q + e1.yx, R.zw, r) - sdRR(q - e1.yx, R.zw, r)) + 1e-6);
      float upw = smoothstep(.3, .92, -gn.y);
      float tall = (${CAP[0]}. + ${CAP[1]}. * th) * Mt.y * upw, u = q.x / R.z * .5 + .5, row = (fi + .5) / ${MAX}.;
      float ht = textureLod(uCapT, vec2(u, row), 0.).r * tall;
      if (ht > .3) {
        float du = 2.5 / (2. * R.z);
        float sl = (textureLod(uCapT, vec2(u + du, row), 0.).r - textureLod(uCapT, vec2(u - du, row), 0.).r) * tall / 5.;
        ht += (textureLod(uNoise, vec2(q.x / 31. + fi * .3, .4), 0.).r - .5) * min(ht * .25, 1.6);   // its own small lumps
        cap = (1. - smoothstep(ht - .7, ht + .5, d)) * smoothstep(-2.2 - ht * .06, -.6, d + (textureLod(uNoise, vec2(q.x / 17., .8), 0.).r - .5) * 2.4);
        float y = clamp(d / ht, 0., 1.);                      // 0 on the pane .. 1 the crest
        float ny = mix(.35, -1., smoothstep(0., .85, y));     // rounded: it tucks in at the foot, faces up at the crest
        capN = normalize(vec3(-sl * 1.3 * smoothstep(.2, 1., y) + gn.x * .4, ny, mix(1., .35, y)));
        capThin = 1. - smoothstep(1., 9., ht - d);
      }
      if (d < 0.) capSh = min(ht / 6., 1.) * upw * (1. - smoothstep(0., 8., -d)) * .16;
    }
#endif
  }
#endif

  // presence (op) materializes the glass: it covers early and its refraction ramps in with op (Liquid Glass: "materialize, not fade")
  float inside = hit >= 0 ? smoothstep(.75, -.75, sd) * smoothstep(0., .4, op) : 0.;

  vec3 win = vec3(0.);
  if (inside < .999) win = world(p, 0.) * (1. - min(shadow, .32)) * (1. - uDim * .38); // a dialog is open: the window steps back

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
    float frost = min(1., mix(.06, .36, uFrost) * mix(.25, 1., smoothstep(.15, .9, depth)) + .08 * th + uSolid) * smoothstep(0., .9, op); // the lens band stays clear, so the bend shows
    vec2 od = normalize(off + 1e-4) * spread;
    float rl = .3 + 2.2 * bendEdge * bendEdge; // crisp through the face, softly blurred where the rim bends (no streaks)
    vec3 sh = vec3(world(p + off * .99 - od, rl).r, world(p + off, rl).g, world(p + off * 1.01 + od, rl).b);
    vec3 bl = vec3(frosted(p + off * .98 - od).r, frosted(p + off).g, frosted(p + off * 1.02 + od).b);
    vec3 c = mix(sh, bl, frost);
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
    glass = c;
  }

  vec3 col = mix(win, glass, inside);
  col *= 1. - capSh;

  // ---- numbers of glass (glyphs.js): the same lens, cut in the shape of a digit. Its body is
  // tinted with the number's own colour; two fine lines of light follow the bevel, with a dark
  // one between them, and soft reflections run through the face.
  int gi = -1;
  for (int i = 0; i < ${GLYPHS}; i++) {
    if (i >= uNumN) break;
    vec2 l = (p - uNumR[i].xy) / uNumR[i].zw;
    if (uNumC[i].a > .004 && min(l.x, l.y) >= 0. && max(l.x, l.y) <= 1.) gi = i;
  }
  if (gi >= 0) {
    vec4 R = uNumR[gi], A = uNumA[gi], C = uNumC[gi];
    vec2 l = (p - R.xy) / R.zw;
    vec2 px = (A.zw - A.xy) / R.zw, a = A.xy + l * (A.zw - A.xy);  // uv per CSS px
    float s = textureLod(uNumT, a, 0.).r;
    float drop = textureLod(uNumT, a - vec2(0., 2.5) * px, 0.).r;
    float cov = smoothstep(-.5, .5, s);
    col *= 1. - .3 * smoothstep(-6., .5, drop) * (1. - cov) * C.a;
    if (cov > 0.) {
    vec2 e = vec2(.9, 0.);
    vec2 gr = vec2(textureLod(uNumT, a + e * px, 0.).r - textureLod(uNumT, a - e * px, 0.).r, textureLod(uNumT, a + e.yx * px, 0.).r - textureLod(uNumT, a - e.yx * px, 0.).r) / 1.8;
    float bw = clamp(uNumS[gi] * .075, 3.2, 8.), d = clamp(s / bw, 0., 1.);
    float hgt = sqrt(1. - (1. - d) * (1. - d)), tilt = (1. - d) * smoothstep(0., .4, length(gr));
    vec2 on = -normalize(gr + 1e-5);                                          // outward
    vec3 N = normalize(vec3(on * tilt * 1.5, 1.));
    vec2 off = -on * (1. - hgt) * bw * 3.2;                                   // the rim pulls the view in
    vec3 c = vec3(world(p + off * .9, 1.).r, world(p + off, 1.).g, world(p + off * 1.1, 1.).b);
    c = mix(c, frosted(p + off), .35);
    c = mix(c * mix(vec3(1.), C.rgb, .75), C.rgb, mix(.6, .74, dot(C.rgb, LUM)));                       // tinted glass
    vec2 ld = normalize(vec2(-.45, -.9));
    if (uPtr.z > .001) ld = normalize(mix(ld, normalize(uPtr.xy - p + 1e-3), uPtr.z * .6));
    float face = dot(on, ld);
    // what it reflects: soft bands, sliding as the light moves
    float fl = textureLod(uNoise, p / vec2(150., 210.) + N.xy * .16 + vec2(0., t * .006), 0.).r;
    c += (smoothstep(.42, .72, fl) - .4) * .2;
    c *= 1. - mix(.36, .2, dot(C.rgb, LUM)) * smoothstep(0., .3, d) * (1. - smoothstep(.45, 1., d));     // the shaded slope
    float outer = exp(-pow((s - .9) / .75, 2.)) * (.22 + .78 * pow(abs(face), 1.4));
    float inner = exp(-pow((s - bw) / .8, 2.)) * (.1 + .5 * max(-face, 0.) + .22 * max(face, 0.)) * smoothstep(.0, .5, length(gr));
    float spec = pow(max(dot(N, normalize(vec3(ld * .9, 1.))), 0.), 40.) * tilt * .5;
    c += (1. - c) * min(outer * .95 + inner + spec, 1.);
    c += uFlash * .35 * outer;
    col = mix(col, c, cov * C.a);
    }
  }

#if F_RAIN
  if (water > .002) {
    vec3 c = frosted(p + vec2(0., -26.)) * 1.03 + .05 * (1. - uNight * .6);
    col = mix(col, c, water * .72);
  }
#endif
#if F_CAP
  if (cap > .001) col = mix(col, snowLit(p, capN, capThin), cap);
  int ci = -1; float best = 1e5;
  for (int i = 0; i < ${CLUMPS}; i++) {
    if (i >= uClumpN) break;
    float dl = length(p - uClump[i].xy) - uClump[i].z;
    if (dl < best) { best = dl; ci = i; }
  }
  if (ci >= 0) {
    vec4 C = uClump[ci]; vec2 d = p - C.xy; float dl = length(d);
    if (dl < C.z * 2.6 + 2.) {
      float r = C.z * (.15 + 1.2 * textureLod(uNoise, d / (C.z * 12.) + float(ci) * .21, 0.).r); // a broken lump, not a ball
      col = mix(col, light(vec3(.97), 0.), smoothstep(C.z * 2.6, 0., dl) * .35 * C.w); // powder around it
      col = mix(col, snowLit(d + float(ci) * 9., normalize(vec3(d / max(r, .5) * .7 - vec2(0., .35), .8)), .4), smoothstep(r + .7, r - .7, dl) * min(C.w * 1.6, 1.));
    }
  }
#endif
  o = vec4(col + dither(), 1.);
}`;
