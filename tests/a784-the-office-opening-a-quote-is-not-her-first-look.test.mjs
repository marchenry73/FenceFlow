// The office's own "Open" of a quote (and the phone's "Open quote page") was
// stamped as the customer's first look: quote.html dropped only &lang= for
// &office=1 (a755), and quote-view stamped quote_viewed_at on any first GET.
// So "sent, not opened" went away the moment the owner checked the quote, and
// the "you looked but did not answer" nudge went to a customer who never
// opened it. The option cards' links also dropped &office=1, so the owner
// clicking Better from Good was her reading Better.
//
// Now the page passes &office=1 on to quote-view, quote-view stamps nothing
// for it, and the option cards keep the mark. A customer's link has no mark
// and is stamped as before.
//
// The real function file runs on fakes; the page's lines are read as text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const VIEW = read("supabase/functions/quote-view/index.ts");

const strip = (src, names) => stripTypeScriptTypes(src)
  .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");

/** A small PostgREST fake that records every update. */
function fakeDb(t) {
  const patches = [];
  class Query {
    constructor(n) { this.n = n; this.f = []; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    in(k, vs) { this.f.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.f.push((r) => r[k] != null); return this; }
    insert(p) { this.add = p; return this; }
    update(p) { this.patch = p; patches.push([this.n, p]); return this; }
    upsert(p) { this.up = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.up) return { data: null, error: null };
      if (this.add) { const row = { id: "log-" + (t[this.n] ??= []).length, ...this.add }; t[this.n].push(row); return { data: row, error: null }; }
      let hit = (t[this.n] ?? []).filter((r) => this.f.every((f) => f(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      else if (this.n === "jobs" && this.cols) hit = hit.map((r) => Object.fromEntries(this.cols.split(",").map((c) => [c.trim(), r[c.trim()]])));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), count: hit.length, error: null };
    }
  }
  for (const m of ["or", "gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  return {
    patches,
    from: (n) => new Query(n),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
}

const CO = "c7840000-0000-4000-8000-000000000001";
const JOB = "a7840000-0000-4000-8000-00000000000a";
const TOKEN = "b7840000-0000-4000-8000-00000000000b";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

async function open(query, t = {}) {
  const names = [];
  const js = strip(VIEW, names);
  if (!t.jobs) Object.assign(t, {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: CO, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "",
      status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: null, signed_at: null, signed_contract_total: null,
      quote_approved_at: null, quote_approved_name: null, quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 0,
      tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: null, calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: null, created_at: "2026-12-20T12:00:00Z",
      payment_link_url: "", payment_link_amount: 0,
    }],
    companies: [{ id: CO, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: CO }], follow_up_settings: [], job_payments: [],
  });
  const db = fakeDb(t);
  let handler;
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    { env: { get: () => undefined }, serve: (h) => { handler = h; } }, () => db,
    async () => new Response("{}"), { ...console, error() {}, log() {} }, ...names.map((n) => SHARED[n]));
  const res = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}${query}`));
  return { status: res.status, body: await res.json(), patches: db.patches, t };
}

const viewedStamps = (patches) => patches.filter(([n, p]) => n === "jobs" && "quote_viewed_at" in p);

test("the office opening a quote nobody has read stamps nothing; she is still 'not opened'", async () => {
  const r = await open("&office=1");
  assert.equal(r.status, 200);
  assert.deepEqual(viewedStamps(r.patches), []);
  assert.equal(r.t.jobs[0].quote_viewed_at, null);
});

test("her own first open is still stamped, once, also after the office looked", async () => {
  const t = {};
  await open("&office=1", t);
  const hers = await open("&lang=es", t);
  assert.equal(hers.status, 200);
  assert.equal(viewedStamps(hers.patches).length, 1);
  assert.ok(t.jobs[0].quote_viewed_at, "stamped by her open");
  const again = await open("&lang=es", t);
  assert.deepEqual(viewedStamps(again.patches), [], "later opens are just reading");
});

test("the answer the office sees is the one she sees", async () => {
  const office = await open("&office=1");
  const hers = await open("");
  assert.deepEqual(office.body, hers.body);
});

test("any other value of office is a customer's open", async () => {
  for (const q of ["&office=0", "&office=", "&office=yes"]) {
    const r = await open(q);
    assert.equal(viewedStamps(r.patches).length, 1, q);
  }
});

test("the page passes the office's mark on to quote-view, and only then", () => {
  const m = /\/\* READER LANG \*\/([\s\S]*?)\/\* END READER LANG \*\/\s*([\s\S]*?)try\{ r=await fetch/.exec(PAGE);
  assert.ok(m, "the reader-language block and the line after it");
  const run = (search) => new Function("location", "LANG",
    `let OFFICE_MARK=''; ${m[1]} ${m[2]} return OFFICE_MARK;`)({ search }, "en");
  assert.equal(run("?t=abc&office=1"), "&office=1");
  assert.equal(run("?t=abc"), "");
  assert.equal(run("?t=abc&office=0"), "");
  assert.match(PAGE, /fetch\(API\+'\/quote-view\?t='\+encodeURIComponent\(token\)\+READER_LANG\+OFFICE_MARK\)/);
});

test("the option cards keep the office's mark, and a customer's cards carry none", () => {
  assert.match(PAGE, /const link=t=>'\?t='\+t\+'&lang='\+LANG\+OFFICE_MARK;/);
  assert.match(PAGE, /^let OFFICE_MARK='';$/m, "a customer's page starts with no mark");
});
