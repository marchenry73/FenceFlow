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
    // A body that cannot be read (cut off by the time limit, a gateway's page)
    // is no answer, whatever the status line said.
    const g = await r.json().catch(() => null);
    const lat = Number(g?.lat), lon = Number(g?.lon);
    if (r.ok && g && Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) return { lat, lon, found: true, failed: false };
    // An answer about the address: looked for, no such place.
    if (g && (r.ok || r.status === 404 || r.status === 400)) return nowhere;
  } catch (e) { /* the same as an answer that is none */ }
  return { ...nowhere, failed: true };
}

/** When a lookup that could not be made at the save is tried again. */
export const PLACE_RETRY_MS = [20000, 90000, 300000];

// LOOKUPS STILL OWED. A lookup that could not be made leaves the job at 0/0,
// the mark the map never asks about again, and the tries above end when the
// tab is closed. "12 Oak St" put right to "12 Oak Street" during a busy minute
// took a good job off the map for good. The job's id is kept in this browser
// (ids only, never an address) and the map's own pass asks for it again until
// somebody answers.
const OWED_KEY = 'ff_place_owed', OWED_MOST = 50;

/** The ids of the jobs whose place is still owed, as strings. */
export function placesOwed(store) {
  try {
    const list = JSON.parse(store.getItem(OWED_KEY) || '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch (e) { return []; }
}

/** Notes that `jobId`'s place is owed (`owed` true) or settled. Storage that
 *  is blocked or full is nothing to stop a save for. */
export function owePlace(store, jobId, owed) {
  try {
    const rest = placesOwed(store).filter((id) => id !== String(jobId));
    const next = owed ? [...rest, String(jobId)].slice(-OWED_MOST) : rest;
    if (next.length) store.setItem(OWED_KEY, JSON.stringify(next));
    else store.removeItem(OWED_KEY);
  } catch (e) { /* as above */ }
}

/** True for a job still at 0/0 whose lookup is owed. One that has a place by
 *  now (a phone found it), or was never looked up, is not this. */
export function placeStillOwed(job, owedIds) {
  if (job.site_lat === null || job.site_lat === undefined) return false;
  return Number(job.site_lat) === 0 && Number(job.site_lon) === 0 && owedIds.includes(String(job.id));
}
