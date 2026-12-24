// A quote-link holder cannot switch off the office's deposit link.
//
// create-payment-link's customer door read {quoteToken, kind:"balance"} as
// "everything still owed" on any approved job, so it replaced EVERY open link
// on the job with one full-balance link: the deposit link the office had
// emailed stopped taking money, and the office's next deposit request was
// refused as more than the job owes. Nobody signed in, only the link.
// quote.html asks for the balance only once the job is COMPLETED
// (quote-view's workFinished), so that is now the only case it replaces all.
//
// The real function runs against a fake database and a fake Stripe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const COMPANY = "c7370000-0000-4000-8000-000000000001";
const JOB = "a7370000-0000-4000-8000-00000000000a";
const TOKEN = "b7370000-0000-4000-8000-00000000000b";
const APPROVED = "2026-12-01T12:00:00Z";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

function load(db, fetchImpl) {
  let js = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/create-payment-link/index.ts", import.meta.url), "utf8"));
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  for (const n of names) assert.ok(n in SHARED, `the harness does not supply ${n}`);
  let handler;
  const Deno = { env: { get: (k) => (k === "STRIPE_SECRET_KEY" ? "sk_test_placeholder" : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db, fetchImpl, ...names.map((n) => SHARED[n]));
  return handler;
}

function world(job = {}, links = []) {
  const t = {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "",
      status: "ACCEPTED", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: 5000, signed_at: null, signed_contract_total: null,
      quote_approved_at: APPROVED, quote_approved_name: "Pat TESTONLY", quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 1000,
      tax_rate_percent: 0, discount_percent: 0, ...job,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    profiles: [{ id: "user-1", company_id: COMPANY, role: "OWNER" }],
    company_settings: [{ company_id: COMPANY }],
    job_payments: links.map((l, i) => ({
      id: `old-${i + 1}`, company_id: COMPANY, job_sync_id: JOB, status: "pending", processor: "stripe", livemode: false,
      fee_cents: 0, external_id: "", stripe_id: `plink_old${i + 1}`, payment_url: `https://buy.stripe.com/test_old${i + 1}`,
      created_at: "2026-12-10T10:00:00+00:00", ...l,
    })),
  };
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = "select"; }
    select() { return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      if (this.op === "insert") {
        rows.push({ id: `new-${rows.length}`, created_at: "2026-12-12T10:00:00+00:00", external_id: "", ...this.payload });
        return { data: null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
  };
  const charged = [];
  const off = new Set();
  const stripe = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const form = new URLSearchParams(init.body ?? "");
    const reply = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/v1/prices") { charged.push(Number(form.get("unit_amount"))); return reply({ id: "price_1" }); }
    if (path === "/v1/payment_links") return reply({ id: "plink_new", url: "https://buy.stripe.com/test_new", livemode: false, active: true });
    if (path === "/v1/checkout/sessions") return reply({ data: [], has_more: false });
    const id = path.split("/").at(-1);
    if (init.method === "POST") off.add(id);
    return reply({ id, active: !off.has(id), livemode: false });
  };
  const pay = load(db, stripe);
  return {
    t, charged, off,
    pay: async (body, headers = {}) => {
      const res = await pay(new Request("https://fn.test/", {
        method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
      }));
      return { status: res.status, body: await res.json() };
    },
  };
}
const OFFICE = { Authorization: "Bearer office-jwt" };
const pending = (w) => w.t.job_payments.filter((r) => r.status === "pending");
const officeDeposit = [{ kind: "deposit", amount_cents: 100000 }];

test("a job still being built: a balance asked through the link leaves the office's deposit link open", async () => {
  for (const status of ["ACCEPTED", "SCHEDULED", "IN_PROGRESS"]) {
    const w = world({ status }, officeDeposit);
    const r = await w.pay({ quoteToken: TOKEN, kind: "balance" });
    assert.notEqual(r.status, 200, `${status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, "over_owed_with_open_links", status);
    assert.equal(w.off.has("plink_old1"), false, `${status}: the office's link was switched off`);
    assert.deepEqual(pending(w).map((p) => [p.id, p.kind]), [["old-1", "deposit"]], status);
    assert.deepEqual(w.charged, [], `${status}: no new link was made`);
    // No office words at the customer's door.
    assert.equal("error" in r.body, false, status);
  }
});

test("so the office can still send its deposit link again afterwards", async () => {
  const w = world({}, officeDeposit);
  await w.pay({ quoteToken: TOKEN, kind: "balance" });
  const r = await w.pay({ jobSyncId: JOB, amountCents: 100000, kind: "deposit" }, OFFICE);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test("control: once the fence is up, her balance still replaces every open link", async () => {
  const w = world({ status: "COMPLETED" }, officeDeposit);
  const r = await w.pay({ quoteToken: TOKEN, kind: "balance" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(w.off.has("plink_old1"));
  assert.deepEqual(w.charged, [500000]);
  assert.deepEqual(pending(w).map((p) => [p.kind, p.amount_cents]), [["balance", 500000]]);
});

test("control: before the fence is up, a balance with no other link open is made as before", async () => {
  const w = world();
  const r = await w.pay({ quoteToken: TOKEN, kind: "balance" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(w.charged, [500000]);
});

test("control: her deposit request still replaces the open deposit link", async () => {
  const w = world({}, [{ kind: "deposit", amount_cents: 80000 }]);
  const r = await w.pay({ quoteToken: TOKEN, kind: "deposit" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(w.charged, [100000]);
  assert.deepEqual(pending(w).map((p) => [p.kind, p.amount_cents]), [["deposit", 100000]]);
});
