// Good / Better / Best on the quote page (plan item A4, piece 1).
//
// An option is a REAL job: the contractor copies the job (the office's
// existing "Copy this job"), changes the fence, prices it as usual, and the
// copies share jobs.option_group with a short jobs.option_label
// (supabase_r123, NOT APPLIED). So every figure she sees is the job's own
// priced total (pageFigures), the same one its approval records; there is no
// second price formula and nothing priced on the fly.
//
// quote-view lists the group's priced, standing options; the page shows them
// as cards, each a link to that option's own quote page. Once one option is
// approved, the others refuse an approval ("option_chosen") and point to it.
// Nothing is written to the other jobs: they are not declined, so they never
// count as lost quotes.
//
// The page's functions run on stub elements, quote-view against a fake
// database. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const PAGE = read("website/quote.html");
const VIEW = read("supabase/functions/quote-view/index.ts");
const SQL = read("supabase_r123_quote_options.sql");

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
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

const COMPANY = "c7170000-0000-4000-8000-000000000001";
const OTHER_CO = "c7170000-0000-4000-8000-000000000002";
const GROUP = "e7170000-0000-4000-8000-0000000000aa";
const tok = (n) => `b7170000-0000-4000-8000-00000000000${n}`;
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

const baseJob = (n, extra = {}) => ({
  id: `job-${n}`, sync_id: `a7170000-0000-4000-8000-00000000000${n}`, company_id: COMPANY,
  customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "", status: "SENT", deleted_at: null, cancelled_at: null,
  quote_token: tok(n), contract_total: 0, accepted_total: null, signed_at: null, signed_contract_total: null,
  quote_approved_at: null, quote_approved_name: null, quote_approved_signature_path: null,
  reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 0,
  tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: null, calibration_pixels_per_foot: 20,
  quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: null, created_at: new Date().toISOString(),
  payment_link_url: "", payment_link_amount: 0, option_group: GROUP, option_label: "", ...extra,
});

/** The group: Good (opened), Better, Best (not priced), a deleted one, a cancelled one, another company's. */
function family(over = {}) {
  return [
    baseJob(1, { option_label: "Good", contract_total: 5000, ...(over[1] ?? {}) }),
    baseJob(2, { option_label: "Better", contract_total: 8000, ...(over[2] ?? {}) }),
    baseJob(3, { option_label: "Best", contract_total: 0, ...(over[3] ?? {}) }),
    baseJob(4, { option_label: "Gone", contract_total: 9000, deleted_at: "2026-12-01T00:00:00Z" }),
    baseJob(5, { option_label: "Stopped", contract_total: 9500, cancelled_at: "2026-12-01T00:00:00Z" }),
    baseJob(6, { option_label: "Theirs", contract_total: 100, company_id: OTHER_CO }),
  ];
}

function world(jobs, { optionsMissing = false } = {}) {
  let js = stripTypeScriptTypes(VIEW);
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  const t = {
    jobs,
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: COMPANY }],
    job_payments: [],
  };
  const writes = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = "select"; }
    select(cols) { if (this.op === "select") this.cols = cols ?? ""; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    neq(k, v) { this.filters.push((r) => String(r[k]) !== String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    upload() { return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      if (optionsMissing && this.table === "jobs" && /option_/.test(this.cols ?? "")) {
        return { data: null, error: { message: 'column jobs.option_group does not exist' } };
      }
      const rows = (t[this.table] ??= []);
      if (this.op === "insert") { rows.push({ ...this.payload }); return { data: null, error: null }; }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { writes.push([this.table, this.payload, hit.map((r) => r.id)]); hit.forEach((r) => Object.assign(r, this.payload)); }
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), upload: async () => ({ error: null }) }) },
  };
  let handler;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db,
    async () => new Response("{}"), ...names.map((n) => SHARED[n]));
  const call = async (n, init) => {
    const res = await handler(new Request(`https://fn.test/quote-view?t=${tok(n)}`, init));
    return { status: res.status, body: await res.json() };
  };
  return {
    t, writes,
    view: (n) => call(n),
    approve: (n, total) => call(n, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", name: "Pat TESTONLY", phone4: "", total, lang: "en" }) }),
  };
}

// ------------------------------------------------------------- quote-view --

test("the group's priced, standing options of this company, cheapest first, this one marked", async () => {
  const { status, body } = await world(family()).view(1);
  assert.equal(status, 200);
  assert.deepEqual(body.options, [
    { label: "Good", total: 5000, current: true },
    { label: "Better", total: 8000, token: tok(2) },
  ]);
  // From the other side, the same list with the marks swapped.
  assert.deepEqual((await world(family()).view(2)).body.options, [
    { label: "Good", total: 5000, token: tok(1) },
    { label: "Better", total: 8000, current: true },
  ]);
});

test("no group, a group of one, or a database without r123: no options key, the quote as before", async () => {
  assert.equal((await world([baseJob(1, { option_group: null, contract_total: 5000 })]).view(1)).body.options, undefined);
  assert.equal((await world(family({ 2: { contract_total: 0 } })).view(1)).body.options, undefined, "only one priced");
  const old = await world(family(), { optionsMissing: true }).view(1);
  assert.equal(old.status, 200);
  assert.equal(old.body.options, undefined);
  assert.equal(old.body.total, 5000);
});

test("once one option is approved, the others say which and take no approval; nothing is written to them", async () => {
  const w = world(family({ 2: { quote_approved_at: "2026-12-20T12:00:00Z", quote_approved_name: "Pat TESTONLY", status: "ACCEPTED" } }));
  const other = await w.view(1);
  assert.equal(other.body.approvalBlocked, "option_chosen");
  assert.deepEqual(other.body.optionChosen, { label: "Better", token: tok(2) });
  assert.equal(other.body.options, undefined, "no cards once a choice is made");
  const chosen = await w.view(2);
  assert.equal(chosen.body.options, undefined);
  assert.equal(chosen.body.approvalBlocked ?? null, null);

  // Opening the pages above stamped quote_viewed_at, as every view does; the
  // refused approval must add nothing.
  const before = w.writes.length;
  const tried = await w.approve(1, 5000);
  assert.equal(tried.status, 409);
  assert.equal(tried.body.code, "option_chosen");
  assert.equal(w.t.jobs[0].quote_approved_at, null, "the other option is not approved");
  assert.deepEqual(w.writes.slice(before), [], "and nothing was written to any job");
});

test("approving an option while none is chosen works as before, and writes only that job", async () => {
  const w = world(family());
  const ok = await w.approve(2, 8000);
  assert.equal(ok.status, 200);
  assert.ok(w.t.jobs[1].quote_approved_at);
  assert.equal(w.t.jobs[0].quote_approved_at, null);
  assert.equal(w.t.jobs[0].status, "SENT", "the other option is not declined");
  const jobWrites = w.writes.filter(([tb]) => tb === "jobs");
  assert.ok(jobWrites.length > 0);
  assert.ok(jobWrites.every(([, , ids]) => ids.length <= 1 && (ids.length === 0 || ids[0] === "job-2")),
    JSON.stringify(jobWrites));
});

// ---- review, 21 Dec 08:00: which options may be shown, and which one counts as chosen ----

test("an option the office has not sent yet is not shown on the customer's open quote", async () => {
  // Every job has a quote_token from the moment it is made, so a copy still
  // being priced (DRAFT) used to appear with a working link she could approve.
  const draft = await world(family({ 2: { status: "DRAFT" } })).view(1);
  assert.equal(draft.body.options, undefined, "a priced draft is not an offer");
  // Marked sent by the office while its status is still DRAFT: offered.
  const stamped = await world(family({ 2: { status: "DRAFT", quote_sent_at: "2026-12-20T12:00:00Z" } })).view(1);
  assert.deepEqual(stamped.body.options.map((o) => o.label), ["Good", "Better"]);
  // A declined or a finished option is not offered either.
  for (const status of ["DECLINED", "COMPLETED"]) {
    assert.equal((await world(family({ 2: { status } })).view(1)).body.options, undefined, status);
  }
  // The page she opened is always among them, sent stamp or not (she holds its link).
  const mineDraft = await world(family({ 1: { status: "DRAFT" } })).view(1);
  assert.deepEqual(mineDraft.body.options.map((o) => o.label), ["Good", "Better"]);
});

test("an option is linked only when it asks for the same phone digits as this page", async () => {
  // The phone check is per job: a link to an option with no phone would let
  // whoever holds this link approve there without the digits this one asks for.
  const mixed = await world(family({ 1: { phone: "555-010-4567" } })).view(1);
  assert.equal(mixed.body.options, undefined, "phone here, none there");
  const differs = await world(family({ 1: { phone: "555-010-4567" }, 2: { phone: "555-010-9999" } })).view(1);
  assert.equal(differs.body.options, undefined, "another number");
  const same = await world(family({ 1: { phone: "555-010-4567" }, 2: { phone: "(555) 010-4567 ext 12" } })).view(1);
  assert.deepEqual(same.body.options.map((o) => o.label), ["Good", "Better"]);
});

test("an approval later marked Declined no longer holds the other options shut", async () => {
  const w = world(family({ 2: { quote_approved_at: "2026-12-20T12:00:00Z", quote_approved_name: "Pat TESTONLY", status: "DECLINED" } }));
  const other = await w.view(1);
  assert.equal(other.body.approvalBlocked ?? null, null);
  assert.equal(other.body.optionChosen, undefined);
  const ok = await w.approve(1, 5000);
  assert.equal(ok.status, 200);
  assert.ok(w.t.jobs[0].quote_approved_at);
});

test("an approval withdrawn for a change (waiting for her new yes) still counts as the chosen option", async () => {
  // reapproval_required_at is set when the office's change clears quote_approved_at;
  // that job may hold her deposit, so the choice must not reopen under it.
  const w = world(family({ 2: { reapproval_required_at: "2026-12-20T12:00:00Z", reapproval_reason: "layout changed", status: "ACCEPTED" } }));
  const other = await w.view(1);
  assert.equal(other.body.approvalBlocked, "option_chosen");
  assert.deepEqual(other.body.optionChosen, { label: "Better", token: tok(2) });
  assert.equal((await w.approve(1, 5000)).body.code, "option_chosen");
  // Its own page is not blocked by itself and shows no cards.
  const own = await w.view(2);
  assert.notEqual(own.body.approvalBlocked, "option_chosen");
  assert.equal(own.body.options, undefined);
});

test("the SQL file is marked NOT APPLIED and adds the two columns, nothing dropped", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /add column if not exists option_group\s+uuid/);
  assert.match(SQL, /add column if not exists option_label\s+text/);
  assert.match(SQL, /char_length\(option_label\) <= 40/);
  assert.doesNotMatch(SQL, /\bdrop\s+(table|column)\b/i);
});

// ---------------------------------------------------------------- the page --

function drawOptions(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "" });
  // OFFICE_MARK: a customer's page ('' as the page starts); a784 checks the office's.
  new Function("$", "quote", "LANG", `let OFFICE_MARK = '';
    ${TABLE}
    ${grabLine("money")}
    ${grabLine("esc")}
    ${["tr", "renderOptions"].map(grabFn).join("\n")}
    renderOptions();`)($, q, lang);
  return els.optionsRow;
}

test("the cards: this one marked, the others links to their own quote in the same language", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["optionsHead", "optionShown", "optionChosen", "optionChosenNow", "optionChosenLink"]) assert.ok(L[lang][k], `${lang}.${k}`);
    const el = drawOptions({ options: [{ label: "Good", total: 5000, current: true }, { label: "Better <b>", total: 8000, token: tok(2) }] }, lang);
    assert.equal(el.style.display, "", lang);
    assert.ok(el.innerHTML.includes(L[lang].optionsHead), lang);
    assert.match(el.innerHTML, /aria-current="true"/);
    assert.ok(el.innerHTML.includes(`href="?t=${tok(2)}&amp;lang=${lang}"`), lang);
    assert.ok(el.innerHTML.includes("Better &lt;b&gt;"), "a label is text");
    assert.ok(el.innerHTML.includes("$8,000.00"));
  }
});

test("no cards for one option, a cancelled quote, or a token that is not one", () => {
  for (const q of [{}, { options: [{ label: "Good", total: 5000, current: true }] },
    { cancelledAt: "x", options: [{ label: "A", total: 1, current: true }, { label: "B", total: 2, token: tok(2) }] }]) {
    const el = drawOptions(q, "en");
    assert.equal(el.style.display, "none");
    assert.equal(el.innerHTML, "");
  }
  const bad = drawOptions({ options: [{ label: "A", total: 1, current: true }, { label: "B", total: 2, token: "javascript:x" }] }, "en");
  assert.doesNotMatch(bad.innerHTML, /javascript/);
  assert.equal(bad.style.display, "none", "one card left is no choice");
});

test("the page says which option was chosen, and the approve refusal has its own words", () => {
  const render = grabFn("render");
  assert.match(render, /approvalBlocked==='option_chosen'/);
  assert.match(grabFn("doApprove"), /option_chosen:'optionChosenNow'/);
  const load = grabFn("load");
  assert.ok(load.indexOf("renderOptions()") > load.indexOf("render()"));
  const panel = PAGE.slice(PAGE.indexOf('id="quoteTitle"') - 200, PAGE.indexOf('id="summaryChips"'));
  assert.match(panel, /id="optionsRow"/);
});
