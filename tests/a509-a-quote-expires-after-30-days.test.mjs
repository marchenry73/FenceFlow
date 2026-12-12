/**
 * a509 -- A QUOTE IS GOOD FOR 30 DAYS FROM WHEN IT WAS LAST SENT.
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a509-a-quote-expires-after-30-days.test.mjs
 *
 * The owner's rules (11 Dec 2026): after 30 days the homeowner can still read
 * the quote but not approve it or pay on it, and the server enforces that.
 * Never a quote that was approved or has a payment on it. Sending again starts
 * a new 30 days. Before supabase_r83_quotes_expire.sql is run, nothing changes.
 *
 * The real quote-view runs here against a fake database, and the page's and the
 * office's real functions are lifted out of their files. The SQL is only read:
 * there is no Postgres on this machine.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/quote-view/index.ts");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");
const SQL = read("supabase_r83_quotes_expire.sql");

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const TOKEN = "b5090000-0000-4000-8000-00000000000b";
const COMPANY = "c5090000-0000-4000-8000-000000000001";

const SHARED = {
  "../_shared/quote-deposit.ts": quoteDeposit, "../_shared/job-push.ts": jobPush,
  "../_shared/push-recipients.ts": pushRecipients, "../_shared/payments-ready.ts": paymentsReady,
};

/** `expiryError`: what the database answers when the new column is asked for. */
function world(job = {}, expiryError = null) {
  const t = {
    jobs: [{
      id: "j1", sync_id: "s1", company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane",
      phone: "555-010-1234", status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: null, signed_at: null, signed_contract_total: null,
      quote_approved_at: null, quote_approved_name: "", quote_approved_signature_path: null,
      reapproval_required_at: null, amount_paid: 0, refunded_amount: 0, deposit_amount: 1000,
      tax_rate_percent: 0, quote_viewed_at: ago(1), quote_phone_locked_until: null,
      quote_sent_at: ago(60), quote_last_sent_at: ago(5),
      payment_link_url: "https://pay.example.invalid/TESTONLY", payment_link_amount: 0, ...job,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", subscription_plan: "crew" }],
    company_settings: [{ company_id: COMPANY }],
  };
  const rpcs = [];
  const from = (table) => {
    const q = { filters: [], cols: "*", payload: null };
    const run = async () => {
      if (expiryError && String(q.cols).includes("quote_last_sent_at")) return { data: null, error: { message: expiryError } };
      const hit = (t[table] ?? []).filter((r) => q.filters.every((f) => f(r)));
      if (q.payload) { hit.forEach((r) => Object.assign(r, q.payload)); return { data: hit, error: null }; }
      return { data: q.one ? hit[0] ?? null : hit, error: null };
    };
    const api = {
      select(c) { if (!q.payload) q.cols = c; return api; },
      eq(k, v) { q.filters.push((r) => r[k] === v); return api; },
      is(k) { q.filters.push((r) => r[k] == null); return api; },
      order: () => api, limit: () => api,
      update(p) { q.payload = p; return api; },
      insert: async () => ({ data: null, error: null }),
      single() { q.one = true; return run(); }, maybeSingle() { q.one = true; return run(); },
      then: (ok, bad) => run().then(ok, bad),
    };
    return api;
  };
  const db = {
    from,
    rpc: async (name) => { rpcs.push(name); return { data: name === "quote_phone_try" ? "OK" : true, error: null }; },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  const names = ["createClient"], vals = [() => db];
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const js = stripTypeScriptTypes(TS);
  for (const [, list, file] of js.matchAll(importRe)) {
    if (/supabase-js/.test(file)) continue;
    for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) { names.push(n); vals.push(SHARED[file][n]); }
  }
  let handler;
  new Function("Deno", "fetch", "console", ...names, js.replace(importRe, ""))(
    { env: { get: () => undefined }, serve: (h) => { handler = h; } },
    async () => new Response("{}", { status: 404 }), { error() {}, log() {} }, ...vals);
  const url = `https://fn.test/quote-view?t=${TOKEN}`;
  const answer = async (res) => ({ status: res.status, body: await res.json() });
  return {
    job: t.jobs[0], rpcs,
    view: async () => answer(await handler(new Request(url))),
    approve: async () => answer(await handler(new Request(url, {
      method: "POST", body: JSON.stringify({ action: "approve", name: "Pat TESTONLY", phone4: "1234", total: 5000 }),
    }))),
  };
}

const grab = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  // From the first line that ends in "{": a typed signature has braces of its own.
  for (let i = src.indexOf("{\n", start); i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced: " + name);
};

// ============================================================== the server ====

test("an expired quote still opens, but takes no approval and offers no way to pay", async () => {
  const live = (await world().view()).body;
  assert.match(live.validUntil, /^\d{4}-\d\d-\d\d$/, "control: a live quote says until when");
  assert.equal(live.approvalBlocked, null);
  assert.ok(live.payLink && live.paymentsReady, "control: a live quote offers both");

  const w = world({ quote_last_sent_at: ago(33) });
  const { status, body } = await w.view();
  assert.equal(status, 200);
  assert.equal(body.total, 5000, "the price is still readable");
  assert.equal(body.approvalBlocked, "quote_expired");
  assert.equal(body.paymentsReady, false);
  assert.equal("payLink" in body, false);
  assert.deepEqual(body.paymentMethods, { cashApp: "", zelle: "", wire: "", cash: false, other: [] });

  const r = await w.approve();
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "quote_expired");
  assert.equal(w.job.quote_approved_at, null);
  assert.equal(w.job.accepted_total, null);
  assert.ok(!w.rpcs.includes("quote_phone_try"), "a refusal must not spend a phone attempt");

  const ok = world();
  assert.equal((await ok.approve()).status, 200, "control: the same quote, sent 5 days ago");
  assert.equal(ok.job.accepted_total, 5000);
});

for (const [why, job] of Object.entries({
  "it is approved": { quote_approved_at: ago(50), quote_approved_name: "Pat TESTONLY", accepted_total: 5000, status: "ACCEPTED" },
  "a payment came in": { amount_paid: 10 },
  "it was signed in person": { signed_at: ago(50), signed_contract_total: 5000 },
  "its approval was withdrawn by a change": { reapproval_required_at: ago(2), accepted_total: 5000 },
  "it was never marked as sent": { quote_sent_at: null },
})) {
  test(`a quote never expires when ${why}`, async () => {
    const { body } = await world({ quote_last_sent_at: ago(300), ...job }).view();
    assert.equal("validUntil" in body, false, "a date on a quote that cannot run out");
    assert.equal(body.approvalBlocked, null);
    assert.equal(body.paymentsReady, true);
  });
}

test("a cancelled job says cancelled, not expired", async () => {
  const { body } = await world({ quote_last_sent_at: ago(300), cancelled_at: ago(1) }).view();
  assert.equal(body.approvalBlocked, "job_cancelled");
  assert.equal("validUntil" in body, false);
});

test("before the migration is run nothing expires and approving still works", async () => {
  const missing = "column jobs.quote_last_sent_at does not exist";
  const w = world({ quote_last_sent_at: ago(300) }, missing);
  const { body } = await w.view();
  assert.equal("validUntil" in body, false);
  assert.equal(body.approvalBlocked, null);
  assert.equal((await w.approve()).status, 200);
});

test("if the date cannot be read, the page opens and an approval is asked to try again", async () => {
  const w = world({}, "connection reset");
  assert.equal((await w.view()).status, 200);
  assert.equal((await w.approve()).status, 500);
  assert.equal(w.job.quote_approved_at, null);
});

// ======================================================== the rule, twice ====

const serverRule = quoteDeposit.quoteExpiryOf;
const officeRule = new Function(`${grab(DASH, "quoteExpiryOf")}; return quoteExpiryOf;`)();

test("the last day counts in full in every time zone, and the office agrees with the server", () => {
  const sent = { quote_sent_at: "2026-11-01T00:00:00Z", quote_last_sent_at: "2026-12-12T23:30:00Z" };
  const at = (iso, job = {}, s = sent) => {
    const a = serverRule(job, s, Date.parse(iso)), b = officeRule(job, s, Date.parse(iso));
    assert.deepEqual(a, b, `the two rules disagree at ${iso}`);
    return a;
  };
  assert.equal(at("2026-12-13T00:00:00Z").validUntil, "2027-01-11");
  // 23:59 on 11 January in Honolulu (UTC-10): she is still inside the date.
  assert.equal(at("2027-01-12T09:59:00Z").expired, false);
  assert.equal(at("2027-01-12T11:59:59Z").expired, false);
  assert.equal(at("2027-01-12T12:00:00Z").expired, true);
  for (const job of [{ quote_approved_at: "x" }, { reapproval_required_at: "x" }, { signed_at: "x" },
    { signed_contract_total: 5 }, { amount_paid: "0.01" }])
    assert.deepEqual(at("2028-01-01T00:00:00Z", job), { validUntil: null, expired: false }, JSON.stringify(job));
  // The office has the database leave these out instead: see the office line test.
  assert.deepEqual(serverRule({ accepted_total: "5" }, sent, Date.parse("2028-01-01T00:00:00Z")), { validUntil: null, expired: false });
  for (const s of [null, {}, { quote_sent_at: "x" }, { quote_last_sent_at: "2020-01-01T00:00:00Z" },
    { quote_sent_at: "x", quote_last_sent_at: "not a date" }])
    assert.equal(at("2028-01-01T00:00:00Z", {}, s).validUntil, null);
});

// ========================================================= the quote page ====

const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
function renderPage(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "" });
  const line = (n) => PAGE.slice(PAGE.indexOf(`const ${n}=`), PAGE.indexOf("\n", PAGE.indexOf(`const ${n}=`)));
  const fns = ["contactLine", "installTotals", "nextStepsKey", "canDownloadCopy", "dueNow", "showPayButton", "balanceOwed",
    "cancelledText", "validUntilText", "expiredText", "payHowModel", "renderHowToPay", "render"].map((n) => grab(PAGE, n));
  const tr = PAGE.slice(PAGE.indexOf("function tr("), PAGE.indexOf("\n}", PAGE.indexOf("function tr(")) + 2);
  return new Function("$", "quote", "LANG", `${TABLE}
    let payList=[]; const payMethodsFrom=()=>[], renderApprovedSignature=()=>{}, setScopeOpen=()=>{}, setSigMode=()=>{};
    ${line("money")}\n${line("esc")}\n${tr}\n${fns.join("\n")}
    render(); return { els: arguments[3], late: expiredText() };`)($, q, lang, els);
}

test("the page shows the date while it is valid, and says kindly when it is over, in each language", async () => {
  const live = (await world().view()).body;
  const dead = (await world({ quote_last_sent_at: ago(40) }).view()).body;
  const seen = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const words = new Date(live.validUntil + "T12:00:00Z")
      .toLocaleDateString(lang, { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
    const a = renderPage(live, lang).els;
    assert.ok(a.totals.innerHTML.includes(words), `${lang}: no valid-until date in the totals (and so none in the copy)`);
    assert.equal(a.approveBox.style.display, "", `${lang}: control: she can approve`);

    const { els: b, late } = renderPage(dead, lang);
    assert.equal(b.approveBlockedBox.style.display, "");
    assert.match(b.approveBlockedText.textContent, /TESTONLY Fence Co/, `${lang}: does not say who to ask`);
    for (const s of [b.approveBlockedText.textContent, late]) { assert.doesNotMatch(s, /%s|undefined|Invalid/); seen.add(s); }
    for (const id of ["approveBox", "payBtn", "payHow", "downloadBtn"])
      assert.notEqual(b[id]?.style.display ?? "none", "", `${lang}: ${id} shown on an expired quote`);
    assert.ok(b.totals.innerHTML.includes("$5,000.00") && !b.totals.innerHTML.includes("$1,000.00"));
  }
  assert.equal(seen.size, 3, "each language has its own sentence");
});

test("a page opened before the quote ran out tells her in her own language when she presses Approve", () => {
  assert.match(grab(PAGE, "doApprove"), /j\.code==='quote_expired'\) throw new Error\(expiredText\(\)\)/);
  assert.match(grab(PAGE, "markApproved"), /data-valid-until/, "an approved quote keeps saying valid until");
});

// ============================================================ sending again ====

test("emailing the quote again writes the first date back, which is what restarts the 30 days", async () => {
  const run = async (job) => {
    // Everything the row ends up with: the date, and the status, which is its
    // own write because the database checks nobody has agreed (a543).
    const wrote = {};
    const db = { from: () => ({ update: (p) => {
      Object.assign(wrote, p);
      const q = { then: (a, b) => Promise.resolve({ data: [{ id: 1 }], error: null }).then(a, b) };
      for (const m of ["eq", "in", "is", "select"]) q[m] = () => q;
      return q;
    } }) };
    await new Function("db", "jobs", "openJob", "tr", "msg", "renderQuoteBlock", "parseAddressList",
      `async ${grab(DASH, "markSentUnlessAgreed")}
       return (async ${grab(DASH, "markQuoteSentAfterEmail")})("s1", []);`)(
      db, [job], null, String, () => {}, () => {}, () => ({ ok: [], bad: [] }));
    return wrote;
  };
  assert.deepEqual(await run({ sync_id: "s1", status: "ACCEPTED", quote_sent_at: "2026-11-01T10:00:00Z" }),
    { quote_sent_at: "2026-11-01T10:00:00Z" });
  const first = await run({ sync_id: "s1", status: "DRAFT", quote_sent_at: null });
  assert.equal(first.status, "SENT");
  assert.ok(Date.parse(first.quote_sent_at));
});

test("the office line: valid, expired, and silent without the column", async () => {
  const run = async (answer, job = {}) => {
    const el = { style: {}, textContent: "" };
    const j = { id: "j1", quote_sent_at: ago(60), ...job };
    // Answers as the database would: a job with an accepted price is left out
    // only if the page really asked for that.
    let leftOut = false;
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => leftOut ? { data: null, error: null } : answer,
      or(f) { assert.equal(f, "accepted_total.is.null,accepted_total.lte.0"); leftOut = Number(job.accepted_total) > 0; return chain; } };
    await new Function("$", "db", "openJob", "tr", "dateLocale", "j",
      `${grab(DASH, "quoteExpiryOf")}; return (async ${grab(DASH, "paintQuoteExpiry")})(j);`)(
      () => el, { from: () => chain }, j, (k) => k, () => "en-US", j);
    return el.style.display === "none" ? null : el.textContent;
  };
  const row = (days) => ({ data: { quote_sent_at: ago(60), quote_last_sent_at: ago(days) }, error: null });
  assert.equal(await run(row(5)), "qValidUntil");
  assert.equal(await run(row(40)), "qExpired");
  assert.equal(await run(row(40), { quote_approved_at: ago(1) }), null);
  assert.equal(await run(row(40), { cancelled_at: ago(1) }), null);
  assert.equal(await run(row(40), { accepted_total: 5000 }), null, "a price once accepted never expires, here as on the server");
  assert.equal(await run({ data: null, error: { message: "column does not exist" } }), null);
});

// ============================================================ the migration ====

test("the migration: quotes already out start at launch, and a resend is quiet", () => {
  const code = SQL.replace(/--.*$/gm, "");
  assert.match(code, /add column if not exists quote_last_sent_at timestamptz default now\(\);\s*alter table public\.jobs\s+alter column quote_last_sent_at drop default;/);
  assert.doesNotMatch(code, /\bupdate public\.jobs\b/i, "a row write here would push every job to every phone");
  assert.match(code, /create trigger zy_stamp_quote_last_sent\s+before update of quote_sent_at on public\.jobs/);
  // Name order is firing order. The money guard, then the hold, then both edit
  // clocks, then the stamp: a resend must not look like an edit to the phones.
  const order = ["00_protect_job_money", "20_hold_quote_last_sent", "bump-jobs-edit-version",
    "jobs_touch_updated_at", "zy_stamp_quote_last_sent", "zz_deposit_follows_price"];
  assert.deepEqual([...order].sort(), order);
  for (const name of order) {
    const at = name.includes("quote_last_sent") ? SQL
      : read({ "00_protect_job_money": "supabase_crew_money_shield_patch.sql", "bump-jobs-edit-version": "supabase_conflict_version_patch.sql",
        jobs_touch_updated_at: "supabase_sync_patch.sql", zz_deposit_follows_price: "supabase_r67_deposit_follows_the_materials.sql" }[name]);
    assert.ok(at.includes(name), `${name} is no longer the trigger's name`);
  }
});
