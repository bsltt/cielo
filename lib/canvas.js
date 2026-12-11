// Canvas through its official REST API, using the session you already have in
// Chrome (Google login). GET requests only.
import { cleanCourse, DAY } from './model.js';

export class AuthError extends Error {}

async function api(base, path) {
  let url = base + path;
  let out = [];
  for (let page = 0; url && page < 20; page++) {
    // a request that hangs (captive wifi, a sleeping laptop) would hold every later sync: 20 s at most
    const r = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20e3) });
    if (r.status === 401 || r.status === 403) throw new AuthError('auth');
    if (!r.ok) throw new Error(`Canvas ${r.status}`);
    let data;
    try { data = JSON.parse((await r.text()).replace(/^while\(1\);/, '')); }
    catch { throw new AuthError('auth'); } // a login page came back instead of JSON
    if (!Array.isArray(data)) return data;
    out = out.concat(data);
    url = (r.headers.get('Link') || '').match(/<([^>]+)>;\s*rel="next"/)?.[1];
  }
  return out;
}

const SKIP = new Set(['announcement', 'calendar_event', 'assessment_request']);
const GROUPS_TTL = 10 * 60e3; // grade math refreshes every 10 min, or sooner when something changes

// Assignment groups = the real grade weights (Test 50%, Attendance 10%…) plus every
// score, compacted to [assignmentId, pointsPossible, score|null, flags] per assignment.
// flags: 1 = excused, 2 = omitted from final grade.
async function fetchModels(base, courseIds) {
  const models = {}, types = {};
  await Promise.all(courseIds.map(async (id) => {
    const groups = await api(base, `/api/v1/courses/${id}/assignment_groups?include[]=assignments&include[]=submission&per_page=100`).catch(() => null);
    if (!groups) return;
    models[id] = {
      groups: groups.map((g) => ({
        w: g.group_weight || 0,
        a: (g.assignments || []).map((a) => {
          types[a.id] = a.submission_types || [];
          const s = a.submission || {};
          return [a.id, a.points_possible || 0, s.excused ? null : (s.score ?? null), (s.excused ? 1 : 0) | (a.omit_from_final_grade ? 2 : 0)];
        }),
      })),
    };
  }));
  return { models, types };
}

// onItems (optional) gets the list as soon as it is known, before the slower grade
// math, so the dashboard can show it right away.
export async function fetchCanvas(base, prev = null, now = Date.now(), onItems = null) {
  const abs = (u) => (!u ? null : u.startsWith('http') ? u : base + u);
  const start = new Date(now - 28 * DAY).toISOString();
  const end = new Date(now + 45 * DAY).toISOString();

  const [courses, colors, planner, missing] = await Promise.all([
    api(base, '/api/v1/courses?enrollment_state=active&include[]=total_scores&include[]=teachers&per_page=100'),
    api(base, '/api/v1/users/self/colors').catch(() => ({})),
    api(base, `/api/v1/planner/items?start_date=${start}&end_date=${end}&per_page=100`),
    api(base, '/api/v1/users/self/missing_submissions?filter[]=submittable&include[]=planner_overrides&per_page=100'),
  ]);

  const byId = {};
  const courseList = [];
  for (const c of courses) {
    if (!c?.name || c.access_restricted_by_date) continue;
    const name = cleanCourse(c.name, (c.teachers || []).map((t) => t.display_name));
    const color = colors?.custom_colors?.[`course_${c.id}`] || null;
    byId[c.id] = { name, color };
    const e = (c.enrollments || []).find((x) => x.type === 'student') || {};
    courseList.push({
      id: c.id, name, color, weighted: !!c.apply_assignment_group_weights,
      score: e.computed_current_score ?? null,
      grade: e.computed_current_grade ?? null,
      url: `${base}/courses/${c.id}/grades`,
    });
  }

  const items = new Map();
  for (const p of planner) {
    if (SKIP.has(p.plannable_type)) continue;
    const pl = p.plannable || {};
    const s = p.submissions || null;
    const due = pl.due_at || pl.todo_date || p.plannable_date || null;
    const late = due && new Date(due).getTime() < now;
    // Order matters: Canvas marks a missing zero as graded:true AND missing:true,
    // and a planner checkmark does not make missing work go away.
    let status = 'todo';
    if (s?.excused) status = 'done';
    else if (s?.missing) status = 'missing';
    else if (s?.redo_request) status = late ? 'missing' : 'todo'; // the teacher asked for it again
    else if (p.planner_override?.marked_complete) status = 'done';
    else if (s?.graded) status = 'graded';
    else if (s?.submitted) status = 'submitted';
    else if (late) continue; // past due but not called missing (optional retakes, pages)
    const url = abs(p.html_url);
    const key = url || `canvas:${p.plannable_type}:${p.plannable_id}`;
    const course = byId[p.course_id];
    items.set(key, {
      key, src: 'canvas', status, due, url,
      title: (pl.title || pl.name || '—').trim(),
      course: course?.name || cleanCourse(p.context_name || ''),
      courseId: p.course_id || null,
      assignmentId: p.plannable_type === 'assignment' ? p.plannable_id : pl.assignment_id || null,
      color: course?.color || null,
      points: pl.points_possible ?? null,
    });
  }
  // A quiz or graded discussion is one assignment with two links (/quizzes/3 in the planner,
  // /assignments/9 here): match by assignment id first, so it is never listed twice.
  const byAssignment = new Map([...items.values()].filter((i) => i.assignmentId).map((i) => [String(i.assignmentId), i.key]));
  for (const a of missing) {
    const url = abs(a.html_url);
    const key = byAssignment.get(String(a.id)) || url || `canvas:assignment:${a.id}`;
    const old = items.get(key);
    if (old && (old.status === 'submitted' || old.status === 'graded')) continue;
    const course = byId[a.course_id];
    items.set(key, {
      ...(old || {}),
      key, src: 'canvas', status: 'missing', url: old?.url || url,
      due: a.due_at || old?.due || null,
      title: (a.name || old?.title || '—').trim(),
      course: course?.name || old?.course || '',
      courseId: a.course_id, assignmentId: a.id,
      color: course?.color || null,
      points: a.points_possible ?? old?.points ?? null,
      types: a.submission_types || old?.types,
    });
  }

  // Grade math: reuse the cached models unless they are old or the item list changed.
  const sig = [...items.values()].map((i) => i.key + i.status).sort().join('|');
  let grades = prev?.grades;
  if (!grades || now - grades.at > GROUPS_TTL || prev?.sig !== sig) {
    if (onItems) {
      const quick = [...items.values()].map((it) => (it.types || !it.assignmentId || !grades ? it : { ...it, types: grades.types[it.assignmentId] }));
      // the old signature goes with it, so a failed grade fetch is retried next time
      await onItems({ items: quick, courses: courseList, grades: prev?.grades || null, sig: prev?.sig || null });
    }
    const ids = courseList.map((c) => c.id);
    grades = { at: now, ...(await fetchModels(base, ids)) };
  }
  for (const c of courseList) if (grades.models[c.id]) grades.models[c.id].weighted = c.weighted;
  for (const it of items.values()) {
    if (!it.types && it.assignmentId) it.types = grades.types[it.assignmentId];
  }

  return { items: [...items.values()], courses: courseList, grades, sig };
}

// Details for one item, shown in the dashboard's own layer.
// The HTML description is cleaned in the page before showing.
// What the teacher wrote back on your submission (newest last); none is an empty list
async function comments(base, course, assignment) {
  if (!assignment) return [];
  try {
    const s = await api(base, `/api/v1/courses/${course}/assignments/${assignment}/submissions/self?include[]=submission_comments`);
    return (s.submission_comments || []).map((c) => ({ by: c.author_name || '', at: c.created_at || null, text: String(c.comment || '').slice(0, 4000), self: c.author_id === s.user_id }));
  } catch { return []; } // comments are extra: the details still show without them
}

export async function fetchDetail(base, url) {
  const m = new URL(url).pathname.match(/\/courses\/(\d+)\/(assignments|quizzes|discussion_topics)\/(\d+)/);
  if (!m) return { error: 'unsupported' };
  const [, course, kind, id] = m;
  const d = await detailOf(base, course, kind, id, url);
  return { ...d, comments: await comments(base, course, d.assignmentId) };
}

async function detailOf(base, course, kind, id, url) {
  if (kind === 'assignments') {
    const a = await api(base, `/api/v1/courses/${course}/assignments/${id}?include[]=submission`);
    const s = a.submission || {};
    return {
      description: a.description || '',
      points: a.points_possible ?? null,
      types: a.submission_types || [],
      attempts: a.allowed_attempts ?? -1,
      lockAt: a.lock_at || null,
      locked: !!a.locked_for_user,
      submission: { state: s.workflow_state || null, score: s.score ?? null, submittedAt: s.submitted_at || null, missing: !!s.missing, late: !!s.late },
      submitUrl: a.html_url || url, assignmentId: id,
    };
  }
  if (kind === 'quizzes') {
    const q = await api(base, `/api/v1/courses/${course}/quizzes/${id}`);
    return {
      description: q.description || '', points: q.points_possible ?? null, types: ['online_quiz'],
      attempts: q.allowed_attempts ?? -1, lockAt: q.lock_at || null, locked: !!q.locked_for_user,
      timeLimit: q.time_limit ?? null, questions: q.question_count ?? null, submitUrl: q.html_url || url, assignmentId: q.assignment_id || null,
    };
  }
  const d = await api(base, `/api/v1/courses/${course}/discussion_topics/${id}`);
  return { description: d.message || '', points: d.assignment?.points_possible ?? null, types: ['discussion_topic'], submitUrl: d.html_url || url, assignmentId: d.assignment_id || null };
}
