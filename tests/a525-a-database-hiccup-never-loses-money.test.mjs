// A payment processor retries an event that was answered 500, and never one
// that was answered 200. The database client answers a failed call with
// { error } and does not throw. So every call whose error nobody looked at
// was a way to lose a payment, a refund, a chargeback or a paid-up company.
//
// This runs the real stripe-webhook and square-webhook. For each kind of event
// it fails the first database call, then only the second, and so on, delivers
// the event again, and requires the same books as a day with no failure.
// No network and no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as squareToken from "../supabase/functions/_shared/square-token.ts";

const CO = "c0000000-0000-4000-8000-000000000001", JOB = "JOB-1";
const STRIPE_SECRET = "whsec_placeholder", SQUARE_KEY = "square_key_placeholder", SQUARE_URL = "https://fn.test/square-webhook";
const ENV = { STRIPE_WEBHOOK_SECRET: STRIPE_SECRET, STRIPE_SECRET_KEY: "sk_placeholder", SUPABASE_URL: "https://project.test",
  SUPABASE_SERVICE_ROLE_KEY: "service", SQUARE_WEBHOOK_SIGNATURE_KEY: SQUARE_KEY, SQUARE_WEBHOOK_URL: SQUARE_URL, SQUARE_ENVIRONMENT: "production" };

/** The real function, its imports swapped for a fake client and the real shared modules. */
function load(name, { db, env = {}, fetchImpl }) {
  const ts = readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8")
    // Deno allows fields declared in a constructor's brackets; Node's stripper does not.
    .replace("constructor(message: string, readonly status: number, readonly code?: string) {\n    super(message);",
      "status; code; constructor(message, status, code) {\n    super(message); this.status = status; this.code = code;");
  let js = stripTypeScriptTypes(ts);
  const given = { createClient: () => db };
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  for (const [, list, from] of js.matchAll(importRe)) {
    const module = { "../_shared/record-payment.ts": recordPayment, "../_shared/push-recipients.ts": pushRecipients, "../_shared/square-token.ts": squareToken }[from];
    for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (n !== "createClient") { assert.ok(module && n in module, `${n} from ${from}`); given[n] = module[n]; }
    }
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  const vars = { ...ENV, ...env };
  new Function("Deno", "fetch", ...Object.keys(given), js)(
    { env: { get: (k) => vars[k] }, serve: (h) => { handler = h; } },
    fetchImpl ?? (async (u) => { throw new Error("unexpected fetch: " + u); }), ...Object.values(given));
  return handler;
}

/** An in-memory service-role client. `failAt` makes the nth call fail the way an outage does. */
function fakeDb(tables) {
  const db = { tables: structuredClone(tables), calls: 0, failAt: 0, released: [] };
  let seq = 0;
  const hiccup = () => (++db.calls === db.failAt ? { data: null, error: { message: "connection reset" } } : null);
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", tests: [], max: Infinity }); }
    select() { this.returning = true; return this; }
    eq(k, v) { this.tests.push((r) => String(r[k]) === String(v)); return this; }
    is(k) { this.tests.push((r) => r[k] == null); return this; }
    order() { return this; }
    limit(n) { this.max = n; return this; }
    insert(p) { return Object.assign(this, { op: "insert", payload: p, returning: false }); }
    update(p) { return Object.assign(this, { op: "update", payload: p, returning: false }); }
    upsert(p, o) { return Object.assign(this, { op: "upsert", payload: p, key: o.onConflict.split(",") }); }
    single() { this.one = "single"; return this.run(); }
    maybeSingle() { this.one = "maybe"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const failed = hiccup();
      if (failed) return failed;
      const rows = (db.tables[this.table] ??= []);
      if (this.op === "upsert") {
        const old = rows.find((r) => this.key.every((k) => r[k] === this.payload[k]));
        if (old) Object.assign(old, this.payload); else rows.push({ id: `new-${++seq}`, ...this.payload });
        return { data: null, error: null };
      }
      let hit;
      if (this.op === "insert") { hit = [{ id: `new-${++seq}`, ...this.payload }]; rows.push(hit[0]); }
      else hit = rows.filter((r) => this.tests.every((t) => t(r))).slice(0, this.max);
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      if (!this.one) return { data: this.op === "select" || this.returning ? structuredClone(hit) : null, error: null };
      if (hit.length > 1 || (this.one === "single" && !hit.length)) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
      return { data: hit[0] ? structuredClone(hit[0]) : null, error: null };
    }
  }
  db.from = (t) => new Query(t);
  db.rpc = async (name, args) => {
    const failed = hiccup();
    if (failed) return failed;
    assert.equal(name, "release_for_payment");
    db.tables.companies.filter((c) => c.id === args.cid).forEach((c) => { c.suspended = false; });
    return { data: true, error: null };
  };
  return db;
}

const request = (over) => ({ id: "jp-1", company_id: CO, job_sync_id: JOB, status: "pending", livemode: true, processor: "stripe",
  stripe_id: "plink_1", external_id: "", amount_cents: 50000, fee_cents: 0, kind: "deposit", currency: "usd", ...over });
const world = ({ payments = [request()], ledger = [], job = {}, company = {}, connections } = {}) => ({
  jobs: [{ id: "row-1", sync_id: JOB, company_id: CO, contract_total: 1000, refunded_amount: 0, amount_paid: 0, payment_status: "UNPAID", ...job }],
  job_payments: payments, payment_records: ledger,
  companies: [{ id: CO, stripe_subscription_id: "sub_1", subscription_status: "past_due", suspended: true, ...company }],
  payment_connections: connections ?? [{ company_id: CO, processor: "square", external_id: "M1", access_token: "tok" }],
});
const cash = { id: "cash", company_id: CO, job_sync_id: JOB, sync_id: "cash-1", amount: 300 };
const paid = (over) => request({ status: "paid", external_id: "pi_1", ...over });
const squareRequest = (over) => request({ processor: "square", stripe_id: null, external_id: "ord_1", ...over });
const subscription = (over) => ({ id: "sub_1", status: "active", metadata: { company_id: CO, plan: "Crew" }, items: { data: [] }, ...over });
const invoice = (over) => ({ id: "in_1", amount_paid: 9900, subscription: "sub_1", ...over });
const usd = (amount) => ({ amount, currency: "USD" });

const stripeEvent = (type, object, over = {}) => ({ id: "evt_1", type, livemode: true, created: Math.floor(Date.now() / 1000), data: { object }, ...over });
const squareEvent = (type, object) => ({ merchant_id: "M1", type, data: { object } });

async function send(fn, db, event, opts = {}) {
  const raw = JSON.stringify(event), t = Math.floor(Date.now() / 1000);
  const headers = fn === "stripe-webhook"
    ? { "stripe-signature": `t=${t},v1=${createHmac("sha256", STRIPE_SECRET).update(`${t}.${raw}`).digest("hex")}` }
    : { "x-square-hmacsha256-signature": createHmac("sha256", SQUARE_KEY).update(SQUARE_URL + raw).digest("base64") };
  const res = await load(fn, { db, ...opts })(new Request("https://fn.test/" + fn, { method: "POST", headers, body: raw }));
  return { status: res.status, text: await res.text() };
}
const squareApi = async (u) => { assert.match(String(u), /\/v2\/payments\/pay_1$/); return Response.json({ payment: { order_id: "ord_1" } }); };
/** The books, with the clock taken out. */
const books = (db) => JSON.parse(JSON.stringify(db.tables).replace(/"\d{4}-\d\d-\d\dT[^"]*"/g, '"(a time)"'));

const quiet = async (run) => {
  const { error, log } = console;
  console.error = console.log = () => {};
  try { return await run(); } finally { Object.assign(console, { error, log }); }
};

const session = { id: "cs_1", mode: "payment", payment_status: "paid", payment_link: "plink_1", payment_intent: "pi_1", amount_total: 50000, livemode: true };
const dispute = { id: "dp_1", amount: 50000, currency: "usd", reason: "fraudulent", status: "lost", payment_intent: "pi_1", created: 1 };
const CASES = [
  ["a deposit paid by card", "stripe-webhook", world({ ledger: [cash] }), stripeEvent("checkout.session.completed", session),
    (b) => assert.deepEqual([b.jobs[0].amount_paid, b.job_payments[0].status], [800, "paid"])],
  ["a second payment on a paid link", "stripe-webhook", world({ payments: [paid({ external_id: "pi_0" })] }), stripeEvent("checkout.session.completed", session),
    (b) => assert.deepEqual([b.jobs[0].amount_paid, b.job_payments.length], [500, 2])],
  ["a balance charged to the saved card", "stripe-webhook", world({ payments: [request({ external_id: "pi_9" })] }),
    stripeEvent("payment_intent.succeeded", { id: "pi_9", amount: 50000, currency: "usd", livemode: true, metadata: { off_session: "true", job_sync_id: JOB, company_id: CO } }),
    (b) => assert.deepEqual([b.jobs[0].amount_paid, b.job_payments[0].status], [500, "paid"])],
  ["a bank debit that bounced", "stripe-webhook", world(), stripeEvent("checkout.session.async_payment_failed", session),
    (b) => assert.equal(b.job_payments[0].status, "failed")],
  ["a saved card that was declined", "stripe-webhook", world({ payments: [request({ external_id: "pi_9", stripe_id: null, payment_url: "" })] }),
    stripeEvent("payment_intent.payment_failed", { id: "pi_9", amount: 50000, metadata: { job_sync_id: JOB, company_id: CO } }),
    (b) => assert.equal(b.job_payments[0].status, "failed")],
  ["a refund", "stripe-webhook", world({ payments: [paid()], job: { amount_paid: 0, payment_status: "DEPOSIT_PAID" } }),
    stripeEvent("refund.updated", { id: "re_1", status: "succeeded", amount: 50000, currency: "usd", payment_intent: "pi_1" }),
    (b) => assert.deepEqual([b.payment_records[0].amount, b.jobs[0].payment_status], [-500, "UNPAID"])],
  ["a chargeback", "stripe-webhook", world({ payments: [paid()] }), stripeEvent("charge.dispute.funds_withdrawn", dispute),
    (b) => assert.deepEqual([b.payment_records[0].amount, b.jobs[0].dispute_status], [-500, "lost"])],
  ["a new subscription", "stripe-webhook", world({ company: { stripe_subscription_id: null } }),
    stripeEvent("checkout.session.completed", { mode: "subscription", subscription: "sub_1", metadata: { company_id: CO, plan: "Crew" } }),
    (b) => assert.deepEqual([b.companies[0].stripe_subscription_id, b.companies[0].suspended], ["sub_1", false])],
  ["a subscription that became active", "stripe-webhook", world(), stripeEvent("customer.subscription.updated", subscription()),
    (b) => assert.deepEqual([b.companies[0].subscription_status, b.companies[0].suspended], ["active", false])],
  ["a subscription that ended", "stripe-webhook", world(), stripeEvent("customer.subscription.deleted", subscription()),
    (b) => assert.equal(b.companies[0].subscription_status, "canceled")],
  ["a monthly bill that was paid", "stripe-webhook", world(), stripeEvent("invoice.payment_succeeded", invoice()),
    (b) => assert.deepEqual([b.companies[0].subscription_status, b.companies[0].suspended], ["active", false])],
  ["a monthly bill that failed", "stripe-webhook", world({ company: { subscription_status: "active" } }), stripeEvent("invoice.payment_failed", invoice({ amount_paid: 0 })),
    (b) => assert.deepEqual([b.companies[0].subscription_status, b.companies[0].grace_ends_at], ["past_due", "(a time)"])],
  ["a Square payment", "square-webhook", world({ payments: [squareRequest()], ledger: [cash] }),
    squareEvent("payment.updated", { payment: { id: "pay_1", status: "COMPLETED", order_id: "ord_1", amount_money: usd(50000) } }),
    (b) => assert.deepEqual([b.jobs[0].amount_paid, b.job_payments[0].status], [800, "paid"])],
  ["a Square card that was declined", "square-webhook", world({ payments: [squareRequest()] }),
    squareEvent("payment.updated", { payment: { id: "pay_1", status: "FAILED", order_id: "ord_1", amount_money: usd(50000) } }),
    (b) => assert.deepEqual(b.job_payments.map((p) => p.status), ["pending", "failed"])],
  ["a Square refund", "square-webhook", world({ payments: [squareRequest({ status: "paid" })], job: { payment_status: "DEPOSIT_PAID" } }),
    squareEvent("refund.updated", { refund: { id: "re_1", status: "COMPLETED", order_id: "ord_1", amount_money: usd(50000) } }),
    (b) => assert.deepEqual([b.payment_records[0].amount, b.jobs[0].payment_status], [-500, "UNPAID"])],
  ["a Square chargeback", "square-webhook", world({ payments: [squareRequest({ status: "paid" })] }),
    squareEvent("dispute.state.updated", { dispute: { id: "dp_1", state: "LOST", reason: "FRAUD", amount_money: usd(50000), disputed_payment: { payment_id: "pay_1" } } }),
    (b) => assert.deepEqual([b.payment_records[0].amount, b.jobs[0].dispute_status], [-500, "LOST"])],
];

for (const [name, fn, tables, event, check] of CASES) {
  test(`${name}: whichever database call fails, the event is asked for again and lands whole`, async () => {
    const opts = { fetchImpl: fn === "square-webhook" ? squareApi : undefined };
    const clean = fakeDb(tables);
    assert.equal((await send(fn, clean, event, opts)).status, 200);
    check(books(clean));
    assert.ok(clean.calls >= 1,"control: the event really used the database");
    for (let n = 1; n <= clean.calls; n++) {
      const db = fakeDb(tables);
      db.failAt = n;
      const first = await quiet(() => send(fn, db, event, opts));
      assert.equal(first.status, 500, `call ${n} of ${clean.calls} failed and the answer was ${first.status}: ${first.text}`);
      db.failAt = 0;
      assert.equal((await quiet(() => send(fn, db, event, opts))).status, 200);
      assert.deepEqual(books(db), books(clean), `call ${n} of ${clean.calls}`);
    }
  });
}

test("a broken push sign-in stops neither the money nor what comes after it", async () => {
  for (const [name, fn, tables, event] of CASES) {
    const clean = fakeDb(tables), db = fakeDb(tables);
    const fetchImpl = fn === "square-webhook" ? squareApi : undefined;
    await send(fn, clean, event, { fetchImpl });
    for (const d of [clean, db]) Object.assign(d.tables, { profiles: [{ id: "U", company_id: CO, role: "OWNER" }], device_tokens: [] });
    db.from = ((from) => (t) => (t === "device_tokens"
      ? { select: () => ({ eq: () => ({ in: async () => ({ data: [{ token: "T", user_id: "U" }], error: null }) }) }) } : from(t)))(db.from);
    const r = await quiet(() => send(fn, db, event, { fetchImpl, env: { FIREBASE_SERVICE_ACCOUNT: "{not json" } }));
    assert.equal(r.status, 200, name + ": " + r.text);
    assert.deepEqual(books(db), books(clean), name);
  }
});

// An event retried after a 500 can arrive hours later, behind newer ones.
const late = (type, object) => stripeEvent(type, object, { created: Math.floor(Date.now() / 1000) - 7200 });
const stripeSays = (status) => async (u) => {
  assert.equal(String(u), "https://api.stripe.com/v1/subscriptions/sub_1");
  return Response.json(subscription({ status }));
};
const companyAfter = async (event, status, company) => {
  const db = fakeDb(world({ company }));
  const r = await quiet(() => send("stripe-webhook", db, event, { fetchImpl: stripeSays(status) }));
  assert.equal(r.status, 200, r.text);
  return db.tables.companies[0];
};

test("an old 'payment failed' does not put a company that has since paid on a countdown", async () => {
  const c = await companyAfter(late("invoice.payment_failed", invoice()), "active", { subscription_status: "active", suspended: false });
  assert.deepEqual([c.subscription_status, c.grace_ends_at], ["active", undefined]);
  const still = await companyAfter(late("invoice.payment_failed", invoice()), "past_due", { subscription_status: "active" });
  assert.equal(still.subscription_status, "past_due", "control: still owed, so still recorded");
});

test("an old 'paid' or 'active' does not revive a subscription that has since ended", async () => {
  const ended = { subscription_status: "canceled", suspended: true };
  for (const event of [late("invoice.payment_succeeded", invoice()), late("customer.subscription.updated", subscription())]) {
    const c = await companyAfter(event, "canceled", ended);
    assert.deepEqual([c.subscription_status, c.suspended], ["canceled", true], event.type);
    const good = await companyAfter(event, "active", ended);
    assert.deepEqual([good.subscription_status, good.suspended], ["active", false], "control: " + event.type);
  }
  const checkout = late("checkout.session.completed", { mode: "subscription", subscription: "sub_1", metadata: { company_id: CO } });
  assert.equal((await companyAfter(checkout, "canceled", { ...ended, stripe_subscription_id: "sub_0" })).stripe_subscription_id, "sub_0");
});

test("if Stripe cannot be asked about an old event, it is asked for again", async () => {
  const db = fakeDb(world());
  const down = async () => Response.json({ error: { message: "try later" } }, { status: 503 });
  const r = await send("stripe-webhook", db, late("invoice.payment_failed", invoice()), { fetchImpl: down });
  assert.equal(r.status, 500);
  assert.equal(db.tables.companies[0].grace_ends_at, undefined);
});

test("a sandbox subscription checkout never touches a real company", async () => {
  const db = fakeDb(world());
  const event = stripeEvent("checkout.session.completed", { mode: "subscription", subscription: "sub_TEST", metadata: { company_id: CO } }, { livemode: false });
  assert.equal((await quiet(() => send("stripe-webhook", db, event))).status, 200);
  assert.deepEqual([db.tables.companies[0].stripe_subscription_id, db.tables.companies[0].suspended], ["sub_1", true]);
});

const squarePaid = squareEvent("payment.updated", { payment: { id: "pay_1", status: "COMPLETED", order_id: "ord_1", amount_money: usd(50000) } });
test("one Square account connected to two companies still has its payments booked, to the right one", async () => {
  const link = { processor: "square", external_id: "M1" };
  const db = fakeDb(world({ payments: [squareRequest()], connections: [{ ...link, company_id: "OTHER", access_token: "a" }, { ...link, company_id: CO, access_token: "b" }] }));
  const r = await send("square-webhook", db, squarePaid);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(db.tables.payment_records.map((p) => [p.company_id, p.amount]), [[CO, 500]]);
});

test("a payment that really is not ours is still answered 200, so nobody retries it for ever", async () => {
  for (const [fn, event] of [["stripe-webhook", stripeEvent("checkout.session.completed", session)], ["square-webhook", squarePaid]]) {
    const db = fakeDb(world({ payments: [] }));
    assert.equal((await send(fn, db, event)).status, 200);
    assert.deepEqual(db.tables.payment_records, []);
  }
});

// A declined card does not close the link it was tried on. Everything that
// closes, caps or hands back links reads status = pending, so marking the
// request failed left a payable link that nothing could see any more.
const attempt = (id, status) => squareEvent("payment.updated", { payment: { id, status, order_id: "ord_1", amount_money: usd(50000) } });

test("a card declined on a Square link is recorded beside the request, which stays open, once per attempt", async () => {
  const db = fakeDb(world({ payments: [squareRequest({ payment_url: "https://square.test/1" })] }));
  const rows = () => db.tables.job_payments.map((p) => [p.external_id, p.status, p.payment_url]);
  for (const event of [attempt("try_1", "FAILED"), attempt("try_1", "FAILED"), attempt("try_2", "CANCELED")]) {
    assert.equal((await send("square-webhook", db, event)).status, 200);
  }
  assert.deepEqual(rows(), [["ord_1", "pending", "https://square.test/1"], ["try_1", "failed", ""], ["try_2", "canceled", ""]]);
  assert.deepEqual([db.tables.job_payments[1].company_id, db.tables.job_payments[1].job_sync_id, db.tables.job_payments[1].amount_cents], [CO, JOB, 50000]);
  assert.equal(db.tables.jobs[0].amount_paid, 0);

  // The third card works: paid, and the two before it stop being an alert.
  assert.equal((await send("square-webhook", db, attempt("try_3", "COMPLETED"))).status, 200);
  assert.deepEqual(rows().map((r) => r[1]), ["paid", "superseded", "superseded"]);
  assert.equal(db.tables.jobs[0].amount_paid, 500);
});

test("a late failure on a Square request already paid, or closed by the office, changes nothing", async () => {
  for (const status of ["paid", "superseded"]) {
    const db = fakeDb(world({ payments: [squareRequest({ status })] }));
    assert.equal((await send("square-webhook", db, attempt("try_1", "CANCELED"))).status, 200);
    assert.deepEqual(db.tables.job_payments.map((p) => p.status), [status]);
  }
});

test("a declined saved card does not mark some other open link on the job failed", async () => {
  const db = fakeDb(world({ payments: [request({ payment_url: "https://pay.test/1" })] }));
  const event = stripeEvent("payment_intent.payment_failed", { id: "pi_9", amount: 50000, metadata: { off_session: "true", job_sync_id: JOB, company_id: CO } });
  assert.equal((await send("stripe-webhook", db, event)).status, 200);
  assert.equal(db.tables.job_payments[0].status, "pending", "that deposit link still takes money");
});

test("an old event about an ended subscription is not written onto a company that has none", async () => {
  const c = await companyAfter(late("customer.subscription.updated", subscription()), "canceled", { stripe_subscription_id: null, subscription_status: "trialing" });
  assert.deepEqual([c.stripe_subscription_id, c.subscription_status], [null, "trialing"]);
});

test("Billing says a declined card did not go through, in every language, not 'Waiting'", async () => {
  const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
  assert.match(page, /p\.status === 'failed' \|\| p\.status === 'canceled' \? stateChip\('blocked', tr\('billFailedWord'\)\)/);
  for (const lang of ["en", "es", "fr"]) assert.ok((await import(`../website/js/i18n/${lang}.mjs`)).default.billFailedWord, lang);
});

test("a Square chargeback is asked for again when Square will not say which payment it was", async () => {
  const event = CASES.at(-1)[3];
  const answer = (status) => send("square-webhook", fakeDb(world({ payments: [squareRequest()] })), event, { fetchImpl: async () => Response.json({}, { status }) });
  assert.equal((await answer(401)).status, 500);
  assert.equal((await answer(503)).status, 500);
  assert.equal((await answer(404)).status, 200);
});

// ---------------------------------------------------------------- buying a plan
function checkoutDb(failing) {
  const ran = [];
  return { ran, auth: { getUser: async () => ({ data: { user: { id: "U", email: "o@example.test" } }, error: null }) },
    from: (table) => {
      const q = { op: "read" };
      const run = async () => {
        ran.push(`${table}:${q.op}`);
        if (failing === `${table}:${q.op}`) return { data: null, count: null, error: { message: "connection reset" } };
        if (q.op === "count") return { count: 1, error: null };
        if (table === "profiles") return { data: { company_id: CO, role: "OWNER" }, error: null };
        if (q.op === "write") return { data: [{ id: CO }], error: null };
        return { data: { name: "Co", stripe_customer_id: null, stripe_subscription_id: null }, error: null };
      };
      return Object.assign(q, { select: (_c, o) => { if (o?.head) q.op = "count"; return q; }, update: () => { q.op = "write"; return q; },
        eq: () => q, is: () => q, single: run, then: (ok, bad) => run().then(ok, bad) });
    } };
}
async function buy(failing) {
  const bought = [];
  const fetchImpl = async (url, init) => {
    const path = String(url).replace("https://api.stripe.com/v1", "");
    if (init.method === "POST") bought.push(path);
    return Response.json(path.startsWith("/prices") ? { metadata: { plan: "Crew" }, recurring: { interval: "month" }, unit_amount: 9900 }
      : path === "/customers" ? { id: "cus_1" } : { url: "https://pay.test" });
  };
  const db = checkoutDb(failing);
  const res = await quiet(() => load("create-checkout-session", { db, fetchImpl })(new Request("https://fn.test/x",
    { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ priceId: "price_1" }) })));
  return { status: res.status, body: await res.json(), bought, ran: db.ran };
}

test("a company that could not be read is never sold a second subscription", async () => {
  const good = await buy();
  assert.deepEqual([good.status, good.bought], [200, ["/customers", "/checkout/sessions"]]);
  assert.deepEqual(good.ran, ["profiles:read", "profiles:count", "companies:read", "companies:write"], "control: these are all the calls there are");
  for (const failing of good.ran) {
    const r = await buy(failing);
    assert.equal(r.status, 400, failing);
    assert.match(r.body.error, /Nothing has been changed or charged/, failing);
    assert.ok(!r.bought.includes("/checkout/sessions"), failing);
  }
});

test("connecting an account says connected only when it was saved", async () => {
  for (const [fn, word, token] of [["square-oauth", "square", { access_token: "t", merchant_id: "M1" }], ["stripe-connect", "stripe", { stripe_user_id: "acct_1" }]]) {
    for (const [error, said] of [[null, "connected"], [{ message: "connection reset" }, "failed"]]) {
      const q = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => ({ data: { company_id: CO }, error: null }),
        update: () => ({ eq: async () => ({ error }) }) };
      const env = Object.fromEntries([...readFileSync(new URL(`../supabase/functions/${fn}/index.ts`, import.meta.url), "utf8")
        .matchAll(/Deno\.env\.get\("([A-Z_]+)"\)/g)].map((m) => [m[1], "https://site.test"]));
      const res = await quiet(() => load(fn, { db: { from: () => q }, env, fetchImpl: async () => Response.json(token) })(
        new Request("https://fn.test/x?action=callback&code=c&state=" + CO)));
      assert.equal(new URL(res.headers.get("location")).searchParams.get(word), said, `${fn} ${said}`);
    }
  }
});
