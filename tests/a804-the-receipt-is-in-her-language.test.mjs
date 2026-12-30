// a804: the payment receipt is written in the language the customer reads.
//
// Neither webhook (nor r140's clock) says a language, so every receipt went out
// in English, to a customer who had read and approved her quote in Spanish. It
// is looked up the way the follow-ups look it up: the approval's own language,
// else the one she last read the quote page in, else English. A lookup that
// fails never holds a receipt back.
//
// The real function file, against stand-ins. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as receipt from "../supabase/functions/_shared/payment-receipt.ts";
import * as mime from "../supabase/functions/_shared/mail/mime-build.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("../supabase/functions/payment-receipt/index.ts");
const PAY = "11111111-1111-4111-8111-111111111804";
const ENV = { NOTIFY_TRIGGER_SECRET: "trigger", SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_API_KEY: "made_up", MAIL_FROM: "noreply@send.example.com" };

/** The letter sent. `langs` answers the two language tables: a value, or an Error to refuse. */
async function send({ approved = null, seen = null, live = true, body = {} } = {}) {
  const rows = {
    job_payments: { id: PAY, company_id: "C", job_sync_id: "J", amount_cents: 50000, status: "paid", livemode: live,
      processor: "stripe", paid_at: "2026-12-29T15:00:00Z" },
    jobs: { customer_name: "Ana", email: "ana@example.org", address: "1 Test St" },
    companies: { name: "Acme Fence", email: "office@example.com", logo_path: "", is_sandbox: false }, company_settings: null,
  };
  const langs = { quote_approval_emails: approved, quote_view_langs: seen }, asked = [];
  const db = {
    from: (t) => {
      const where = {};
      return {
        select() { return this; }, not() { return this; }, order() { return this; },
        eq(k, v) { where[k] = v; return this; },
        maybeSingle: async () => ({ data: rows[t], error: null }),
        limit: async () => {
          assert.deepEqual(where, { company_id: "C", job_sync_id: "J" });
          asked.push(t);
          if (langs[t] === "throws") throw new Error("network");
          if (langs[t] instanceof Error) return { data: null, error: langs[t] };
          return { data: langs[t] ? [{ lang: langs[t] }] : [], error: null };
        },
      };
    },
    rpc: async () => ({ data: true, error: null }),
  };
  let handler, letter;
  const deps = {
    ...receipt, composeBody: mime.composeBody, isSandbox: sandbox.isSandbox, createClient: () => db, console: { error() {} },
    customerReplyTo: async () => ({ mode: "company_email", replyTo: "office@example.com" }),
    Deno: { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    fetch: async (_u, init) => { letter = JSON.parse(init.body); return new Response("{}", { status: 200 }); },
  };
  new Function(...Object.keys(deps), stripTypeScriptTypes(SRC).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, ""))(
    ...Object.values(deps));
  const res = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "trigger" },
    body: JSON.stringify({ payment_id: PAY, ...body }) }));
  assert.equal((await res.json()).state, "sent");
  const same = ["en", "es", "fr"].filter((l) => letter.subject === receipt.buildReceiptEmail({ companyName: "Acme Fence",
    companyPhone: "", customerName: "Ana", address: "1 Test St", amount: 500, method: "CARD", paidAt: "2026-12-29T15:00:00Z",
    stillOwed: null, test: !live }, l).subject);
  assert.equal(same.length, 1, "the three subjects differ, or this proves nothing");
  return { lang: same[0], asked, to: letter.to };
}

test("the language she approved in; else the one she read the quote in; else English", async () => {
  assert.equal((await send({ approved: "es", seen: "fr" })).lang, "es");
  assert.equal((await send({ seen: "fr" })).lang, "fr");
  assert.equal((await send()).lang, "en");
  assert.equal((await send({ approved: "xx", seen: "es" })).lang, "es");
});

test("a language that cannot be read never holds the receipt back", async () => {
  assert.equal((await send({ approved: new Error("down"), seen: "es" })).lang, "es");
  assert.equal((await send({ seen: Object.assign(new Error("gone"), { code: "42P01" }) })).lang, "en");
  assert.equal((await send({ approved: "throws" })).lang, "en");
});

test("a test payment's receipt goes to the company: her language is not looked up", async () => {
  assert.deepEqual(await send({ live: false, approved: "es" }), { lang: "en", asked: [], to: ["office@example.com"] });
});

test("a caller that names a language is obeyed", async () => {
  assert.deepEqual(await send({ approved: "es", body: { lang: "fr" } }), { lang: "fr", asked: [], to: ["ana@example.org"] });
});
