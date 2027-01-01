// a821: three ways money going back was booked wrong (review of 31 Dec).
//
// 1. A refund made in Square's own dashboard was never booked. Square makes a
//    NEW order for a refund (developer.squareup.com, PaymentRefund.order_id),
//    and the webhook looked that order up among our payment requests. a525's
//    refund reused the payment's order, so it passed.
// 2. The phone's "Record refund" tells the owner to send the money back from
//    the processor's dashboard. Doing both booked the refund twice.
// 3. A chargeback he won could stay open for good, and the job stayed unpaid.
//
// The real webhooks on an in-memory database that totals the job from the
// ledger as payment_records_recompute does. No network, no processor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";

const CO = "c0000000-0000-4000-8000-000000000821", JOB = "JOB-821";
const KEY = "key_821", SQUARE_URL = "https://fn.test/square-webhook";
const ENV = { STRIPE_WEBHOOK_SECRET: KEY, STRIPE_SECRET_KEY: "TESTONLY", SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service",
  SQUARE_WEBHOOK_SIGNATURE_KEY: KEY, SQUARE_WEBHOOK_URL: SQUARE_URL, SQUARE_ENVIRONMENT: "production" };

function fakeDb({ ledger = [], payments = [], job = {} } = {}) {
  const t = {
    jobs: [{ id: "row-1", sync_id: JOB, company_id: CO, contract_total: 10000, amount_paid: 0, refunded_amount: 0, payment_status: "UNPAID", ...job }],
    payment_connections: [{ company_id: CO, processor: "square", external_id: "M1", access_token: "TESTONLY" }],
    job_payments: payments, payment_records: ledger,
  };
  const total = () => {
    const amounts = t.payment_records.filter((r) => !r.deleted_at).map((r) => r.amount);
    t.jobs[0].amount_paid = amounts.filter((a) => a > 0).reduce((a, b) => a + b, 0);
    t.jobs[0].refunded_amount = -amounts.filter((a) => a < 0).reduce((a, b) => a + b, 0);
  };
  if (ledger.length) total();
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", tests: [] }); }
    select() { return this; }
    order() { return this; }
    limit() { return this; }
    eq(k, v) { this.tests.push((r) => String(r[k]) === String(v)); return this; }
    in(k, list) { this.tests.push((r) => list.map(String).includes(String(r[k]))); return this; }
    is(k) { this.tests.push((r) => r[k] == null); return this; }
    update(p) { return Object.assign(this, { op: "update", p }); }
    upsert(p, o) { return Object.assign(this, { op: "upsert", p, key: o.onConflict.split(",") }); }
    maybeSingle() { this.one = true; return this; }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      if (this.op === "upsert") {
        const old = rows.find((r) => this.key.every((k) => r[k] === this.p[k]));
        if (old) Object.assign(old, this.p); else rows.push({ ...this.p });
      }
      const hit = rows.filter((r) => this.tests.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.p));
      if (this.table === "payment_records" && this.op !== "select") total();
      return { data: structuredClone(this.one ? hit[0] ?? null : hit), error: null };
    }
  }
  return { tables: t, from: (name) => new Query(name), rpc: async () => ({ data: true, error: null }) };
}

// What Square answers about a payment: ours, one taken at the counter, or none.
const PAYMENTS = { pay_1: "ord_1", pay_counter: "ord_counter" };
// What Stripe says a dispute is now, when it is asked.
let disputeNow = null;
// And a refund. Null: it does not answer.
let refundNow = null;
async function squareApi(u, init) {
  if (u.startsWith("https://api.stripe.com/v1/refunds/")) {
    return refundNow ? Response.json({ id: "re_1", status: refundNow }) : Response.json({}, { status: 503 });
  }
  if (u.startsWith("https://api.stripe.com/v1/disputes/")) {
    return disputeNow ? Response.json({ id: "dp_1", status: disputeNow }) : Response.json({}, { status: 503 });
  }
  if (/DEAD/.test(init?.headers?.Authorization ?? "")) return Response.json({}, { status: 401 });
  const id = /\/v2\/payments\/([^/]+)$/.exec(u)?.[1];
  if (!id) throw new Error("unexpected fetch: " + u);
  if (id === "pay_busy") return Response.json({}, { status: 503 });
  return PAYMENTS[id] ? Response.json({ payment: { order_id: PAYMENTS[id] } }) : Response.json({}, { status: 404 });
}

async function send(fn, db, event, status = 200) {
  const given = { createClient: () => db, moneyDevices: async () => [], jobDevices: async () => [] };
  const js = stripTypeScriptTypes(readFileSync(new URL(`../supabase/functions/${fn}/index.ts`, import.meta.url), "utf8"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list) => {
      for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) given[n] ??= recordPayment[n];
      return "";
    }).replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", ...Object.keys(given), js)({ env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    squareApi, ...Object.values(given));
  const raw = JSON.stringify(event), at = Math.floor(Date.now() / 1000);
  const headers = fn === "stripe-webhook"
    ? { "stripe-signature": `t=${at},v1=${createHmac("sha256", KEY).update(`${at}.${raw}`).digest("hex")}` }
    : { "x-square-hmacsha256-signature": createHmac("sha256", KEY).update(SQUARE_URL + raw).digest("base64") };
  const res = await handler(new Request("https://fn.test/", { method: "POST", headers, body: raw }));
  assert.equal(res.status, status);
  return res.text();
}

const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const row = (sync_id, amount, over = {}) => ({ sync_id, company_id: CO, job_sync_id: JOB, amount, method: "CARD", reference: "", received_at: ago(20), ...over });
const byHand = (over) => row("phone-1", -500, { method: "OTHER", received_at: ago(0), note: "gate left out", ...over });
const request = (processor, external_id) => ({ id: "jp", company_id: CO, job_sync_id: JOB, status: "paid", livemode: true, processor, external_id, amount_cents: 300000, fee_cents: 0 });
const net = (db) => db.tables.jobs[0].amount_paid - db.tables.jobs[0].refunded_amount;

// ------------------------------------------------------------------ Square --
const square = (over = {}) => ({ merchant_id: "M1", type: "refund.updated", data: { object: { refund: {
  id: "re_1", status: "COMPLETED", payment_id: "pay_1", order_id: "ord_made_for_the_refund", amount_money: { amount: 50000, currency: "USD" }, ...over } } } });
const squareDb = (...more) => fakeDb({ payments: [request("square", "ord_1")], ledger: [row("square-pay_1", 3000), ...more] });

test("a refund made in Square's dashboard is booked on the job its payment was for", async () => {
  const db = squareDb();
  await send("square-webhook", db, square());
  assert.deepEqual(db.tables.payment_records.map((r) => [r.sync_id, r.job_sync_id, r.amount]),
    [["square-pay_1", JOB, 3000], ["square-refund-re_1", JOB, -500]]);
  await send("square-webhook", db, square());
  assert.equal(net(db), 2500, "told twice, booked once");
});

test("a Square refund of a card taken at the counter is still not ours", async () => {
  const db = squareDb();
  assert.match(await send("square-webhook", db, square({ payment_id: "pay_counter" })), /not a FenceFlowApp payment/);
  assert.equal(net(db), 3000);
  // Another company's ledger row with the same payment id places nothing.
  const other = fakeDb({ payments: [], ledger: [row("square-pay_1", 3000, { company_id: "another" })] });
  assert.match(await send("square-webhook", other, square()), /not a FenceFlowApp payment/);
});

test("a Square refund told before its payment was booked is placed by the order Square names", async () => {
  const db = fakeDb({ payments: [request("square", "ord_1")] });
  await send("square-webhook", db, square());
  assert.deepEqual(db.tables.payment_records.map((r) => [r.sync_id, r.job_sync_id, r.amount]), [["square-refund-re_1", JOB, -500]]);
  // Square too busy to say: asked again later, never answered "not ours".
  const busy = fakeDb({ payments: [request("square", "ord_1")] });
  await send("square-webhook", busy, square({ payment_id: "pay_busy" }), 500);
  // Square knows no such payment: not ours, and not asked for ever.
  assert.match(await send("square-webhook", busy, square({ payment_id: "pay_gone" })), /not a FenceFlowApp payment/);
  assert.equal(busy.tables.payment_records.length, 0);
});

test("two companies on one Square account: the refund goes to the one that was paid", async () => {
  const db = squareDb();
  db.tables.payment_connections.unshift({ company_id: "first", processor: "square", external_id: "M1", access_token: "TESTONLY" });
  await send("square-webhook", db, square());
  assert.deepEqual(db.tables.payment_records.map((r) => [r.company_id, r.amount]), [[CO, 3000], [CO, -500]]);
});

// ------------------------------------------------------- recorded by hand too --
const stripe = (type, object) => ({ id: "evt", type, livemode: true, created: Math.floor(Date.now() / 1000), data: { object } });
const stripeRefund = (id = "re_1", amount = 50000) => stripe("refund.created", { id, status: "succeeded", payment_intent: "pi_1", amount, currency: "usd" });
const stripeDb = (...more) => fakeDb({ payments: [request("stripe", "pi_1")], ledger: [row("stripe-pi_1", 3000), ...more] });

test("recorded on the phone, then sent back from the dashboard: one refund, not two", async () => {
  for (const [fn, db, event] of [["stripe-webhook", stripeDb(byHand()), stripeRefund()], ["square-webhook", squareDb(byHand()), square()]]) {
    await send(fn, db, event);
    await send(fn, db, event);
    assert.equal(net(db), 2500, fn);
    const mine = db.tables.payment_records.find((r) => r.sync_id === "phone-1");
    assert.deepEqual([mine.reference, mine.note], ["re_1", "gate left out"], fn);
  }
});

test("a second refund of the same amount is its own row", async () => {
  const db = stripeDb(byHand());
  await send("stripe-webhook", db, stripeRefund());
  await send("stripe-webhook", db, stripeRefund("re_2"));
  assert.equal(net(db), 2000);
});

test("two refunds of the same amount at the same moment do not share his row", async () => {
  for (const reference of ["", null]) {
    const db = stripeDb(byHand({ reference }));
    // The other refund's webhook takes the row between our read and our write.
    const from = db.from;
    db.from = (name) => {
      const q = from(name), update = q.update;
      q.update = function (p) {
        if (name === "payment_records") db.tables.payment_records.find((r) => r.sync_id === "phone-1").reference = "re_other";
        return update.call(this, p);
      };
      return q;
    };
    await send("stripe-webhook", db, stripeRefund());
    assert.equal(net(db), 2000);
    assert.equal(db.tables.payment_records.find((r) => r.sync_id === "phone-1").reference, "re_other");
  }
});

test("the same refund told twice at the same moment is one refund", async () => {
  // Created and updated can arrive together. Ours read his row free, and the
  // other telling marked it with this same refund before our write.
  for (const [fn, make, event] of [["stripe-webhook", stripeDb, stripeRefund()], ["square-webhook", squareDb, square()]]) {
    const db = make(byHand());
    const from = db.from;
    db.from = (name) => {
      const q = from(name), update = q.update;
      q.update = function (p) {
        if (name === "payment_records") db.tables.payment_records.find((r) => r.sync_id === "phone-1").reference = "re_1";
        return update.call(this, p);
      };
      return q;
    };
    await send(fn, db, event);
    assert.equal(net(db), 2500, fn);
  }
});

test("two refunds of one amount, both recorded by hand, told at the same moment: two rows, not three", async () => {
  const db = stripeDb(byHand(), byHand({ sync_id: "phone-2" }));
  const from = db.from;
  db.from = (name) => {
    const q = from(name), update = q.update;
    q.update = function (p) {
      if (name === "payment_records") db.tables.payment_records.find((r) => r.sync_id === "phone-1").reference = "re_other";
      return update.call(this, p);
    };
    return q;
  };
  await send("stripe-webhook", db, stripeRefund());
  assert.equal(net(db), 2000);
  assert.deepEqual(db.tables.payment_records.map((r) => r.reference), ["", "re_other", "re_1"]);
});

test("recorded by hand, and completed by the bank weeks later: still one refund", async () => {
  const made = Date.now() - 20 * 86_400_000;
  for (const [fn, db, event] of [
    ["stripe-webhook", stripeDb(byHand({ received_at: ago(20) })), stripe("refund.updated", { ...stripeRefund().data.object, created: Math.floor(made / 1000) })],
    ["square-webhook", squareDb(byHand({ received_at: ago(20) })), square({ created_at: new Date(made).toISOString() })]]) {
    await send(fn, db, event);
    assert.equal(net(db), 2500, fn);
  }
});

test("a refund the bank would not take is booked back, once, whoever wrote it down", async () => {
  for (const mine of [[], [byHand()]]) {
    const db = fakeDb({ payments: [request("stripe", "pi_1")], ledger: [row("stripe-pi_1", 3000), ...mine], job: { contract_total: 3000, payment_status: "PAID_IN_FULL" } });
    const refund = stripeRefund().data.object;
    await send("stripe-webhook", db, stripe("refund.created", refund));
    assert.deepEqual([net(db), db.tables.jobs[0].payment_status], [2500, "DEPOSIT_PAID"], "control: gone");
    for (const type of ["refund.updated", "refund.failed"]) await send("stripe-webhook", db, stripe(type, { ...refund, status: "failed" }));
    assert.deepEqual([net(db), db.tables.jobs[0].payment_status], [3000, "PAID_IN_FULL"]);
    // The first telling again, late: nothing moves.
    await send("stripe-webhook", db, stripe("refund.updated", refund));
    assert.equal(net(db), 3000);
  }
  // One that never went through was never booked, so nothing comes back.
  const db = stripeDb();
  await send("stripe-webhook", db, stripe("refund.updated", { ...stripeRefund().data.object, status: "failed" }));
  assert.equal(net(db), 3000);
});

test("recorded on the phone while pending, and then refused: the money is back on the job", async () => {
  const refused = { ...stripeRefund().data.object, status: "failed" };
  for (const [fn, make, event] of [["stripe-webhook", stripeDb, stripe("refund.updated", refused)],
    ["square-webhook", squareDb, square({ status: "FAILED" })], ["square-webhook", squareDb, square({ status: "REJECTED" })]]) {
    const db = make(byHand());
    await send(fn, db, event);
    await send(fn, db, event);
    assert.equal(net(db), 3000, fn);
    assert.equal(db.tables.payment_records.length, 3, "told twice, given back once");
  }
  const test = stripeDb(byHand());
  await send("stripe-webhook", test, { ...stripe("refund.updated", refused), livemode: false });
  assert.equal(net(test), 2500, "a test refund touches nothing");
});

test("a refund that failed is not booked by its own 'succeeded' arriving late", async () => {
  const refund = stripeRefund().data.object;
  try {
    for (const now of ["failed", "canceled"]) {
      refundNow = now;
      const db = stripeDb();
      await send("stripe-webhook", db, stripe("refund.updated", { ...refund, status: "failed" }));
      await send("stripe-webhook", db, stripe("refund.created", refund));
      assert.deepEqual([net(db), db.tables.payment_records.length], [3000, 1], now);
    }
    // Good, or Stripe cannot say: the money went, and it is booked.
    for (const now of ["succeeded", null]) {
      refundNow = now;
      const db = stripeDb();
      await send("stripe-webhook", db, stripe("refund.created", refund));
      assert.equal(net(db), 2500, String(now));
    }
  } finally {
    refundNow = null;
  }
});

test("the second company's Square token is tried when the first one's is dead", async () => {
  const db = fakeDb({ payments: [request("square", "ord_1")] });
  db.tables.payment_connections.unshift({ company_id: "first", processor: "square", external_id: "M1", access_token: "DEAD" });
  await send("square-webhook", db, square());
  assert.equal(db.tables.payment_records.length, 1);
});

for (const [what, total, more, refunded, want] of [
  ["a payment and a refund", 3001, [row("cash-1", 200), row("phone-9", -3000, { method: "OTHER" })], 3000, [3201, "DEPOSIT_PAID"]],
  ["the other half", 5001, [row("cash-1", 2000)], 0, [5001, "PAID_IN_FULL"]],
]) test(`money that lands while another payment is being booked is counted: ${what}`, async () => {
  const db = fakeDb({ payments: [request("square", "ord_1")], ledger: [row("cash-0", 1)], job: { contract_total: total } });
  const from = db.from;
  let landed = false;
  db.from = (name) => {
    const q = from(name), update = q.update;
    q.update = function (p) {
      if (name === "jobs" && !landed) {
        landed = true;
        db.tables.payment_records.push(...more);
        db.tables.jobs[0].refunded_amount = refunded;
      }
      return update.call(this, p);
    };
    return q;
  };
  await send("square-webhook", db, { merchant_id: "M1", type: "payment.updated", data: { object: { payment: {
    id: "pay_1", status: "COMPLETED", order_id: "ord_1", amount_money: { amount: 300000, currency: "USD" } } } } });
  assert.deepEqual([db.tables.jobs[0].amount_paid, db.tables.jobs[0].payment_status], want);
});

test("a payment told again does not put back the status its refund has just lowered", async () => {
  const db = fakeDb({ payments: [request("square", "ord_1")], ledger: [row("square-pay_1", 3000)], job: { contract_total: 3000, payment_status: "PAID_IN_FULL" } });
  // The refund lands between this telling's read of the job and its write.
  const from = db.from;
  db.from = (name) => {
    const q = from(name), update = q.update;
    q.update = function (p) {
      if (name === "jobs") db.tables.jobs[0].payment_status = "UNPAID";
      return update.call(this, p);
    };
    return q;
  };
  await send("square-webhook", db, { merchant_id: "M1", type: "payment.updated", data: { object: { payment: {
    id: "pay_1", status: "COMPLETED", order_id: "ord_1", amount_money: { amount: 300000, currency: "USD" } } } } });
  assert.equal(db.tables.jobs[0].payment_status, "UNPAID");
});

test("another amount, an old one, a deleted one or another job's is not that refund", async () => {
  for (const over of [{ amount: -400 }, { received_at: ago(9) }, { deleted_at: ago(0) }, { job_sync_id: "JOB-other" }, { reference: "re_0" }, { method: "CARD" }]) {
    const db = stripeDb(byHand(over));
    await send("stripe-webhook", db, stripeRefund());
    assert.ok(db.tables.payment_records.some((r) => r.sync_id === "stripe-refund-re_1"), JSON.stringify(over));
  }
});

// --------------------------------------------------------------- chargebacks --
const dispute = (type, status) => stripe("charge.dispute." + type, { id: "dp_1", payment_intent: "pi_1", amount: 300000, currency: "usd", status, reason: "fraudulent", created: 1 });

test("a chargeback is never taken for a refund recorded by hand", async () => {
  const db = stripeDb(byHand({ amount: -3000 }));
  await send("stripe-webhook", db, dispute("funds_withdrawn", "needs_response"));
  assert.ok(db.tables.payment_records.some((r) => r.sync_id === "stripe-refund-dispute-dp_1"));
});

for (const order of [["closed", "funds_reinstated"], ["funds_reinstated", "closed"]]) {
  test(`a chargeback he won is closed and the job paid again (${order.join(", then ")})`, async () => {
    const db = fakeDb({ payments: [request("stripe", "pi_1")], ledger: [row("stripe-pi_1", 3000)], job: { contract_total: 3000, payment_status: "PAID_IN_FULL" } });
    await send("stripe-webhook", db, dispute("funds_withdrawn", "under_review"));
    const job = db.tables.jobs[0];
    assert.deepEqual([job.payment_status, job.dispute_closed_at], ["UNPAID", null], "control: open, and the money gone");
    for (const type of order) await send("stripe-webhook", db, dispute(type, "won"));
    assert.ok(job.dispute_closed_at, "the office's alert can clear");
    assert.deepEqual([job.payment_status, net(db)], ["PAID_IN_FULL", 3000]);
  });
}

test("a dispute already decided is not opened again by an old telling; a new one is", async () => {
  const db = fakeDb({ payments: [request("stripe", "pi_1")], ledger: [row("stripe-pi_1", 3000)], job: { contract_total: 3000 } });
  const job = db.tables.jobs[0];
  await send("stripe-webhook", db, dispute("closed", "lost"));
  const closedAt = job.dispute_closed_at;
  assert.ok(closedAt);
  disputeNow = "lost";
  for (const type of ["created", "updated"]) await send("stripe-webhook", db, dispute(type, "needs_response"));
  assert.deepEqual([job.dispute_closed_at, job.dispute_status], [closedAt, "lost"]);
  // The money of an old telling is still booked, and still does not open it.
  await send("stripe-webhook", db, dispute("funds_withdrawn", "needs_response"));
  assert.ok(job.dispute_closed_at);
  assert.equal(net(db), 0);
  // Stripe cannot say: asked again later, nothing changed. Money that went
  // does not wait for that answer.
  disputeNow = null;
  await send("stripe-webhook", db, stripe("charge.dispute.funds_withdrawn",
    { id: "dp_2", payment_intent: "pi_1", amount: 20000, currency: "usd", status: "needs_response", created: 9 }), 500);
  assert.ok(db.tables.payment_records.some((r) => r.sync_id === "stripe-refund-dispute-dp_2" && r.amount === -200));
  await send("stripe-webhook", db, dispute("created", "needs_response"), 500);
  assert.equal(job.dispute_status, "lost");
  // Another dispute on the same job really is open.
  disputeNow = "needs_response";
  await send("stripe-webhook", db, dispute("created", "needs_response"));
  assert.deepEqual([job.dispute_closed_at, job.dispute_status], [null, "needs_response"]);
});

test("two disputes on one job: deciding the first does not take the open second off it", async () => {
  const say = (id, created, type, status) => stripe("charge.dispute." + type, { id, payment_intent: "pi_1", amount: created * 100, currency: "usd", status, created });
  const db = stripeDb(), job = db.tables.jobs[0];
  await send("stripe-webhook", db, say("dp_1", 100, "created", "needs_response"));
  await send("stripe-webhook", db, say("dp_2", 200, "created", "needs_response"));
  await send("stripe-webhook", db, say("dp_1", 100, "updated", "under_review"));
  await send("stripe-webhook", db, say("dp_1", 100, "closed", "lost"));
  assert.deepEqual([job.dispute_closed_at, job.dispute_amount], [null, 200]);
  await send("stripe-webhook", db, say("dp_2", 200, "closed", "won"));
  assert.ok(job.dispute_closed_at);

  const sq = squareDb();
  const tell = (id, state, day) => send("square-webhook", sq, { merchant_id: "M1", type: "dispute.state.updated", data: { object: { dispute: {
    id, state, created_at: `2026-12-${day}T10:00:00Z`, amount_money: { amount: 10000, currency: "USD" }, disputed_payment: { payment_id: "pay_1" } } } } });
  await tell("a", "EVIDENCE_REQUIRED", "01");
  await tell("b", "EVIDENCE_REQUIRED", "05");
  await tell("a", "LOST", "01");
  assert.deepEqual([sq.tables.jobs[0].dispute_closed_at, sq.tables.jobs[0].dispute_status], [null, "EVIDENCE_REQUIRED"]);
  assert.ok(sq.tables.payment_records.some((r) => r.sync_id === "square-refund-dispute-a"), "its money is booked all the same");
});

test("the same on Square, where a closed inquiry can still become a dispute", async () => {
  const db = squareDb();
  const job = db.tables.jobs[0];
  // evidence.created is Square's newer name for evidence.added.
  const say = (state, created_at = "2026-12-01T10:00:00.000Z") => send("square-webhook", db, { merchant_id: "M1", type: "dispute.evidence.created", data: { object: { dispute: {
    id: "dp_1", state, created_at, reason: "FRAUD", amount_money: { amount: 300000, currency: "USD" }, disputed_payment: { payment_id: "pay_1" } } } } });
  await say("WON");
  // As Postgres writes the same moment.
  job.dispute_opened_at = "2026-12-01T10:00:00+00:00";
  await say("EVIDENCE_REQUIRED");
  assert.equal(job.dispute_status, "WON");
  assert.ok(job.dispute_closed_at);
  await say("EVIDENCE_REQUIRED", "2026-12-20T10:00:00.000Z");
  assert.deepEqual([job.dispute_status, job.dispute_closed_at], ["EVIDENCE_REQUIRED", null], "another dispute");
  await say("INQUIRY_CLOSED");
  await say("EVIDENCE_REQUIRED");
  assert.equal(job.dispute_closed_at, null);
});

test("the same on Square", async () => {
  const db = fakeDb({ payments: [request("square", "ord_1")], ledger: [row("square-pay_1", 3000)], job: { contract_total: 3000, payment_status: "PAID_IN_FULL" } });
  const say = (state) => send("square-webhook", db, { merchant_id: "M1", type: "dispute.state.updated", data: { object: { dispute: {
    id: "dp_1", state, reason: "FRAUD", amount_money: { amount: 300000, currency: "USD" }, disputed_payment: { payment_id: "pay_1" } } } } });
  await say("LOST");
  assert.equal(db.tables.jobs[0].payment_status, "UNPAID");
  await say("WON");
  assert.deepEqual([db.tables.jobs[0].payment_status, net(db)], ["PAID_IN_FULL", 3000]);
});
