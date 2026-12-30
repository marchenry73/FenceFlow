// What the business costs to keep open (rent, insurance, trucks, office pay),
// as one number a month (r144), taken off what the installed jobs made.
// Pure: the page reads the number and draws the answer.

const DAY = 864e5;
/** An average month: 365.25 days over twelve. */
const MONTH_DAYS = 365.25 / 12;

/**
 * The share of a monthly amount that falls in a report's dates (ms).
 *
 * Only days the business was working and that have been: never past `now`, and
 * never before `first`, its first job. "All time" would otherwise charge it
 * rent since 1970, and "this month" on the 3rd a whole month's.
 */
export function runningCostShare({ monthly, from, to, now, first }) {
  const start = Math.max(from, first ?? from), end = Math.min(to, now);
  // Whole days, so a clock change inside the dates adds no hour of rent.
  const days = end > start ? Math.max(1, Math.round((end - start) / DAY)) : 0;
  return { days, cost: Math.round(Number(monthly || 0) * days / MONTH_DAYS * 100) / 100 };
}

/**
 * What is left once the running costs are paid, or null when there is no
 * number to take off. Only INSTALLED jobs count: a job won in one month and
 * built in the next is in both months' reports, and would pay the rent twice.
 *   rows       the report's costing rows (job_sync_id, projected_profit)
 *   installed  the jobs signed off as finished in the dates
 */
export function leftAfterRunningCosts({ rows, installed, ...share }) {
  if (!(Number(share.monthly) > 0)) return null;
  const { days, cost } = runningCostShare(share);
  if (!days) return null;
  const done = new Set(installed.map(j => j.sync_id));
  const mine = rows.filter(r => done.has(r.job_sync_id));
  const made = mine.reduce((s, r) => s + Number(r.projected_profit || 0), 0);
  return { days, cost, made, left: made - cost, jobs: mine.length };
}
