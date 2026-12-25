/* THE FIRST OPEN DAY FOR A JOB. The owner asked to receive the signed
   contract "and schedule them for the next available time": the job sheet
   offers the first day, from tomorrow, on which the job's crew is free for
   every day the job takes, by the calendar's own rule (siteDays: one day per
   8 hours of estimate, Sundays skipped after the first). Free means booked on
   no other open job on that day and not off (r129's days off, when read).
   A job is never offered a Sunday start.

   With a lead (and extra crew) picked, every one of them must be free. With
   nobody picked, the first person on the list who is free gets the day.

   Days are plain 'YYYY-MM-DD'; the page passes the job's day in (its own
   localDayInput), so no clock or time zone is read here. Pure: no DOM, no
   network. Nothing here books anything: the page fills the date box and the
   office presses Save. */

import { dayNumber, dayIso, siteDays, isOff } from './crew-days-off.mjs';

/** How far ahead the search looks, from its first day. */
export const OPEN_DAY_LOOK_AHEAD = 90;

/**
 * Who is booked on which day, from every other open job.
 * A job counts when it has a day and is not deleted, cancelled, declined or
 * completed (a cancelled or declined job takes nobody's day, as on the
 * calendar; a completed one is finished work, so its crew is free again).
 * @param jobs   the page's jobs.
 * @param dayOf  job -> its 'YYYY-MM-DD' ('' when none).
 * @param crewOf job -> the sync ids on it (lead and extra crew).
 * @param exceptSyncId the job being booked (its own days do not count).
 * @returns Map syncId -> Set of 'YYYY-MM-DD'.
 */
export function bookedDays(jobs, dayOf, crewOf, exceptSyncId) {
  const out = new Map();
  (jobs || []).forEach((j) => {
    if (!j || j.deleted_at || j.cancelled_at || j.status === 'DECLINED' || j.status === 'COMPLETED') return;
    if (exceptSyncId && j.sync_id && String(j.sync_id) === String(exceptSyncId)) return;
    const days = siteDays(dayOf(j), j.estimated_duration_hours);
    if (!days.length) return;
    (crewOf(j) || []).forEach((sid) => {
      const k = String(sid || '');
      if (!k) return;
      if (!out.has(k)) out.set(k, new Set());
      days.forEach((iso) => out.get(k).add(iso));
    });
  });
  return out;
}

function freeAll(sid, days, booked, off) {
  const mine = booked && booked.get(String(sid));
  return days.every((iso) => !(mine && mine.has(iso)) && !isOff(off, sid, iso));
}

/**
 * The first start day, from `fromIso` on, on which the people are free for
 * every day of the job.
 * @param fromIso    first day to try ('YYYY-MM-DD', tomorrow on the page).
 * @param hours      the job's estimate (empty = one day).
 * @param fixed      [{ sync_id, name }] already on the job, lead first; when
 *                   any, all of them must be free.
 * @param candidates [{ sync_id, name }] anyone who could take it, in the
 *                   order to try them (used only when `fixed` is empty).
 * @param booked     bookedDays(...).
 * @param off        crew-days-off offKeys (null before r129 answered).
 * @returns { day, days, who: [{ sync_id, name }] }, or null when nobody is
 *   free within the look-ahead (or there is nobody to ask about).
 */
export function firstOpenDay({ fromIso, hours, fixed, candidates, booked, off, lookAhead = OPEN_DAY_LOOK_AHEAD }) {
  const start = dayNumber(fromIso);
  if (start === null) return null;
  const pick = (list) => {
    const seen = new Set();
    return (list || []).filter((p) => {
      const id = p && p.sync_id ? String(p.sync_id) : '';
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  const team = pick(fixed), pool = pick(candidates);
  if (!team.length && !pool.length) return null;
  for (let n = start; n < start + lookAhead; n++) {
    // 1970-01-01 was a Thursday, so (n + 4) % 7 === 0 is a Sunday.
    if ((n + 4) % 7 === 0) continue;
    const day = dayIso(n);
    const days = siteDays(day, hours);
    if (team.length) {
      if (team.every((p) => freeAll(p.sync_id, days, booked, off))) return { day, days, who: team };
      continue;
    }
    const one = pool.find((p) => freeAll(p.sync_id, days, booked, off));
    if (one) return { day, days, who: [one] };
  }
  return null;
}
