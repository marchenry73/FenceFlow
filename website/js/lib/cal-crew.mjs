/* THE SCHEDULE BY CREW (plan item A7).
   The week grid answers "what is on Tuesday"; the owner plans the other way
   round: "who is free on Tuesday, and is anybody booked twice". This turns
   the week the calendar already worked out (its byDay entries, a job on every
   site day its estimate needs) into one row per person, days across.

   - Every active crew member gets a row, booked or not: a row with nothing in
     it is the answer to "who is free".
   - Jobs with nobody on them get the first row, "Nobody booked yet", because
     that is the row that needs doing.
   - Somebody on a job this week who is not on the active list (left, or a
     record this login cannot read) still gets a row, after the others: the
     job is drawn where it really is, not dropped.
   - A person with two different jobs on one day is marked on that day. That is
     how two jobs get booked onto one crew, and the calendar's day cells cannot
     show it.
   Pure: no DOM, no globals. The page draws the rows (renderCal in
   dashboard.html). */

/** The id of the "Nobody booked yet" row. No sync id is empty. */
export const NOBODY = '';

const byName = (a, b) =>
  String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })
  || String(a.sync_id).localeCompare(String(b.sync_id));

/**
 * @param days   seven arrays (Sunday..Saturday) of the calendar's entries,
 *               each { j, cont } with j a job row carrying `id`.
 * @param crewOf job -> its people ({ sync_id, name }), lead first.
 * @param people the active crew ({ sync_id, name }).
 * @param holds  job -> does it really take the day? (optional; default every
 *               job). A job the customer declined keeps its date and is still
 *               drawn, but it is nobody's work that day, so it never makes a
 *               clash with the job the person is really on.
 * @param offOn  (personId, dayIndex) -> is that person off that day? (optional;
 *               default nobody is; crew-days-off.mjs, r129).
 * @returns rows: { id, person (null for nobody), days: 7 arrays of entries,
 *          clash: 7 booleans, off: 7 booleans, offBooked: 7 booleans (off AND
 *          on a job that takes the day), jobs: how many different jobs that
 *          week }.
 */
export function crewWeek(days, crewOf, people, holds, offOn) {
  const takesDay = typeof holds === 'function' ? holds : () => true;
  const offDay = typeof offOn === 'function' ? offOn : () => false;
  const week = Array.from({ length: 7 }, (_, i) => (days && days[i]) || []);
  const rows = new Map();
  const row = (id, person) => {
    if (!rows.has(id)) rows.set(id, { id, person, days: Array.from({ length: 7 }, () => []) });
    return rows.get(id);
  };
  const active = (people || []).filter(p => p && p.sync_id);
  active.forEach(p => row(String(p.sync_id), p));
  const strangers = [];
  week.forEach((entries, day) => entries.forEach(entry => {
    const crew = (crewOf(entry.j) || []).filter(p => p && p.sync_id);
    if (!crew.length) { row(NOBODY, null).days[day].push(entry); return; }
    const seen = new Set();
    crew.forEach(p => {
      const id = String(p.sync_id);
      if (seen.has(id)) return;
      seen.add(id);
      if (!rows.has(id)) strangers.push(p);
      row(id, rows.get(id)?.person || p).days[day].push(entry);
    });
  }));
  const done = r => {
    const ids = d => new Set(d.map(e => String(e.j.id)));
    const all = new Set(r.days.flatMap(d => [...ids(d)]));
    // Nobody's row is no person: nobody is ever off.
    const off = r.days.map((_, i) => r.id !== NOBODY && !!offDay(r.id, i));
    return { ...r, clash: r.days.map(d => ids(d.filter(e => takesDay(e.j))).size > 1),
      off, offBooked: r.days.map((d, i) => off[i] && d.some(e => takesDay(e.j))), jobs: all.size };
  };
  const out = [];
  if (rows.has(NOBODY)) out.push(done(rows.get(NOBODY)));
  [...active].sort(byName).forEach(p => out.push(done(rows.get(String(p.sync_id)))));
  [...strangers].sort(byName).forEach(p => out.push(done(rows.get(String(p.sync_id)))));
  return out;
}

/** Days in the week where somebody is booked on two jobs at once. */
export function clashCount(rows) {
  return (rows || []).filter(r => r.id !== NOBODY)
    .reduce((n, r) => n + r.clash.filter(Boolean).length, 0);
}

/** Days in the week where somebody is booked on a day they are off. */
export function offBookedCount(rows) {
  return (rows || []).filter(r => r.id !== NOBODY)
    .reduce((n, r) => n + (r.offBooked || []).filter(Boolean).length, 0);
}
