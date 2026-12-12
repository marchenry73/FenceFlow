// A finished job's balance can be paid from the quote page.
//
// The office's "your fence is finished" letter, sent later, has its payment
// link taken out (a link can only charge the amount it was made for) on the
// promise that the customer "can still pay on the quote page". That page only
// ever asked for the deposit, so a customer who had paid it found no way to pay
// the rest by card.
//
// And the rest of the price has two names: the phone records a "final" link,
// the office and this page a "balance" one. create-payment-link read them as
// two debts and refused the second.
//
// The real functions and the page's real code run here against a fake database
// and a fake Stripe. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const COMPANY = "c5000000-0000-4000-8000-000000000001";
const JOB = "a5000000-0000-4000-8000-00000000000a";
const TOKEN = "b5000000-0000-4000-8000-00000000000b";
const APPROVED = "2026-12-01T12:00:00Z";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

function load(name, db, fetchImpl) {
  let js = stripTypeScriptTypes(readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8"));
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
      status: "COMPLETED", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: 5000, signed_at: null, signed_contract_total: null,
      quote_approved_at: APPROVED, quote_approved_name: "Pat TESTONLY", quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 1000, refunded_amount: 0, deposit_amount: 1000,
      tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: APPROVED, calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null,
      payment_link_url: "", payment_link_amount: 0, ...job,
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
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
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
  const view = load("quote-view", db, stripe), pay = load("create-payment-link", db, stripe);
  const read = async (res) => ({ status: res.status, body: await res.json() });
  return {
    t, charged, off, payRaw: pay,
    view: async () => (await read(await view(new Request(`https://fn.test/quote-view?t=${TOKEN}`)))).body,
    pay: async (body, headers = {}) => read(await pay(new Request("https://fn.test/", {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    }))),
  };
}
const OFFICE = { Authorization: "Bearer office-jwt" };
const pending = (w) => w.t.job_payments.filter((r) => r.status === "pending");

// ------------------------------------------------------------------ the page --

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  let start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) {
      if (PAGE.slice(start - 6, start) === "async ") start -= 6;
      return PAGE.slice(start, j + 1);
    }
  }
  throw new Error("unbalanced: " + name);
};
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);

/** The page's real render() on stub elements, with its real pay request. */
function openPage(q, lang, fetchImpl = async () => new Response("{}")) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "", hidden: false });
  const location = { href: "" };
  const fns = ["tr", "contactLine", "installTotals", "nextStepsKey", "canDownloadCopy", "dueNow", "showPayButton", "balanceOwed",
    "cancelledText", "validUntilText", "expiredText", "payHowModel", "renderHowToPay", "render", "openPaymentPage"].map(grabFn).join("\n");
  const api = new Function("$", "q", "lang", "fetch", "location", `${TABLE}
    let LANG=lang, quote=q, payList=[]; const API='https://fn.test', token='${TOKEN}';
    const payMethodsFrom=()=>[], renderApprovedSignature=()=>{}, setScopeOpen=()=>{}, setSigMode=()=>{};
    ${grabLine("money")}
    ${grabLine("esc")}
    ${fns}
    render(); return { openPaymentPage };`)($, q, lang, fetchImpl, location);
  return { els, location, ...api, button: () => (els.payBtn?.style.display === "" ? els.payBtn.textContent : null) };
}

test("a finished job offers the balance, in each language, and the checkout asks for that same figure", async () => {
  for (const [lang, words] of [["en", "Pay the $4,000.00 balance"], ["es", "Pagar los $4,000.00 restantes"], ["fr", "Payer les $4,000.00 restants"]]) {
    const w = world();
    const page = openPage(await w.view(), lang, (url, init) => w.payRaw(new Request(url, init)));
    assert.equal(page.button(), words);
    assert.doesNotMatch(page.els.nextSteps.textContent, /schedul|program|planif|fecha|date/i, `${lang}: the work is done, there is nothing to schedule`);
    assert.ok(page.els.nextSteps.textContent, lang);
    await page.openPaymentPage();
    assert.equal(page.location.href, "https://buy.stripe.com/test_new");
    assert.deepEqual(w.charged, [400000]);
    assert.equal(pending(w)[0].kind, "balance");
  }
});

test("the deposit was never paid: one button, for everything", async () => {
  const w = world({ amount_paid: 0 });
  const page = openPage(await w.view(), "en", (url, init) => w.payRaw(new Request(url, init)));
  assert.equal(page.button(), "Pay the $5,000.00 balance");
  assert.doesNotMatch(page.els.totals.innerHTML, /due when the work is finished/);
  await page.openPaymentPage();
  assert.deepEqual(w.charged, [500000]);
});

test("no balance button before the work is finished, after it is paid, or where the server would refuse", async () => {
  for (const [why, job] of [
    ["still being built", { status: "ACCEPTED" }],
    ["paid in full", { amount_paid: 5000 }],
    ["cancelled", { cancelled_at: APPROVED }],
    ["not approved online", { quote_approved_at: null }],
    ["approval withdrawn by a drawing change", { quote_approved_at: null, reapproval_required_at: APPROVED }],
    ["30 cents left, under the processor's minimum", { amount_paid: 4999.7 }],
  ]) {
    const body = await world(job).view();
    assert.equal(openPage(body, "en").button(), null, why);
    if (why !== "paid in full" && !why.startsWith("30")) assert.equal("workFinished" in body, false, why);
  }
  const noCard = world();
  noCard.t.companies[0].subscription_plan = "solo";
  assert.equal(openPage(await noCard.view(), "en").button(), null, "a plan without card payments");
});

test("control: a job not finished yet still asks for its deposit, and only that", async () => {
  const w = world({ status: "ACCEPTED", amount_paid: 0 });
  const page = openPage(await w.view(), "en", (url, init) => w.payRaw(new Request(url, init)));
  assert.equal(page.button(), "Pay the $1,000.00 deposit");
  await page.openPaymentPage();
  assert.deepEqual(w.charged, [100000]);
  assert.equal(pending(w)[0].kind, "deposit");
});

test("the contractor's own payment link shows on a finished job only when it asks for the balance", async () => {
  const link = (amount, o = {}) => world({ payment_link_url: "https://pay.example.invalid/T", payment_link_amount: amount, ...o }).view();
  assert.ok((await link(4000)).payLink, "made for the balance");
  assert.ok((await link(0)).payLink, "an open link, where she types the amount");
  assert.equal((await link(1000, { amount_paid: 0 })).payLink, undefined, "a deposit link on a finished job");
  assert.ok((await link(1000, { amount_paid: 0, status: "ACCEPTED" })).payLink, "control: it still shows while the deposit is due");
});

// ------------------------------------------------------- one debt, two names --

test("the phone's open 'final' link is handed to the customer, not counted against her", async () => {
  const w = world({}, [{ kind: "final", amount_cents: 400000 }]);
  const r = await w.pay({ quoteToken: TOKEN, kind: "balance" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.url, "https://buy.stripe.com/test_old1");
  assert.equal(pending(w).length, 1);
});

test("either name replaces an older link under the other, and closes it first", async () => {
  for (const [old, now] of [["final", "balance"], ["balance", "final"]]) {
    const w = world({}, [{ kind: old, amount_cents: 350000 }]);
    const r = await w.pay({ jobSyncId: JOB, amountCents: 400000, kind: now }, OFFICE);
    assert.equal(r.status, 200, `${old} then ${now}: ${JSON.stringify(r.body)}`);
    assert.ok(w.off.has("plink_old1"), "the old link still takes money");
    assert.deepEqual(pending(w).map((p) => [p.kind, p.amount_cents]), [[now, 400000]]);
  }
});

test("an unpaid deposit link does not block her from paying everything, and is closed first", async () => {
  const deposit = [{ kind: "deposit", amount_cents: 100000 }];
  const w = world({ amount_paid: 0 }, deposit);
  const page = openPage(await w.view(), "en", (url, init) => w.payRaw(new Request(url, init)));
  assert.equal(page.button(), "Pay the $5,000.00 balance");
  await page.openPaymentPage();
  assert.deepEqual(w.charged, [500000]);
  assert.ok(w.off.has("plink_old1"));
  assert.deepEqual(pending(w).map((p) => [p.kind, p.amount_cents]), [["balance", 500000]]);

  // The same when her balance link already exists: it comes back alone.
  const again = world({ amount_paid: 0 }, [...deposit, { kind: "balance", amount_cents: 500000 }]);
  const r = await again.pay({ quoteToken: TOKEN, kind: "balance" });
  assert.equal(r.body.url, "https://buy.stripe.com/test_old2", JSON.stringify(r.body));
  assert.deepEqual(pending(again).map((p) => p.id), ["old-2"]);

  // Not for the office, whose figure may be for part of it: there the total is still counted.
  const office = world({ amount_paid: 0 }, deposit);
  assert.equal((await office.pay({ jobSyncId: JOB, amountCents: 500000, kind: "balance" }, OFFICE)).body.code, "over_owed_with_open_links");
});

test("control: a deposit of the same amount is still a different debt", async () => {
  const w = world({ amount_paid: 0 }, [{ kind: "deposit", amount_cents: 400000 }]);
  const r = await w.pay({ jobSyncId: JOB, amountCents: 400000, kind: "balance" }, OFFICE);
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "over_owed_with_open_links");
  assert.equal(pending(w)[0].kind, "deposit");
});
