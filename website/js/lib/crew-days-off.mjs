/* CREW DAYS OFF (supabase_r129, NOT APPLIED until the owner runs it).
   A person on the crew is off on a day: the week by crew draws it, "who is
   free this week" says it, and a job booked on that person that day is
   flagged, the same way two jobs on one day are.

   Days are plain calendar days, 'YYYY-MM-DD', as the database's `date` column
   and the page's date inputs spell them. No clock and no time zone are read
   here: the page passes today in.

   Pure: no DOM, no network. The page reads and writes through the three
   functions r129 adds. */

/** At most this many days in one "mark days off" (r129 refuses more). */
export const DAYS_OFF_MOST = 60;
/** How far back a day off may be marked. r129 allows one day more
    (current_date - 32): its date is the server's UTC day, which can be a day
    ahead of the office's own in the evening. */
export const DAYS_OFF_BACK = 31;
/** How far ahead (r129: current_date + 370, the same day of slack). Back and
    ahead together are 400 days, the most one crew_days_off_between answers, so
    the page's one read holds every day off it could have marked (review
    25 Dec: at 400 ahead, days 394 to 400 were marked and never shown). */
export const DAYS_OFF_AHEAD = 369;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' -> days since 1970-01-01, or null for anything else (a
    31 February included). */
export function dayNumber(iso) {
  const m = ISO.exec(String(iso || ''));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const back = new Date(t);
  if (back.getUTCFullYear() !== +m[1] || back.getUTCMonth() !== +m[2] - 1 || back.getUTCDate() !== +m[3]) return null;
  return Math.round(t / 864e5);
}

/** Days since 1970-01-01 -> 'YYYY-MM-DD'. */
export function dayIso(n) {
  return new Date(n * 864e5).toISOString().slice(0, 10);
}

/** A local Date -> its own calendar day 'YYYY-MM-DD' (not the UTC one). */
export function localIso(dt) {
  const p = (n) => String(n).padStart(2, '0');
  return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
}

/**
 * The office's form, checked the way r129 checks it, so a refusal is worded on
 * the page before anything is sent.
 * @returns { ok: true, from, to, days } or { ok: false, why } with why one of
 *   'who' (nobody picked), 'dates' (a day missing or not a day), 'order' (the
 *   last day is before the first), 'tooMany' (more than 60), 'range' (before a
 *   month ago or after a year ahead), 'note' (over 200 characters).
 */
export function checkDaysOff({ who, from, to, note }, todayIso) {
  if (!String(who || '').trim()) return { ok: false, why: 'who' };
  const a = dayNumber(from), b = dayNumber(to === '' || to == null ? from : to), today = dayNumber(todayIso);
  if (a === null || b === null || today === null) return { ok: false, why: 'dates' };
  if (b < a) return { ok: false, why: 'order' };
  if (b - a + 1 > DAYS_OFF_MOST) return { ok: false, why: 'tooMany' };
  if (a < today - DAYS_OFF_BACK || b > today + DAYS_OFF_AHEAD) return { ok: false, why: 'range' };
  if (String(note || '').trim().length > 200) return { ok: false, why: 'note' };
  return { ok: true, from: dayIso(a), to: dayIso(b), days: b - a + 1 };
}

/** The rows r129 answers -> a Set of 'syncId|YYYY-MM-DD' for quick asks. */
export function offKeys(rows) {
  const out = new Set();
  (rows || []).forEach((r) => {
    if (!r || !r.employee_sync_id || dayNumber(String(r.day || '').slice(0, 10)) === null) return;
    out.add(String(r.employee_sync_id) + '|' + String(r.day).slice(0, 10));
  });
  return out;
}

/** Is this person off on this calendar day? */
export function isOff(keys, syncId, iso) {
  return !!(keys && syncId && keys.has(String(syncId) + '|' + iso));
}

/**
 * The rows folded into runs a person can read and remove in one go: days in a
 * row with the same note are one run. Runs that ended before `fromIso` are left
 * out (pass null for all). Sorted by first day, then by name.
 * @param nameOf syncId -> name ('' when unknown).
 * @returns [{ employee_sync_id, name, from, to, days, note }]
 */
export function offRuns(rows, nameOf, fromIso) {
  const byPerson = new Map();
  (rows || []).forEach((r) => {
    const n = r && r.employee_sync_id ? dayNumber(String(r.day || '').slice(0, 10)) : null;
    if (n === null) return;
    const id = String(r.employee_sync_id);
    if (!byPerson.has(id)) byPerson.set(id, new Map());
    byPerson.get(id).set(n, r.note == null ? '' : String(r.note));
  });
  const floor = fromIso == null ? null : dayNumber(fromIso);
  const runs = [];
  byPerson.forEach((days, id) => {
    const sorted = [...days.keys()].sort((x, y) => x - y);
    let run = null;
    sorted.forEach((n) => {
      const note = days.get(n);
      if (run && n === run.last + 1 && note === run.note) { run.last = n; return; }
      if (run) runs.push(run);
      run = { id, first: n, last: n, note };
    });
    if (run) runs.push(run);
  });
  const name = (id) => String((nameOf && nameOf(id)) || '');
  return runs
    .filter((r) => floor === null || r.last >= floor)
    .map((r) => ({ employee_sync_id: r.id, name: name(r.id), from: dayIso(r.first), to: dayIso(r.last),
      days: r.last - r.first + 1, note: r.note }))
    .sort((x, y) => x.from.localeCompare(y.from)
      || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })
      || x.employee_sync_id.localeCompare(y.employee_sync_id));
}

/**
 * The calendar days a job takes: its first day, then one more per 8 hours of
 * its estimate, Sundays skipped after the first day, at most `most`. The
 * calendar's own rule (dashboard.html jobSiteDays, renderCal), on plain days.
 * @returns ['YYYY-MM-DD', ...], [] when the job has no day.
 */
export function siteDays(startIso, hours, most = 15) {
  const a = dayNumber(startIso);
  if (a === null) return [];
  const want = Math.min(most, Math.max(1, Math.ceil((Number(hours) || 0) / 8)));
  const out = [];
  // 1970-01-01 was a Thursday, so (n + 4) % 7 === 0 is a Sunday.
  for (let n = a; out.length < want; n++) if (!out.length || (n + 4) % 7 !== 0) out.push(dayIso(n));
  return out;
}

/**
 * Who on a job is off on one of its days.
 * @param people the job's people ({ sync_id, name }), lead first.
 * @param days   the job's days (siteDays).
 * @returns [{ sync_id, name, days: ['YYYY-MM-DD', ...] }] in the people's
 *   order, each person once; [] when nobody is.
 */
export function offOnJob(keys, people, days) {
  const seen = new Set(), out = [];
  (people || []).forEach((p) => {
    const id = p && p.sync_id ? String(p.sync_id) : '';
    if (!id || seen.has(id)) return;
    seen.add(id);
    const hit = (days || []).filter((iso) => isOff(keys, id, iso));
    if (hit.length) out.push({ sync_id: id, name: String(p.name || ''), days: hit });
  });
  return out;
}

/** r129 not run on this database yet: PostgREST's "no such function", or
    Postgres's own. Anything else is a real failure and is said. */
export function daysOffNotThere(error) {
  if (!error) return false;
  const code = String(error.code || '');
  return code === 'PGRST202' || code === '42883' || /could not find the function/i.test(String(error.message || ''));
}
