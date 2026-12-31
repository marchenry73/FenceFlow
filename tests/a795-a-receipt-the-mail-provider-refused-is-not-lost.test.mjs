// a795: a receipt the mail provider was too busy for is asked again, and one it
// refused does not go on reading as sent.
//
// payment-receipt claims the send first (receipt_sent_at) and asks the provider
// once; the webhook asks payment-receipt once. So a 429, which is a burst and
// took nothing, lost that customer's receipt for good, and the row said it had
// been sent (28 Dec inventory). Now a 429 is asked again twice, and an answer
// that says nothing was sent gives the claim back. One that may have gone out
// (a timeout, a 5xx, the same key already in use) still keeps it: two receipts
// read as two charges.
//
// The real function file, against stand-ins. No network, no real waiting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as receipt from "../supabase/functions/_shared/payment-receipt.ts";
import * as mime from "../supabase/functions/_shared/mail/mime-build.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";

const SRC = readFileSync(new URL("../supabase/functions/payment-receipt/index.ts", import.meta.url), "utf8");
const PAY = "11111111-1111-4111-8111-111111111795", CO = "c0000000-0000-4000-8000-000000000795";
const ENV = { NOTIFY_TRIGGER_SECRET: "trigger", SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_API_KEY: "re_made_up", MAIL_FROM: "noreply@send.example.com" };

async function ask(answers) {
  const row = { id: PAY, company_id: CO, job_sync_id: "J", amount_cents: 50000, status: "paid", livemode: true,
    processor: "stripe", paid_at: "2026-12-29T15:00:00Z", receipt_sent_at: null };
  const tables = { job_payments: row, jobs: { customer_name: "Pat", email: "pat@example.org", address: "1 Test St" },
    companies: { name: "Acme Fence", email: "office@example.com", logo_path: "", is_sandbox: false }, company_settings: null };
  const keys = [], waits = [];
  const db = {
    from: (t) => ({
      select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: tables[t], error: null }),
      update: (patch) => ({ eq: async (k, v) => { assert.deepEqual([t, k, v], ["job_payments", "id", PAY]); Object.assign(row, patch); return { error: null }; } }),
    }),
    rpc: async (name) => {
      assert.equal(name, "claim_payment_receipt");
      if (row.receipt_sent_at) return { data: false, error: null };
      row.receipt_sent_at = "claimed";
      return { data: true, error: null };
    },
  };
  let handler;
  const deps = {
    ...receipt, composeBody: mime.composeBody, isSandbox: sandbox.isSandbox,
    customerReplyTo: async () => ({ mode: "company_email", replyTo: "office@example.com" }),
    createClient: () => db,
    Deno: { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    // The waits between posts. a815's limit on the language lookup is set
    // before the first post, so it is not one of them.
    setTimeout: (fn, ms) => { if (keys.length) waits.push(ms); fn(); },
    AbortSignal: { timeout: () => undefined },
    console: { error() {}, log() {} },
    fetch: async (_url, init) => {
      keys.push(init.headers["Idempotency-Key"]);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return new Response(JSON.stringify(a === 200 ? { id: "m1" } : { message: "no" }), { status: a });
    },
  };
  const js = stripTypeScriptTypes(SRC).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, "");
  assert.doesNotMatch(js, /^import /m);
  new Function(...Object.keys(deps), js)(...Object.values(deps));
  const post = async () => {
    const res = await handler(new Request("https://fn.test/payment-receipt", { method: "POST",
      headers: { "x-fenceflow-trigger": "trigger" }, body: JSON.stringify({ payment_id: PAY }) }));
    return (await res.json()).state;
  };
  return { state: await post(), again: post, keys, waits, row };
}

test("sent at once: one request, the claim stands, and asking again sends nothing", async () => {
  const r = await ask([200]);
  assert.deepEqual([r.state, r.keys.length, r.waits.length, r.row.receipt_sent_at], ["sent", 1, 0, "claimed"]);
  assert.equal(await r.again(), "already_sent");
  assert.equal(r.keys.length, 1);
});

test("busy, then free: the receipt goes, under the same key every time", async () => {
  const r = await ask([429, 429, 200]);
  assert.equal(r.state, "sent");
  assert.deepEqual(r.keys, Array(3).fill(`receipt-${PAY}`));
  assert.equal(r.waits.length, 2);
  assert.equal(r.row.receipt_sent_at, "claimed");
});

test("busy to the end, or refused outright: nothing was sent, so the row does not say it was, and asking again sends", async () => {
  for (const answers of [[429, 429, 429], [422], [401]]) {
    const n = answers.length;
    const r = await ask([...answers, 200]);
    // The spare 200 is for the second asking; it must not have been spent.
    assert.deepEqual([r.state, r.keys.length, r.row.receipt_sent_at], ["failed", n, null], String(answers));
    assert.equal(await r.again(), "sent");
  }
});

test("an answer that may have gone out keeps the claim: never two receipts for one payment", async () => {
  for (const [answer, state] of [[500, "failed"], [503, "failed"], [408, "failed"], [409, "failed"], [new Error("timeout"), "unconfirmed"]]) {
    const r = await ask([answer, 200]);
    assert.deepEqual([r.state, r.keys.length, r.row.receipt_sent_at], [state, 1, "claimed"], String(answer));
    assert.equal(await r.again(), "already_sent");
  }
});
