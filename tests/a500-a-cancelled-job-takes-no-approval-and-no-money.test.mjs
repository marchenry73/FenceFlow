/**
 * a500 -- A CANCELLED JOB TAKES NO APPROVAL, NO PAYMENT AND NO REMINDERS.
 *
 *     node --test tests/a500-a-cancelled-job-takes-no-approval-and-no-money.test.mjs
 *
 * THE DEFECT. Cancelling a job writes jobs.cancelled_at and deliberately
 * leaves the status alone (supabase_r45_job_cancellation.sql). The only
 * customer-facing code that ever read that column was the review request. So
 * after the office cancelled a job:
 *   - the homeowner's link still drew Approve, and approving was recorded;
 *   - create-payment-link still opened a live checkout for the deposit or the
 *     whole balance, and would still charge the saved card;
 *   - the follow-up sweep went on asking for the deposit.
 * A declined job was chased the same way, because only the new-lead rule
 * looked at the status.
 *
 * The real edge functions run here: types stripped by Node, the real shared
 * modules, a fake Supabase client and a fake Stripe. Nothing touches a
 * network. Every refusal sits beside the same fixture NOT cancelled.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import { DEFAULT_SETTINGS, dueFollowUp } from "../supabase/functions/_shared/follow-up-logic.ts";

const COMPANY = "c5000000-0000-4000-8000-000000000001";
const JOB = "a5000000-0000-4000-8000-00000000000a";
const JOB_ID = "15000000-0000-4000-8000-000000000001";
const TOKEN = "b5000000-0000-4000-8000-00000000000b";
const APPROVED = "2026-12-01T12:00:00Z";
const CANCELLED = "2026-12-05T12:00:00Z";

const SHARED = {
  "../_shared/quote-deposit.ts": quoteDeposit,
  "../_shared/job-push.ts": jobPush,
  "../_shared/push-recipients.ts": pushRecipients,
  "../_shared/payments-ready.ts": paymentsReady,
};

function load(name, db, { env = {}, fetchImpl = async () => new Response("{}", { status: 404 }) } = {}) {
  const file = new URL(`../supabase/functions/${name}/index.ts`, import.meta.url);
  let js = stripTypeScriptTypes(readFileSync(file, "utf8"));
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const provided = {};
  for (const [, list, from] of js.matchAll(importRe)) {
    const names = list.split(",").map((n) => n.trim()).filter(Boolean);
    if (/supabase-js/.test(from)) provided.createClient = () => db;
    else {
      assert.ok(Object.hasOwn(SHARED, from), `an import the harness does not supply: ${from}`);
      for (const n of names) {
        assert.ok(n in SHARED[from], `${from} exports no ${n}`);
        provided[n] = SHARED[from][n];
      }
    }
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  assert.doesNotMatch(js, /^import /m, "an import the harness did not strip");
  let handler = null;
  const Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  const names = Object.keys(provided);
  new Function("Deno", "fetch", ...names, js)(Deno, fetchImpl, ...names.map((n) => provided[n]));
  assert.equal(typeof handler, "function", "Deno.serve was never called");
  return handler;
}

/** In-memory service-role client. Reads answer only the columns asked for, so
 *  code that never selects cancelled_at cannot see it. `beforeWrite` runs just
 *  before an update lands: the office acting at the same moment. */
function fakeDb(tables, { beforeWrite } = {}) {
  const t = structuredClone(tables);
  const rpcs = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.cols = "*"; this.op = "select"; }
    select(cols) { if (this.op === "select") this.cols = cols ?? "*"; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.map(String).includes(String(r[k]))); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    single() { this.mode = "one"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      if (this.op === "insert") { rows.push({ id: `new-${rows.length + 1}`, ...this.payload }); return { data: null, error: null }; }
      if (this.op === "update") beforeWrite?.(t, this);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        hit.forEach((r) => Object.assign(r, this.payload));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      const cols = String(this.cols).split(",").map((c) => c.trim()).filter(Boolean);
      const out = hit.map((r) => cols.includes("*") ? r
        : Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])));
      if (this.mode) return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    }
  }
  return {
    tables: t,
    rpcs,
    from: (table) => new Query(table),
    rpc: async (name) => { rpcs.push(name); return { data: name === "quote_phone_try" ? "OK" : true, error: null }; },
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), upload: async () => ({ error: null }) }) },
  };
}

const jobRow = (o = {}) => ({
  id: JOB_ID, sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane",
  phone: "", status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
  contract_total: 5000, accepted_total: null, signed_at: null, signed_contract_total: null,
  quote_approved_at: null, quote_approved_name: "", quote_approved_signature_path: null,
  reapproval_required_at: null, reapproval_reason: "",
  amount_paid: 0, refunded_amount: 0, deposit_amount: 1000, tax_rate_percent: 0, discount_percent: 0,
  quote_viewed_at: APPROVED, calibration_pixels_per_foot: 20,
  quote_phone_attempts: 0, quote_phone_locked_until: null, assigned_employee_sync_id: null,
  payment_link_url: "https://pay.example.invalid/TESTONLY", payment_link_amount: 0,
  stripe_customer_id: "cus_TESTONLY", stripe_payment_method_id: "pm_TESTONLY", card_consent_at: APPROVED,
  ...o,
});
const approved = { status: "ACCEPTED", quote_approved_at: APPROVED, quote_approved_name: "Pat TESTONLY", accepted_total: 5000 };

const tables = (job) => ({
  jobs: [jobRow(job)],
  companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "555-0100", email: "office@example.invalid",
    stripe_account_id: null, subscription_plan: "crew" }],
  profiles: [{ id: "user-1", company_id: COMPANY, role: "OWNER" }],
  company_settings: [{ company_id: COMPANY, "payment_methods:settings->payment_methods": null }],
  estimate_line_items: [], change_orders: [], fence_runs: [], site_markers: [],
  quote_reapprovals: [], payment_connections: [], job_payments: [], quote_approval_emails: [], devices: [],
});

// ============================================================ quote-view ====

const quoteWorld = (job, opts) => {
  const db = fakeDb(tables(job), opts);
  const handler = load("quote-view", db);
  const url = `https://fn.test/quote-view?t=${TOKEN}`;
  const read = async (res) => ({ status: res.status, body: await res.json() });
  return {
    db,
    view: async () => read(await handler(new Request(url))),
    approve: async (body = {}) => read(await handler(new Request(url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", name: "Pat TESTONLY", total: 5000, ...body }),
    }))),
  };
};

for (const [name, state] of [["sent, not approved", {}], ["already approved", approved]]) {
  test(`the page of a cancelled job (${name}) offers nothing to approve or pay`, async () => {
    const live = (await quoteWorld(state).view()).body;
    assert.equal(live.approvalBlocked, null, "control: a live job is not blocked");
    assert.equal(live.paymentsReady, true, "control: a live job offers the card");
    assert.ok(live.payLink, "control: a live job carries the contractor's payment link");
    assert.equal("cancelledAt" in live, false, "control: the key is only sent on a cancelled job");

    const page = await quoteWorld({ ...state, cancelled_at: CANCELLED }).view();
    assert.equal(page.status, 200, "the quote still opens, so she can read what happened");
    assert.equal(page.body.cancelledAt, CANCELLED);
    assert.equal(page.body.approvalBlocked, "job_cancelled");
    assert.equal(page.body.paymentsReady, false, "a card button on a cancelled job");
    assert.equal("payLink" in page.body, false, "a payment link on a cancelled job");
    assert.deepEqual(page.body.paymentMethods, { cashApp: "", zelle: "", wire: "", cash: false, other: [] },
      "present and empty: a missing key makes the page say it could not look them up");
  });
}

test("approving a cancelled job is refused, writes nothing and spends no phone attempt", async () => {
  const w = quoteWorld({ phone: "555-010-1234", cancelled_at: CANCELLED });
  const r = await w.approve({ phone4: "1234" });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "job_cancelled");
  assert.equal(w.db.tables.jobs[0].quote_approved_at, null);
  assert.equal(w.db.tables.jobs[0].accepted_total, null);
  assert.equal(w.db.tables.jobs[0].status, "SENT");
  assert.ok(!w.db.rpcs.includes("quote_phone_try"));

  const live = quoteWorld({ phone: "555-010-1234" });
  assert.equal((await live.approve({ phone4: "1234" })).status, 200, "control: the same job, not cancelled, approves");
  assert.equal(live.db.tables.jobs[0].accepted_total, 5000);
});

test("a cancellation that lands while she is pressing Approve still wins", async () => {
  const w = quoteWorld({}, {
    beforeWrite: (t, q) => { if (q.payload?.quote_approved_at) t.jobs[0].cancelled_at = CANCELLED; },
  });
  const r = await w.approve();
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "job_cancelled");
  assert.equal(w.db.tables.jobs[0].quote_approved_at, null, "approved a job that was cancelled a moment before");
});

// =================================================== create-payment-link ====

function payWorld(job) {
  const stripeCalls = [];
  const db = fakeDb(tables({ ...approved, ...job }));
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    stripeCalls.push(path);
    const body = path === "/v1/payment_links" ? { id: "plink_1", url: "https://buy.stripe.com/test_1", livemode: false }
      : path === "/v1/payment_intents" ? { id: "pi_1", status: "succeeded", livemode: false }
      : { id: "price_1" };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const handler = load("create-payment-link", db, { env: { STRIPE_SECRET_KEY: "sk_test_placeholder" }, fetchImpl });
  const post = async (body, headers = {}) => {
    const res = await handler(new Request("https://fn.test/create-payment-link", {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() };
  };
  return { db, stripeCalls, post };
}

for (const kind of ["deposit", "balance"]) {
  test(`the homeowner cannot open a ${kind} checkout on a cancelled job`, async () => {
    const live = payWorld();
    assert.equal((await live.post({ quoteToken: TOKEN, kind })).status, 200, "control: a live job opens one");
    assert.equal(live.db.tables.job_payments.length, 1);

    const w = payWorld({ cancelled_at: CANCELLED });
    const r = await w.post({ quoteToken: TOKEN, kind });
    assert.equal(r.status, 409);
    // A code and no English sentence: the page owns the words, in her language.
    assert.deepEqual(r.body, { code: "job_cancelled" });
    assert.deepEqual(w.stripeCalls, [], "Stripe was called for a cancelled job");
    assert.equal(w.db.tables.job_payments.length, 0);
  });
}

test("the saved card cannot be charged on a cancelled job", async () => {
  const ask = { jobSyncId: JOB, amountCents: 400000, kind: "balance", chargeSavedCard: true, clientChargeId: "press-1" };
  const office = { Authorization: "Bearer office-jwt" };
  const live = payWorld();
  assert.equal((await live.post(ask, office)).body.charged, true, "control: a live job is charged");

  const w = payWorld({ cancelled_at: CANCELLED });
  const r = await w.post(ask, office);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "job_cancelled");
  assert.match(r.body.error, /cancelled/i, "the office is told why");
  assert.deepEqual(w.stripeCalls, []);
});

// ============================================================ reminders ====

const NOW = new Date("2026-12-12T18:00:00Z");
const daysAgo = (d) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const ALL_ON = {
  ...DEFAULT_SETTINGS, enabled: true, review_url: "https://example.invalid/review",
  new_lead_not_contacted_enabled: true, quote_sent_no_view_enabled: true, quote_viewed_not_approved_enabled: true,
  approved_no_deposit_enabled: true, job_done_review_enabled: true,
};
const lead = { sync_id: JOB, status: "SENT", email: "pat@example.invalid", first_contact_at: null };
const DUE = {
  new_lead_not_contacted: { ...lead, created_at: daysAgo(5) },
  quote_sent_no_view: { ...lead, quote_sent_at: daysAgo(5) },
  quote_viewed_not_approved: { ...lead, quote_sent_at: daysAgo(9), quote_viewed_at: daysAgo(5) },
  approved_no_deposit: { ...lead, status: "ACCEPTED", quote_approved_at: daysAgo(5), deposit_amount: 500, amount_paid: 0 },
  job_done_review: { ...lead, status: "COMPLETED", completed_at: daysAgo(5) },
};

for (const [kind, job] of Object.entries(DUE)) {
  test(`no ${kind} reminder goes to a cancelled or declined customer`, () => {
    assert.equal(dueFollowUp(job, ALL_ON, NOW)?.kind, kind, "control: the live job is due");
    assert.equal(dueFollowUp({ ...job, cancelled_at: daysAgo(1) }, ALL_ON, NOW), null);
    assert.equal(dueFollowUp({ ...job, status: "DECLINED" }, ALL_ON, NOW), null);
  });
}

// ======================================================== the quote page ====

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  const start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) return PAGE.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabLine = (name) => {
  const start = PAGE.indexOf("const " + name + "=");
  assert.ok(start > 0, "not found: " + name);
  return PAGE.slice(start, PAGE.indexOf("\n", start));
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);

/** Runs the page's REAL render() against stub elements. */
function renderPage(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "", hidden: false });
  const fns = ["tr", "contactLine", "installTotals", "nextStepsKey", "canDownloadCopy", "dueNow", "showPayButton",
    "balanceOwed", "cancelledText", "validUntilText", "expiredText", "payHowModel", "renderHowToPay", "render"].map(grabFn).join("\n");
  new Function("$", "q", "lang", `${TABLE}
    let LANG=lang, quote=q, payList=[];
    const payMethodsFrom=()=>[], renderApprovedSignature=()=>{}, setScopeOpen=()=>{}, setSigMode=()=>{};
    ${grabLine("money")}
    ${grabLine("esc")}
    ${fns}
    render();`)($, q, lang);
  return els;
}

test("the page says the job was cancelled, in her language, and shows no approval, balance or pay control", async () => {
  const seen = new Set();
  for (const state of [{}, approved]) {
    for (const lang of ["en", "es", "fr"]) {
      const { body } = await quoteWorld({ ...state, cancelled_at: CANCELLED }).view();
      const els = renderPage(body, lang);
      const shown = (id) => !!els[id] && els[id].style.display !== "none";
      assert.ok(shown("approveBlockedBox"), `${lang}: no notice`);
      const words = els.approveBlockedText.textContent;
      assert.ok(words.includes("TESTONLY Fence Co"), `${lang}: does not say who to contact: ${words}`);
      assert.doesNotMatch(words, /%s|undefined/, lang);
      seen.add(words);
      for (const id of ["approveBox", "approvedBox", "payBtn", "payHow", "downloadBtn"]) {
        assert.ok(!shown(id), `${lang}: ${id} is shown on a cancelled job`);
      }
      assert.ok(els.totals.innerHTML.includes("$5,000.00"), `${lang}: the total is gone`);
      assert.ok(!els.totals.innerHTML.includes("$1,000.00"), `${lang}: still asks for the deposit`);
      assert.equal(els.totals.innerHTML.split("$5,000.00").length, 2, `${lang}: still shows a balance left to pay`);
    }
  }
  assert.equal(seen.size, 3, "the three languages should each have their own sentence");
});

test("CONTROL: the same page on a live job still draws its controls", async () => {
  const sent = renderPage((await quoteWorld({}).view()).body, "en");
  assert.equal(sent.approveBox.style.display, "");
  assert.notEqual(sent.approveBlockedBox?.style.display ?? "none", "");
  assert.ok(sent.totals.innerHTML.includes("$1,000.00"));
  const done = renderPage((await quoteWorld(approved).view()).body, "en");
  assert.equal(done.approvedBox.style.display, "");
  assert.equal(done.payBtn.style.display, "");
});

test("a page opened before the cancellation says so when she presses Approve or Pay", () => {
  // Both refusals arrive as a code; the page must turn each into its own words.
  assert.match(grabFn("openPaymentPage"), /j\.code==='job_cancelled'\) throw new Error\(cancelledText\(\)\)/);
  assert.match(grabFn("doApprove"), /j\.code==='job_cancelled'\) throw new Error\(cancelledText\(\)\)/);
});
