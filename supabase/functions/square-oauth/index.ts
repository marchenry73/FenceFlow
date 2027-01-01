/**
 * Connecting a contractor's own Square account.
 *
 * Two jobs behind one URL, because Square needs a single registered redirect:
 *
 *   ?action=start     signed-in contractor -> the Square consent screen
 *   ?action=callback  Square -> here, with a code to exchange for a token
 *
 * The money never touches FenceFlowApp. This only obtains permission to create
 * payment links on the contractor's account and to hear when one is paid.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { parkedState } from "../_shared/square-token.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

/** Sandbox and production are different hosts, and mixing them fails opaquely. */
function squareHost(): string {
  return (Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  const action = url.searchParams.get("action") ?? "start";

  const appId = (Deno.env.get("SQUARE_APPLICATION_ID") ?? "").trim();
  const appSecret = (Deno.env.get("SQUARE_APPLICATION_SECRET") ?? "").trim();
  const site = (Deno.env.get("SITE_URL") ?? "").trim() || "https://fenceflowapp.com";
  const redirectUri = (Deno.env.get("SQUARE_REDIRECT_URI") ?? "").trim();

  if (!appId || !appSecret || !redirectUri) {
    return json({
      error: "Square is not set up on this FenceFlowApp yet. " +
             "It needs a Square application id, secret and redirect URL.",
    }, 501);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ---------------------------------------------------------------- start ---
  if (action === "start") {
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Sign in first." }, 401);

    const { data: userData } = await admin.auth.getUser(jwt);
    const userId = userData?.user?.id;
    if (!userId) return json({ error: "Sign in first." }, 401);

    const { data: profile } = await admin
      .from("profiles").select("company_id, role").eq("id", userId).maybeSingle();
    if (!profile?.company_id) return json({ error: "You are not part of a business yet." }, 400);
    if (profile.role !== "OWNER") {
      return json({ error: "Only the owner can connect the business's Square account." }, 403);
    }

    // A one-time value tying the round trip together, so nobody can hand a
    // contractor a link that attaches THEIR Square account to somebody else's
    // company.
    const state = crypto.randomUUID();
    /* NOT `processor: "square"` -- that is what the CALLBACK writes, once an
       account actually exists.

       This upsert used to set it here, before anything was connected. A
       company taking card payments through the platform Stripe link that
       clicked Connect Square and then closed the tab lost its card button on
       the spot: paymentsReadyFrom (_shared/payments-ready.ts) answers false
       for square with no access token, and create-payment-link answers 409.
       There is no disconnect action in this function, so the only way back was
       to go and finish connecting Square.

       Only the parked state is written now. The callback finds the row by
       refresh_token = pending:<state> and never by processor, so nothing
       downstream wants it. processor is NOT NULL DEFAULT 'none' and PostgREST
       sets only the columns in the payload: a new row gets 'none', which is
       true, and an existing row keeps what it had, which is also true.
       OMITTED rather than nulled -- an explicit null beats the default and
       would fail the NOT NULL. */
    const { data: held, error: heldError } = await admin.from("payment_connections")
      .select("refresh_token").eq("company_id", profile.company_id).maybeSingle();
    const { error: parkError } = heldError ? { error: heldError } : await admin.from("payment_connections").upsert({
      company_id: profile.company_id,
      // Parked where the refresh token will go, with the one it displaces kept
      // beside it. No client can read this table, and the real token
      // overwrites both when the exchange completes.
      refresh_token: parkedState(state, held?.refresh_token),
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id" });
    // Not parked, the way back from Square would only ever say "expired".
    if (parkError) {
      console.error("square-oauth: could not start", parkError.message);
      return json({ error: "Could not start connecting Square. Please try again." }, 500);
    }

    const scopes = [
      "MERCHANT_PROFILE_READ",
      "PAYMENTS_READ",
      "PAYMENTS_WRITE",
      "ORDERS_READ",
      "ORDERS_WRITE",
      // Read only. By Square's documentation its chargeback events go only to an
      // app the account granted this to. An account connected before this was
      // asked for has to be connected again for square-webhook to hear of one.
      "DISPUTES_READ",
    ].join("+");

    const authorize = `${squareHost()}/oauth2/authorize` +
      `?client_id=${encodeURIComponent(appId)}` +
      `&scope=${scopes}` +
      `&session=false` +
      `&state=${encodeURIComponent(state)}`;

    return json({ url: authorize });
  }

  // ------------------------------------------------------------- callback ---
  if (action === "callback") {
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    const denied = url.searchParams.get("error");

    const back = (msg: string) =>
      Response.redirect(`${site}/dashboard.html?square=${encodeURIComponent(msg)}`, 302);

    if (denied) return back("cancelled");
    // The state is put in a pattern below, so it must be exactly the kind of
    // value we hand out: a "%" here would match somebody else's sign-in.
    if (!code || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(state)) return back("failed");

    // Which company started this. Anything else is somebody replaying a link.
    // A pattern, because the refresh token it displaced may follow it.
    const { data: conn } = await admin
      .from("payment_connections")
      .select("company_id")
      .like("refresh_token", `pending:${state}%`)
      .maybeSingle();
    if (!conn?.company_id) return back("expired");

    const res = await fetch(`${squareHost()}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Square-Version": "2025-01-23" },
      body: JSON.stringify({
        client_id: appId,
        client_secret: appSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.access_token) return back("failed");

    // What the contractor will see, so they can tell it is the right account.
    const who = await fetch(`${squareHost()}/v2/merchants/${body.merchant_id}`, {
      headers: {
        Authorization: `Bearer ${body.access_token}`,
        "Square-Version": "2025-01-23",
      },
    }).then((r) => r.json()).catch(() => null);
    const displayName = who?.merchant?.business_name ?? "";

    const { error: saveError } = await admin.from("payment_connections").update({
      processor: "square",
      external_id: String(body.merchant_id ?? ""),
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? null,
      // Square's tokens expire after 30 days. currentSquareToken
      // (_shared/square-token.ts) reads this and the refresh token to renew.
      token_expires_at: body.expires_at ?? null,
      display_name: displayName,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("company_id", conn.company_id);
    // "Connected" is only true once the token is kept.
    if (saveError) {
      console.error("square-oauth: connected at Square, not saved here", saveError.message);
      return back("failed");
    }

    return back("connected");
  }

  return json({ error: "Unknown action." }, 400);
});
