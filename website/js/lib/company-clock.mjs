/* WHICH CLOCK A COMPANY KEEPS.

   follow_up_settings.timezone decides when a customer may be emailed (quiet
   hours) and which day is printed on receipts and signed papers. It defaults to
   New York, and nothing ever asked: a Los Angeles company that never touched
   the box had "not before 8:00" end at 5 in the morning. The only thing that
   knows better is the clock of the computer the office is run from. */

import { approximateUtcOffsetHours } from "./follow-ups.mjs";

/** What this browser says its zone is, or null when it says nothing usable.
    UTC and Reykjavik are what privacy browsers answer instead of the truth, and
    a made-up zone is worse than the default. */
export function browserZone(read = () => Intl.DateTimeFormat().resolvedOptions().timeZone) {
  let zone;
  try { zone = read(); } catch { return null; }
  if (typeof zone !== "string" || !/^[A-Za-z]+\/[A-Za-z0-9_+\-/]+$/.test(zone)) return null;
  return /^Etc\/|^Atlantic\/Reykjavik$/.test(zone) ? null : zone;
}

/** The zone to act on. `row` is the stored settings row (it has a company_id),
    or the page's defaults when there is none. Null: not known, say nothing. */
export function companyZone(row, readFailed, here = browserZone()) {
  if (readFailed) return null;
  return (row?.company_id && row.timezone) || here;
}

/** Do two zones ever show a different time? Asked for each month of the year
    ahead: Phoenix and Denver agree all winter and part in March. */
export function clocksDiffer(a, b, now = new Date()) {
  if (!a || !b || a === b) return false;
  for (let m = 0; m < 12; m++) {
    const at = new Date(now.getTime() + m * 30 * 86_400_000);
    if (approximateUtcOffsetHours(a, at) !== approximateUtcOffsetHours(b, at)) return true;
  }
  return false;
}
