/* Declined quotes that were put away.

   The owner asked for this: when a customer declines, ask whether to hide the
   job, and keep it in the system. Both the office (offerToHideDeclined) and
   the phone (JobDetailViewModel.hideDeclinedJob) do it by moving the job to
   the trash. The page's job list leaves the trash out, so every quote put
   away like that also left the sales figures: it was no longer a lead, no
   longer a delivered quote, not counted under its lost reason, and the win
   rate rose by itself with every "Yes, hide it".

   Only the quote figures take them back (leads, quotes delivered, won, win
   rate, lead sources, why quotes were lost). A declined job has no work and,
   as a rule, no money, so nothing else is asked of them; and a job in the
   trash that was NOT declined was put there as a mistake or a duplicate, and
   stays out. */

/** A job in the trash whose customer said no. */
export const isDeclinedAway = j => !!(j && j.deleted_at && j.status === 'DECLINED');

/**
 * The jobs the quote figures count: the live list, plus the declined ones put
 * away. A job that is in both (restored between the two reads) counts once,
 * as the live one.
 *
 * @param live the page's job list (never holds the trash)
 * @param away rows read from the trash; anything not declined is ignored
 */
export function quoteHistoryJobs(live, away) {
  const kept = (live || []).filter(j => j && !j.deleted_at);
  const seen = new Set(kept.map(j => String(j.sync_id)));
  const back = (away || []).filter(j => isDeclinedAway(j) && !seen.has(String(j.sync_id)));
  return back.length ? kept.concat(back) : kept;
}
