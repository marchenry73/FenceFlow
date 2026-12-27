// a769: a payment the processor tells us about a second time keeps the day
// it was received.
//
// Square sends payment.updated for a COMPLETED payment again whenever anything
// about it changes afterwards: a refund against it, a fee settled, a retry of
// the same event. square-webhook books every one of them (which is right: the
// booking is an upsert on Square's own id), but the upsert carried
// `received_at: now` and `note: ""`, and the request row was stamped
// `paid_at: now` again. So a deposit taken on 3 November and refunded in part
// on 20 December moved, in the ledger, to 20 December: November's income lost
// it, December's gained it, and a note the office had written on the row was
// wiped (inventory 27 Dec, "new, small"; live by main's code).
//
// Now the first telling sets the day; a later one may correct the amount and
// nothing else. The real functions against an in-memory database (a135's
// harness). No network; never run against Square.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const SRC = readFileSync(new URL("../supabase/functions/square-webhook/index.ts", import.meta.url), "utf8");
const SIG_KEY = "square_signature_key_placeholder";
const HOOK_URL = "https://project.test/functions/v1/square-webhook";
const MERCHANT = "MLFENCE000769";
const COMPANY = "c0000000-0000-4000-8000-000000000769";
const JOB = "j0000000-0000-4000-8000-000000000769";
const ORDER = "sq_order_769";
const ENV = { SQUARE_WEBHOOK_SIGNATURE_KEY: SIG_KEY, SQUARE_WEBHOOK_URL: HOOK_URL, SUPABASE_URL: "https://project.test",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder", SQUARE_ENVIRONMENT: "production" };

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
  const t = structuredClone(tables);
  let seq = 0;
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", filters: [], lim: Infinity, returning: false }); }
    select() { if (this.op === "update") this.returning = true; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit(n) { this.lim = n; return this; }
    insert(row) { return Object.assign(this, { op: "insert", payload: row }); }
    update(patch) { return Object.assign(this, { op: "update", payload: patch }); }
    upsert(row, opts) {
      return Object.assign(this, { op: "upsert", payload: row,
        conflict: String(opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean) });
    }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      if (this.op === "upsert") {
        // As Postgres does it: on a conflict only the columns that were SENT are written.
        const hit = rows.find((r) => this.conflict.every((k) => String(r[k]) === String(this.payload[k])));
        if (hit) Object.assign(hit, this.payload); else rows.push({ id: `new-${++seq}`, ...this.payload });
        return { data: null, error: null };
      }
      if (this.op === "insert") { rows.push({ id: `new-${++seq}`, ...this.payload }); return { data: null, error: null }; }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        hit.forEach((r) => Object.assign(r, this.payload));
        return { data: this.returning ? hit.map((r) => ({ id: r.id })) : null, error: null };
      }
      const out = hit.slice(0, this.lim);
      return this.mode === "maybe" ? { data: out[0] ? structuredClone(out[0]) : null, error: null } : { data: structuredClone(out), error: null };
    }
  }
  return { tables: t, from: (table) => new Query(table), rpc: async () => ({ data: true, error: null }) };
}

const seed = () => fakeDb({
  payment_connections: [{ id: "pc-1", processor: "square", external_id: MERCHANT, company_id: COMPANY, access_token: "tok" }],
  job_payments: [{ id: "jp-1", company_id: COMPANY, job_sync_id: JOB, status: "pending", processor: "square", external_id: ORDER,
    amount_cents: 50000, livemode: true, kind: "deposit", payment_url: "https://sq.test/pay", created_at: "2026-11-01T00:00:00Z" }],
  jobs: [{ id: "job-row-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat", deposit_amount: 0, contract_total: 1000,
    refunded_amount: 0, payment_status: "UNPAID" }],
  payment_records: [],
});

const told = (amount = 50000) => ({ merchant_id: MERCHANT, type: "payment.updated",
  data: { object: { payment: { id: "sqpay_769", status: "COMPLETED", order_id: ORDER, amount_money: { amount, currency: "USD" } } } } });

async function post(db, event) {
  const raw = JSON.stringify(event);
  const res = await load(db)(new Request(HOOK_URL, { method: "POST",
    headers: { "x-square-hmacsha256-signature": createHmac("sha256", SIG_KEY).update(HOOK_URL + raw).digest("base64") }, body: raw }));
  return { status: res.status, text: await res.text() };
}

const ledgerRow = (db) => db.tables.payment_records.find((r) => r.sync_id === "square-sqpay_769");
const request = (db) => db.tables.job_payments[0];
const NOV = "2026-11-03T15:00:00.000Z";

/** The payment as it stood after its first telling, on 3 November. */
async function paidInNovember() {
  const db = seed();
  assert.equal((await post(db, told())).status, 200);
  assert.ok(ledgerRow(db) && request(db).paid_at, "control: the first telling books and stamps");
  ledgerRow(db).received_at = NOV;
  request(db).paid_at = NOV;
  return db;
}

test("told again weeks later (a refund against it, a retry), the ledger row keeps the day the money came", async () => {
  const db = await paidInNovember();
  const r = await post(db, told());
  assert.equal(r.status, 200, r.text);
  assert.equal(db.tables.payment_records.length, 1, "still one row for one payment");
  assert.equal(ledgerRow(db).received_at, NOV, "the payment moved to today in the ledger: its month lost it, this month gained it");
  assert.equal(ledgerRow(db).amount, 500);
  assert.equal(db.tables.jobs[0].amount_paid, 500);
});

test("and the request row keeps the moment it was paid", async () => {
  const db = await paidInNovember();
  await post(db, told());
  assert.deepEqual([request(db).status, request(db).paid_at], ["paid", NOV]);
});

test("a note the office wrote on the ledger row is not wiped by the second telling", async () => {
  const db = await paidInNovember();
  ledgerRow(db).note = "Deposit for the back fence, see email of 3 Nov";
  await post(db, told());
  assert.equal(ledgerRow(db).note, "Deposit for the back fence, see email of 3 Nov");
});

test("a second telling with another amount corrects the amount, and only that", async () => {
  const db = await paidInNovember();
  await post(db, told(52500));
  assert.deepEqual([ledgerRow(db).amount, ledgerRow(db).received_at], [525, NOV]);
  assert.equal(db.tables.jobs[0].amount_paid, 525);
});

test("the first telling still writes everything: the day, an empty note, who recorded it", async () => {
  const db = seed(), before = Date.now();
  await post(db, told());
  const row = ledgerRow(db);
  assert.ok(Date.parse(row.received_at) >= before - 1000 && Date.parse(row.received_at) <= Date.now() + 1000);
  assert.deepEqual([row.note, row.method, row.recorded_by, row.reference, row.job_sync_id], ["", "CARD", "Square", "sqpay_769", JOB]);
  assert.ok(Date.parse(request(db).paid_at) >= before - 1000);
});

test("recordClearedPayment on its own (Stripe's shared path too): a row it already wrote keeps its day", async () => {
  const db = seed();
  const pay = { companyId: COMPANY, jobSyncId: JOB, amount: 300, externalId: "pi_769", processor: "stripe", liveMode: true };
  await recordPayment.recordClearedPayment(db, pay);
  const row = db.tables.payment_records.find((r) => r.sync_id === "stripe-pi_769");
  row.received_at = NOV; row.note = "kept";
  const again = await recordPayment.recordClearedPayment(db, pay);
  assert.equal(again.recorded, true);
  assert.deepEqual([row.received_at, row.note, row.amount, db.tables.payment_records.length], [NOV, "kept", 300, 1]);
});

test("a ledger that cannot be read is an error, never 'not there yet'", async () => {
  const db = seed();
  const real = db.from;
  db.from = (table) => {
    const q = real(table);
    if (table !== "payment_records") return q;
    const maybe = q.maybeSingle.bind(q);
    q.maybeSingle = () => (q.op === "select" ? Promise.resolve({ data: null, error: { message: "planted: timeout" } }) : maybe());
    return q;
  };
  const r = await post(db, told());
  assert.equal(r.status, 500, "a failed look at the ledger was taken for an empty one: " + r.text);
  assert.equal(db.tables.payment_records.length, 0);
});
