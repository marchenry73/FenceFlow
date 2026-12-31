// A job's place on the map goes with its address.
//
// The place (jobs.site_lat / site_lon) is looked up from the address once and
// kept. The office never took it away again, so a job corrected from Oak St to
// Oak Ave kept the old house: the pin on the map, the property the satellite
// tool opens to trace, and the point every clock-in is measured from. The
// phone has the same rule in data/SitePlace.kt; tests/a812 holds the two
// address comparisons to the same answers.
//
// Taken away is 0/0, never null: a phone keeps its own copy over a null and
// would send the old house back.

/** Capitals, spaces and commas do not move a house. */
export function sameAddress(a, b) {
  const key = (s) => String(s ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
  return key(a) === key(b);
}

/** True when `patch` gives a placed (or looked-for) job another address. */
export function addressMoved(job, patch) {
  if (!job || !patch || !('address' in patch)) return false;
  // Never looked up: the map's own pass asks, and keeps asking.
  if (job.site_lat === null || job.site_lat === undefined) return false;
  return !sameAddress(patch.address, job.address);
}

/** quote-map says "too short" below this, so it is not asked. */
const SHORTEST = 8;

/**
 * Where `address` is: { lat, lon, found } with 0/0 when it is not known.
 * `failed` is true when nobody could be asked (no signal, the lookup down or
 * busy, too slow), which says nothing about the address: ask again later.
 * `ask(address)` is the page's fetch of quote-map's geocode.
 */
export async function placeOfAddress(address, ask) {
  const text = String(address ?? '').trim();
  const nowhere = { lat: 0, lon: 0, found: false, failed: false };
  if (text.length < SHORTEST) return nowhere;
  try {
    const r = await ask(text);
    const g = await r.json().catch(() => ({}));
    const lat = Number(g?.lat), lon = Number(g?.lon);
    if (r.ok && Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) return { lat, lon, found: true, failed: false };
    // An answer about the address: looked for, no such place.
    if (r.ok || r.status === 404 || r.status === 400) return nowhere;
  } catch (e) { /* the same as an answer that is none */ }
  return { ...nowhere, failed: true };
}

/** When a lookup that could not be made at the save is tried again. */
export const PLACE_RETRY_MS = [20000, 90000, 300000];
