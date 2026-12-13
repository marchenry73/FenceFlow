// TWO TABS, ONE SUBSCRIPTION.
//
// create-checkout-session made a Stripe customer for a company that had none,
// and opened a checkout, without looking whether another tab had just done the
// same. Two tabs (or a tap, a refresh and a tap) left two open checkouts. Both
// could be paid, and each one is a monthly charge. With two customers the
// "already subscribed?" check could not even see the other one.
//
// This runs the real function twice at once, against an in-memory Stripe and
// company row. Every order of the two requests' steps that a seed can produce
// is tried, not just one.
//
// OFFLINE-BY-DECLARATION: fetch and the database client are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const CO = "c0000000-0000-4000-8000-000000000001";
const SRC = readFileSync(new URL("../supabase/functions/create-checkout-session/index.ts", import.meta.url), "utf8");

function load(db, fetchImpl) {
  const js = stripTypeScriptTypes(SRC
    .replace("constructor(message: string, readonly status: number, readonly code?: string) {\n    super(message);",
      "status; code; constructor(message, status, code) {\n    super(message); this.status = status; this.code = code;"))
    .replace(/^import\s*\{[^}]*\}\s*from\s*"[^"]+";?[ \t]*$/gm, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", "createClient", js)(
    { env: { get: (k) => (k === "SITE_URL" ? "https://site.test" : "placeholder") }, serve: (h) => { handler = h; } },
    fetchImpl, () => db);
  return handler;
}

/** A company row and a Stripe account. `turn` is awaited before every step. */
function world({ company = {}, sessions = [], subscriptions = [], turn = async () => {}, onCall } = {}) {
  const w = { customers: [], sessions: [...sessions], subscriptions: [...subscriptions], clock: 1000,
    company: { id: CO, name: "Co", stripe_customer_id: null, stripe_subscription_id: null, pass_card_fee: false, ...company } };
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "U", email: "o@example.test" } }, error: null }) },
    from(table) {
      const q = { op: "read", tests: [] };
      const run = async () => {
        await turn();
        if (table === "profiles") return q.op === "count" ? { count: 1, error: null } : { data: { company_id: CO, role: "OWNER" }, error: null };
        const hit = q.tests.every((t) => t(w.company));
        if (q.op === "write") { if (hit) Object.assign(w.company, q.patch); return { data: hit ? [{ id: CO }] : [], error: null }; }
        return { data: structuredClone(w.company), error: null };
      };
      return Object.assign(q, {
        select: (_c, o) => { if (o?.head) q.op = "count"; return q; },
        update: (patch) => { q.op = "write"; q.patch = patch; return q; },
        eq: (k, v) => { if (table === "companies") q.tests.push((r) => r[k] === v); return q; },
        is: (k, v) => { q.tests.push((r) => r[k] === v); return q; },
        single: run, then: (ok, bad) => run().then(ok, bad),
      });
    },
  };
  const bad = (status, message) => Response.json({ error: { message } }, { status });
  const fetchImpl = async (url, init) => {
    await turn();
    const u = new URL(url), path = u.pathname.replace("/v1", ""), form = Object.fromEntries(init.body ?? []);
    const stop = onCall?.(w, init.method, path);
    if (stop) return stop;
    if (path.startsWith("/prices/")) return Response.json({ metadata: { plan: path.endsWith("pro") ? "Pro" : "Crew" }, recurring: { interval: "month" }, unit_amount: 9900 });
    if (path === "/customers") { const c = { id: `cus_${w.customers.length + 1}` }; w.customers.push(c); return Response.json(c); }
    if (init.method === "DELETE") { w.customers = w.customers.filter((c) => !path.endsWith(c.id)); return Response.json({ deleted: true }); }
    if (path === "/subscriptions") return Response.json({ data: w.subscriptions.filter((s) => s.customer === u.searchParams.get("customer")) });
    if (path === "/checkout/sessions" && init.method === "POST") {
      const s = { id: `cs_${Math.random().toString(36).slice(2)}`, created: Math.floor(w.clock += 0.4), status: "open", mode: "subscription", customer: form.customer, metadata: { plan: form["metadata[plan]"] } };
      s.url = "https://pay.test/" + s.id;
      w.sessions.push(s);
      return Response.json(s);
    }
    if (path === "/checkout/sessions") return Response.json({ has_more: false, data: w.sessions.filter((s) => s.customer === u.searchParams.get("customer") && s.status === u.searchParams.get("status")) });
    const id = path.split("/")[3], one = w.sessions.find((s) => s.id === id);
    if (path.endsWith("/expire")) { if (one.status !== "open") return bad(400, "not open"); one.status = "expired"; }
    return Response.json(one);
  };
  w.buy = async (priceId = "price_crew") => {
    const { error } = console;
    console.error = () => {};
    try {
      const res = await load(db, fetchImpl)(new Request("https://fn.test/x", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ priceId }) }));
      return { status: res.status, ...(await res.json()) };
    } finally { console.error = error; }
  };
  w.open = () => w.sessions.filter((s) => s.status === "open");
  return w;
}

/** Lets one waiting step through at a time, picked by a seeded draw. */
function scheduler(seed) {
  const waiting = [];
  let left = 0, n = seed;
  const pump = () => {
    if (!waiting.length) return;
    n = (n * 1103515245 + 12345) % 2147483648;
    waiting.splice(Math.floor((n / 2147483648) * waiting.length), 1)[0]();
  };
  return { turn: () => new Promise((r) => { waiting.push(r); }),
    async all(...runs) {
      left = runs.length;
      const done = Promise.all(runs.map((r) => r().finally(() => { left--; })));
      while (left) { pump(); await new Promise((r) => setImmediate(r)); }
      return done;
    } };
}

test("control: one tab gets one customer and one checkout", async () => {
  const w = world();
  const r = await w.buy();
  assert.equal(r.status, 200);
  assert.deepEqual(w.open().map((s) => s.url), [r.url]);
  assert.equal(w.company.stripe_customer_id, "cus_1");
});

for (const [label, second] of [["the same plan", "price_crew"], ["two plans", "price_pro"]]) {
  test(`two tabs at once, ${label}: one customer, one payable checkout`, async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = scheduler(seed), w = world({ turn: s.turn });
      const answers = await s.all(() => w.buy(), () => w.buy(second));
      assert.equal(w.open().length, 1, `seed ${seed}: payable checkouts`);
      assert.deepEqual(w.customers.map((c) => c.id), [w.company.stripe_customer_id], `seed ${seed}: customers`);
      assert.equal(w.open()[0].customer, w.company.stripe_customer_id, `seed ${seed}`);
      assert.ok(answers.some((a) => a.url === w.open()[0].url), `seed ${seed}: somebody was given the one that works`);
      for (const a of answers) assert.ok(a.url || a.status === 409, `seed ${seed}: ${JSON.stringify(a)}`);
    }
  });
}

test("a checkout left open in another tab is closed by the next one", async () => {
  const w = world();
  const first = await w.buy();
  w.clock += 60;
  const second = await w.buy("price_pro");
  assert.notEqual(first.url, second.url);
  assert.deepEqual(w.open().map((s) => s.url), [second.url]);
});

test("the other tab paid while this one was opening: nothing more is sold", async () => {
  const old = { id: "cs_old", created: 1, status: "open", mode: "subscription", customer: "cus_1", metadata: { plan: "Crew" }, url: "https://pay.test/old" };
  const w = world({ company: { stripe_customer_id: "cus_1" }, sessions: [old], onCall: (me, method, path) => {
    if (method === "POST" && path === "/checkout/sessions") {
      me.sessions[0].status = "complete";
      me.subscriptions.push({ id: "sub_1", status: "trialing", customer: "cus_1" });
    }
  } });
  const r = await w.buy();
  assert.equal(r.status, 409);
  assert.match(r.error, /already/i);
  assert.equal(w.open().length, 0);
});

test("when Stripe will not say what else is open, no checkout is handed out", async () => {
  for (const broken of ["list", "subscriptions"]) {
    let lists = 0;
    const w = world({ company: { stripe_customer_id: "cus_1" }, onCall: (_w, method, path) => {
      if (method !== "GET") return;
      if (broken === "list" ? path === "/checkout/sessions" : path === "/subscriptions" && ++lists > 1) {
        return Response.json({ error: { message: "busy" } }, { status: 500 });
      }
    } });
    const r = await w.buy();
    assert.equal(r.url, undefined, broken);
    assert.match(r.error, /try again/i, broken);
    assert.equal(w.open().length, 0, broken);
  }
});

test("a one-off payment checkout on the same customer is left alone", async () => {
  const other = { id: "cs_once", created: 1, status: "open", mode: "payment", customer: "cus_1", metadata: {} };
  const w = world({ company: { stripe_customer_id: "cus_1" }, sessions: [other] });
  await w.buy();
  assert.equal(w.sessions[0].status, "open");
});
