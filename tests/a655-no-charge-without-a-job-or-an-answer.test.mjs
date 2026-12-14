// Two ways the office could take money it should not.
//
// 1. A request for a job the cloud does not have. The ceiling on a payment link
//    is the job's price, and a missing job read like a job with no price yet, so
//    any amount went through. A deleted job was only caught after a link had
//    been made, and a saved card was never checked at all.
// 2. Stripe's reply to a saved-card charge is lost. The office was told "not
//    charged", and pressing again charged the customer a second time.
//
// Runs the REAL function file: TypeScript stripped, a fake database and a fake
// Stripe. No network, no keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";

const FN = new URL("../supabase/functions/create-payment-link/index.ts", import.meta.url);
const COMPANY = "c0000000-0000-4000-8000-000000000001";
const JOB = "a0000000-0000-4000-8000-00000000000a";

/** `answers`: what Stripe does with each charge request in turn (default: takes the money). */
function world({ job = {}, jobs, answers = [], damage = (s) => s } = {}) {
  const tables = {
    companies: [{ id: COMPANY, name: "Test Fence Co", stripe_account_id: null, subscription_plan: "crew" }],
    profiles: [{ id: "user-1", company_id: COMPANY, role: "OWNER" }],
    jobs: jobs ?? [{
      sync_id: JOB, company_id: COMPANY, customer_name: "Pat", deleted_at: null, cancelled_at: null,
      contract_total: 1000, amount_paid: 0, refunded_amount: 0,
      stripe_customer_id: "cus_1", stripe_payment_method_id: "pm_1", card_consent_at: "2026-10-01T00:00:00Z", ...job,
    }],
    job_payments: [],
    payment_connections: [],
  };
  const query = (table) => {
    const filters = [];
    let op = "select", payload, one = false;
    const run = async () => {
      const rows = tables[table] ??= [];
      if (op === "insert") { rows.push({ id: `row-${rows.length + 1}`, created_at: "2026-12-14T10:00:00+00:00", ...payload }); return { data: null, error: null }; }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") { hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null }; }
      return { data: one ? structuredClone(hit[0] ?? null) : structuredClone(hit), error: null };
    };
    const q = {
      select: () => q, or: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return q; },
      is: (k, v) => { filters.push((r) => (r[k] ?? null) === v); return q; },
      insert: (row) => { op = "insert"; payload = row; return q; },
      update: (p) => { op = "update"; payload = p; return q; },
      maybeSingle: () => { one = true; return run(); },
      single: () => { one = true; return run(); },
      then: (ok, bad) => run().then(ok, bad),
    };
    return q;
  };
  const db = {
    from: query,
    rpc: async () => ({ data: true, error: null }),
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
  };

  const asked = [];               // every call that reached Stripe
  const charges = new Map();      // idempotency key -> the charge Stripe really made
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(url).pathname;
    asked.push(path);
    if (path !== "/v1/payment_intents") return reply(200, { id: "obj_1", url: "https://buy.stripe.com/test_1", active: true, livemode: false, data: [] });
    const answer = answers.shift() ?? "charge";
    if (answer === "declined") return reply(402, { error: { message: "Your card was declined." } });
    if (answer === "down") return reply(500, { error: { message: "planted: Stripe is down" } });
    if (answer === "too many") return reply(429, { error: { message: "planted: too many requests" } });
    if (answer === "busy") return reply(409, { error: { message: "planted: the first try is still running" } });
    const key = init.headers["Idempotency-Key"];
    if (!charges.has(key)) charges.set(key, { id: `pi_${charges.size + 1}`, status: "succeeded", livemode: false });
    if (answer === "lost") throw new TypeError("planted: connection reset");
    return reply(200, charges.get(key));
  };

  let js = damage(stripTypeScriptTypes(readFileSync(FN, "utf8")));
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  let handler;
  const Deno = { env: { get: (k) => (k === "STRIPE_SECRET_KEY" ? "sk_test_placeholder" : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    Deno, () => db, fetchImpl, { ...console, error() {}, log() {} }, ...names.map((k) => quoteDeposit[k]));

  const post = async (body) => {
    const res = await handler(new Request("https://fn.test/", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer x" },
      body: JSON.stringify({ jobSyncId: JOB, kind: "balance", amountCents: 100000, ...body }),
    }));
    return { status: res.status, body: await res.json() };
  };
  return {
    tables, asked, charges,
    link: (amountCents) => post({ amountCents }),
    chargeCard: (press = "press-1") => post({ chargeSavedCard: true, clientChargeId: press }),
  };
}

test("a job the cloud does not have cannot be billed, whatever the amount", async () => {
  for (const amount of [5000, 99999900]) {
    const w = world({ jobs: [] });
    const r = await w.link(amount);
    assert.equal(r.status, 404, JSON.stringify(r.body));
    assert.equal(r.body.code, "job_not_found");
    assert.match(r.body.error, /sync/i, "the usual cause is a phone that has not synced, so it says so");
    assert.deepEqual(w.asked, [], "Stripe is never asked");
    assert.deepEqual(w.tables.job_payments, []);
  }
});

test("another company's job is a job this company does not have", async () => {
  const w = world({ job: { company_id: "c0000000-0000-4000-8000-000000000002" } });
  assert.equal((await w.link(5000)).status, 404);
  assert.deepEqual(w.asked, []);
});

test("a deleted job gets no link, and its saved card is not charged", async () => {
  for (const go of [(w) => w.link(5000), (w) => w.chargeCard()]) {
    const w = world({ job: { deleted_at: "2026-12-01T00:00:00Z" } });
    const r = await go(w);
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, "job_deleted");
    assert.deepEqual(w.asked, []);
  }
});

test("a job that is there but not priced yet can still be asked for a deposit", async () => {
  const r = await world({ job: { contract_total: null } }).link(5000);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test("a lost reply to a charge is asked again under the same key: one charge, and it is recorded", async () => {
  for (const first of ["lost", "down", "busy"]) {
    const w = world({ answers: [first] });
    const r = await w.chargeCard();
    assert.equal(r.body.charged, true, `${first}: ${JSON.stringify(r.body)}`);
    assert.equal(w.charges.size, 1, `${first}: the customer is charged once`);
    assert.deepEqual(w.tables.job_payments.map((p) => p.external_id), ["pi_1"]);
  }
});

test("no answer twice: the office is told it is not known, never that nothing was charged", async () => {
  for (const second of ["lost", "down", "too many"]) {
    const w = world({ answers: ["lost", second] });
    const r = await w.chargeCard();
    assert.equal(w.charges.size, 1, "the money did move");
    assert.equal(r.body.code, "charge_unrecorded", `${second}: the code the office page stops on`);
    assert.match(r.body.error, /do not charge it again/i);
    assert.doesNotMatch(r.body.error, /was not charged/i);
  }
});

test("a declined card is still a plain no, asked once", async () => {
  const w = world({ answers: ["declined"] });
  const r = await w.chargeCard();
  assert.equal(r.status, 402);
  assert.equal(r.body.code, "charge_declined");
  assert.match(r.body.error, /was not charged: Your card was declined/);
  assert.equal(w.asked.filter((p) => p === "/v1/payment_intents").length, 1);
});

test("canary: with every error read as a refusal, a charge that went through is called not charged", async () => {
  const w = world({
    answers: ["lost"],
    damage: (s) => {
      const out = s.replace(/const stripeRefused = .*$/m, "const stripeRefused = () => true;");
      assert.notEqual(out, s, "the damage did not apply");
      return out;
    },
  });
  const r = await w.chargeCard();
  assert.equal(r.body.code, "charge_declined");
  assert.equal(w.charges.size, 1);
});
