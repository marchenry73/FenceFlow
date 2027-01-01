// Square's access tokens die after 30 days and nothing renewed them, so a
// company on Square stopped taking cards a month after connecting. The message
// then said "reconnect Square", and the office had no button for it.
//
// Runs the real create-payment-link, square-oauth and token module on a fake
// database and a fake Square. Nothing reaches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";
import { currentSquareToken, parkedState, refreshTokenIn } from "../supabase/functions/_shared/square-token.ts";

const ENV = { SQUARE_APPLICATION_ID: "app", SQUARE_APPLICATION_SECRET: "placeholder", SQUARE_REDIRECT_URI: "https://fn.test/cb" };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();
const connection = (over) => ({ company_id: CO, processor: "square", external_id: "M1", access_token: "old", refresh_token: "r1", token_expires_at: inDays(-5), ...over });

/** Square, accepting only the access tokens in `good`. Renewing hands out "new". */
function square({ good = ["new"], renew = () => Response.json({ access_token: "new", expires_at: inDays(30), refresh_token: "r1" }) } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    calls.push({ path, body: init.body && JSON.parse(init.body) });
    if (path === "/oauth2/token") return renew();
    const token = String(init.headers?.Authorization ?? "").replace("Bearer ", "");
    if (!good.includes(token)) return Response.json({ errors: [{ code: "UNAUTHORIZED" }] }, { status: 401 });
    if (path === "/v2/locations") return Response.json({ locations: [{ id: "L1", status: "ACTIVE" }] });
    if (path === "/v2/online-checkout/payment-links") return Response.json({ payment_links: [{ id: "pl", order_id: "ord" }], payment_link: { id: "pl", order_id: "ord", url: "https://square.test/pay" } });
    return Response.json({});
  };
  return { calls, fetchImpl, renewals: () => calls.filter((c) => c.path === "/oauth2/token") };
}
const renewing = (conn, sq, admin) => currentSquareToken(admin, conn,
  { host: "https://connect.test", clientId: "app", clientSecret: "placeholder", fetch: sq.fetchImpl });
const quietly = async (run) => {
  const { error } = console;
  console.error = () => {};
  try { return await run(); } finally { console.error = error; }
};

test("a homeowner can still pay a company that connected Square 35 days ago", async () => {
  const sq = square();
  const w = world("create-payment-link", { conn: connection(), fetchImpl: sq.fetchImpl, env: ENV });
  const r = await w.post({ quoteToken: TOKEN, kind: "deposit" });
  assert.deepEqual([r.status, r.body.url], [200, "https://square.test/pay"], JSON.stringify(r.body));
  assert.deepEqual(sq.renewals().map((c) => c.body), [{ client_id: "app", client_secret: "placeholder", grant_type: "refresh_token", refresh_token: "r1" }]);
  const kept = w.tables.payment_connections[0];
  assert.deepEqual([kept.access_token, kept.refresh_token], ["new", "r1"]);
  assert.ok(Date.parse(kept.token_expires_at) > Date.now() + 29 * 86400000);
});

test("links on a cancelled job are closed with a renewed token too", async () => {
  const sq = square();
  const w = world("create-payment-link", { conn: connection(), fetchImpl: sq.fetchImpl, env: ENV, job: { cancelled_at: inDays(-1) } });
  w.tables.job_payments = [{ id: "jp", company_id: CO, job_sync_id: JOB, status: "pending", kind: "deposit", amount_cents: 40000,
    processor: "square", livemode: false, stripe_id: "pl", external_id: "ord", payment_url: "https://square.test/pay" }];
  const r = await w.post({ closeOpenLinks: true, jobSyncId: JOB }, { Authorization: "Bearer t" });
  assert.deepEqual([r.status, r.body], [200, { closed: 1, stillOpen: [] }]);
  assert.equal(w.tables.payment_connections[0].access_token, "new");
});

test("a token is renewed once it is a week old, and not before", async () => {
  for (const [left, times] of [[29, 0], [24, 0], [22, 1], [1, 1], [-40, 1]]) {
    const sq = square(), conn = connection({ token_expires_at: inDays(left) });
    assert.equal(await renewing(conn, sq, adminFor()), times ? "new" : "old", `${left} days left`);
    assert.equal(sq.renewals().length, times, `${left} days left`);
  }
  const sq = square();
  assert.equal(await renewing(connection({ token_expires_at: null }), sq, adminFor()), "new", "no date: renewed");
});

/** Records the update and what it was limited to. */
function adminFor(error = null) {
  const seen = [];
  return { seen, from: () => ({ update: (patch) => {
    const q = { eq: (k, v) => { seen.push([k, v]); return q; }, then: (ok) => Promise.resolve({ error }).then(ok) };
    seen.push(patch);
    return q;
  } }) };
}

test("when Square will not renew, the token we hold is used and nothing is written", async () => {
  const refusals = [() => Response.json({}, { status: 401 }), () => new Response("<html>", { status: 502 }), () => Response.json({}), () => { throw new Error("offline"); }];
  for (const renew of refusals) {
    const admin = adminFor();
    assert.equal(await quietly(() => renewing(connection(), square({ renew }), admin)), "old");
    assert.deepEqual(admin.seen, []);
  }
});

test("a renewed token that could not be saved is still used, and only its own Square account is written", async () => {
  const admin = adminFor({ message: "connection reset" });
  assert.equal(await quietly(() => renewing(connection(), square(), admin)), "new");
  assert.deepEqual(admin.seen.slice(1), [["company_id", CO], ["external_id", "M1"]]);
  assert.ok(!("refresh_token" in admin.seen[0]), "a sign-in parked there must not be wiped");
});

test("access that was ended at Square says which button to press", async () => {
  const sq = square({ good: [], renew: () => Response.json({}, { status: 401 }) });
  const w = world("create-payment-link", { conn: connection(), fetchImpl: sq.fetchImpl, env: ENV });
  const office = await w.post({ jobSyncId: JOB, amount: 400, amountCents: 40000, kind: "deposit" }, { Authorization: "Bearer t" });
  assert.equal(office.status, 409, JSON.stringify(office.body));
  assert.match(office.body.error, /Connect Square again/);
});

test("a connection that cannot be read never sends a Square customer to another checkout", async () => {
  const sq = square();
  const w = world("create-payment-link", { conn: connection(), fetchImpl: sq.fetchImpl, env: ENV, readErrors: { payment_connections: { message: "connection reset" } } });
  const r = await w.post({ quoteToken: TOKEN, kind: "deposit" });
  assert.deepEqual([r.status, r.body], [500, { code: "processor_unreadable" }]);
  assert.deepEqual(sq.calls, [], "neither Square nor Stripe was asked for a link");
});

// -------------------------------------------------------------- connecting again
const start = async (w) => new URL((await (await w.call({ headers: { Authorization: "Bearer t" } }, "action=start")).json()).url).searchParams.get("state");

test("pressing Connect again and closing the tab keeps the present connection renewable", async () => {
  const w = world("square-oauth", { conn: connection(), env: ENV });
  await start(w);
  await start(w);
  const row = w.tables.payment_connections[0];
  assert.match(row.refresh_token, /^pending:/);
  assert.equal(refreshTokenIn(row.refresh_token), "r1", "after two abandoned tries");
  assert.equal(await renewing(row, square(), adminFor()), "new");
});

test("connecting asks for everything the webhook needs, chargebacks included, and nothing that writes one", async () => {
  const w = world("square-oauth", { conn: connection(), env: ENV });
  const { url } = await (await w.call({ headers: { Authorization: "Bearer t" } }, "action=start")).json();
  assert.deepEqual(new URL(url).searchParams.get("scope").split(" ").sort(),
    ["DISPUTES_READ", "MERCHANT_PROFILE_READ", "ORDERS_READ", "ORDERS_WRITE", "PAYMENTS_READ", "PAYMENTS_WRITE"]);
});

test("finishing it replaces the tokens, and a made-up state matches nobody", async () => {
  const fetchImpl = async (u) => Response.json(String(u).endsWith("/oauth2/token")
    ? { access_token: "a2", refresh_token: "r2", merchant_id: "M1", expires_at: inDays(30) } : { merchant: { business_name: "Acme" } });
  const w = world("square-oauth", { conn: connection(), env: ENV, fetchImpl });
  const state = await start(w), row = w.tables.payment_connections[0];
  const land = async (s) => new URL((await w.call({}, `action=callback&code=c&state=${encodeURIComponent(s)}`)).headers.get("location")).searchParams.get("square");
  for (const s of ["%", "", state.slice(0, 8), state.slice(0, -1) + "%"]) assert.equal(await land(s), "failed", s);
  assert.equal(row.access_token, "old");
  assert.equal(await land(state), "connected");
  assert.deepEqual([row.access_token, row.refresh_token], ["a2", "r2"]);
});

test("a first connection parks nothing but the state", () => {
  assert.equal(parkedState("s", null), "pending:s");
  assert.equal(parkedState("s", "pending:x"), "pending:s");
  assert.equal(refreshTokenIn("pending:x"), null);
});

test("the office can connect Square again, in every language, and Stripe is as it was", async () => {
  const html = read("website/dashboard.html");
  const cut = (from, to) => { const i = html.indexOf(from); assert.ok(i >= 0, from); return html.slice(i, html.indexOf(to, i) + to.length); };
  const src = cut("\nconst PROCESSORS = [", "\n];") + cut("\nfunction renderProcessor(", "\n}\n");
  for (const lang of ["en", "es", "fr"]) {
    const dict = (await import(`../website/js/i18n/${lang}.mjs`)).default;
    for (const [processor, connected, label, kind] of [
      ["square", true, "billConnectSquareAgainBtn", "ok"], ["square", false, "billConnectSquareBtn", "info"],
      ["stripe", false, "billConnectStripeBtn", "info"], ["stripe", true, null, "ok"]]) {
      let drawn = "", said, pressed = 0;
      const els = { processorBox: { querySelectorAll: () => [] }, processorMsg: {},
        processorChoices: { set innerHTML(v) { drawn = v; }, insertAdjacentHTML: (_w, v) => { drawn += v; } },
        connectProc: { addEventListener: () => { pressed++; } } };
      const ctx = vm.createContext({ $: (id) => els[id], esc: String, tr: (k) => { assert.ok(dict[k], `${lang} ${k}`); return dict[k]; },
        profile: { role: "OWNER" }, paymentConn: { processor, connected, display_name: "Acme" }, paymentConnUnread: false, msg: (_id, _t, k) => { said = k; } });
      vm.runInContext(src + "renderProcessor();", ctx);
      assert.equal(drawn.includes('id="connectProc"'), !!label, `${lang} ${processor} ${connected}`);
      if (label) assert.ok(drawn.includes(`>${dict[label]}<`), `${lang} ${label}`);
      assert.deepEqual([said, pressed], [kind, label ? 1 : 0]);
    }
  }
});
