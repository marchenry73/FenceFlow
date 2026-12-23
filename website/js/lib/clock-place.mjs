// Location at clock in and clock out, as the office reads it (owner, 20 Dec).
//
// The phone stamps each Clock In / Clock Out with one reading when the
// company records it (app: ui/crew/ClockLocation.kt; cloud: supabase_r122).
// This is the same reading rule as the phone's, so the office and Hours To
// Approve say the same thing about the same shift: "at the job", "820 ft
// away", "no location", or nothing for a shift nobody stamped.
// tests/a713 holds the two to the same figures.

export const DEFAULT_RADIUS_FT = 500;
export const MIN_RADIUS_FT = 100;
export const MAX_RADIUS_FT = 5280;

const EARTH_RADIUS_M = 6371008.8;
const FEET_PER_METRE = 1 / 0.3048;

/** The radius to judge by: the company's, held to the allowed range. */
export function clockRadiusFt(stored) {
  const n = Number(stored);
  if (stored === null || stored === undefined || stored === '' || !Number.isFinite(n)) return DEFAULT_RADIUS_FT;
  return Math.min(MAX_RADIUS_FT, Math.max(MIN_RADIUS_FT, Math.round(n)));
}

/** A real place (0/0 is the office's own "address not found" mark). */
export function isPlace(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  const a = Number(lat), b = Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && a >= -90 && a <= 90 && b >= -180 && b <= 180
    && !(a === 0 && b === 0);
}

/** Great-circle distance in feet. */
export function distanceFt(lat1, lng1, lat2, lng2) {
  const rad = (x) => (x * Math.PI) / 180;
  const p1 = rad(lat1), p2 = rad(lat2), dp = p2 - p1, dl = rad(lng2 - lng1);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h))) * FEET_PER_METRE;
}

/**
 * How one punch reads. `which` is 'in' or 'out'; `job` may be null.
 * verdict: 'none-asked' | 'no-location' | 'no-point' | 'at-job' | 'away'.
 */
export function readPunch(t, which, job, radius) {
  const fix = t ? t[`clock_${which}_fix`] : null;
  if (fix === null || fix === undefined) return { verdict: 'none-asked' };
  const lat = t[`clock_${which}_lat`], lng = t[`clock_${which}_lng`];
  if (fix !== 'ok' || !isPlace(lat, lng)) return { verdict: 'no-location' };
  const stored = t[`clock_${which}_distance_ft`];
  let dist = (stored === null || stored === undefined) ? null : Number(stored);
  if (dist === null && job && isPlace(job.site_lat, job.site_lon)) {
    dist = Math.round(distanceFt(Number(lat), Number(lng), Number(job.site_lat), Number(job.site_lon)));
  }
  if (dist === null || !Number.isFinite(dist)) return { verdict: 'no-point', lat: Number(lat), lng: Number(lng) };
  const acc = t[`clock_${which}_accuracy_m`];
  const rough = acc !== null && acc !== undefined && Number(acc) * FEET_PER_METRE > radius;
  return { verdict: dist > radius ? 'away' : 'at-job', distanceFt: dist, rough, lat: Number(lat), lng: Number(lng) };
}

/** A map link naming the place and nothing else. */
export function mapLink(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
}

/**
 * What a group of shifts (one day of one person, on the weekly timesheet) says
 * about its punches, by readPunch's own verdicts: how many were away from the
 * job and how many had no location. A punch nobody stamped counts for neither,
 * so a company that does not record the place sees nothing. jobOf(t) gives the
 * shift's job or null.
 */
export function punchFlags(shifts, jobOf, radius) {
  let away = 0, none = 0;
  for (const t of shifts || []) {
    if (!t) continue;
    for (const which of ['in', 'out']) {
      const v = readPunch(t, which, jobOf(t), radius).verdict;
      if (v === 'away') away++;
      else if (v === 'no-location') none++;
    }
  }
  return { away, none };
}

/** The timesheet's flag for punchFlags(), or '' when there is nothing to flag. */
export function punchFlagHtml(f, tr, esc) {
  const parts = [];
  if (f && f.away) parts.push(tr(f.away === 1 ? 'timesheetPlaceAwayOne' : 'timesheetPlaceAwayMany', f.away));
  if (f && f.none) parts.push(tr(f.none === 1 ? 'timesheetPlaceNoneOne' : 'timesheetPlaceNoneMany', f.none));
  return parts.length ? ` <span class="sub clock-place-flag">(${esc(parts.join('; '))})</span>` : '';
}

/**
 * The sub-line for one punch, or '' when nobody stamped it. `tr` and `esc`
 * are the page's own; `locale` formats the feet.
 */
export function clockPlaceHtml(t, which, job, radius, tr, esc, locale) {
  const r = readPunch(t, which, job, radius);
  if (r.verdict === 'none-asked') return '';
  const said = r.verdict === 'at-job' ? tr('clockPlaceAt')
    : r.verdict === 'away' ? tr('clockPlaceAway', Number(r.distanceFt).toLocaleString(locale))
    : r.verdict === 'no-point' ? tr('clockPlaceNoPoint')
    : tr('clockPlaceNone');
  const rough = r.rough ? ' (' + tr('clockPlaceRough') + ')' : '';
  const flagged = r.verdict === 'away' || r.verdict === 'no-location';
  const map = (r.lat !== undefined && r.lng !== undefined)
    ? ` <a href="${esc(mapLink(r.lat, r.lng))}" target="_blank" rel="noopener noreferrer">${esc(tr('clockPlaceMap'))}</a>`
    : '';
  return `<div class="sub${flagged ? ' clock-place-flag' : ''}">`
    + esc(tr(which === 'in' ? 'clockPlaceIn' : 'clockPlaceOut', said + rough)) + map + '</div>';
}
