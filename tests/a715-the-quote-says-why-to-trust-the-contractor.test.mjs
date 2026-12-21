// The quote page says why this contractor can be trusted (plan item A2).
//
// Under the company's name: "In business since 2009", "Licensed & insured",
// "2-year workmanship warranty", and "Read our reviews" (the review link the
// company already keeps for its automatic review email). Each only when the
// company set it; nothing when none is set. The three figures are set in the
// office's Settings and stored as company_settings keys (save_company_settings
// merges keys, so no SQL); quote-view reads exactly those keys, never the
// whole settings object.
//
// Page functions run on stub elements, quote-view against a fake database,
// the office's checks lifted from dashboard.html. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");
const VIEW = read("supabase/functions/quote-view/index.ts");

const grabFrom = (src) => (name) => {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabFn = grabFrom(PAGE);
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

// ------------------------------------------------------------- quote-view --

const COMPANY = "c7150000-0000-4000-8000-000000000001";
const JOB = "a7150000-0000-4000-8000-00000000000a";
const TOKEN = "b7150000-0000-4000-8000-00000000000b";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };
const THIS_YEAR = new Date().getUTCFullYear();

function load() {
  let js = stripTypeScriptTypes(VIEW);
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  return { js, names };
}

/** quote-view's answer for one job, with these settings and this review link. */
async function view({ settings = {}, reviewUrl, settingsError = false, cancelled = false } = {}) {
  const { js, names } = load();
  const t = {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "",
      status: "SENT", deleted_at: null, cancelled_at: cancelled ? "2026-12-10T00:00:00Z" : null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: null, signed_at: null, signed_contract_total: null,
      quote_approved_at: null, quote_approved_name: null, quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 0,
      tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: "2026-12-20T12:00:00Z", calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: null, created_at: "2026-12-20T12:00:00Z",
      payment_link_url: "", payment_link_amount: 0,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    // The fake answers the select's aliases as stored keys.
    company_settings: [{ company_id: COMPANY, ...settings }],
    follow_up_settings: reviewUrl === undefined ? [] : [{ company_id: COMPANY, review_url: reviewUrl }],
    job_payments: [],
  };
  const selects = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; }
    select(cols) { selects.push([this.table, cols]); return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update() { return this; }
    insert() { return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const cols = selects.findLast(([tb]) => tb === this.table)?.[1] ?? "";
      if (settingsError && this.table === "company_settings" && /quote_since_year/.test(cols)) {
        return { data: null, error: { message: "boom" } };
      }
      const hit = (t[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  let handler;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db,
    async () => new Response("{}"), ...names.map((n) => SHARED[n]));
  const res = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`));
  return { status: res.status, body: await res.json(), selects };
}

test("quote-view sends the figures the company set, and only those", async () => {
  const { status, body } = await view({
    settings: { since: 2009, warranty: 2, insured: 1 }, reviewUrl: "https://g.page/r/TESTONLY/review",
  });
  assert.equal(status, 200);
  assert.deepEqual(body.trust, { sinceYear: 2009, insured: true, warrantyYears: 2, reviewUrl: "https://g.page/r/TESTONLY/review" });

  assert.deepEqual((await view({ settings: { warranty: 5 } })).body.trust, { warrantyYears: 5 });
  assert.equal((await view({})).body.trust, undefined, "nothing set: no key at all");
});

test("figures that cannot be true, a 0 and a link that is not https are left out", async () => {
  for (const [settings, reviewUrl] of [
    [{ since: 1850 }, ""], [{ since: THIS_YEAR + 1 }, "http://example.test/reviews"],
    [{ since: "2009; drop" }, "javascript:alert(1)"], [{ since: 2009.5 }, "https://bad host/x"],
    [{ warranty: 0 }, "https://example.test/" + "x".repeat(500)], [{ warranty: 51 }, undefined],
    [{ warranty: -1 }, undefined], [{ insured: 0 }, undefined], [{ insured: "yes" }, undefined],
    [{ since: 0 }, undefined],
  ]) {
    assert.equal((await view({ settings, reviewUrl })).body.trust, undefined, JSON.stringify([settings, reviewUrl]));
  }
  assert.deepEqual((await view({ settings: { since: THIS_YEAR, warranty: 50 } })).body.trust,
    { sinceYear: THIS_YEAR, warrantyYears: 50 }, "the edges are in");
});

test("a failed read costs the block, never the page; a cancelled job shows none", async () => {
  const failed = await view({ settings: { since: 2009 }, settingsError: true, reviewUrl: "https://example.test/r" });
  assert.equal(failed.status, 200);
  assert.deepEqual(failed.body.trust, { reviewUrl: "https://example.test/r" });
  assert.equal((await view({ settings: { since: 2009 }, cancelled: true })).body.trust, undefined);
});

test("quote-view reads the three keys by name, never the whole settings object", async () => {
  const { selects } = await view({ settings: { since: 2009 } });
  const mine = selects.filter(([tb, cols]) => tb === "company_settings" && /quote_/.test(cols)).map(([, c]) => c);
  assert.equal(mine.length, 1);
  assert.match(mine[0], /^since:settings->quote_since_year,\s*warranty:settings->quote_warranty_years,\s*insured:settings->quote_insured$/);
  assert.ok(selects.filter(([tb]) => tb === "follow_up_settings").every(([, c]) => c === "review_url"));
});

// ---------------------------------------------------------------- the page --

function drawTrust(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "" });
  new Function("$", "quote", "LANG", `${TABLE}
    ${grabLine("esc")}
    ${["tr", "renderTrust"].map(grabFn).join("\n")}
    renderTrust();`)($, q, lang);
  return els.coTrust;
}

test("the block is drawn in her language, one mark per figure", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["trustSince", "trustInsured", "trustWarrantyOne", "trustWarranty", "trustReviews"]) {
      assert.ok(L[lang][k], `${lang}.${k}`);
    }
    const el = drawTrust({ trust: { sinceYear: 2009, insured: true, warrantyYears: 2, reviewUrl: "https://example.test/r?a=1&b=2" } }, lang);
    assert.equal(el.style.display, "", lang);
    assert.ok(el.innerHTML.includes(L[lang].trustSince.replace("%s", "2009")), lang);
    assert.ok(el.innerHTML.includes(L[lang].trustInsured.replace(/&/g, "&amp;")), lang);
    assert.ok(el.innerHTML.includes(L[lang].trustWarranty.replace("%s", "2")), lang);
    assert.ok(el.innerHTML.includes(L[lang].trustReviews), lang);
    assert.match(el.innerHTML, /<a href="https:\/\/example\.test\/r\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"/);
    const one = drawTrust({ trust: { warrantyYears: 1 } }, lang);
    assert.ok(one.innerHTML.includes(L[lang].trustWarrantyOne), lang + ": one year");
  }
});

test("nothing set, a cancelled job, or a link that is not https: no block, no link", () => {
  for (const q of [{}, { trust: {} }, { trust: { sinceYear: 2009 }, cancelledAt: "2026-12-10T00:00:00Z" }]) {
    const el = drawTrust(q, "en");
    assert.equal(el.style.display, "none", JSON.stringify(q));
    assert.equal(el.innerHTML, "");
  }
  const sneaky = drawTrust({ trust: { reviewUrl: "javascript:alert(1)" } }, "en");
  assert.equal(sneaky.style.display, "none");
  assert.doesNotMatch(sneaky.innerHTML, /javascript/);
});

test("the page draws it on load, under the company's name", () => {
  const load = grabFn("load");
  assert.ok(load.indexOf("renderTrust()") > load.indexOf("render()"));
  const header = PAGE.slice(PAGE.indexOf("<header>"), PAGE.indexOf("</header>"));
  assert.ok(header.indexOf('id="coTrust"') > header.indexOf('id="coContact"'));
});

// ---------------------------------------------------------------- the office --

test("the office has the three boxes, saved to the keys quote-view reads", () => {
  const set = DASH.slice(DASH.indexOf("const SET={"), DASH.indexOf("};", DASH.indexOf("const SET={")));
  const setNum = DASH.slice(DASH.indexOf("const SET_NUM=["), DASH.indexOf("];", DASH.indexOf("const SET_NUM=[")));
  for (const [id, key] of [["s_since_year", "quote_since_year"], ["s_warranty_years", "quote_warranty_years"], ["s_insured", "quote_insured"]]) {
    assert.match(set, new RegExp(`${id}\\s*:\\s*'${key}'`), id);
    // Numeric, so a blank box is "not set" and never written as "".
    assert.match(setNum, new RegExp(`'${id}'`), id);
    assert.match(DASH, new RegExp(`id="${id}"`), id);
    assert.match(VIEW, new RegExp(`settings->${key}`), key);
  }
  for (const k of ["settingsLabelSinceYear", "settingsLabelWarrantyYears", "settingsLabelInsured", "settingsInsuredUnset",
    "settingsInsuredYes", "settingsInsuredNo", "settingsTrustNote", "settingsSinceYearMsg", "settingsWarrantyYearsMsg"]) {
    for (const [lang, dict] of [["en", en], ["es", es], ["fr", fr]]) assert.ok(dict[k], `${lang}.${k}`);
  }
});

test("the office refuses a year or a warranty that cannot be true, and lets 0 hide one", () => {
  const why = new Function(grabFrom(DASH)("trustFiguresWhy") + "\nreturn trustFiguresWhy;")();
  const Y = 2026;
  assert.equal(why("", "", Y), null, "both blank: not set");
  assert.equal(why("2009", "2", Y), null);
  assert.equal(why("0", "0", Y), null, "0 hides");
  assert.equal(why(String(Y), "50", Y), null);
  for (const y of ["1899", "2027", "20.5", "two thousand", "-2009"]) assert.equal(why(y, "", Y), "settingsSinceYearMsg", y);
  for (const w of ["51", "1.5", "-1", "lots"]) assert.equal(why("", w, Y), "settingsWarrantyYearsMsg", w);
  const save = grabFrom(DASH)("saveSettings");
  assert.match(save, /trustFiguresWhy\(\$\('s_since_year'\)\?\.value, \$\('s_warranty_years'\)\?\.value, new Date\(\)\.getFullYear\(\)\)/);
});
