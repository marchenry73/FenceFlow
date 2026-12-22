// The quote link's phone check, seen from the office (owner, 21 Dec: someone
// with the link can keep the real customer locked out a day at a time, and
// the office has no button to clear the lock).
//
// Every fifth wrong answer to the link's phone check locks it, each time for
// longer, up to a day (supabase_r124). supabase_r126 (NOT APPLIED) gives the
// owner and a manager quote_phone_unlock(jid): it lifts the lock and KEEPS the
// miss count, so the next four wrong answers lock it for a day again -- a clear
// is never the guesser's reset. Only reachable from a signed-in office login;
// the quote page has no way to call it.
//
// Until r126 is applied the function does not exist, so the button would
// always fail: unlockAvailable() asks once with jid null, which r126 answers
// 'NOT_FOUND' without reading anything.

/** Who may clear it: the owner and a manager (r126 checks the same). */
export function mayClearQuoteLock(role) {
  return role === 'OWNER' || role === 'MANAGER';
}

/**
 * What the office is shown: null when the link is not locked now, else
 * { until: Date, misses: number }. The two columns as read from jobs.
 */
export function quoteLockShown(row, nowMs) {
  const until = Date.parse(String(row?.quote_phone_locked_until ?? ''));
  if (!Number.isFinite(until) || until <= nowMs) return null;
  const misses = Number(row?.quote_phone_attempts);
  return { until: new Date(until), misses: Number.isInteger(misses) && misses > 0 ? misses : 0 };
}

/** The two columns of one job. Throws when the read fails. */
export async function readQuoteLock(db, jobId) {
  const { data, error } = await db.from('jobs')
    .select('quote_phone_attempts, quote_phone_locked_until').eq('id', jobId).maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/**
 * Is r126 there? Never throws. true: it answered; false: the database said
 * there is no such function (PGRST202, or Postgres' own 42883); null: not
 * known (no signal, a session being renewed, any other error), so the caller
 * asks again later instead of hiding the button until the page is reloaded.
 */
export async function unlockAvailable(db) {
  try {
    const { data, error } = await db.rpc('quote_phone_unlock', { jid: null });
    if (!error) return data === 'NOT_FOUND';
    return error.code === 'PGRST202' || error.code === '42883' ? false : null;
  } catch (e) {
    return null;
  }
}

/** Lifts the lock. 'CLEARED' | 'NOT_LOCKED' | 'NOT_FOUND', or { error } with the reason. */
export async function clearQuoteLock(db, jobId) {
  try {
    const { data, error } = await db.rpc('quote_phone_unlock', { jid: jobId });
    if (error) return { error: error.message || 'error' };
    return ['CLEARED', 'NOT_LOCKED', 'NOT_FOUND'].includes(data) ? data : { error: String(data) };
  } catch (e) {
    return { error: String(e?.message || e) };
  }
}
