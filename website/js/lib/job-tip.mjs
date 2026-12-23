/**
 * THE TIP, IN THE OFFICE.
 *
 * The phone has had "Tip ($), all of it goes to the installer" on the job's
 * money screen for months (jobs.tip_amount), and its report adds the tips up
 * apart from revenue. The office had neither: a tip a customer handed over
 * was invisible to whoever does the books, and a tip told to the office by
 * phone could only be written down on a handset.
 *
 * WHO MAY WRITE IT. tip_amount is one of job_money_columns(), and
 * hold_money_columns() puts it back for a caller without RECORD_MONEY while
 * answering 200, so the box is locked for them (and never sent), the same
 * shape as the payment status box. Anyone who can see the Payment panel sees
 * the figure.
 *
 * Pure: no DOM, no database. dashboard.html wires it.
 */

/** Whether this login may change the tip: an editor with RECORD_MONEY. */
export function mayEditTip({ canEdit, hasPerm }) {
  return !!canEdit && typeof hasPerm === 'function' && hasPerm('RECORD_MONEY') === true;
}

/** What the box shows for a stored tip: '' for none, else the amount. */
export function tipBoxValue(stored) {
  const n = Number(stored);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round(n * 100) / 100);
}

/** The most one job's tip may be: anything bigger is a typo for a price. */
export const TIP_MAX = 100000;

/**
 * The tips of a report's window, by the phone's rule (ReportsViewModel's
 * jobDate and tipsToInstallers): a job belongs to the day it is booked for, or
 * to the day it was made when it has none, and only a tip above 0 counts.
 * inWindow(dateText) is the report's own period test. Biggest tip first.
 * Kept apart from Collected, the contract value and the profit, as on the
 * phone: the money is the crew's.
 */
export function tipsOfPeriod(jobs, inWindow) {
  const rows = (jobs || [])
    .filter(j => j && Number.isFinite(Number(j.tip_amount)) && Number(j.tip_amount) > 0
      && inWindow(j.scheduled_date || j.created_at))
    .map(j => ({ job: j, amount: Math.round(Number(j.tip_amount) * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);
  const total = Math.round(rows.reduce((s, r) => s + r.amount * 100, 0)) / 100;
  return { total, rows };
}

/** The report's one line for them: '' when there is none to show. The button
    opens the list of jobs (the page wires it). */
export function tipsLineHtml(t, { tr, esc, money }) {
  if (!t || !(t.total > 0) || !t.rows.length) return '';
  const jobs = tr(t.rows.length === 1 ? 'rfJobsOne' : 'rfJobsMany', t.rows.length);
  return `<button type="button"><b>${esc(tr('rfTipsHead', money(t.total)))}</b>`
    + `<span>${esc(tr('rfTipsBody', jobs))}</span></button>`;
}

/**
 * What Save should do with the box: { skip: true } when it was not changed
 * from what it was filled with, { value } to write (an emptied box is 0, the
 * column's default and the phone's "no tip"), or { problem } naming the
 * refusal to show (a key in the i18n files).
 */
export function tipPatchOf(boxValue, filledWith) {
  const raw = String(boxValue ?? '').trim();
  if (raw === String(filledWith ?? '').trim()) return { skip: true };
  if (raw === '') return { value: 0 };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { problem: 'jobTipNotANumber' };
  if (n > TIP_MAX) return { problem: 'jobTipTooBig' };
  return { value: Math.round(n * 100) / 100 };
}
