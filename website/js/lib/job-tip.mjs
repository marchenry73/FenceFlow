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
