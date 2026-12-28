// a781: the server decides "Paid in full" against the price the customer
// agreed to, the same figure the phone, the office, the quote page and the
// payment link already bill against (billableTotal in _shared/quote-deposit.ts,
// JobMoney.billableTotal on the phone).
//
// It used to measure against jobs.contract_total, which keeps moving after
// acceptance (a price-job commit, an old phone pushing its live recompute). So
// on a job agreed at $9,710 whose contract_total had drifted to $13,410, paying
// the whole $9,710 left it "Deposit paid" on every list that reads the status,
// and on one that had drifted DOWN a deposit read "Paid in full" and dropped off
// the unpaid lists. Both writers had it: the shared recorder (Square, Stripe
// off-session) and the Stripe webhook's own booking, plus the refund path.
//
// The real functions against an in-memory database (a760's harness). No
// network; never run against Stripe or Square.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const SRC = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");
const SECRET = "whsec_live_endpoint_placeholder";
const COMPANY = "c0000000-0000-4000-8000-000000000781";
const JOB = "j0000000-0000-4000-8000-000000000781";
const PAY_ID = "11111111-1111-4111-8111-111111110781";
const ENV = { STRIPE_WEBHOOK_SECRET: SECRET, SUPABASE_URL: "https://project.test",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder" };

// ---------------------------------------------------------------- harness --

/** In-memory service-role client. `noAcceptanceColumns` answers like a
    database the r6 price-stability columns never reached; `fail` plants an
    error on table:op. */
function fakeDb(tables, { noAcceptanceColumns = false } = {}) {
  const t = structuredClone(tables);
  const fail = {};
  let seq = 0;
  class Query {
    constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.returning = false; this.cols = ""; }
    select(cols = "") { if (this.op !== "select") this.returning = true; else this.cols = String(cols); return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit() { return this; }
    insert(row) { this.op = "insert"; this.payload = row; return this; }
    update(patch) { this.op = "update"; this.payload = patch; return this; }
    upsert(row, opts) {
      this.op = "upsert"; this.payload = row;
      this.conflict = String(opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      return this;
    }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const planted = fail[`${this.table}:${this.op}`];
      if (planted) return { data: null, error: { message: planted } };
      if (noAcceptanceColumns && this.op === "select" && this.table === "jobs" && /accepted_total/.test(this.cols)) {
        return { data: null, error: { message: "column jobs.accepted_total does not exist" } };
      }
      const rows = (t[this.table] ??= []);
      if (this.op === "upsert") {
        const existing = rows.find((r) => this.conflict.every((k) => String(r[k]) === String(this.payload[k])));
        if (existing) Object.assign(existing, this.payload); else rows.push({ id: `new-${++seq}`, ...this.payload });
        // As the live ledger trigger does: the job's cached figures follow the ledger.
        if (this.table === "payment_records") {
          const ledger = rows.filter((r) => r.job_sync_id === this.payload.job_sync_id && r.deleted_at == null);
          for (const j of (t.jobs ?? []).filter((x) => x.sync_id === this.payload.job_sync_id)) {
            j.amount_paid = ledger.filter((r) => r.amount >= 0).reduce((s, r) => s + r.amount, 0);
            j.refunded_amount = -ledger.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0);
          }
        }
        return { data: null, error: null };
      }
      if (this.op === "insert") { rows.push({ id: `new-${++seq}`, ...this.payload }); return { data: null, error: null }; }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: this.returning ? hit : null, error: null }; }
      return this.mode === "maybe" ? { data: hit[0] ? structuredClone(hit[0]) : null, error: null } : { data: structuredClone(hit), error: null };
    }
  }
  return { tables: t, fail, from: (table) => new Query(table), rpc: async () => ({ data: true, error: null }) };
}

const ACCEPTED_AT = "2026-11-10T15:00:00.000Z";

/** Agreed at $9,710 by a drawn signature; contract_total moved afterwards. */
const agreedJob = (over = {}) => ({
  id: "job-row-781", sync_id: JOB, company_id: COMPANY, customer_name: "Pat", deposit_amount: 0,
  contract_total: 13410, accepted_total: 9710, signed_at: ACCEPTED_AT, quote_approved_at: null,
  reapproval_required_at: null, refunded_amount: 0, amount_paid: 0, payment_status: "UNPAID", ...over,
});

const seed = (job, extra = {}, opts) => fakeDb({ jobs: [job], payment_records: [], change_orders: [],
  job_payments: [], devices: [], profiles: [], ...extra }, opts);

const pay = (amount, id = "pi_781") => ({ companyId: COMPANY, jobSyncId: JOB, amount, externalId: id,
  processor: "square", liveMode: true });

const job = (db) => db.tables.jobs[0];

function load(db) {
  let js = stripTypeScriptTypes(SRC);
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const shared = {};
  for (const [, list, from] of js.matchAll(importRe)) {
    const names = list.split(",").map((n) => n.trim()).filter(Boolean);
    if (/supabase-js/.test(from)) assert.deepEqual(names, ["createClient"]);
    else if (from === "../_shared/record-payment.ts") for (const n of names) { assert.ok(n in recordPayment, n); shared[n] = recordPayment[n]; }
    else if (from === "../_shared/push-recipients.ts") for (const n of names) shared[n] = pushRecipients[n];
    else assert.fail(`an import the harness does not supply: ${from}`);
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  const names = Object.keys(shared);
  let handler = null;
  new Function("Deno", "createClient", "fetch", ...names, js)(
    { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } }, () => db,
    async (u) => { throw new Error("unexpected fetch: " + u); }, ...names.map((n) => shared[n]));
  assert.equal(typeof handler, "function");
  return handler;
}

async function stripePaid(db, cents) {
  db.tables.job_payments.push({ id: PAY_ID, company_id: COMPANY, job_sync_id: JOB, status: "pending", livemode: true,
    stripe_id: "plink_781", external_id: "", processor: "stripe", amount_cents: cents, kind: "balance", currency: "usd" });
  const event = { id: "evt_781", type: "checkout.session.completed", livemode: true,
    data: { object: { id: "cs_781", object: "checkout.session", mode: "payment", payment_status: "paid",
      payment_link: "plink_781", payment_intent: "pi_781", amount_total: cents, livemode: true,
      currency: "usd", metadata: { company_id: COMPANY } } } };
  const raw = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${ts}.${raw}`).digest("hex");
  const res = await load(db)(new Request("https://fn.test/stripe-webhook",
    { method: "POST", headers: { "stripe-signature": `t=${ts},v1=${sig}` }, body: raw }));
  return { status: res.status, text: await res.text() };
}

// ------------------------------------------------- the shared recorder ---

test("paying the whole agreed price is Paid in full, though contract_total moved up after acceptance", async () => {
  const db = seed(agreedJob());
  await recordPayment.recordClearedPayment(db, pay(9710));
  assert.equal(job(db).payment_status, "PAID_IN_FULL",
    "measured against the drifted $13,410 the customer never agreed to, a settled job read Deposit paid");
});

test("a deposit is not Paid in full because contract_total drifted down to it", async () => {
  const db = seed(agreedJob({ accepted_total: 13410, contract_total: 9000 }));
  await recordPayment.recordClearedPayment(db, pay(9000));
  assert.equal(job(db).payment_status, "DEPOSIT_PAID",
    "$9,000 of an agreed $13,410 dropped off the unpaid lists as Paid in full");
});

test("extra work the customer signed for after accepting is owed too", async () => {
  const order = { company_id: COMPANY, job_sync_id: JOB, additional_cost: 500, signed_at: "2026-11-20T10:00:00.000Z",
    deleted_at: null, in_accepted_total: false };
  const db = seed(agreedJob(), { change_orders: [order] });
  await recordPayment.recordClearedPayment(db, pay(9710));
  assert.equal(job(db).payment_status, "DEPOSIT_PAID", "$9,710 of $10,210 is not the whole job");
  await recordPayment.recordClearedPayment(db, pay(500, "pi_781b"));
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
});

test("a change order the acceptance already covered, or one deleted, is not owed twice", async () => {
  const orders = [
    { company_id: COMPANY, job_sync_id: JOB, additional_cost: 500, signed_at: "2026-11-20T10:00:00.000Z", deleted_at: null, in_accepted_total: true },
    { company_id: COMPANY, job_sync_id: JOB, additional_cost: 700, signed_at: "2026-11-21T10:00:00.000Z", deleted_at: "2026-11-22T00:00:00.000Z", in_accepted_total: false },
    // Another job's order, which the read must not pick up.
    { company_id: COMPANY, job_sync_id: "another-job", additional_cost: 900, signed_at: "2026-11-21T10:00:00.000Z", deleted_at: null, in_accepted_total: false },
  ];
  const db = seed(agreedJob(), { change_orders: orders });
  await recordPayment.recordClearedPayment(db, pay(9710));
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
});

test("while a re-approval is pending the live total decides, as on the phone", async () => {
  const db = seed(agreedJob({ reapproval_required_at: "2026-11-25T00:00:00.000Z" }));
  await recordPayment.recordClearedPayment(db, pay(9710));
  assert.equal(job(db).payment_status, "DEPOSIT_PAID");
});

test("a job with no agreed price on record is measured against contract_total, as before", async () => {
  const db = seed(agreedJob({ accepted_total: null, signed_at: null, contract_total: 1000 }));
  await recordPayment.recordClearedPayment(db, pay(1000));
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
  const db2 = seed(agreedJob({ accepted_total: null, contract_total: 0 }));
  await recordPayment.recordClearedPayment(db2, pay(40));
  assert.equal(job(db2).payment_status, "DEPOSIT_PAID", "a job never priced stops at Deposit paid");
});

test("a database without accepted_total yet is read the old way, never refused", async () => {
  const db = seed(agreedJob({ contract_total: 9710 }), {}, { noAcceptanceColumns: true });
  const out = await recordPayment.recordClearedPayment(db, pay(9710));
  assert.equal(out.recorded, true);
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
});

test("change orders that cannot be read are an error, never 'no extra work'", async () => {
  const db = seed(agreedJob());
  db.fail["change_orders:select"] = "planted: timeout";
  await assert.rejects(() => recordPayment.recordClearedPayment(db, pay(9710)), /change orders/i);
  assert.equal(job(db).payment_status, "UNPAID", "nothing written on a guess");
});

test("a refund that leaves the agreed price paid does not step the job down", async () => {
  const db = seed(agreedJob());
  await recordPayment.recordClearedPayment(db, pay(10000));
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
  await recordPayment.recordRefund(db, { companyId: COMPANY, jobSyncId: JOB, amount: 290, refundId: "re_781",
    processor: "square", liveMode: true });
  assert.equal(job(db).payment_status, "PAID_IN_FULL",
    "net $9,710 of an agreed $9,710 was stepped down to Deposit paid against the drifted $13,410");
  await recordPayment.recordRefund(db, { companyId: COMPANY, jobSyncId: JOB, amount: 5000, refundId: "re_781b",
    processor: "square", liveMode: true });
  assert.equal(job(db).payment_status, "DEPOSIT_PAID", "control: a real part refund still steps it down");
});

// ---------------------------------------------- the Stripe webhook's own ---

test("Stripe: a payment link paying the whole agreed price marks the job Paid in full", async () => {
  const db = seed(agreedJob());
  const r = await stripePaid(db, 971000);
  assert.equal(r.status, 200, r.text);
  assert.equal(job(db).amount_paid, 9710, "control: the payment was booked");
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
});

test("Stripe: a deposit equal to a drifted-down contract_total stays Deposit paid", async () => {
  const db = seed(agreedJob({ accepted_total: 13410, contract_total: 9000 }));
  const r = await stripePaid(db, 900000);
  assert.equal(r.status, 200, r.text);
  assert.equal(job(db).payment_status, "DEPOSIT_PAID");
});

test("Stripe: a database without accepted_total still books, against contract_total", async () => {
  const db = seed(agreedJob({ contract_total: 9710 }), {}, { noAcceptanceColumns: true });
  const r = await stripePaid(db, 971000);
  assert.equal(r.status, 200, r.text);
  assert.equal(job(db).payment_status, "PAID_IN_FULL");
});
