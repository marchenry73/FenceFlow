// a812: the independent review of 30 Dec (r140 to r144 and their functions).
//
// payment-receipt: an evening payment was dated the next day; a failed read of
// the job was answered "skipped: no job", so the receipt was lost without a
// word; and a receipt asked again after a refusal could meet the provider's
// "same key, another letter" and be kept as sent. square-webhook: a refund of
// an old payment that never had a receipt thanked her for the money going back.
// stripe-webhook: the card for the balance is saved before the receipt's wait.
// morning-email: a run out of time hands back everybody it has not written to.
//
// The real function files, against stand-ins. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as receipt from "../supabase/functions/_shared/payment-receipt.ts";
import * as mime from "../supabase/functions/_shared/mail/mime-build.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as morning from "../supabase/functions/_shared/morning-email.ts";
import * as deposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const bare = (src) => stripTypeScriptTypes(src).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, "").replace(/^export /gm, "");
const PAY = "11111111-1111-4111-8111-111111111812";

/** Ask payment-receipt once per entry of `asks`; each is the provider's answers for that asking. */
async function receipts(asks, { paidAt = "2026-12-29T15:00:00Z", timezone, failing = null } = {}) {
  const row = { id: PAY, company_id: "C", job_sync_id: "J", amount_cents: 50000, status: "paid", livemode: true,
    processor: "stripe", paid_at: paidAt, receipt_sent_at: null };
  const tables = { job_payments: row, jobs: { customer_name: "Pat", email: "pat@example.org", address: "1 Test St" },
    companies: { name: "Acme Fence", email: "office@example.com", logo_path: "", is_sandbox: false },
    follow_up_settings: timezone ? { timezone } : null };
  const sent = [], states = [];
  let answers = [], handler;
  const db = {
    from: (t) => ({
      select() { return this; }, eq() { return this; }, not() { return this; }, order() { return this; },
      limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => t === failing ? { data: null, error: { message: "planted: timeout" } } : { data: tables[t] ?? null, error: null },
      update: (patch) => ({ eq: async () => { Object.assign(row, patch); return { error: null }; } }),
    }),
    rpc: async () => { const won = !row.receipt_sent_at; row.receipt_sent_at ??= "claimed"; return { data: won, error: null }; },
  };
  const env = { NOTIFY_TRIGGER_SECRET: "trigger", SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service",
    MAIL_API_KEY: "made_up", MAIL_FROM: "noreply@send.example.com" };
  const deps = { ...receipt, composeBody: mime.composeBody, isSandbox: sandbox.isSandbox, createClient: () => db,
    customerReplyTo: async () => ({ mode: "company_email", replyTo: "office@example.com" }),
    Deno: { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, console: { error() {} },
    setTimeout: (fn) => fn(), AbortSignal: { timeout: () => undefined },
    fetch: async (_u, init) => {
      sent.push({ key: init.headers["Idempotency-Key"], text: JSON.parse(init.body).text });
      const [status, body = {}] = [answers.shift()].flat();
      return new Response(JSON.stringify(body), { status });
    } };
  new Function(...Object.keys(deps), bare(read("../supabase/functions/payment-receipt/index.ts")))(...Object.values(deps));
  for (const a of asks) {
    answers = [...a];
    const res = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "trigger" },
      body: JSON.stringify({ payment_id: PAY }) }));
    states.push([res.status, (await res.json()).state]);
  }
  return { sent, states, row };
}

test("a payment at eight in the evening is dated that evening, where the company is", async () => {
  const at = "2026-12-31T01:00:00Z"; // 30 Dec, 8 pm in New York; 3 pm in Honolulu
  assert.match((await receipts([[200]], { paidAt: at })).sent[0].text, /December 30, 2026/);
  assert.match((await receipts([[200]], { paidAt: at, timezone: "Europe/Paris" })).sent[0].text, /December 31, 2026/);
  assert.match((await receipts([[200]], { paidAt: at, timezone: "Not/AZone" })).sent[0].text, /December 30, 2026/);
  // Settings that cannot be read never hold the receipt back.
  assert.match((await receipts([[200]], { paidAt: at, failing: "follow_up_settings" })).sent[0].text, /December 30, 2026/);
});

test("a job or a company that could not be read is an error, and nothing is claimed", async () => {
  for (const failing of ["jobs", "companies"]) {
    const r = await receipts([[200]], { failing });
    assert.deepEqual([r.states[0][0], r.sent.length, r.row.receipt_sent_at], [500, 0, null], failing);
  }
});

test("refused, then asked again with another letter under the same key: it goes under a fresh one", async () => {
  const other = [409, { name: "invalid_idempotent_request" }];
  const r = await receipts([[422], [other, 200]]);
  assert.deepEqual(r.states.map((s) => s[1]), ["failed", "sent"]);
  assert.deepEqual(r.sent.slice(0, 2).map((s) => s.key), Array(2).fill(`receipt-${PAY}`));
  assert.match(r.sent[2].key, new RegExp(`^receipt-${PAY}-\\d+$`));
  // The same letter still on its way is not sent again.
  const busy = await receipts([[[409, { name: "concurrent_idempotent_requests" }], 200]]);
  assert.deepEqual([busy.sent.length, busy.row.receipt_sent_at], [1, "claimed"]);
});

/** One Square payment.updated for a request row as given; answers the receipts asked for. */
async function square(request) {
  const KEY = "signature_placeholder", URL_ = "https://project.test/functions/v1/square-webhook";
  const env = { SQUARE_WEBHOOK_SIGNATURE_KEY: KEY, SQUARE_WEBHOOK_URL: URL_, SUPABASE_URL: "https://project.test",
    SUPABASE_SERVICE_ROLE_KEY: "service", SQUARE_ENVIRONMENT: "production", NOTIFY_TRIGGER_SECRET: "trigger" };
  const tables = {
    payment_connections: [{ id: "pc", processor: "square", external_id: "M", company_id: "C", access_token: "tok" }],
    job_payments: [{ id: "jp-1", company_id: "C", job_sync_id: "J", processor: "square", external_id: "O", kind: "deposit",
      payment_url: "https://sq.test/pay", amount_cents: 50000, ...request }],
    jobs: [{ id: "j", sync_id: "J", company_id: "C", contract_total: 1000, refunded_amount: 0, payment_status: "UNPAID" }],
    payment_records: [],
  };
  const from = (name) => {
    const tests = [];
    let op = "select", payload, one = false;
    const run = () => {
      const rows = (tables[name] ??= []), hit = rows.filter((r) => tests.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, payload));
      if (op === "upsert" || op === "insert") rows.push({ ...payload });
      const data = structuredClone(hit);
      return { data: one ? data[0] ?? null : data, error: null };
    };
    const q = { select: () => q, order: () => q, limit: () => q, is: () => q, in: () => q, not: () => q,
      eq: (k, v) => { tests.push((r) => String(r[k]) === String(v)); return q; },
      update: (p) => { op = "update"; payload = p; return q; }, insert: (p) => { op = "insert"; payload = p; return q; },
      upsert: (p) => { op = "upsert"; payload = p; return q; },
      maybeSingle: () => { one = true; return Promise.resolve(run()); },
      then: (ok, bad) => Promise.resolve().then(run).then(ok, bad) };
    return q;
  };
  const asked = [];
  let handler;
  const deps = { ...recordPayment, ...pushRecipients, createClient: () => ({ from, rpc: async () => ({ data: true, error: null }) }),
    Deno: { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, console: { error() {}, log() {}, warn() {} },
    fetch: async (u, init) => { if (String(u).includes("payment-receipt")) asked.push(JSON.parse(init.body).payment_id); return new Response("{}"); } };
  new Function(...Object.keys(deps), bare(read("../supabase/functions/square-webhook/index.ts")))(...Object.values(deps));
  const raw = JSON.stringify({ merchant_id: "M", type: "payment.updated",
    data: { object: { payment: { id: "sq1", status: "COMPLETED", order_id: "O", amount_money: { amount: 50000, currency: "USD" } } } } });
  const res = await handler(new Request(URL_, { method: "POST", body: raw,
    headers: { "x-square-hmacsha256-signature": createHmac("sha256", KEY).update(URL_ + raw).digest("base64") } }));
  assert.equal(res.status, 200, await res.text());
  return asked;
}

test("Square: a first telling and a retry ask for the receipt; an old payment told again does not", async () => {
  const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
  assert.deepEqual(await square({ status: "pending", paid_at: null }), ["jp-1"]);
  assert.deepEqual(await square({ status: "paid", paid_at: ago(0.1) }), ["jp-1"], "a retry after a failure still asks");
  assert.deepEqual(await square({ status: "paid", paid_at: ago(40) }), [], "refunded weeks later: no thank-you letter");
});

test("Stripe: the money is booked and marked, then the card is kept, then the receipt is asked for", () => {
  const src = read("../supabase/functions/stripe-webhook/index.ts");
  const fn = src.slice(src.indexOf("async function creditPaymentLink("), src.indexOf("async function notifyDispute("));
  const at = ["applyPaymentToJob(admin, pending)", 'mustWrite("mark the payment paid"', "saveCardForBalance(admin, session, pending)",
    "askForReceipt(pending.id)"].map((s) => fn.indexOf(s));
  assert.ok(at.every((i) => i > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test("the morning email out of time hands back those not reached, in the middle of a batch", async () => {
  const people = ["p1", "p2", "p3"].map((id) => ({ profile_id: id, company_id: "C", timezone: "America/New_York", lang: "en", day: "2026-12-30", was: null }));
  let now = 1_000_000, claimed = false, handler;
  const back = [], looked = [];
  class Clock extends Date { static now() { return now; } }
  const db = {
    rpc: async (name) => {
      if (name === "morning_email_door_ok") return { data: true, error: null };
      if (claimed) return { data: [], error: null };
      claimed = true;
      return { data: people, error: null };
    },
    from: (t) => {
      let id, patch;
      const q = { select: () => q, eq: (k, v) => { if (k === "id" || k === "profile_id") id = v; return q; },
        update: (p) => { patch = p; return q; },
        // The first person's own read takes the whole budget; they are skipped (no such profile).
        maybeSingle: async () => { looked.push(id); now += 95_000; return { data: null, error: null }; },
        then: (ok) => { back.push([t, id, patch.last_day]); return Promise.resolve({ error: null }).then(ok); } };
      return q;
    },
  };
  const env = { SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "s", MAIL_API_KEY: "k", MAIL_FROM: "a@example.com" };
  const deps = { ...morning, ...deposit, ...jobPush, ...sandbox, createClient: () => db, Date: Clock, console: { error() {} },
    Deno: { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, fetch: async () => { throw new Error("nothing is sent here"); } };
  new Function(...Object.keys(deps), bare(read("../supabase/functions/morning-email/index.ts")))(...Object.values(deps));
  await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-morning": "x" }, body: "{}" }));
  assert.deepEqual(looked, ["p1"]);
  assert.deepEqual(back, [["morning_emails", "p2", null], ["morning_emails", "p3", null]]);
});

// A row that reads "paid" now has a receipt sent, and the table's rules let an
// owner or a manager write one over REST: a real-looking receipt for no money.
test("r140 takes the right to write payment rows from signed-in callers, and nothing in the app or office writes one", () => {
  const sql = read("../supabase_r140_a_missed_receipt_is_asked_for_again.sql");
  const revoke = sql.indexOf("\nrevoke insert, update, delete on public.job_payments from public, anon, authenticated;");
  assert.ok(revoke > sql.indexOf("\nbegin;") && revoke < sql.indexOf("cron.schedule('ask-missed-receipts', '3"));
  assert.match(sql, /and jp\.amount_cents > 0/, "rows the function refuses every time cannot stand in front of real ones");
  const page = read("../website/dashboard.html");
  const uses = [...page.matchAll(/from\('job_payments'\)\s*\.(\w+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 3);
  assert.deepEqual([...new Set(uses)], ["select"]);
});

test("r141: a note is written now, by its writer", () => {
  const sql = read("../supabase_r141_a_note_keeps_its_author_and_the_office_marks_told.sql");
  assert.match(sql, /if tg_op = 'INSERT' then\s+new\.author_id := auth\.uid\(\);\s+new\.created_at := now\(\);/);
});

test("r143's undo can be run: the function that takes a row of the table goes before the table", () => {
  const undo = read("../supabase_r143_the_morning_email.sql").split("create extension")[0];
  const fn = undo.indexOf("drop function if exists private.morning_email_due(public.morning_emails)");
  assert.ok(fn > 0 && fn < undo.indexOf("drop table if exists public.morning_emails"));
});
