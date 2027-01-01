/**
 * Keeping a contractor's Square connection alive.
 *
 * Square's access tokens die after 30 days. Until 12 Dec 2026 nothing renewed
 * them, so every company on Square stopped taking cards a month after
 * connecting. Square asks for a renewal at least every 7 days; one is made
 * whenever the token is about to be used and is older than that, so it needs no
 * schedule. The refresh token from this kind of sign-in works until the
 * contractor revokes it, and renewing leaves the older access token working, so
 * two requests renewing at once do no harm.
 */

const DAY_MS = 86400000;
/** A 30-day token with less than this left is more than a week old. */
const RENEW_UNDER_MS = 23 * DAY_MS;

export interface SquareConnection {
  company_id?: unknown;
  external_id?: unknown;
  access_token?: string | null;
  refresh_token?: string | null;
  token_expires_at?: string | null;
}

/**
 * The refresh token in the column, or null.
 *
 * The same column parks the one-time value of a sign-in under way, as
 * `pending:<state>`, with the token it displaced kept behind a bar. Without
 * that, pressing Connect again and then closing the tab would throw away the
 * only thing that keeps the present connection alive.
 */
export function refreshTokenIn(stored: string | null | undefined): string | null {
  const s = String(stored ?? "");
  if (!s.startsWith("pending:")) return s || null;
  const bar = s.indexOf("|");
  return bar < 0 ? null : s.slice(bar + 1) || null;
}

/** What to park while a sign-in is under way. */
export function parkedState(state: string, stored: string | null | undefined): string {
  const keep = refreshTokenIn(stored);
  return `pending:${state}` + (keep ? `|${keep}` : "");
}

/**
 * An access token fit to use now, renewed first if it is due.
 *
 * Never throws. When Square will not renew, the token we hold is returned: it
 * may have weeks left, and if it has not, Square's own refusal is what tells
 * the office to connect again. `fetch` and the settings are passed in, so this
 * reads no environment and a test cannot reach Square through it.
 */
export async function currentSquareToken(
  // deno-lint-ignore no-explicit-any
  admin: any,
  conn: SquareConnection | null | undefined,
  square: { host: string; clientId?: string; clientSecret?: string; fetch: typeof fetch },
): Promise<string | null> {
  const held = conn?.access_token || null;
  const refresh = refreshTokenIn(conn?.refresh_token);
  // Trimmed as square-oauth does when it connects: a pasted line end would let
  // a company connect and have every renewal refused.
  const clientId = square.clientId?.trim(), clientSecret = square.clientSecret?.trim();
  if (!conn || !held || !refresh || !clientId || !clientSecret) return held;
  // An unreadable date counts as due.
  if (Date.parse(String(conn.token_expires_at ?? "")) - Date.now() > RENEW_UNDER_MS) return held;

  try {
    const res = await square.fetch(`${square.host}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Square-Version": "2025-01-23" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: refresh,
      }),
      // A customer may be waiting on this, and the token held may still be good.
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.access_token) {
      console.error("square token not renewed for company", String(conn.company_id), res.status);
      return held;
    }
    // Only onto the same Square account: the owner may have connected another
    // one while this was on its way. The refresh token does not change.
    const { error } = await admin.from("payment_connections").update({
      access_token: body.access_token,
      token_expires_at: body.expires_at ?? null,
      updated_at: new Date().toISOString(),
    }).eq("company_id", conn.company_id).eq("external_id", conn.external_id);
    // Good for this request either way; the next one renews again.
    if (error) console.error("square token renewed but not saved", String(conn.company_id), error.message);
    return body.access_token;
  } catch (e) {
    console.error("square token not renewed for company", String(conn.company_id), e instanceof Error ? e.name : "error");
    return held;
  }
}
