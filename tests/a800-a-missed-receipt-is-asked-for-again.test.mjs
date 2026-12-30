// The payment webhooks ask payment-receipt once. A request that was lost, or a
// send the provider refused, left a customer who had paid with no receipt for
// good. r140 (NOT APPLIED) is a clock in the database that asks again, through
// a door of its own on payment-receipt.
//
// The real function runs against stand-ins; the SQL is read, never run here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const FN = read("../supabase/functions/payment-receipt/index.ts");
const SQL = read("../supabase_r140_a_missed_receipt_is_asked_for_again.sql");
const PAY = "11111111-1111-4111-8111-111111111800", SECRET = "a".repeat(64);

/** Answers the state of a payment that is not paid yet: past the door, nothing sent. */
async function knock(headers, { door = (s) => ({ data: s === SECRET, error: null }), env = {} } = {}) {
  const ENV = { NOTIFY_TRIGGER_SECRET: "trigger", SUPABASE_URL: "https://p.test", SUPABASE_SERVICE_ROLE_KEY: "k",
    MAIL_API_KEY: "made_up", MAIL_FROM: "a@example.com", ...env };
  let handler, reads = 0;
  const db = {
    rpc: async (name, a) => { assert.equal(name, "receipt_clock_door_ok"); return door(a.p_secret); },
    from: () => ({ select() { return this; }, eq() { return this; },
      maybeSingle: async () => { reads++; return { data: { id: PAY, status: "pending" }, error: null }; } }),
  };
  const deps = { createClient: () => db, console: { error() {} },
    Deno: { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    fetch: () => { throw new Error("nothing may be sent"); } };
  new Function(...Object.keys(deps), stripTypeScriptTypes(FN).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, ""))(
    ...Object.values(deps));
  const res = await handler(new Request("https://fn.test/", { method: "POST", headers, body: JSON.stringify({ payment_id: PAY }) }));
  return { status: res.status, reads };
}
const clock = (s) => ({ "x-fenceflow-receipt-clock": s });

test("the clock's own secret opens the door, and the webhooks' still does", async () => {
  assert.deepEqual(await knock(clock(SECRET)), { status: 200, reads: 1 });
  assert.deepEqual(await knock({ "x-fenceflow-trigger": "trigger" }), { status: 200, reads: 1 });
});

test("a wrong secret, a door that cannot answer, and no secret at all are refused before any payment is read", async () => {
  const shut = { status: 401, reads: 0 };
  assert.deepEqual(await knock(clock("b".repeat(64))), shut);
  assert.deepEqual(await knock(clock("")), shut);
  assert.deepEqual(await knock(clock(SECRET), { door: () => ({ data: null, error: { message: "no such function" } }) }), shut);
  assert.deepEqual(await knock(clock(SECRET), { door: () => ({ data: null, error: null }) }), shut);
  assert.deepEqual(await knock({}), shut);
  assert.deepEqual(await knock({ "x-fenceflow-trigger": "wrong" }), shut);
});

test("r140 asks with the header the function reads, and only for a receipt that is really missing", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /'x-fenceflow-receipt-clock', s\)/);
  assert.match(SQL, /functions\/v1\/payment-receipt'/);
  const ask = SQL.slice(SQL.indexOf("function private.ask_missed_receipts"), SQL.indexOf("end loop"));
  assert.match(ask, /jp\.status = 'paid'/);
  assert.match(ask, /jp\.receipt_sent_at is null/);
  assert.match(ask, /jp\.paid_at between now\(\) - interval '3 hours' and now\(\) - interval '10 minutes'/,
    "without the lower end, every old payment would be sent a receipt on the first run");
  assert.match(ask, /limit 20/);
  // What the function skips every time is not asked for: it would be asked for
  // three hours, in front of a real one.
  for (const left of ["j.is_test_fixture is not true", "c.suspended is not true", "c.is_sandbox is not true"]) assert.ok(ask.includes(left), left);
  for (const skipped of ["job.is_test_fixture === true", "company?.suspended === true", "isSandbox(company"]) assert.ok(FN.includes(skipped), skipped);
});

test("r140 keeps both functions from signed-in and anonymous callers", () => {
  assert.match(SQL, /revoke all\s+on function public\.receipt_clock_door_ok\(text\) from public, anon, authenticated/);
  assert.match(SQL, /revoke all on function private\.ask_missed_receipts\(\) from public, anon, authenticated/);
  assert.match(SQL, /if stored is null then return false/);
});

test("both webhooks stamp paid_at, which is what the clock looks at", () => {
  for (const w of ["stripe-webhook", "square-webhook"]) {
    assert.match(read(`../supabase/functions/${w}/index.ts`), /paid_at: new Date\(\)\.toISOString\(\)/, w);
  }
});
