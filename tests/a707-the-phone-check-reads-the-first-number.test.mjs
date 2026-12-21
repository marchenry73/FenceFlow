// a707: the quote link's phone check asks for a number the customer has.
//
// quote-view asks whoever approves (or declines, cancels, signs a change order)
// for the last four digits of the phone on the job. It took the last four of
// EVERY digit in the phone box. A box with an extension ("555-010-4567 ext 12")
// asked for "6712", and one with two numbers only took the second: the
// customer typed her own last four, was refused, and was locked out on the
// fifth try.
//
// The real quote-view handler runs against a fake database (harness as in
// a182). Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const COMPANY = "c7070000-0000-4000-8000-000000000001";
const JOB = "a7070000-0000-4000-8000-00000000000a";
const JOB_ID = "17070000-0000-4000-8000-000000000001";
const TOKEN = "b7070000-0000-4000-8000-00000000000b";

const SHARED = {
  "../_shared/quote-deposit.ts": quoteDeposit,
  "../_shared/job-push.ts": jobPush,
  "../_shared/push-recipients.ts": pushRecipients,
  "../_shared/payments-ready.ts": paymentsReady,
};
const SOURCE = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/quote-view/index.ts", import.meta.url), "utf8"));

/** phoneLast4s as it stands in the stripped source (the types are blanked out, not removed). */
const RULE = /function phoneLast4s\(text\s*\)\s*\{[\s\S]*?\n\}/;

/** The rule before this fix: one answer, the last four of every digit in the box. */
const OLD_RULE = (js) => {
  assert.match(js, RULE, "the canary's mutation point has moved");
  return js.replace(RULE,'function phoneLast4s(text) { return [String(text ?? "").replace(/\\D/g, "").slice(-4)]; }');
};

function load(db, mutate = (js) => js) {
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const provided = {};
  for (const [, list, from] of SOURCE.matchAll(importRe)) {
    const names = list.split(",").map((n) => n.trim()).filter(Boolean);
    if (/supabase-js/.test(from)) provided.createClient = () => db;
    else if (Object.hasOwn(SHARED, from)) for (const n of names) provided[n] = SHARED[from][n];
    else assert.fail(`an import the harness does not supply: ${from}`);
  }
  const js = mutate(SOURCE.replace(importRe, "").replace(/^export /gm, ""));
  let handler = null;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  const names = Object.keys(provided);
  new Function("Deno", "fetch", ...names, js)(Deno, async () => new Response("{}", { status: 404 }), ...names.map((n) => provided[n]));
  assert.equal(typeof handler, "function", "Deno.serve was never called");
  return handler;
}

/** An in-memory service-role client; the phone tries are counted as r-sec's quote_phone_try counts them. */
function fakeDb(tables) {
  const t = structuredClone(tables), tries = { n: 0, cleared: 0 };
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.cols = "*"; this.op = "select"; }
    select(cols) { if (this.op === "update") return this; this.cols = cols ?? "*"; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { (t[this.table] ??= []).push(p); return Promise.resolve({ data: null, error: null }); }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    single() { this.mode = "one"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        hit.forEach((r) => Object.assign(r, this.payload));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      const cols = String(this.cols).split(",").map((c) => c.trim()).filter(Boolean);
      const out = hit.map((r) => (cols.length === 0 || cols.includes("*") ? r
        : Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]]))));
      if (this.mode === "maybe") return { data: out[0] ?? null, error: null };
      if (this.mode === "one") return out[0] ? { data: out[0], error: null } : { data: null, error: { message: "no row" } };
      return { data: out, error: null };
    }
  }
  return {
    tables: t, tries,
    from: (table) => new Query(table),
    rpc: async (name) => {
      if (name === "quote_phone_try") return { data: ++tries.n > 5 ? "LOCKED" : "OK", error: null };
      if (name === "quote_phone_clear") { tries.n = 0; tries.cleared++; return { data: true, error: null }; }
      return { data: name === "company_allowed" ? true : "OK", error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), upload: async () => ({ error: null }) }) },
  };
}

function world(phone, mutate) {
  const db = fakeDb({
    jobs: [{
      id: JOB_ID, sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane",
      phone, status: "SENT", deleted_at: null, quote_token: TOKEN,
      contract_total: 10000, accepted_total: null, signed_at: null, signed_contract_total: 0,
      quote_approved_at: null, quote_approved_name: "", quote_approved_without_phone_check: false,
      quote_approved_signature_path: null, reapproval_required_at: null, reapproval_reason: "",
      amount_paid: 0, refunded_amount: 0, deposit_amount: 0, tax_rate_percent: 0, discount_percent: 0,
      quote_viewed_at: "2026-09-01T00:00:00Z", calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null, assigned_employee_sync_id: null,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "555-0100", email: "office@example.invalid" }],
    company_settings: [{ company_id: COMPANY, settings: {} }],
    estimate_line_items: [], change_orders: [], fence_runs: [], payment_connections: [],
    quote_reapprovals: [], quote_approval_emails: [], devices: [],
  });
  const handler = load(db, mutate);
  const approve = async (phone4) => {
    const res = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", name: "Pat TESTONLY", total: 10000, phone4 }),
    }));
    return { status: res.status, body: await res.json() };
  };
  return { db, approve, job: () => db.tables.jobs[0] };
}

/** phoneLast4s by itself, cut out of the function's source. */
const phoneLast4s = new Function(SOURCE.match(RULE)[0] + "\nreturn phoneLast4s;")();

test("a phone with an extension: her own last four approve the quote", async () => {
  const w = world("555-010-4567 ext 12");
  const r = await w.approve("4567");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(w.job().quote_approved_at, "the approval was not recorded");
  assert.equal(w.job().quote_approved_without_phone_check, false, "the check ran, so the row must not say it did not");
  assert.equal(w.db.tries.cleared, 1, "a right answer clears the tries");
});

test("the extension's digits are not an answer", async () => {
  const w = world("555-010-4567 ext 12");
  const r = await w.approve("6712");
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "phone_mismatch");
  assert.equal(w.job().quote_approved_at, null);
});

test("two numbers in the box: either one's last four approve, nothing else does", async () => {
  for (const good of ["4567", "9999"]) {
    const w = world("555-010-4567 555-010-9999");
    assert.equal((await w.approve(good)).status, 200, good);
  }
  const w = world("555-010-4567 555-010-9999");
  for (const bad of ["0104", "7555", "", "45679999", "456"]) {
    const r = await w.approve(bad);
    assert.equal(r.body.code, "phone_mismatch", `"${bad}" was taken`);
  }
  assert.equal(w.job().quote_approved_at, null);
  // Five wrong tries spent: the sixth is locked out even with the right digits.
  assert.equal((await w.approve("4567")).status, 429);
});

test("an ordinary single number is checked as before", async () => {
  for (const phone of ["(555) 010-4321", "+1 555 010 4321", "5550104321", "010-4321", "+44 20 7946 4321"]) {
    const w = world(phone);
    assert.equal((await w.approve("1234")).body.code, "phone_mismatch", phone);
    assert.equal((await w.approve("4321")).status, 200, phone);
  }
});

test("the rule itself", () => {
  const cases = [
    ["555-010-4567 ext 12", ["4567"]],
    ["555-010-4567 x12", ["4567"]],
    ["555-010-4567 12", ["4567"]],
    ["555-010-4567-12", ["4567"]],
    ["555-010-4567 555-010-9999", ["4567", "9999"]],
    ["5550104567/5550109999", ["4567", "9999"]],
    ["555.010.4567, cell 555.010.9999", ["4567", "9999"]],
    ["1 (555) 010-4567", ["4567"]],
    ["010-4567 010-9999", ["4567", "9999"]],
    ["555-010-4567 555-010-4567", ["4567"]],
    // A short number with a bare extension, and a one-digit extension (review 21 Dec).
    ["555-4567 12", ["4567"]],
    ["555-4567 x12", ["4567"]],
    ["555-010-4567 2", ["4567"]],
    ["1-555-010-4567", ["4567"]],
    ["+1 555 010 4567", ["4567"]],
    ["15550104567", ["4567"]],
    // A typographic dash from a phone keyboard or a paste.
    ["555–010–4567 ext 12", ["4567"]],
    ["555‑010‑4567", ["4567"]],
    // Eight, nine or eleven digits in no shape known here: one number, as before.
    ["5512 3456", ["3456"]],
    ["612 345 678", ["5678"]],
    ["55 11 91234 5678", ["5678"]],
    // Not a shape known here: the old rule, the last four of every digit.
    ["4567", ["4567"]],
    ["ext 12345", ["2345"]],
    ["020 7946 0958 020 7946 0000", ["0000"]],
    // Nothing to check: the callers already skip the check under four digits.
    ["", []], ["12", []], [null, []],
  ];
  for (const [box, want] of cases) assert.deepEqual(phoneLast4s(box), want, JSON.stringify(box));
});

test("a box that could be checked before is still checked, and one answer of it still passes", () => {
  // Any box with four digits or more yields at least one answer of four digits,
  // so no job moves from "checked" to "cannot be passed".
  for (const box of ["4567", "call 555 0104567", "555-010-4567 ext 12", "0000000000000000000000", "a1b2c3d4", "+33 1 23 45 67 89"]) {
    const answers = phoneLast4s(box);
    assert.ok(answers.length >= 1, box);
    for (const a of answers) assert.match(a, /^\d{4}$/, box);
  }
});

test("decline, cancel and change-order signing use the same rule", () => {
  const gate = SOURCE.slice(SOURCE.indexOf("async function refusedByPhone("));
  assert.match(gate.slice(0, gate.indexOf("\n}\n")), /phoneLast4s\(job\.phone\)\.includes\(typed\)/);
  assert.doesNotMatch(SOURCE.replace(RULE, ""), /slice\(-4\)/,
    "a phone check outside phoneLast4s still takes the last four of every digit");
});

test("CANARY: under the old rule her own last four are refused", async () => {
  const w = world("555-010-4567 ext 12", OLD_RULE);
  const r = await w.approve("4567");
  assert.equal(r.body.code, "phone_mismatch", "CANARY FAILED TO BITE: the old rule was supposed to refuse her");
  assert.equal((await world("555-010-4567 ext 12", OLD_RULE).approve("6712")).status, 200,
    "CANARY FAILED TO BITE: the old rule took the extension's digits");
});
