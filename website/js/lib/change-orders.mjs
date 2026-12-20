/* Change orders typed in the office: the rules, without the page.

   The customer signs on the phone or from the quote link (quote-view,
   sign_change_order, a697). Until then an order moves no money:
   the office, the phone, the quote page and the card page all add an order to
   an accepted price only once it is signed. */

/* What may be done on a job. 'add' only while an accepted price stands: any
   other order is marked as inside the price at the next acceptance
   (mark_change_orders_accepted), and a price that was worked out without it
   would then never charge for it. `anchored` is anchoredTotalOf(job, []). */
export function addingOrders(job, anchored){
  if (!job || job.cancelled_at || job.status === 'DECLINED') return 'none';
  if (anchored != null) return 'add';
  // Accepted before accepted prices were kept: only the phone can work out
  // the new total.
  if (!job.reapproval_required_at && (job.signed_at || job.quote_approved_at)) return 'phone';
  return 'notYet';
}

/* A signature is for the terms it was given under, and an order inside the
   accepted price changes nothing when it is edited. */
export const orderIsOpen = o => !!o && !o.signed_at && !o.in_accepted_total;

const cents = n => Math.round(n * 100) / 100;

/* The boxes as they stand, { terms } or { problem }. The phone's rules: words,
   a charge above zero, and materials no higher than the charge. `unreadable`
   is true when a number box holds something that is not a number; the browser
   hands that over as empty, and empty means none. */
export function orderTerms({ what, feet, charge, materials, unreadable }){
  const description = String(what ?? '').trim();
  if (!description) return { problem: 'jobCoNeedWhat' };
  const read = v => String(v ?? '').trim() === '' ? 0 : Number(v);
  const f = read(feet), c = cents(read(charge)), m = cents(read(materials));
  if (unreadable || ![f, c, m].every(Number.isFinite) || f < 0 || m < 0) return { problem: 'jobCoBadNumber' };
  if (!(c > 0)) return { problem: 'jobCoNeedCharge' };
  if (m > c) return { problem: 'jobCoMaterialsTooHigh' };
  return { terms: { description, additional_feet: f, additional_cost: c, material_cost: m } };
}

export const sameTerms = (o, t) => !!o && Object.keys(t).every(k =>
  k === 'description' ? o[k] === t[k] : Math.abs(Number(o[k]) - t[k]) < 0.005);
