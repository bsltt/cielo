// Pure functions shared by the service worker and the dashboard: merging both
// sources, what counts, grade math, priority and date labels. No chrome.* here.
export const HOUR = 36e5;
export const DAY = 864e5;

export const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

// Class period tags, as Canvas and Skyward write them: "(Period 7)", "(Per 3)", "(P4)", "- Period 2".
export const PERIOD = /\s*(?:\((?:period|per\.?|p)\s*[\w-]*\)|-\s*period\s*\w+)\s*/gi;

// "COMPUTER SYSTEMS 1-OGDEN" (Canvas) and "COMPUTER SYSTEMS 1 (Period 7)" (Skyward)
// both become "COMPUTER SYSTEMS 1", so the two sources line up.
export function cleanCourse(name, teachers = []) {
  let s = (name || '').replace(PERIOD, ' ').trim();
  for (const t of teachers) {
    const last = (t || '').trim().split(/\s+/).pop();
    if (last && last.length > 1) s = s.replace(new RegExp(`\\s*[-–—]\\s*(?:\\S+\\.?\\s+)?\\S*${last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  }
  return s.replace(/\s+/g, ' ').trim();
}

// Title case for ALL-CAPS course names, keeping short codes (US, IT, 11) as they are.
export function niceCourse(s) {
  s = (s || '').replace(PERIOD, ' ').replace(/\s+/g, ' ').trim(); // a period tag says nothing on screen
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])([a-z]*)/g, (w, a, b) => (w.length <= 2 ? w.toUpperCase() : a.toUpperCase() + b));
}

// How alike two names are, 0..1, by their words. Numbers must agree ("Session 5" is never
// "Session 6"), and the shorter name has to sit inside the longer one (Skyward cuts long titles).
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'to', 'in', 'for', 'on', 'y', 'de', 'la', 'el', 'en']);
const words = (s) => norm(s).split(' ').filter((w) => w && !SMALL.has(w));
export function likeness(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  if (x.join(' ') === y.join(' ')) return 1;
  const num = (w) => w.filter((t) => /\d/.test(t)).sort().join(' ');
  if (num(x) !== num(y)) return 0;
  const [small, big] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  // a word Skyward cut short ("Transcr") still counts as the whole word ("Transcript")
  const bigs = [...big];
  const hit = small.filter((t) => big.has(t) || (t.length >= 3 && bigs.some((u) => u.startsWith(t) || (u.length >= 3 && t.startsWith(u))))).length;
  if (small.length < 2) return hit && big.size <= 2 ? 0.8 : 0; // "Biology" / "Biology Honors"
  return (hit / small.length) * (0.85 + 0.15 * (small.length / big.size));
}

// One list from both sources. Each Skyward row goes to the Canvas item that matches it best
// (same class, most alike title); the rest stay as Skyward items, wearing the Canvas class
// name and color when the class is known.
export function mergeSources(canvas, skyward) {
  // one assignment, one row: a quiz or graded discussion comes from Canvas twice (its /quizzes/
  // link in the planner, its /assignments/ link in missing work); data saved before 1.3.19 or
  // carried to the phone may still hold both
  const byId = new Map(), items = [];
  for (const i of canvas?.items || []) {
    const id = i.assignmentId && String(i.assignmentId), twin = id && byId.get(id);
    if (twin) { if (i.status === 'missing' && !isFinished(twin)) twin.status = 'missing'; continue; }
    const it = { ...i, sources: i.sources || ['canvas'] }; // the phone's list arrives already merged
    if (id) byId.set(id, it);
    items.push(it);
  }
  const courses = canvas?.courses || [];
  const courseFor = (name) => {
    let best = null, top = 0.7;
    for (const c of courses) { const l = likeness(c.name, name); if (l > top) { top = l; best = c; } }
    return best;
  };
  const taken = new Set();
  // data saved before 1.3.26 can hold a Skyward row twice (two grids of the gradebook)
  const sky = [...new Map((skyward?.items || []).map((i) => [i.key, i])).values()];
  for (const s0 of sky) {
    const s = { ...s0, course: cleanCourse(s0.course) }; // a period tag is not part of the name (its number would block the match)
    const c = courseFor(s.course);
    let hit = null, top = 0.75;
    const day = (d) => (d ? new Date(d).toDateString() : '');
    for (const i of items) {
      if (taken.has(i) || !(c ? i.courseId === c.id : likeness(i.course, s.course) > 0.7)) continue;
      // same class and due the same day is strong evidence on its own: a looser title will do
      const l = likeness(i.title, s.title) + (s.due && day(i.due) === day(s.due) ? 0.3 : 0);
      if (l > top) { top = l; hit = i; }
    }
    // Skyward and Canvas can name the class very differently ("COMP SYS 1", "Computer Systems I"):
    // a title that is all but the same, due the same day, is the same work whatever the class says
    if (!hit && s.due) for (const i of items) {
      if (taken.has(i) || day(i.due) !== day(s.due)) continue;
      const l = likeness(i.title, s.title);
      if (l >= 0.9 && l > top) { top = l; hit = i; }
    }
    if (hit) {
      taken.add(hit);
      hit.sources = ['canvas', 'skyward'];
      // Skyward is the grade of record, but it lags: a Canvas submission or grade is newer.
      if (hit.status !== 'submitted' && hit.status !== 'graded') hit.status = 'missing';
      hit.due ||= s.due;
      hit.absent = !!s.absent;
      hit.skyLate = hit.status === 'submitted'; // Skyward still says missing: it catches up once it is graded
      hit.category ||= s.category;
    } else {
      items.push({ ...s, sources: ['skyward'], ...(c ? { course: c.name, courseId: c.id, color: s.color || c.color } : {}) });
    }
  }
  return items;
}

// What you can actually act on.
//  none   = nothing to turn in (attendance, participation, check-ins): the teacher enters it
//  paper  = done in class on paper
//  tool   = done in an outside tool (TestOut, Desmos…) that reports back to Canvas
//  submit = you upload / type / take it in Canvas
export function kindOf(it) {
  const t = it.types || [];
  if (t.length && t.every((x) => x === 'none' || x === 'not_graded')) return 'none';
  if (t.includes('on_paper')) return 'paper';
  if (t.length && t.every((x) => x === 'external_tool')) return 'tool';
  return 'submit';
}

export const visibleItems = (items, { hidden = {}, hideAbsent = true, hidePassive = true } = {}) =>
  items.filter((i) => !hidden[i.key] && !(hideAbsent && i.absent) && !(hidePassive && kindOf(i) === 'none'));

// ---------- grade math ----------
// Canvas "current score": only graded work counts. Weighted courses average the
// groups by weight (skipping empty groups); if every weight is 0, plain points.
// Drop-lowest rules are ignored, so results are close but not exact.
export function courseGrade(model, overrides) {
  if (!model) return null;
  let wsum = 0, acc = 0, earnedAll = 0, possAll = 0;
  for (const g of model.groups) {
    let e = 0, p = 0;
    for (const [id, pts, score, flags] of g.a) {
      if (flags & 3 || !(pts > 0)) continue;
      const s = overrides && id in overrides ? overrides[id] : score;
      if (s == null) continue;
      e += s; p += pts;
    }
    earnedAll += e; possAll += p;
    if (p > 0 && g.w > 0) { wsum += g.w; acc += (g.w * e) / p; }
  }
  if (model.weighted !== false && wsum > 0) return (acc / wsum) * 100;
  return possAll ? (earnedAll / possAll) * 100 : null;
}

const pointsOf = (model, id) => {
  for (const g of model.groups) for (const a of g.a) if (a[0] === id) return a[1];
  return null;
};

// How much one item matters:
//  missing  -> what turning it in now adds (full credit vs the zero it counts as)
//  upcoming -> its share of the final grade (its points within its weighted group)
export function impactOf(it, models) {
  const model = models?.[it.courseId];
  if (!model || !it.assignmentId) return null;
  const pts = pointsOf(model, it.assignmentId);
  if (!(pts > 0)) return null;
  let d;
  if (it.status === 'missing') {
    d = (courseGrade(model, { [it.assignmentId]: pts }) ?? 0) - (courseGrade(model, { [it.assignmentId]: 0 }) ?? 0);
  } else {
    const total = (g) => g.a.reduce((n, [, p, , f]) => n + (f & 3 ? 0 : p), 0);
    const weighted = model.weighted !== false && model.groups.some((g) => g.w > 0 && total(g) > 0);
    const wsum = model.groups.reduce((n, g) => n + (g.w > 0 && total(g) > 0 ? g.w : 0), 0);
    const all = model.groups.reduce((n, g) => n + total(g), 0);
    const g = model.groups.find((x) => x.a.some((a) => a[0] === it.assignmentId));
    d = weighted ? (g.w / wsum) * (pts / total(g)) * 100 : (pts / all) * 100;
  }
  return d > 0.05 ? d : null;
}

// Per course: grade now and grade if every visible missing item were turned in.
export function courseOutlook(courses, models, items) {
  return (courses || []).map((c) => {
    const model = models?.[c.id];
    const now = c.score ?? courseGrade(model);
    const over = {};
    for (const it of items) {
      if (it.courseId !== c.id || it.status !== 'missing' || !it.assignmentId) continue;
      const pts = model && pointsOf(model, it.assignmentId);
      if (pts > 0) over[it.assignmentId] = pts;
    }
    const calcNow = courseGrade(model), calcIf = courseGrade(model, over);
    const gain = calcNow != null && calcIf != null ? calcIf - calcNow : 0;
    return { ...c, now, potential: now != null ? Math.min(100, now + Math.max(0, gain)) : null, gain: Math.max(0, gain), missing: Object.keys(over).length };
  }).filter((c) => c.now != null);
}

// ---------- grouping ----------
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const time = (it) => (it.due ? new Date(it.due).getTime() : null);

// Canvas says it is finished (turned in, graded, excused or checked off in the planner).
export const isFinished = (it) => it.status === 'done' || it.status === 'submitted' || it.status === 'graded';
// Canvas still lists missing work from past school years; anything over 120 days late is ignored.
const isStale = (it, now) => time(it) != null && now - time(it) > 120 * DAY;

export function bucket(it, now, done) {
  if (done?.[it.key] || isFinished(it)) return 'done';
  if (it.status === 'missing') return 'missing';
  const t = time(it);
  if (t == null) return 'nodate';
  const today = startOfDay(now);
  if (t < today) return 'missing'; // due before today and not turned in: late, whatever the source called it
  if (t < today + DAY) return 'today';
  if (t < today + 2 * DAY) return 'tomorrow';
  if (t < today + 7 * DAY) return 'week';
  return 'later';
}

// Missing work: biggest grade gain first, recent before old, Skyward flag counts extra.
export function priority(it, now) {
  const t = time(it);
  const daysLate = t ? (now - t) / DAY : 7;
  const gain = it.impact ?? Math.min(it.points ?? 10, 100) / 25;
  return gain * 10 - Math.min(daysLate, 30) * 0.4 + (it.sources?.includes('skyward') ? 2 : 0);
}

export const GROUPS = ['missing', 'today', 'tomorrow', 'week', 'later', 'nodate', 'done'];

export function groupItems(items, now, done) {
  const by = Object.fromEntries(GROUPS.map((g) => [g, []]));
  for (const it of items) {
    const b = bucket(it, now, done);
    if (b === 'missing' && isStale(it, now)) continue;
    by[b].push(it);
  }
  by.missing.sort((a, b) => priority(b, now) - priority(a, now));
  for (const g of ['today', 'tomorrow', 'week', 'later']) by[g].sort((a, b) => time(a) - time(b));
  by.done = by.done.filter((i) => !time(i) || now - time(i) < 10 * DAY).sort((a, b) => (time(b) || 0) - (time(a) || 0));
  return by;
}

// Badge: the same count the dashboard's headline shows (missing + due today), so the two never disagree.
export function urgentCount(items, now, done) {
  return items.filter((it) => {
    const b = bucket(it, now, done);
    return b === 'missing' ? !isStale(it, now) : b === 'today';
  }).length;
}

// Next 7 days, for the week strip.
export function weekLoad(items, now, done) {
  const today = startOfDay(now);
  return Array.from({ length: 7 }, (_, i) => {
    const from = today + i * DAY, to = from + DAY;
    const due = items.filter((it) => bucket(it, now, done) !== 'done' && time(it) >= from && time(it) < to);
    return { day: from, n: due.length, items: due };
  });
}

// ---------- labels ----------
const clock = (d) => {
  const h = d.getHours(), m = d.getMinutes();
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}`;
};

export function dueLabel(due, now, lang) {
  const es = lang === 'es';
  if (!due) return es ? 'sin fecha' : 'no date';
  const d = new Date(due), t = d.getTime(), diff = t - now;
  if (diff < 0) {
    const a = -diff;
    if (a < HOUR) { const n = Math.max(1, Math.round(a / 6e4)); return es ? `hace ${n} min` : `${n}m ago`; }
    if (a < DAY) { const n = Math.round(a / HOUR); return es ? `hace ${n} h` : `${n}h ago`; }
    const n = Math.round(a / DAY);
    if (n === 1) return es ? 'ayer' : 'yesterday';
    return es ? `hace ${n} días` : `${n} days ago`;
  }
  if (diff < HOUR) { const n = Math.max(1, Math.round(diff / 6e4)); return es ? `en ${n} min` : `in ${n}m`; }
  const today = startOfDay(now);
  if (t < today + DAY) return `${es ? 'hoy' : 'today'} ${clock(d)}`;
  if (t < today + 2 * DAY) return `${es ? 'mañana' : 'tomorrow'} ${clock(d)}`;
  if (t < today + 7 * DAY) return `${d.toLocaleDateString(lang, { weekday: 'long' })} ${clock(d)}`;
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'short' }).replace('.', '');
}

export function agoLabel(ts, now, lang) {
  const es = lang === 'es';
  if (!ts) return es ? 'nunca' : 'never';
  const a = now - ts;
  if (a < 6e4) return es ? 'justo ahora' : 'just now';
  if (a < HOUR) { const n = Math.round(a / 6e4); return es ? `hace ${n} min` : `${n} min ago`; }
  if (a < DAY) { const n = Math.round(a / HOUR); return es ? `hace ${n} h` : `${n} h ago`; }
  const n = Math.round(a / DAY);
  return es ? `hace ${n} d` : `${n} d ago`;
}
