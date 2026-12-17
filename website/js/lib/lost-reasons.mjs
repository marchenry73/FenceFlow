/**
 * Why a quote was lost (jobs.lost_reason, r119).
 *
 * The stored words are English whatever language the office reads in, because
 * the report counts by them. The phone offers the same list (LostReasons.kt);
 * LostReasonsTest holds the two together.
 */
export const LOST_REASONS = [
  ['Price too high', 'lostPrice'],
  ['Chose another company', 'lostOther'],
  ['Postponed', 'lostLater'],
  ['No answer', 'lostNoAnswer'],
  ['HOA or permit', 'lostRules'],
  ['We turned it down', 'lostUs'],
  ['Another reason', 'lostElse'],
];

const key = v => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();

/** The label key for a stored reason, or '' for one that is not on the list. */
export const lostLabelKey = v => (LOST_REASONS.find(([stored]) => key(stored) === key(v)) || [])[1] || '';

/**
 * Declined jobs by reason, the most common first and "not recorded" last.
 * A job without a reason picked, whose customer wrote one on the quote page,
 * is a group of its own: what they wrote cannot be counted, only read.
 *
 * @param reasonOf (job) => the stored reason
 * @param wordsOf  (job) => what the customer wrote, or ''
 * @returns {{key, reason, kind: 'picked'|'customer'|'none', jobs}[]}
 */
export function lostRows(declined, reasonOf, wordsOf) {
  const groups = new Map();
  for (const j of declined) {
    const reason = String(reasonOf(j) || '').trim();
    const kind = reason ? 'picked' : key(wordsOf(j)) ? 'customer' : 'none';
    const id = kind + ':' + key(reason);
    if (!groups.has(id)) groups.set(id, { key: id, reason, kind, jobs: [] });
    groups.get(id).jobs.push(j);
  }
  const rank = { picked: 0, customer: 0, none: 1 };
  return [...groups.values()].sort((a, b) =>
    rank[a.kind] - rank[b.kind] || b.jobs.length - a.jobs.length || (a.key < b.key ? -1 : 1));
}
