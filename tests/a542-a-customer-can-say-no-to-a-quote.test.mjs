// A customer can say no to a quote from their quote page, and the office is told.
//
// The real quote-view handler runs against a fake database, and the page's and
// the office's own functions on stub elements. Nothing touches a network. The
// migration is read, not run: there is no Postgres on this machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import { grab, load, loadTL, src } from "./a27-pricelist-lib.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const TOKEN = "b5000000-0000-4000-8000-00000000000c";
const AT = "2026-12-01T15:00:00Z";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = JSON.stringify({ client_email: "t@example.test", project_id: "p", private_key: pem });

/** `table: false` is a database without r87. `failJobWrites` fails every write to jobs. */
function world(job = {}, { table = true } = {}) {
  const t = {
    jobs: [{ id: "job-1", sync_id: "sync-1", company_id: "co-1", customer_name: "Pat TESTONLY", phone: "(555) 010-4321",
      status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN, contract_total: 5000, accepted_total: null,
      quote_approved_at: null, quote_approved_name: null, signed_at: null, reapproval_required_at: null, quote_viewed_at: AT, ...job }],
    companies: [{ id: "co-1", name: "TESTONLY Fence Co" }], quote_declines: [],
  };
  const tries = { n: 0 }, pushed = [], on = { failJobWrites: false, beforeJobWrite: null };
  class Query {
    constructor(name) { this.name = name; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    upsert(p, o) { this.op = "upsert"; this.payload = p; this.keys = o.onConflict.split(","); return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.name === "quote_declines" && !table) return { data: null, error: { code: "PGRST205", message: "Could not find the table" } };
      const rows = (t[this.name] ??= []);
      if (this.op === "upsert") {
        const old = rows.find((r) => this.keys.every((k) => r[k] === this.payload[k]));
        if (old) Object.assign(old, this.payload); else rows.push({ ...this.payload });
        return { data: null, error: null };
      }
      if (this.op === "update" && this.name === "jobs" && "status" in this.payload) {
        if (on.failJobWrites) return { data: null, error: { message: "planted" } };
        on.beforeJobWrite?.(rows[0]);
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? (hit[0] ? { ...hit[0] } : null) : structuredClone(hit), error: null };
    }
  }
  for (const m of ["select", "or", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (n) => new Query(n),
    rpc: async (fn) => {
      if (fn === "quote_phone_try") return { data: ++tries.n > 5 ? "LOCKED" : "OK", error: null };
      if (fn === "quote_phone_clear") tries.n = 0;
      return { data: true, error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  const fetchImpl = async (url, init) => {
    if (String(url).includes("/messages:send")) pushed.push(JSON.parse(init.body).message.data);
    return new Response(JSON.stringify({ access_token: "x" }));
  };
  const shared = { ...quoteDeposit, ...jobPush, ...paymentsReady, moneyDevices: async () => [{ token: "phone-1" }], jobDevices: async () => [] };
  const names = [];
  const js = stripTypeScriptTypes(read("supabase/functions/quote-view/index.ts"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
      return "";
    });
  let handler;
  const Deno = { env: { get: (k) => (k === "FIREBASE_SERVICE_ACCOUNT" ? ACCOUNT : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(Deno, () => db, fetchImpl,
    { ...console, error() {} }, ...names.map((n) => shared[n]));
  const call = (init) => handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`, init));
  const post = async (body) => {
    const r = await call({ method: "POST", body: JSON.stringify({ phone4: "4321", ...body }) });
    return { status: r.status, ...(await r.json()) };
  };
  return { t, on, tries, pushed, call, view: async () => (await call()).json(),
    no: (o = {}) => post({ action: "decline", ...o }), yes: () => post({ action: "approve", name: "Pat Testonly" }) };
}

test("a no marks the job Declined, keeps the reason and tells the office once", async () => {
  const w = world();
  assert.deepEqual((await w.view()).decline, { declinedAt: null });
  const first = await w.no({ reason: "  Too‮ expensive " });
  assert.equal(first.status, 200);
  assert.equal(w.t.jobs[0].status, "DECLINED");
  const again = await w.no({ phone4: "0000" });
  assert.equal(again.declinedAt, first.declinedAt, "a repeat answers with the first one");
  assert.deepEqual(w.t.quote_declines.map((r) => [r.company_id, r.job_sync_id, r.reason, r.phone_checked]),
    [["co-1", "sync-1", "Too expensive", true]]);
  assert.equal(w.pushed.length, 1);
  assert.match(w.pushed[0].body, /Pat TESTONLY declined the quote.*Too expensive.*marked Declined/);
  assert.equal((await w.view()).decline.declinedAt, first.declinedAt);
});

test("a customer who changes their mind can still approve, and is no longer shown as a no", async () => {
  const w = world();
  await w.no();
  assert.equal((await w.yes()).status, 200);
  assert.equal(w.t.jobs[0].status, "ACCEPTED");
  assert.equal("decline" in (await w.view()), false);
});

test("a quote sent again after a no asks afresh, and a second no replaces the first", async () => {
  const w = world();
  await w.no({ reason: "price" });
  w.t.jobs[0].status = "SENT";
  assert.deepEqual((await w.view()).decline, { declinedAt: null });
  await w.no({ reason: "still the price" });
  assert.deepEqual(w.t.quote_declines.map((r) => r.reason), ["still the price"]);
});

test("the wrong digits are refused, five times at most, and change nothing", async () => {
  const w = world();
  for (let i = 0; i < 5; i++) assert.equal((await w.no({ phone4: "0000" })).code, "phone_mismatch");
  assert.equal((await w.no()).status, 429, "the right digits do not get past a lockout");
  assert.equal(w.t.jobs[0].status, "SENT");
  assert.equal(w.t.quote_declines.length + w.pushed.length, 0);
});

test("only a quote nobody agreed to can be declined, and the server agrees with the page", async () => {
  for (const [why, job, offered] of [
    ["sent", {}, true], ["draft", { status: "DRAFT" }, true], ["no phone on the job", { phone: "" }, true],
    ["approved online", { quote_approved_at: AT, status: "ACCEPTED" }, false],
    ["signed in person", { signed_at: AT }, false], ["waiting for a new approval", { reapproval_required_at: AT }, false],
    ["accepted by the office", { status: "ACCEPTED" }, false], ["finished", { status: "COMPLETED" }, false],
    ["cancelled", { cancelled_at: AT }, false],
    ["paid on, so a no would not cost nothing", { amount_paid: 500 }, false],
    ["paid and given back", { amount_paid: 500, refunded_amount: 500 }, true],
    ["declined by the office, so not the customer's word", { status: "DECLINED" }, false],
  ]) {
    const w = world(job), was = w.t.jobs[0].status;
    assert.equal("decline" in (await w.view()), offered, why);
    assert.equal((await w.no()).status, offered ? 200 : 409, why);
    assert.equal(w.t.jobs[0].status, offered ? "DECLINED" : was, why);
    assert.equal(w.t.quote_declines.length, offered ? 1 : 0, why);
    if (why.startsWith("no phone")) assert.equal(w.t.quote_declines[0].phone_checked, false);
  }
});

test("an approval that lands in the same moment wins over the no", async () => {
  const w = world();
  w.on.beforeJobWrite = (row) => Object.assign(row, { quote_approved_at: AT, status: "ACCEPTED" });
  assert.equal((await w.no()).code, "cannot_decline");
  assert.equal(w.t.jobs[0].status, "ACCEPTED");
  assert.equal(w.pushed.length, 0);
});

test("a failed write is never shown as sent, and trying again works", async () => {
  const w = world();
  w.on.failJobWrites = true;
  assert.equal((await w.no()).status, 500);
  assert.deepEqual((await w.view()).decline, { declinedAt: null });
  assert.equal(w.pushed.length, 0);
  w.on.failJobWrites = false;
  assert.equal((await w.no()).status, 200);
  assert.equal(w.t.quote_declines.length, 1);
});

test("before the migration the page offers nothing, and a no is refused, not lost", async () => {
  const w = world({}, { table: false });
  const body = await w.view();
  assert.equal(body.total, 5000, "the quote itself still opens");
  assert.equal("decline" in body, false);
  assert.equal((await w.no()).status, 500);
  assert.equal(w.t.jobs[0].status, "SENT");
});

// ------------------------------------------------------------------ the page
const PAGE = read("website/quote.html");
const fn = (name) => {
  const at = PAGE.indexOf("function " + name + "("), end = PAGE.indexOf("\n}", at);
  assert.ok(at > 0, name);
  return (PAGE.slice(at - 6, at) === "async " ? "async " : "") + PAGE.slice(at, end + 2);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);

function openPage(quote, lang, w) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: id === "declineAskForm" ? "none" : "" }, textContent: "", value: "" });
  const api = new Function("$", "quote", "LANG", "fetch", `${TABLE}
    const API='https://fn.test', token='${TOKEN}';
    ${["tr", "cancelledText", "renderDecline", "declineQuote"].map(fn).join("\n")}
    renderDecline(); return { declineQuote };`)($, quote, lang, (url, init) => w.call(init));
  return { els, ...api };
}

test("the page sends the no and says it went, in every language, with approving still there", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const w = world();
    const p = openPage(await w.view(), lang, w);
    assert.equal(p.els.declineAsk.style.display, "");
    assert.equal(p.els.declineAskDone.style.display, "none");
    assert.match(p.els.declineAskLead.textContent, /TESTONLY Fence Co/);

    await p.declineQuote();
    assert.equal(p.els.declineAskErr.style.display, "block", "no digits typed");
    p.els.declineAskPhone.value = "0000";
    await p.declineQuote();
    assert.equal(p.els.declineAskDone.style.display, "none", "a refusal is never shown as sent");
    p.els.declineAskPhone.value = "4321";
    await p.declineQuote();
    assert.equal(p.els.declineAskDone.style.display, "");
    assert.match(p.els.declineAskDone.textContent, /TESTONLY Fence Co/);
    assert.doesNotMatch(p.els.declineAskDone.textContent + p.els.declineAskLead.textContent, /%s|undefined/);
    assert.equal(p.els.approveBox, undefined, "the approve box is left alone");
    assert.equal(w.t.jobs[0].status, "DECLINED");
  }
  const w = world({ quote_approved_at: AT, status: "ACCEPTED" });
  assert.equal(openPage(await w.view(), "en", w).els.declineAsk.style.display, "none");
  assert.match(fn("load"), /renderDecline\(\)/);
  assert.match(fn("markApproved"), /\$\('declineAsk'\)\.style\.display='none'/);
});

// ---------------------------------------------------------------- the office
test("the job sheet shows the no and its reason safely, only while the job is still Declined", () => {
  const els = { q_declined: { style: {}, className: "", innerHTML: "" } };
  const no = { job_sync_id: "s1", declined_at: AT, reason: "<b>price</b>", phone_checked: false };
  const { paintQuoteDecline } = load(["paintQuoteDecline"], { $: (id) => els[id], d: (x) => new Date(x), dateLocale: () => "en-US",
    quoteDeclines: [{ ...no, job_sync_id: "other", reason: "not this job" }, no],
    tr: (k, ...a) => [k, ...a].join(" "), esc: (s) => String(s).replace(/</g, "&lt;") });
  paintQuoteDecline({ sync_id: "s1", status: "DECLINED" });
  for (const k of ["qDeclinedOn", "&lt;b>price", "qDeclinedUnchecked"]) assert.ok(els.q_declined.innerHTML.includes(k), k);
  assert.doesNotMatch(els.q_declined.innerHTML, /not this job/);
  for (const job of [{ sync_id: "s1", status: "SENT" }, { sync_id: "s2", status: "DECLINED" }, { sync_id: "s1", status: "DECLINED", cancelled_at: AT }]) {
    paintQuoteDecline(job);
    assert.deepEqual([els.q_declined.innerHTML, els.q_declined.style.display], ["", "none"]);
  }
  assert.match(grab("renderQuoteBlock"), /paintQuoteDecline\(j\)/);
});

test("the office list names a recent no, and a database without the table is not a warning", async () => {
  const run = (res, may = true) => load(["loadQuoteDeclines", "isNotDeployedYet"], { hasPerm: () => may, pagedRows: async () => res }).loadQuoteDeclines();
  assert.deepEqual(await run({ data: null, error: { code: "PGRST205" } }), { data: [], error: null });
  assert.equal((await run({ data: null, error: { code: "500", message: "x" } })).error.code, "500", "a real failure is reported");
  assert.deepEqual(await run({ data: [1], error: null }, false), { data: [], error: null });
  const at = src.indexOf("if (alertOn('quote_declined'))"), block = src.slice(at, src.indexOf("\n  });", at) + 6);
  const items = [], now = Date.parse(AT);
  const jobs = { fresh: { id: 1, status: "DECLINED" }, old: { id: 2, status: "DECLINED" }, back: { id: 3, status: "ACCEPTED" } };
  new Function("alertOn", "quoteDeclines", "jobBySync", "items", "tr", "name", "d", "dateLocale", "nowMs", block)(() => true,
    [["fresh", 1], ["old", 20], ["back", 1], ["gone", 1]].map(([s, days]) => ({ job_sync_id: s, declined_at: new Date(now - days * 864e5).toISOString() })),
    (s) => jobs[s], items, (k) => k, () => "Pat", (x) => new Date(x), () => "en-US", now);
  assert.deepEqual(items.map((i) => i.key), ["quote_declined:1"]);
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["alertQuoteDeclined", "qDeclinedOn", "qDeclinedUnchecked"]) assert.ok(TL[lang][k], `${lang}.${k}`);
    assert.equal(TL[lang].alertTxtQuoteDeclined.split("%s").length, 3, lang);
  }
});

// -------------------------------------------------------------- the migration
test("r87: the office may only read, and the pair quote-view upserts on is unique", () => {
  const sql = read("supabase_r87_customer_says_no_to_a_quote.sql").replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  assert.match(sql, /revoke all on public\.quote_declines from public, anon, authenticated;/);
  assert.match(sql, /enable row level security;/);
  assert.match(sql, /unique \(company_id, job_sync_id\)/);
  assert.match(sql, /as restrictive for all using \(not public\.company_is_suspended\(\)\)/);
  assert.deepEqual(sql.match(/grant [^;]*;/g).filter((g) => /to (authenticated|anon)/.test(g)),
    ["grant select on public.quote_declines to authenticated;"]);
});
