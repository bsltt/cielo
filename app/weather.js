// The real weather where you are, for the "Real" effect. Free services without an account:
// the city you typed goes to a geocoder once, then only its rounded coordinates go to the
// forecast, every 20 minutes while the page is open. Nothing else.
// Open-Meteo first; some networks (schools) block it, so MET Norway (Yr) stands in, and the
// one that answered is remembered so the next look goes straight to it.
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const GEO2 = 'https://nominatim.openstreetmap.org/search';
const API = 'https://api.open-meteo.com/v1/forecast';
const MET = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const EVERY = 20 * 60e3, RETRY = 2 * 60e3;
// a slow or blocked network never leaves the status line stuck on "getting the weather"
const get = (url, ms = 6000) => fetch(url, { signal: AbortSignal.timeout(ms), credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
const round = (x) => +(+x).toFixed(2); // two decimals is about a kilometre: enough, no more

export async function findCity(name, lang = 'es') {
  const q = encodeURIComponent(name.trim());
  try {
    const c = (await get(`${GEO}?count=1&language=${lang}&name=${q}`)).results?.[0];
    if (c) return { name: [c.name, c.admin1].filter(Boolean).join(', '), lat: round(c.latitude), lon: round(c.longitude) };
  } catch {}
  const c = (await get(`${GEO2}?format=jsonv2&limit=1&addressdetails=1&accept-language=${lang}&q=${q}`))[0];
  if (!c) return null;
  const a = c.address || {};
  return { name: [a.city || a.town || a.village || c.name, a.state].filter(Boolean).join(', '), lat: round(c.lat), lon: round(c.lon) };
}

// Sunrise and sunset for a day at a place (NOAA's short form, good to a minute or two).
export function sunTimes(lat, lon, date = new Date()) {
  const rad = Math.PI / 180, day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const n = Math.ceil((day - Date.UTC(2000, 0, 1, 12)) / 864e5) + .0008 - lon / 360;
  const M = (357.5291 + .98560028 * n) % 360;
  const C = 1.9148 * Math.sin(M * rad) + .02 * Math.sin(2 * M * rad) + .0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const noon = 2451545 + n + .0053 * Math.sin(M * rad) - .0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.44 * rad));
  const cosH = (Math.sin(-.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (cosH > 1 || cosH < -1) return null; // polar day or night
  const H = Math.acos(cosH) / rad / 360, ms = (jd) => (jd - 2440587.5) * 864e5;
  return { rise: ms(noon - H), set: ms(noon + H) };
}

// the place's own calendar day (not UTC's): near midnight far from Greenwich they differ
const localSun = (place) => sunTimes(place.lat, place.lon, new Date(Date.now() + place.lon / 360 * 864e5));

// MET Norway's symbols → the WMO codes the rest of this file speaks
const SYM = { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45, lightrain: 61, rain: 63, heavyrain: 65, lightrainshowers: 80, rainshowers: 81, heavyrainshowers: 82,
  lightsleet: 66, sleet: 66, heavysleet: 67, lightsleetshowers: 66, sleetshowers: 66, heavysleetshowers: 67, lightsnow: 71, snow: 73, heavysnow: 75, lightsnowshowers: 85, snowshowers: 85, heavysnowshowers: 86 };
async function fromMet(place) {
  const j = await get(`${MET}?lat=${place.lat}&lon=${place.lon}`, 8000);
  const now = Date.now(), ts = j.properties.timeseries;
  const step = ts.find((s) => Date.parse(s.time) + 36e5 > now) || ts[0];
  const d = step.data.instant.details, nx = step.data.next_1_hours || step.data.next_6_hours;
  const sym = nx?.summary?.symbol_code || 'cloudy', base = sym.replace(/_(day|night|polartwilight)$/, '');
  const code = base.includes('thunder') ? 95 : SYM[base] ?? 3;
  const sun = localSun(place);
  const isDay = sym.endsWith('_night') ? 0 : sym.endsWith('_day') ? 1 : sun ? +(now > sun.rise && now < sun.set) : 1;
  return { weather_code: code, precipitation: nx?.details?.precipitation_amount ?? 0, cloud_cover: d.cloud_area_fraction, wind_speed_10m: (d.wind_speed || 0) * 3.6, is_day: isDay, temperature_2m: d.air_temperature };
}
async function fromOpenMeteo(place) {
  const j = await get(`${API}?latitude=${place.lat}&longitude=${place.lon}&current=weather_code,precipitation,cloud_cover,wind_speed_10m,is_day,temperature_2m&timezone=auto&forecast_days=1`);
  return j.current;
}
async function fetchNow(place) {
  const { wxSrc = 'om' } = await chrome.storage.local.get('wxSrc');
  const order = wxSrc === 'met' ? ['met', 'om'] : ['om', 'met'];
  let err;
  for (const k of order) {
    try { const cur = await (k === 'met' ? fromMet : fromOpenMeteo)(place); if (k !== wxSrc) chrome.storage.local.set({ wxSrc: k }); return cur; } catch (e) { err = e; }
  }
  throw err;
}

// WMO weather codes → the scene's ingredients. Intensity follows the measured rain (mm/h).
export function mix(cur, now = new Date()) {
  const code = cur.weather_code, mm = cur.precipitation || 0, cloud = (cur.cloud_cover ?? 50) / 100;
  const wind = Math.min(1, (cur.wind_speed_10m || 0) / 45);
  let fx = 'clouds', o = {};
  if ([95, 96, 99].includes(code)) { fx = 'storm'; o = { rain: 1.45, storm: 1 }; }
  else if ([51, 53, 55, 56, 57].includes(code)) { fx = 'drizzle'; o = { rain: .35 + .1 * (code - 51) / 2 }; }
  else if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    fx = 'rain';
    const heavy = [65, 67, 82].includes(code) || mm > 4, light = [61, 66, 80].includes(code) && mm < 1;
    o = { rain: heavy ? 1.3 : light ? .6 : 1 };
  } else if ([71, 73, 75, 77, 85, 86].includes(code)) { fx = 'snow'; o = { snow: [75, 86].includes(code) ? 1 : .75 }; }
  else if ([45, 48].includes(code)) { fx = 'fog'; o = { fog: 1 }; }
  else if (code === 0 || code === 1) { fx = 'clear'; o = { sun: code === 0 ? 1 : .7 }; }
  // light: night, and the hour around sunrise and sunset
  const day = cur.is_day !== 0;
  const sr = cur.sunrise ?? null, ss = cur.sunset ?? null, t = now.getTime();
  const near = (x) => (x ? Math.max(0, 1 - Math.abs(t - x) / 60 / 60e3) : 0); // within an hour
  const dusk = Math.max(near(sr), near(ss));
  const kind = fx === 'rain' ? (o.rain >= 1.3 ? 'heavy' : o.rain <= .6 ? 'light' : 'rain') : code === 2 ? 'partly' : fx;
  return { fx, kind, cloud: Math.max(o.storm ? .95 : 0, cloud * (fx === 'clear' ? .4 : 1)), wind, ...o, night: day ? 0 : 1 - dusk * .6, dusk, sun: day ? (o.sun || 0) * (1 - cloud * .7) : 0, code, temp: cur.temperature_2m };
}

export function startWeather(place, onMix) {
  let timer = 0, stopped = false, told = false;
  async function tick() {
    if (stopped || !place) return;
    try {
      const { wx } = await chrome.storage.local.get('wx');
      let cur = wx && wx.key === `${place.lat},${place.lon}` && Date.now() - wx.at < EVERY ? wx.cur : null;
      if (!cur) {
        // the last one we had (up to 6 h old) shows at once, so the page never opens in one weather and changes to another
        if (!told && wx && wx.key === `${place.lat},${place.lon}` && Date.now() - wx.at < 6 * 36e5) { const s = localSun(place); onMix(mix({ ...wx.cur, sunrise: s?.rise, sunset: s?.set }), wx.cur); }
        cur = await fetchNow(place);
        await chrome.storage.local.set({ wx: { key: `${place.lat},${place.lon}`, at: Date.now(), cur } });
      }
      const sun = localSun(place); // computed here: no extra request, any source
      if (stopped) return;
      timer = setTimeout(tick, EVERY);
      var out = [mix({ ...cur, sunrise: sun?.rise, sunset: sun?.set }), cur];
    } catch (e) {
      if (stopped) return;
      timer = setTimeout(tick, RETRY); // offline: try again soon
      out = [null, null, e];
    }
    told = true;
    onMix(...out); // outside the try: a throwing handler is not "offline"
  }
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}

// what the status line says: "lluvia ligera" / "light rain"
const WORDS = {
  es: { clear: 'despejado', partly: 'poco nuboso', clouds: 'nublado', drizzle: 'llovizna', rain: 'lluvia', heavy: 'lluvia fuerte', light: 'lluvia ligera', storm: 'tormenta', snow: 'nieve', fog: 'niebla' },
  en: { clear: 'clear', partly: 'partly cloudy', clouds: 'cloudy', drizzle: 'drizzle', rain: 'rain', heavy: 'heavy rain', light: 'light rain', storm: 'storm', snow: 'snow', fog: 'fog' },
};
export function describe(m, lang = 'es') {
  const w = WORDS[lang] || WORDS.es;
  if (!m) return '';
  // Fahrenheit where people read it (the US and a few others), Celsius everywhere else
  const f = /-(US|LR|MM|BS|BZ|KY|PW)\b/.test(navigator.language || '');
  const temp = m.temp == null ? '' : f ? `, ${Math.round(m.temp * 1.8 + 32)} °F` : `, ${Math.round(m.temp)} °C`;
  return `${w[m.kind] || w.clouds}${temp}`;
}
