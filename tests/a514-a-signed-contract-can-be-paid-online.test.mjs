// A finished job signed on the contractor's phone can be paid from its quote page.
//
// The customer signed in person, so quote_approved_at was never set. Her link
// showed "Ready to go ahead?" over a fence already standing, and the payment
// function answered "That quote is no longer available."
//
// The real functions run here against a fake database and a fake Stripe, and
// the page's own render() on stub elements. Nothing touches a network.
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
const SIGNED = "2026-11-20T15:00:00Z";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

function loadFn(name, db, fetchImpl) {
  let js = stripTypeScriptTypes(readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8"));
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  let handler;
  const Deno = { env: { get: (k) => (k === "STRIPE_SECRET_KEY" ? "sk_test_placeholder" : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db, fetchImpl, ...names.map((n) => SHARED[n]));
  return handler;
}

function world(job = {}, orders = []) {
  const t = {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "555-0100",
      status: "COMPLETED", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      // The live price moved after the signature. She owes what she signed.
      contract_total: 6200, accepted_total: 5000, signed_at: SIGNED, signed_contract_total: 5000,
      quote_approved_at: null, quote_approved_name: null, reapproval_required_at: null,
      amount_paid: 1000, refunded_amount: 0, deposit_amount: 1000, tax_rate_percent: 0, discount_percent: 0,
      quote_viewed_at: SIGNED, calibration_pixels_per_foot: 20, payment_link_url: "", payment_link_amount: 0, ...job,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: COMPANY }],
    change_orders: orders.map((o) => ({ company_id: COMPANY, job_sync_id: JOB, deleted_at: null, in_accepted_total: false, ...o })),
  };
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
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
  for (const m of ["select", "or", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  const charged = [];
  const stripe = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const reply = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/v1/prices") { charged.push(Number(new URLSearchParams(init.body).get("unit_amount"))); return reply({ id: "price_1" }); }
    if (path === "/v1/payment_links") return reply({ id: "plink_new", url: "https://buy.stripe.com/test_new", livemode: false, active: true });
    return reply({ id: path.split("/").at(-1), active: true, livemode: false, data: [], has_more: false });
  };
  const view = loadFn("quote-view", db, stripe), pay = loadFn("create-payment-link", db, stripe);
  return {
    t, charged, payRaw: pay,
    view: async () => (await view(new Request(`https://fn.test/quote-view?t=${TOKEN}`))).json(),
    pay: async (kind) => {
      const r = await pay(new Request("https://fn.test/", { method: "POST", body: JSON.stringify({ quoteToken: TOKEN, kind }) }));
      return { status: r.status, body: await r.json() };
    },
  };
}

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  let start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  for (let j = PAGE.indexOf("{", start), depth = 0; j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) return PAGE.slice(PAGE.slice(start - 6, start) === "async " ? start - 6 : start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);

function openPage(q, lang, fetchImpl) {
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
  const shown = (id) => els[id]?.style.display === "";
  return { els, location, ...api, shown, button: () => (shown("payBtn") ? els.payBtn.textContent : null) };
}

test("the page says she signed, asks for the signed balance and charges exactly that", async () => {
  for (const [lang, words, signed] of [["en", "Pay the $4,000.00 balance", /You signed/], ["es", "Pagar los $4,000.00 restantes", /firmó/],
    ["fr", "Payer les $4,000.00 restants", /avez signé/]]) {
    const w = world();
    const page = openPage(await w.view(), lang, (url, init) => w.payRaw(new Request(url, init)));
    assert.equal(page.button(), words);
    assert.ok(!page.shown("approveBox"), "nothing is left to approve");
    assert.match(page.els.approvedText.textContent, signed);
    await page.openPaymentPage();
    assert.equal(page.location.href, "https://buy.stripe.com/test_new");
    assert.deepEqual(w.charged, [400000]);
    assert.equal(w.t.jobs[0].quote_approved_at, null, "paying is not recorded as an online approval");
  }
});

test("extra work she signed for afterwards is in both figures", async () => {
  const w = world({}, [{ additional_cost: 455, signed_at: "2026-11-25T15:00:00Z" }, { additional_cost: 900, signed_at: null }]);
  assert.equal((await w.view()).balanceDue, 4455);
  assert.equal((await w.pay("balance")).status, 200);
  assert.deepEqual(w.charged, [445500]);
});

test("the page and the server refuse the same jobs", async () => {
  for (const [why, job, status] of [
    ["not finished", { status: "ACCEPTED" }, 404],
    ["never signed", { signed_at: null }, 404],
    ["no signed price on record", { accepted_total: null }, 404],
    // 409 reapproval_pending since a786: the new price is waiting for her yes.
    ["a drawing change withdrew the agreement", { reapproval_required_at: SIGNED }, 409],
    ["cancelled", { cancelled_at: SIGNED }, 409],
    ["paid in full", { amount_paid: 5000 }, 400],
  ]) {
    const w = world(job);
    const body = await w.view();
    if (why !== "paid in full") assert.equal("workFinished" in body || "signedAt" in body, false, why);
    assert.equal(openPage(body, "en").button(), null, why);
    assert.equal((await w.pay("balance")).status, status, why);
    assert.deepEqual(w.charged, [], why);
  }
});

test("a signature alone does not open the deposit: only the balance of a finished job", async () => {
  const w = world({ amount_paid: 0 });
  assert.equal((await w.pay("deposit")).status, 404);
  assert.deepEqual(w.charged, []);
});

test("control: a signed job still being built keeps its approve panel", async () => {
  const page = openPage(await world({ status: "ACCEPTED" }).view(), "en");
  assert.ok(page.shown("approveBox") && !page.shown("approvedBox"));
});
