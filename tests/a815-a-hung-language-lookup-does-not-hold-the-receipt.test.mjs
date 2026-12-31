// a815: the receipt's language lookup (a804) had no time limit of its own. A
// read of quote_approval_emails or quote_view_langs that never answered held
// the customer's receipt until the platform killed the function, and then she
// got none. Now the lookup gives up after LANG_LOOKUP_MS and the receipt goes
// in English, as it does for a lookup that fails outright.
//
// The real function file, against stand-ins; the timer is the test's own, so
// nothing waits. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as receipt from "../supabase/functions/_shared/payment-receipt.ts";
import * as mime from "../supabase/functions/_shared/mail/mime-build.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("../supabase/functions/payment-receipt/index.ts");
const PAY = "11111111-1111-4111-8111-111111111815";
const ENV = { NOTIFY_TRIGGER_SECRET: "trigger", SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_API_KEY: "made_up", MAIL_FROM: "noreply@send.example.com" };

/** `hang` names the language table that never answers. */
async function send({ hang, seen = null }) {
  const rows = {
    job_payments: { id: PAY, company_id: "C", job_sync_id: "J", amount_cents: 50000, status: "paid", livemode: true,
      processor: "stripe", paid_at: "2026-12-29T15:00:00Z" },
    jobs: { customer_name: "Ana", email: "ana@example.org", address: "1 Test St" },
    companies: { name: "Acme Fence", email: "office@example.com", logo_path: "", is_sandbox: false }, company_settings: null,
  };
  const db = {
    from: (t) => ({
      select() { return this; }, not() { return this; }, order() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: rows[t], error: null }),
      limit: () => t === hang ? new Promise(() => {}) : Promise.resolve({ data: seen ? [{ lang: seen }] : [], error: null }),
    }),
    rpc: async () => ({ data: true, error: null }),
  };
  const timers = [];
  let handler, letter;
  const deps = {
    ...receipt, composeBody: mime.composeBody, isSandbox: sandbox.isSandbox, createClient: () => db, console: { error() {} },
    customerReplyTo: async () => ({ mode: "company_email", replyTo: "office@example.com" }),
    Deno: { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    fetch: async (_u, init) => { letter = JSON.parse(init.body); return new Response("{}", { status: 200 }); },
    // Runs at once; records what the function asked for.
    setTimeout: (fn, ms) => { timers.push(ms); queueMicrotask(fn); return timers.length; },
    clearTimeout: () => {},
  };
  new Function(...Object.keys(deps), stripTypeScriptTypes(SRC).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, ""))(
    ...Object.values(deps));
  const res = await Promise.race([
    handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "trigger" },
      body: JSON.stringify({ payment_id: PAY }) })),
    new Promise((_, no) => globalThis.setTimeout(() => no(new Error("the receipt waited on the hung lookup")), 2000)),
  ]);
  const english = receipt.buildReceiptEmail({ companyName: "Acme Fence", companyPhone: "", customerName: "Ana",
    address: "1 Test St", amount: 500, method: "CARD", paidAt: "2026-12-29T15:00:00Z", stillOwed: null, test: false }, "en");
  return { state: (await res.json()).state, english: letter?.subject === english.subject, timers };
}

test("an approval-language read that never answers: the receipt still goes, in English", async () => {
  const r = await send({ hang: "quote_approval_emails" });
  assert.deepEqual([r.state, r.english], ["sent", true]);
  assert.ok(r.timers.length >= 1 && r.timers.every((ms) => ms > 0 && ms <= 5000), `a short limit: ${r.timers}`);
});

test("a quote-page-language read that never answers: the same", async () => {
  const r = await send({ hang: "quote_view_langs" });
  assert.deepEqual([r.state, r.english], ["sent", true]);
});
