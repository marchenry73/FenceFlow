// a793: what Stripe tells us twice keeps the day it happened, and its note.
//
// a769 closed this for Square and the shared recorder. Three writes were left
// with `received_at: now` and a fresh note on every telling: stripe-webhook's
// own booking (a retry after a failure further down the line, which Stripe goes
// on making for days), every refund (Stripe sends refund.updated days after
// refund.created, when the bank's reference arrives, so an ordinary refund was
// re-dated without any failure at all), and a won chargeback.
//
// The real functions against an in-memory database (a760's harness). No
// network; never run against Stripe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const SRC = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");
const SECRET = "whsec_placeholder_793";
const COMPANY = "c0000000-0000-4000-8000-000000000793";
const JOB = "JOB-793";
const PAY_ID = "11111111-1111-4111-8111-111111111793";
const ENV = { STRIPE_WEBHOOK_SECRET: SECRET, SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder" };
const THEN = "2026-11-03T15:00:00.000Z";

function load(db) {
  let js = stripTypeScriptTypes(SRC);
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const shared = {};
  for (const [, list, from] of js.matchAll(importRe)) {
    const module = { "../_shared/record-payment.ts": recordPayment, "../_shared/push-recipients.ts": pushRecipients }[from];
    for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (n !== "createClient") { assert.ok(module && n in module, `${n} from ${from}`); shared[n] = module[n]; }
    }
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler = null;
  new Function("Deno", "createClient", "fetch", ...Object.keys(shared), js)(
    { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } }, () => db,
    async (u) => { throw new Error("unexpected fetch: " + u); }, ...Object.values(shared));
  return handler;
}

function fakeDb(tables) {
  const t = structuredClone(tables), fail = {};
  let seq = 0;
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", filters: [], returning: false }); }
    select() { if (this.op !== "select") this.returning = true; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit() { return this; }
    update(patch) { return Object.assign(this, { op: "update", payload: patch }); }
    upsert(row, opts) { return Object.assign(this, { op: "upsert", payload: row, conflict: String(opts?.onConflict ?? "").split(",") }); }
    maybeSingle() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      if (fail[`${this.table}:${this.op}`]) return { data: null, error: { message: "planted: down" } };
      const rows = (t[this.table] ??= []);
      if (this.op === "upsert") {
        // As Postgres does it: on a conflict only the columns that were SENT are written.
        const hit = rows.find((r) => this.conflict.every((k) => String(r[k]) === String(this.payload[k])));
        if (hit) Object.assign(hit, this.payload); else rows.push({ id: `new-${++seq}`, ...this.payload });
        return { data: null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: this.returning ? hit : null, error: null }; }
      return { data: this.one ? hit[0] ?? null : hit, error: null };
    }
  }
  return { tables: t, fail, from: (table) => new Query(table), rpc: async () => ({ data: true, error: null }) };
}

const seed = (payment = {}) => fakeDb({
  jobs: [{ id: "job-row-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat", contract_total: 1000,
    refunded_amount: 0, payment_status: "UNPAID", amount_paid: 0 }],
  job_payments: [{ id: PAY_ID, company_id: COMPANY, job_sync_id: JOB, status: "pending", livemode: true, stripe_id: "plink_1",
    external_id: "", processor: "stripe", amount_cents: 50000, fee_cents: 0, kind: "deposit", currency: "usd", ...payment }],
  payment_records: [], devices: [], profiles: [],
});
const paid = () => seed({ status: "paid", external_id: "pi_1" });

async function post(db, type, object) {
  const raw = JSON.stringify({ id: "evt_1", type, livemode: true, created: Math.floor(Date.now() / 1000), data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  return (await load(db)(new Request("https://fn.test/stripe-webhook", {
    method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}` }, body: raw }))).status;
}
const checkout = { id: "cs_1", mode: "payment", payment_status: "paid", payment_link: "plink_1", payment_intent: "pi_1",
  amount_total: 50000, livemode: true, currency: "usd", metadata: { company_id: COMPANY } };
const refund = (over = {}) => ({ id: "re_1", status: "succeeded", payment_intent: "pi_1", amount: 20000, currency: "usd",
  reason: "requested_by_customer", ...over });
const dispute = { id: "dp_1", payment_intent: "pi_1", amount: 50000, currency: "usd", status: "won", reason: "fraudulent" };
const only = (db) => { assert.equal(db.tables.payment_records.length, 1); return db.tables.payment_records[0]; };
const fresh = (at) => Math.abs(Date.parse(at) - Date.now()) < 60_000;

test("a payment booked, then retried because the job could not be written: the retry keeps the first day and the note", async () => {
  const db = seed();
  db.fail["jobs:update"] = true;
  assert.equal(await post(db, "checkout.session.completed", checkout), 500);
  const row = only(db);
  assert.ok(fresh(row.received_at), "the first telling writes the day");
  assert.equal(row.note, "");
  Object.assign(row, { received_at: THEN, note: "Paid at the walk-through" });
  delete db.fail["jobs:update"];
  assert.equal(await post(db, "checkout.session.completed", checkout), 200);
  assert.deepEqual([only(db).received_at, row.note, row.amount], [THEN, "Paid at the walk-through", 500]);
  assert.equal(db.tables.jobs[0].amount_paid, 500);
  assert.equal(db.tables.job_payments[0].status, "paid");
});

test("a refund: refund.updated days later keeps the day the money went back", async () => {
  const db = paid();
  assert.equal(await post(db, "refund.created", refund()), 200);
  const row = only(db);
  assert.ok(fresh(row.received_at));
  assert.deepEqual([row.amount, row.note, row.sync_id], [-200, "requested_by_customer", "stripe-refund-re_1"]);
  Object.assign(row, { received_at: THEN, note: "Gate left out" });
  assert.equal(await post(db, "refund.updated", refund()), 200);
  assert.deepEqual([only(db).received_at, row.note, row.amount], [THEN, "Gate left out", -200]);
});

test("a second, different refund is its own row with its own day", async () => {
  const db = paid();
  await post(db, "refund.created", refund());
  db.tables.payment_records[0].received_at = THEN;
  await post(db, "refund.created", refund({ id: "re_2", amount: 5000 }));
  assert.equal(db.tables.payment_records.length, 2);
  assert.ok(fresh(db.tables.payment_records[1].received_at));
});

test("a chargeback won, told twice, keeps its day", async () => {
  const db = paid();
  assert.equal(await post(db, "charge.dispute.funds_reinstated", dispute), 200);
  const row = only(db);
  assert.ok(fresh(row.received_at));
  assert.equal(row.note, "chargeback reversed in your favour");
  row.received_at = THEN;
  await post(db, "charge.dispute.funds_reinstated", dispute);
  assert.deepEqual([only(db).received_at, row.amount], [THEN, 500]);
});

test("a ledger that cannot be read is an error, never 'not there yet'", async () => {
  for (const [type, object, db] of [["checkout.session.completed", checkout, seed()], ["refund.created", refund(), paid()]]) {
    db.fail["payment_records:select"] = true;
    assert.equal(await post(db, type, object), 500, type);
    assert.equal(db.tables.payment_records.length, 0, type);
  }
});
