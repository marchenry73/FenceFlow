/**
 * a766: what an independent read of a760 / a761 (27 Dec 2026) found in
 * stripe-webhook, each reproduced here against the real function file.
 *
 *  1. A SAVED-CARD CHARGE WHOSE BOOKING FAILED WAS NEVER BOOKED (live by
 *     main's code). When payment_intent.succeeded beats create-payment-link's
 *     own insert, the row is written as "paid" from the start and booked
 *     after. A booking that threw answered 500; Stripe's retry found the row
 *     reading "paid", took it for a redelivery and answered 200: money taken,
 *     no ledger row, nothing on the job, no receipt.
 *  2. THE LAST FAILED PAYMENT, ARRIVING AFTER THE CANCELLATION IT CAUSED,
 *     put a cancelled company back to "past_due" with seven new days of grace
 *     (live by main's code); and since a761 that status also kept a new
 *     subscription from taking over.
 *  3. AN ABANDONED CHECKOUT THAT RAN OUT (incomplete_expired) could take over
 *     a cancelled company since a761: pointing at a subscription nobody pays,
 *     with that plan's price beside it.
 *
 * No network: Stripe and payment-receipt are stand-ins, the database is in
 * memory. Never run against Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const SRC = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");
const SECRET = "whsec_placeholder";
const CO = "c0000000-0000-4000-8000-000000000766";
const JOB = "JOB-766";
const ENV = { STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_SECRET_KEY: "sk_placeholder",
  SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service", NOTIFY_TRIGGER_SECRET: "trigger" };

function load({ db, source = SRC, fetchImpl }) {
  let js = stripTypeScriptTypes(source);
  const given = { createClient: () => db };
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  for (const [, list, from] of js.matchAll(importRe)) {
    const module = { "../_shared/record-payment.ts": recordPayment, "../_shared/push-recipients.ts": pushRecipients }[from];
    for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (n !== "createClient") { assert.ok(module && n in module, `${n} from ${from}`); given[n] = module[n]; }
    }
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", ...Object.keys(given), js)(
    { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    fetchImpl ?? (async (u) => { throw new Error("unexpected fetch: " + u); }), ...Object.values(given));
  return handler;
}

/** An in-memory service-role client: a760's, with a761's rpc. */
function fakeDb(tables) {
  const t = structuredClone(tables), fail = {}, released = [];
  let seq = 0;
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", filters: [], returning: false }); }
    select() { if (this.op !== "select") this.returning = true; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit() { return this; }
    insert(row) { return Object.assign(this, { op: "insert", payload: row }); }
    update(patch) { return Object.assign(this, { op: "update", payload: patch }); }
    upsert(row, opts) {
      return Object.assign(this, { op: "upsert", payload: row,
        conflict: String(opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean) });
    }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const planted = fail[`${this.table}:${this.op}`];
      if (planted) return { data: null, error: { message: planted } };
      const rows = (t[this.table] ??= []);
      if (this.op === "upsert") {
        const existing = rows.find((r) => this.conflict.every((k) => String(r[k]) === String(this.payload[k])));
        if (existing) Object.assign(existing, this.payload); else rows.push({ id: `new-${++seq}`, ...this.payload });
        return { data: null, error: null };
      }
      if (this.op === "insert") {
        const made = { id: `22222222-2222-4222-8222-00000000000${++seq}`, ...this.payload };
        rows.push(made);
        return { data: this.returning ? (this.mode === "maybe" ? made : [made]) : null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: this.returning ? hit : null, error: null }; }
      return this.mode === "maybe" ? { data: hit[0] ? structuredClone(hit[0]) : null, error: null } : { data: structuredClone(hit), error: null };
    }
  }
  return { tables: t, fail, released, from: (table) => new Query(table),
    rpc: async (name, args) => { released.push([name, args?.cid]); return { data: true, error: null }; } };
}

const nowS = () => Math.floor(Date.now() / 1000);
const event = (type, object, over = {}) => ({ id: "evt_" + Math.random().toString(36).slice(2), type, livemode: true, created: nowS(), data: { object }, ...over });
async function send(db, ev, opts = {}) {
  const raw = JSON.stringify(ev), t = nowS();
  const mac = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  const { error, log } = console;
  console.error = console.log = () => {};
  try {
    const res = await load({ db, ...opts })(new Request("https://fn.test/stripe-webhook",
      { method: "POST", headers: { "stripe-signature": `t=${t},v1=${mac}` }, body: raw }));
    return res.status;
  } finally { Object.assign(console, { error, log }); }
}

// ---------------------------------------------------------------------------
// 1. the saved-card charge
// ---------------------------------------------------------------------------

const moneyDb = (payments = []) => fakeDb({
  jobs: [{ id: "job-row-1", sync_id: JOB, company_id: CO, customer_name: "Pat", deposit_amount: 0,
    contract_total: 1000, refunded_amount: 0, payment_status: "UNPAID", amount_paid: 0 }],
  job_payments: payments, payment_records: [], devices: [], profiles: [],
});
const intentSucceeded = (live = true) => event("payment_intent.succeeded",
  { id: "pi_offsession", amount: 80000, amount_received: 80000, currency: "usd", livemode: live,
    metadata: { off_session: "true", job_sync_id: JOB, company_id: CO, kind: "balance" } }, { livemode: live });
/** payment-receipt as the webhook sees it: sends only for a row that reads paid. */
const receiptDoor = (db, asks) => async (url, init) => {
  assert.equal(String(url), "https://project.test/functions/v1/payment-receipt");
  const id = JSON.parse(init.body).payment_id;
  const row = db.tables.job_payments.find((r) => r.id === id);
  asks.push({ id, state: row && String(row.status) === "paid" ? "sent" : "skipped" });
  return new Response("{}", { status: 200 });
};

test("a saved-card charge with no row yet, whose booking fails: Stripe's retry books it and asks for the receipt", async () => {
  const db = moneyDb(), asks = [];
  const opts = { fetchImpl: receiptDoor(db, asks) };
  db.fail["payment_records:upsert"] = "planted: the ledger is unavailable";
  assert.equal(await send(db, intentSucceeded(), opts), 500, "a failed booking must bring Stripe back");
  assert.equal(db.tables.job_payments.length, 1, "the payment row was written");
  assert.deepEqual([db.tables.payment_records.length, asks.length], [0, 0], "nothing booked, no receipt for it");

  delete db.fail["payment_records:upsert"];
  assert.equal(await send(db, intentSucceeded(), opts), 200);
  assert.equal(db.tables.payment_records.length, 1, "the retry met a row reading 'paid' and booked nothing: money taken, not recorded");
  assert.equal(db.tables.payment_records[0].sync_id, "stripe-" + db.tables.job_payments[0].id);
  assert.deepEqual([db.tables.jobs[0].amount_paid, db.tables.jobs[0].payment_status], [800, "DEPOSIT_PAID"]);
  assert.deepEqual(asks, [{ id: db.tables.job_payments[0].id, state: "sent" }]);
});

test("a true redelivery of a booked charge does nothing more: one ledger row, one receipt", async () => {
  const db = moneyDb(), asks = [];
  const opts = { fetchImpl: receiptDoor(db, asks) };
  assert.equal(await send(db, intentSucceeded(), opts), 200);
  assert.equal(await send(db, intentSucceeded(), opts), 200);
  assert.equal(await send(db, intentSucceeded(), opts), 200);
  assert.deepEqual([db.tables.job_payments.length, db.tables.payment_records.length, asks.length], [1, 1, 1]);
  assert.equal(db.tables.jobs[0].amount_paid, 800);
});

test("a test charge has no ledger row by design, and a redelivery of it still books nothing", async () => {
  const db = moneyDb(), asks = [];
  const opts = { fetchImpl: receiptDoor(db, asks) };
  assert.equal(await send(db, intentSucceeded(false), opts), 200);
  assert.equal(await send(db, intentSucceeded(false), opts), 200);
  assert.deepEqual([db.tables.payment_records.length, db.tables.jobs[0].amount_paid, asks.length], [0, 0, 1]);
});

test("the row is written pending and reads paid only once the money is booked", async () => {
  const db = moneyDb(), asks = [];
  const opts = { fetchImpl: receiptDoor(db, asks) };
  db.fail["payment_records:upsert"] = "planted";
  await send(db, intentSucceeded(), opts);
  assert.deepEqual([db.tables.job_payments[0].status, db.tables.job_payments[0].paid_at ?? null], ["pending", null]);
  assert.deepEqual([db.tables.job_payments[0].external_id, db.tables.job_payments[0].processor, db.tables.job_payments[0].payment_url],
    ["pi_offsession", "stripe", ""], "the row create-payment-link itself writes for a charge");
  delete db.fail["payment_records:upsert"];
  // The flip failing is a 500 too; the retry after it books once (the ledger's upsert), flips and asks.
  db.fail["job_payments:update"] = "planted";
  assert.equal(await send(db, intentSucceeded(), opts), 500);
  assert.deepEqual(asks, []);
  delete db.fail["job_payments:update"];
  assert.equal(await send(db, intentSucceeded(), opts), 200);
  assert.deepEqual([db.tables.job_payments[0].status, db.tables.payment_records.length, asks.length], ["paid", 1, 1]);
  assert.ok(db.tables.job_payments[0].paid_at);
});

test("the second payment on a paid link is still written as paid at once, and its retry still books", async () => {
  const db = moneyDb([{ id: "jp-link", company_id: CO, job_sync_id: JOB, status: "paid", livemode: true, stripe_id: "plink_1",
    external_id: "pi_first", processor: "stripe", amount_cents: 50000, kind: "deposit", currency: "usd" }]), asks = [];
  const opts = { fetchImpl: receiptDoor(db, asks) };
  const second = () => event("checkout.session.completed", { id: "cs_2", object: "checkout.session", mode: "payment",
    payment_status: "paid", payment_link: "plink_1", payment_intent: "pi_second", amount_total: 50000, livemode: true,
    currency: "usd", metadata: { company_id: CO } });
  db.fail["payment_records:upsert"] = "planted";
  assert.equal(await send(db, second(), opts), 500);
  delete db.fail["payment_records:upsert"];
  assert.equal(await send(db, second(), opts), 200);
  assert.deepEqual([db.tables.job_payments.length, db.tables.job_payments[1].status, db.tables.payment_records.length, asks.length], [2, "paid", 1, 1]);
});

// ---------------------------------------------------------------------------
// 2 and 3. subscriptions
// ---------------------------------------------------------------------------

const company = (over = {}) => ({ id: CO, stripe_subscription_id: "sub_OLD", subscription_status: "canceled",
  subscription_plan: "Crew", suspended: true, trial_ends_at: null, grace_ends_at: null, monthly_price: 0, ...over });
const subDb = (over) => fakeDb({ companies: [company(over)] });
const row = (db) => db.tables.companies[0];
const failedInvoice = (sub = "sub_OLD") => event("invoice.payment_failed",
  { id: "in_1", parent: { type: "subscription_details", subscription_details: { subscription: sub } } });
const newSub = (over = {}) => ({ id: "sub_NEW", object: "subscription", status: "active",
  metadata: { company_id: CO, plan: "Pro" }, trial_end: null,
  items: { data: [{ id: "si_1", quantity: 1, current_period_end: nowS() + 30 * 86400,
    price: { unit_amount: 14900, recurring: { interval: "month", interval_count: 1 } } }] }, ...over });

test("the last failed payment arriving after the cancellation gives no grace and no 'past_due'", async () => {
  for (const status of ["canceled", "incomplete_expired"]) {
    const db = subDb({ subscription_status: status });
    assert.equal(await send(db, failedInvoice()), 200);
    assert.deepEqual([row(db).subscription_status, row(db).grace_ends_at], [status, null], status);
  }
});

test("and so the company that then subscribes again is still let back in (a761's promise)", async () => {
  const db = subDb();
  assert.equal(await send(db, failedInvoice()), 200);
  assert.equal(await send(db, event("customer.subscription.created", newSub())), 200);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_NEW", "active"]);
});

test("a failed renewal on a live subscription still starts seven days of grace", async () => {
  for (const status of ["active", "past_due", "trialing", null]) {
    const db = subDb({ subscription_status: status, suspended: false });
    const before = Date.now();
    assert.equal(await send(db, failedInvoice()), 200);
    assert.equal(row(db).subscription_status, "past_due", String(status));
    const days = (Date.parse(row(db).grace_ends_at) - before) / 86400000;
    assert.ok(days > 6.99 && days < 7.01, `${status}: ${days} days`);
  }
});

test("a failed payment for a subscription no company points at changes nothing", async () => {
  const db = subDb({ subscription_status: "active" });
  assert.equal(await send(db, failedInvoice("sub_SOMEONE_ELSE")), 200);
  assert.deepEqual([row(db).subscription_status, row(db).grace_ends_at], ["active", null]);
});

test("an abandoned checkout that ran out (incomplete_expired) takes over nothing", async () => {
  const db = subDb({ monthly_price: 0 });
  assert.equal(await send(db, event("customer.subscription.updated", newSub({ status: "incomplete_expired" }))), 200);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).subscription_plan, row(db).monthly_price],
    ["sub_OLD", "canceled", "Crew", 0]);
  // Retried hours later and run out since: Stripe is asked, and it still takes nothing.
  const late = subDb();
  const ranOut = async (u) => { assert.equal(String(u), "https://api.stripe.com/v1/subscriptions/sub_NEW"); return Response.json(newSub({ status: "incomplete_expired" })); };
  assert.equal(await send(late, event("customer.subscription.updated", newSub({ status: "incomplete" }), { created: nowS() - 7200 }), { fetchImpl: ranOut }), 200);
  assert.equal(row(late).stripe_subscription_id, "sub_OLD");
});

test("the company's OWN subscription running out is still recorded, with no price beside it", async () => {
  const db = subDb({ stripe_subscription_id: "sub_NEW", subscription_status: "incomplete", monthly_price: 149 });
  assert.equal(await send(db, event("customer.subscription.updated", newSub({ status: "incomplete_expired" }))), 200);
  assert.deepEqual([row(db).subscription_status, row(db).monthly_price], ["incomplete_expired", 0]);
});

test("CANARIES: each rule taken out again shows the fault it was written for", async () => {
  const without = (from, to) => { const s = SRC.replace(from, to); assert.notEqual(s, SRC, `not where this test expects it: ${from}`); return s; };

  // 1. a paid row is a redelivery, full stop
  const db = moneyDb(), asks = [];
  // (as it was: written "paid" from the start, booked after, the row then taken for a redelivery)
  const paidFromTheStart = without(/\n\s*status: "pending",\n(\s*companyId: String\(charged)/, "\n$1")
    .replace("owed = fromMeta;", "await applyPaymentToJob(admin, fromMeta); await askForReceipt(fromMeta.id); break;");
  assert.doesNotMatch(paidFromTheStart, /owed = fromMeta;/);
  const one = { fetchImpl: receiptDoor(db, asks), source: paidFromTheStart };
  db.fail["payment_records:upsert"] = "planted";
  assert.equal(await send(db, intentSucceeded(), one), 500);
  delete db.fail["payment_records:upsert"];
  assert.equal(await send(db, intentSucceeded(), one), 200);
  assert.deepEqual([db.tables.payment_records.length, db.tables.jobs[0].amount_paid, asks.length], [0, 0, 0],
    "the fault as it was: 200 to Stripe, the money in no ledger");

  // 2. a failed payment stamps whatever company points at the subscription
  const two = subDb();
  await send(two, failedInvoice(), { source: without(' || FINISHED_SUBSCRIPTION.has(String(behind.subscription_status ?? ""))', "") });
  assert.equal(row(two).subscription_status, "past_due", "the fault as it was: a cancelled company back on a week's grace");
  assert.ok(row(two).grace_ends_at);

  // 3. only "canceled" has nothing to take over with
  const three = subDb();
  const onlyCanceled = without("} else if (stored && stored !== sub.id && FINISHED_SUBSCRIPTION.has(String(sub.status))) {",
    '} else if (stored && stored !== sub.id && sub.status === "canceled") {')
    .replace("if (stored && stored !== sub.id && FINISHED_SUBSCRIPTION.has(String(sub.status))) break;", "");
  await send(three, event("customer.subscription.updated", newSub({ status: "incomplete_expired" })), { source: onlyCanceled });
  assert.equal(row(three).stripe_subscription_id, "sub_NEW", "the fault as it was: pointing at a checkout nobody paid");
});

test("a company that never subscribed still records its first checkout's subscription as before", async () => {
  const db = subDb({ stripe_subscription_id: null, subscription_status: null });
  assert.equal(await send(db, event("customer.subscription.created", newSub({ status: "incomplete" }))), 200);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_NEW", "incomplete"]);
});
