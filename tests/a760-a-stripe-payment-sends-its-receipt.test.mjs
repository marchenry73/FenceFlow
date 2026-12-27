/**
 * A STRIPE PAYMENT SENDS ITS RECEIPT.
 *
 *     node --test tests/a760-a-stripe-payment-sends-its-receipt.test.mjs
 *
 * WHAT WAS WRONG (found 27 Dec 2026 by reading, live by origin/main's code
 * since the 20 Nov money fixes):
 *
 * stripe-webhook books a payment first and flips its job_payments row to
 * "paid" second (a177 #2: flipped first, a failed booking was skipped by
 * Stripe's retry). The request for the customer's receipt was the last line
 * of the BOOKING, so it went out while the row still read "pending" -- and
 * payment-receipt sends only for a row that reads "paid". It answered
 * "skipped: not paid" with a 200, the webhook answered 200, Stripe never
 * redelivered, and a later redelivery is dropped as already paid. So no
 * deposit link, no balance link and no saved-card charge sent a receipt, and
 * neither did the owner's own test payment. (Square flips first and was not
 * affected; so were the rare rows written as "paid" from the start.)
 *
 * HOW IT IS TESTED: the real function file through a177's harness, with one
 * thing a177 leaves out on purpose: NOTIFY_TRIGGER_SECRET is set, and `fetch`
 * is a stand-in for payment-receipt that looks at the payment row AT THE
 * MOMENT IT IS ASKED, by payment-receipt's own rule, which is read from its
 * source below so the two cannot drift apart unnoticed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const SRC = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");
const RECEIPT_SRC = readFileSync(new URL("../supabase/functions/payment-receipt/index.ts", import.meta.url), "utf8");

const SECRET = "whsec_live_endpoint_placeholder";
const TRIGGER = "trigger-placeholder";
const COMPANY = "c0000000-0000-4000-8000-000000000001";
const JOB = "JOB-1";
const PAY_ID = "11111111-1111-4111-8111-111111111111";

const ENV = {
  STRIPE_WEBHOOK_SECRET: SECRET,
  SUPABASE_URL: "https://project.test",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
  NOTIFY_TRIGGER_SECRET: TRIGGER,
  // FIREBASE_SERVICE_ACCOUNT absent: the push helpers return before any fetch.
};

// ---------------------------------------------------------------- harness --

/** payment-receipt, as far as the webhook can tell: asked with a payment id
    and the trigger secret, it sends only for a row that reads "paid". */
function receiptDoor(db, asks) {
  return async (url, init) => {
    assert.equal(String(url), "https://project.test/functions/v1/payment-receipt",
      "the only request this webhook may make here is the one for the receipt");
    assert.equal(init?.headers?.["x-fenceflow-trigger"], TRIGGER);
    const id = JSON.parse(init.body).payment_id;
    const row = (db.tables.job_payments ?? []).find((r) => r.id === id);
    const state = !row ? "not_found" : String(row.status) !== "paid" ? "skipped" : "sent";
    asks.push({ id, statusWhenAsked: row?.status ?? null, state });
    return new Response(JSON.stringify({ state }), { status: row ? 200 : 404 });
  };
}

function load({ db, asks, plant = {} }) {
  let js = stripTypeScriptTypes(SRC);
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const shared = {};
  for (const [, list, from] of js.matchAll(importRe)) {
    const names = list.split(",").map((n) => n.trim()).filter(Boolean);
    if (/supabase-js/.test(from)) assert.deepEqual(names, ["createClient"]);
    else if (from === "../_shared/record-payment.ts") for (const n of names) shared[n] = recordPayment[n];
    else if (from === "../_shared/push-recipients.ts") for (const n of names) shared[n] = pushRecipients[n];
    else assert.fail(`an import the harness does not supply: ${from}`);
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  const planted = Object.entries(plant).map(([name, body]) => {
    assert.match(js, new RegExp(`^(async )?function ${name}\\(`, "m"), `nothing called ${name} to plant over`);
    return `${name} = ${body};`;
  }).join("\n");
  const names = Object.keys(shared);
  let handler = null;
  const Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js + "\n" + planted)(
    Deno, () => db, receiptDoor(db, asks), ...names.map((n) => shared[n]));
  assert.equal(typeof handler, "function", "Deno.serve was never called");
  return handler;
}

/** a177's in-memory service-role client, cut to what these cases use. */
function fakeDb(tables) {
  const t = structuredClone(tables);
  const fail = {};
  let seq = 0;
  class Query {
    constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.returning = false; }
    select() { if (this.op !== "select") this.returning = true; return this; }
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
      return this.mode === "maybe" ? { data: hit[0] ?? null, error: null } : { data: hit, error: null };
    }
  }
  return { tables: t, fail, from: (table) => new Query(table), rpc: async () => ({ data: true, error: null }) };
}

const pending = (over = {}) => ({
  id: PAY_ID, company_id: COMPANY, job_sync_id: JOB, status: "pending",
  livemode: true, stripe_id: "plink_1", external_id: "", processor: "stripe",
  amount_cents: 50000, kind: "deposit", currency: "usd", ...over,
});

const seed = (payments) => fakeDb({
  jobs: [{ id: "job-row-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat", deposit_amount: 0,
    contract_total: 1000, refunded_amount: 0, payment_status: "UNPAID", amount_paid: 0 }],
  job_payments: payments, payment_records: [], devices: [], profiles: [],
});

async function post(handler, event) {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  const res = await handler(new Request("https://fn.test/stripe-webhook", {
    method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}` }, body: raw,
  }));
  return res.status;
}

const completed = (over = {}, live = true) => ({
  id: "evt_" + Math.random().toString(36).slice(2), type: "checkout.session.completed", livemode: live,
  data: { object: { id: "cs_1", object: "checkout.session", mode: "payment", payment_status: "paid",
    payment_link: "plink_1", payment_intent: "pi_first", amount_total: 50000, livemode: live,
    currency: "usd", metadata: { company_id: COMPANY }, ...over } },
});

const intentSucceeded = () => ({
  id: "evt_" + Math.random().toString(36).slice(2), type: "payment_intent.succeeded", livemode: true,
  data: { object: { id: "pi_offsession", amount: 80000, amount_received: 80000, currency: "usd", livemode: true,
    metadata: { off_session: "true", job_sync_id: JOB, company_id: COMPANY, kind: "balance" } } },
});

const sent = (asks) => asks.filter((a) => a.state === "sent");

// ------------------------------------------------------------------ tests --

test("the stand-in keeps payment-receipt's own rule: only a row that reads paid", () => {
  assert.match(RECEIPT_SRC, /if \(String\(payment\.status\) !== "paid"\) \{\s*return json\(\{ state: "skipped", reason: "not paid" \}\);/,
    "payment-receipt no longer skips a row that is not paid: read it again and bring this file's receiptDoor in line");
});

test("a deposit paid by link: the receipt is asked for once the row reads paid", async () => {
  const db = seed([pending()]), asks = [];
  assert.equal(await post(load({ db, asks }), completed()), 200);
  assert.equal(db.tables.payment_records.length, 1, "booked");
  assert.deepEqual(asks, [{ id: PAY_ID, statusWhenAsked: "paid", state: "sent" }],
    "asked while the row still read pending, payment-receipt answers 'skipped: not paid' and nobody asks again");
});

test("CANARY: asked before the flip, as it was from 20 Nov, nothing is sent", async () => {
  const db = seed([pending()]), asks = [];
  const old = `async function (admin, session) {
    const { data: p } = await admin.from("job_payments").select("*").eq("stripe_id", session.payment_link).maybeSingle();
    if (p && p.status !== "paid") {
      await applyPaymentToJob(admin, p);
      await askForReceipt(p.id);
      await admin.from("job_payments").update({ status: "paid" }).eq("id", p.id);
    }
  }`;
  assert.equal(await post(load({ db, asks, plant: { creditPaymentLink: old } }), completed()), 200);
  assert.equal(db.tables.job_payments[0].status, "paid");
  assert.deepEqual(sent(asks), [], "CANARY FAILED TO BITE: the stand-in sent a receipt for a row that read pending");
  assert.equal(asks[0]?.statusWhenAsked, "pending");
});

test("the booking itself asks for nothing: only the callers do, after their flip", async () => {
  const db = seed([pending()]), asks = [];
  const bookOnly = `async function (admin, session) {
    const { data: p } = await admin.from("job_payments").select("*").eq("stripe_id", session.payment_link).maybeSingle();
    await applyPaymentToJob(admin, p);
  }`;
  await post(load({ db, asks, plant: { creditPaymentLink: bookOnly } }), completed());
  assert.equal(db.tables.payment_records.length, 1);
  assert.deepEqual(asks, [], "applyPaymentToJob asked for the receipt itself, before any caller could mark the row paid");
});

test("the balance charged to the saved card sends its receipt too", async () => {
  const db = seed([pending({ external_id: "pi_offsession", stripe_id: null, amount_cents: 80000, kind: "balance" })]), asks = [];
  assert.equal(await post(load({ db, asks }), intentSucceeded()), 200);
  assert.deepEqual(asks, [{ id: PAY_ID, statusWhenAsked: "paid", state: "sent" }]);
});

test("a saved-card charge whose row was not written yet is recorded as paid and sends its receipt", async () => {
  const db = seed([]), asks = [];
  assert.equal(await post(load({ db, asks }), intentSucceeded()), 200);
  assert.equal(db.tables.job_payments.length, 1);
  assert.deepEqual(asks.map((a) => a.state), ["sent"]);
  assert.equal(asks[0].id, db.tables.job_payments[0].id);
});

test("a second payment on a link already paid sends a receipt for the second payment", async () => {
  const db = seed([pending({ status: "paid", external_id: "pi_first" })]), asks = [];
  assert.equal(await post(load({ db, asks }), completed({ id: "cs_2", payment_intent: "pi_second" })), 200);
  assert.equal(db.tables.job_payments.length, 2);
  assert.deepEqual(asks.map((a) => a.state), ["sent"]);
  assert.equal(asks[0].id, db.tables.job_payments[1].id, "the receipt is for the new payment, not the first one again");
});

test("the owner's test payment: nothing booked, and his receipt is asked for once the row reads paid", async () => {
  const db = seed([pending({ livemode: false })]), asks = [];
  assert.equal(await post(load({ db, asks }), completed({ livemode: false }, false)), 200);
  assert.equal(db.tables.payment_records.length, 0, "a test payment never touches the books");
  assert.deepEqual(asks, [{ id: PAY_ID, statusWhenAsked: "paid", state: "sent" }]);
});

test("a redelivered event asks for nothing more", async () => {
  const db = seed([pending()]), asks = [];
  const handler = load({ db, asks });
  await post(handler, completed());
  await post(handler, completed());
  assert.equal(asks.length, 1);
  assert.equal(db.tables.payment_records.length, 1);
});

test("a booking that fails asks for no receipt; Stripe's retry books, flips and asks", async () => {
  const db = seed([pending()]), asks = [];
  db.fail["payment_records:upsert"] = "planted: the ledger is unavailable";
  assert.equal(await post(load({ db, asks }), completed()), 500);
  assert.deepEqual(asks, [], "no receipt for money that was not recorded");
  delete db.fail["payment_records:upsert"];
  assert.equal(await post(load({ db, asks }), completed()), 200);
  assert.deepEqual(asks, [{ id: PAY_ID, statusWhenAsked: "paid", state: "sent" }]);
});

test("a flip that fails asks for no receipt and answers 500, so the retry does", async () => {
  const db = seed([pending()]), asks = [];
  db.fail["job_payments:update"] = "planted: the row could not be written";
  assert.equal(await post(load({ db, asks }), completed()), 500);
  assert.deepEqual(asks, []);
  delete db.fail["job_payments:update"];
  assert.equal(await post(load({ db, asks }), completed()), 200);
  assert.deepEqual(sent(asks).length, 1);
  assert.equal(db.tables.payment_records.length, 1, "booked once, by the ledger's upsert");
});
