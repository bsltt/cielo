// Liquid glass for the CSS panes and controls: an SVG displacement filter that bends what is
// behind an element's rim in toward its middle, with the same bevel scene.js uses in WebGL
// (after liquid-glass, Bilal Abdullah Gürşen, MIT: t = depth^(1/1.4), h = sqrt(1-(1-t)^2),
// bend = (1-h)^1.6). The map is stretched to each element's box: red bends x, green bends y,
// mid-grey leaves the middle alone. The pull is inward, so every sample stays inside the box
// (an outward one reads past the edge and paints a grey fringe).
//   #lg   panes and dialogs: a narrow band along the rim
//   #lgs  small controls: a wide band, so a button magnifies like a drop
export function installLens() {
  // WebKit (every iPhone browser) answers yes to url() in backdrop-filter but then drops the
  // whole filter, blur included: the pane went see-through. Only Blink draws it.
  if (document.getElementById('lg') || !CSS.supports('backdrop-filter', 'url(#lg)') || !navigator.userAgentData) return false;
  const bendAt = (depth) => { const t = depth ** (1 / 1.4); return (1 - Math.sqrt(Math.max(0, 1 - (1 - t) ** 2))) ** 1.6; };
  const hex = (v, dir) => { const n = Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'); return dir === 'x' ? `#${n}0000` : `#00${n}00`; };
  const SAMPLES = [0, .03, .08, .15, .25, .4, .6, .8, 1];
  const ramp = (dir, band) => {
    const stops = [];
    for (const s of SAMPLES) stops.push([s * band, .5 + .5 * bendAt(s)]);            // near edge: sample inward (+)
    for (const s of [...SAMPLES].reverse()) stops.push([1 - s * band, .5 - .5 * bendAt(s)]); // far edge: sample inward (-)
    return `<linearGradient id="${dir}" x1="0" y1="0" x2="${dir === 'x' ? 1 : 0}" y2="${dir === 'y' ? 1 : 0}">${stops.map(([o, v]) => `<stop offset="${o.toFixed(4)}" stop-color="${hex(v, dir)}"/>`).join('')}</linearGradient>`;
  };
  const filter = (id, band, scale) => {
    const map = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 1 1" preserveAspectRatio="none"><defs>${ramp('x', band)}${ramp('y', band)}</defs>
      <rect width="1" height="1" fill="url(#x)"/><rect width="1" height="1" fill="url(#y)" style="mix-blend-mode:screen"/></svg>`;
    return `<filter id="${id}" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
      <feImage href="data:image/svg+xml,${encodeURIComponent(map)}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="m"/>
      <feDisplacementMap in="SourceGraphic" in2="m" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  svg.innerHTML = filter('lg', .12, .08) + filter('lgs', .42, .16);
  document.body.append(svg);
  document.documentElement.classList.add('lens');
  return true;
}
