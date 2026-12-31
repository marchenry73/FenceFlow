/* What the payroll files made before this one held (r145), against what this
   one holds. Pure: it changes no pay and no week, it only finds what to name.

   "In a file" is not "paid". A file may have been made to look at, so every
   sentence built from this asks the person to check. Where a week was
   exported twice its newest file is taken as the one that was used (`l`), but
   what only the earlier one held is never called "in no file": which of the
   two was paid from is not known here, so that is said as it is. */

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
 * `hoursOf(t)`: a shift's paid hours.
 *
 *   again, againShifts   in this file, and in the newest file of another week
 *   missing, late        per-foot pay and shifts no file ever held, though the
 *                        file for their week was made
 *   dropped, droppedShifts  in an earlier file, in no week's newest: paid if
 *                        that earlier file was the one used, owed if it was not
 *   changed              { c, key, week, was, now }: in an earlier file with
 *                        another share of the footage, or no longer earned
 *   changedShifts        { t, week, was, now }: hours corrected since the file
 *   known(c)             the newest file of some week held this credit
 */
export function againstFiled({ filed, weeks, credits, shifts, weekOf, perFoot, stillPaid, hoursOf = () => null }){
  const filedWeeks = new Set(filed?.weeks || []);
  const oldCredits = byKey(filed?.credits), oldShifts = byKey(filed?.shifts);
  const rowsOf = c => oldCredits.get(creditKey(c)) || [], shiftRows = t => oldShifts.get(shiftKey(t)) || [];
  const held = rows => rows.some(r => r.l);
  const absent = at => filedWeeks.has(weekOf(at)) && !weeks.has(weekOf(at));
  // Only a week's newest file: one it was since left out of is not "a second time".
  const twice = (at, rows) => weeks.has(weekOf(at)) && rows.some(r => r.l && r.w !== weekOf(at));
  // Paid by the hour then, by the foot since: those hours were the pay.
  const byTheHour = new Set(shifts.filter(t => shiftRows(t).some(r => r.l && r.h))
    .map(t => t.employee_sync_id + ':' + t.job_sync_id));

  const owed = credits.filter(c => c.pay > 0);
  const again = owed.filter(c => twice(c.finishedAt, rowsOf(c)));
  // Not one dated by the job's last edit: finished before the database kept
  // the day, so long paid, and its date says nothing about a file.
  const unheld = owed.filter(c => c.datedBy !== 'edit' && !held(rowsOf(c)) && absent(c.finishedAt)
    && !byTheHour.has(creditKey(c)));
  // "In no file" about pay that an earlier file had is how somebody is paid twice.
  const missing = unheld.filter(c => !rowsOf(c).length), dropped = unheld.filter(c => rowsOf(c).length);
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
  const unheldShifts = hourly.filter(t => !held(shiftRows(t)) && absent(t.started_at));
  // The hours its week's newest file paid, against the hours it has now.
  const changedShifts = [];
  for (const t of hourly) {
    const row = shiftRows(t).find(r => r.l && r.h && r.w === weekOf(t.started_at) && r.f != null);
    const now = hundredth(hoursOf(t));
    if (row && now != null && Math.abs(Number(row.f) - now) > 0.001)
      changedShifts.push({ t, week: row.w, was: Number(row.f), now });
  }
  return {
    again, missing, dropped, changed, changedShifts,
    againShifts: hourly.filter(t => twice(t.started_at, shiftRows(t).filter(r => r.h))),
    late: unheldShifts.filter(t => !shiftRows(t).length),
    droppedShifts: unheldShifts.filter(t => shiftRows(t).length),
    known: c => held(rowsOf(c)),
  };
}

const hundredth = h => Number.isFinite(h) ? Math.round(h * 100) / 100 : null;

/** What note_payroll_file() is told about the file just made. Pay of zero is
    left out: a blank pay cell paid nobody, and once a rate is set it is owed.
    `f` on a shift paid by the hour is its paid hours. */
export function fileHeld({ weeks, credits, shifts, weekOf, perFoot, hoursOf = () => null }){
  const shiftHeld = t => {
    const h = !perFoot(t), f = h ? hundredth(hoursOf(t)) : null;
    return { k: shiftKey(t), w: weekOf(t.started_at), h, ...(f != null ? { f } : {}) };
  };
  return {
    p_weeks: [...weeks],
    p_shifts: shifts.filter(t => t.sync_id).map(shiftHeld),
    p_credits: credits.filter(c => c.pay > 0)
      .map(c => ({ k: creditKey(c), w: weekOf(c.finishedAt), f: c.share, p: Math.round(c.pay * 100) / 100 })),
  };
}
