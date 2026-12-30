/* What the payroll files made before this one held (r145), against what this
   one holds. Pure: it changes no pay and no week, it only finds what to name.

   "In a file" is not "paid". A file may have been made to look at, so every
   sentence built from this asks the person to check, and where a week was
   exported twice only its newest file counts as the one that was used (`l`). */

/** One person's per-foot pay on one job. */
export const creditKey = c => c.empSyncId + ':' + c.jobSyncId;
/** One person's shift: given to somebody else, it is owed to them. */
export const shiftKey = t => t.sync_id + ':' + (t.employee_sync_id || '');

const byKey = rows => {
  const m = new Map();
  for (const r of rows || []) m.set(r.k, [...(m.get(r.k) || []), r]);
  return m;
};

/**
 * `filed` is payroll_filed()'s answer. `weeks` are the Sundays this file
 * covers ("2027-01-10"), `weekOf(iso)` names a date's Sunday the same way.
 * `credits` and `shifts` (the payable ones) are all there are, not only this
 * file's. `perFoot(t)`: that shift is paid by the foot. `stillPaid(key)`: the
 * person and the job of a credit are both still here, and paid by the foot.
 *
 *   again, againShifts   in this file, and already in one for another week
 *   missing, late        per-foot pay and shifts in no file, though the file
 *                        for their week was made
 *   changed              { c, key, week, was, now }: in an earlier file with
 *                        another share of the footage, or no longer earned
 *   known(c)             the newest file of some week held this credit
 */
export function againstFiled({ filed, weeks, credits, shifts, weekOf, perFoot, stillPaid }){
  const filedWeeks = new Set(filed?.weeks || []);
  const oldCredits = byKey(filed?.credits), oldShifts = byKey(filed?.shifts);
  const rowsOf = c => oldCredits.get(creditKey(c)) || [], shiftRows = t => oldShifts.get(shiftKey(t)) || [];
  const held = rows => rows.some(r => r.l);
  const absent = at => filedWeeks.has(weekOf(at)) && !weeks.has(weekOf(at));
  const twice = (at, rows) => weeks.has(weekOf(at)) && rows.some(r => r.w !== weekOf(at));
  // Paid by the hour then, by the foot since: those hours were the pay.
  const byTheHour = new Set(shifts.filter(t => shiftRows(t).some(r => r.l && r.h))
    .map(t => t.employee_sync_id + ':' + t.job_sync_id));

  const owed = credits.filter(c => c.pay > 0);
  const again = owed.filter(c => twice(c.finishedAt, rowsOf(c)));
  // Not one dated by the job's last edit: finished before the database kept
  // the day, so long paid, and its date says nothing about a file.
  const missing = owed.filter(c => c.datedBy !== 'edit' && !held(rowsOf(c)) && absent(c.finishedAt)
    && !byTheHour.has(creditKey(c)));
  const now = new Map(owed.map(c => [creditKey(c), c]));
  const changed = [];
  for (const [key, rows] of oldCredits) {
    if (!held(rows)) continue;
    const last = rows.filter(r => r.l).reduce((a, r) => Date.parse(r.at) > Date.parse(a.at) ? r : a);
    const c = now.get(key);
    // The footage, not the money: a raise is not a change to what was built.
    if (c ? Math.abs(Number(last.f) - c.share) > 0.05 : stillPaid(key))
      changed.push({ c: c || null, key, week: last.w, was: Number(last.p), now: c ? c.pay : 0 });
  }
  const hourly = shifts.filter(t => t.sync_id && !perFoot(t));
  return {
    again, missing, changed,
    againShifts: hourly.filter(t => twice(t.started_at, shiftRows(t).filter(r => r.h))),
    late: hourly.filter(t => !held(shiftRows(t)) && absent(t.started_at)),
    known: c => held(rowsOf(c)),
  };
}

/** What note_payroll_file() is told about the file just made. Pay of zero is
    left out: a blank pay cell paid nobody, and once a rate is set it is owed. */
export function fileHeld({ weeks, credits, shifts, weekOf, perFoot }){
  return {
    p_weeks: [...weeks],
    p_shifts: shifts.filter(t => t.sync_id).map(t => ({ k: shiftKey(t), w: weekOf(t.started_at), h: !perFoot(t) })),
    p_credits: credits.filter(c => c.pay > 0)
      .map(c => ({ k: creditKey(c), w: weekOf(c.finishedAt), f: c.share, p: Math.round(c.pay * 100) / 100 })),
  };
}
