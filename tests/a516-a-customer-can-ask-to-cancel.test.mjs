// A customer can ask to cancel from their quote page, and the office is told.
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
const TOKEN = "b5000000-0000-4000-8000-00000000000b";
const APPROVED = "2026-12-01T15:00:00Z";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = JSON.stringify({ client_email: "t@example.test", project_id: "p", private_key: pem });

function world(job = {}, { table = true } = {}) {
  const t = {
    jobs: [{ id: "job-1", sync_id: "sync-1", company_id: "co-1", customer_name: "Pat TESTONLY", phone: "(555) 010-4321",
      status: "ACCEPTED", deleted_at: null, cancelled_at: null, quote_token: TOKEN, contract_total: 5000, accepted_total: 5000,
      quote_approved_at: APPROVED, quote_approved_name: "Pat", signed_at: null, reapproval_required_at: null, quote_viewed_at: APPROVED, ...job }],
    companies: [{ id: "co-1", name: "TESTONLY Fence Co" }], job_cancel_requests: [],
  };
  const tries = { n: 0 }, pushed = [];
  class Query {
    constructor(name) { this.name = name; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.name === "job_cancel_requests" && !table) return { data: null, error: { code: "PGRST205", message: "Could not find the table" } };
      const rows = (t[this.name] ??= []);
      if (this.op === "insert") {
        if (rows.some((r) => r.job_sync_id === this.payload.job_sync_id && r.resolved_at == null)) return { data: null, error: { code: "23505", message: "duplicate" } };
        rows.push({ resolved_at: null, ...this.payload });
        return { data: null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  // The one `or` that matters: the stage check in the write that cancels.
  Query.prototype.or = function (s) {
    if (String(s).includes("production_stage")) this.filters.push((r) => r.production_stage == null || r.production_stage === "MATERIALS");
    return this;
  };
  for (const m of ["select", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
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
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db, fetchImpl, ...names.map((n) => shared[n]));
  const call = (init) => handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`, init));
  return {
    t, tries, pushed, call,
    view: async () => (await call()).json(),
    ask: async (o = {}) => {
      const r = await call({ method: "POST", body: JSON.stringify({ action: "ask_to_cancel", phone4: "4321", ...o }) });
      return { status: r.status, ...(await r.json()) };
    },
  };
}

// Once digging has started the office decides; a601 covers the job that is
// cancelled at once.
test("asking records one request, tells the office once, and cancels nothing", async () => {
  const w = world({ production_stage: "DIG" });
  assert.deepEqual((await w.view()).cancelRequest, { askedAt: null, now: false });
  const first = await w.ask({ reason: "  We are‮ moving " });
  assert.equal(first.status, 200);
  const again = await w.ask({ phone4: "0000" });
  assert.equal(again.askedAt, first.askedAt, "a repeat answers with the first request");
  assert.equal(w.t.job_cancel_requests.length, 1);
  assert.equal(w.t.job_cancel_requests[0].reason, "We are moving");
  assert.equal(w.t.job_cancel_requests[0].phone_checked, true);
  assert.equal(w.t.jobs[0].cancelled_at, null);
  assert.equal(w.t.jobs[0].status, "ACCEPTED");
  assert.equal(w.pushed.length, 1);
  assert.match(w.pushed[0].body, /Pat TESTONLY asked to cancel.*We are moving.*not cancelled yet/);
  assert.equal((await w.view()).cancelRequest.askedAt, first.askedAt);
});

test("two requests landing together are one request and one push", async () => {
  const w = world();
  const both = await Promise.all([w.ask(), w.ask()]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal(w.t.job_cancel_requests.length, 1);
  assert.equal(w.pushed.length, 1);
});

test("the wrong digits are refused, five times at most, and nothing is recorded", async () => {
  const w = world();
  for (let i = 0; i < 5; i++) assert.equal((await w.ask({ phone4: "0000" })).code, "phone_mismatch");
  assert.equal((await w.ask()).status, 429, "the right digits do not get past a lockout");
  assert.equal(w.t.job_cancel_requests.length + w.pushed.length, 0);
});

test("a job with no phone can still ask, and the record says nothing was checked", async () => {
  const w = world({ phone: "" });
  assert.equal((await w.ask({ phone4: "" })).status, 200);
  assert.equal(w.t.job_cancel_requests[0].phone_checked, false);
});

test("only an agreed job that is not over is offered it, and the server agrees with the page", async () => {
  for (const [why, job, ok] of [
    ["approved online", {}, true], ["signed in person", { quote_approved_at: null, signed_at: APPROVED }, true],
    ["waiting for a new approval", { quote_approved_at: null, reapproval_required_at: APPROVED }, true],
    ["never agreed", { quote_approved_at: null, status: "SENT" }, false],
    ["finished", { status: "COMPLETED" }, false], ["declined", { status: "DECLINED" }, false], ["cancelled", { cancelled_at: APPROVED }, false],
  ]) {
    const w = world(job);
    assert.equal("cancelRequest" in (await w.view()), ok, why);
    assert.equal((await w.ask()).status, ok ? 200 : 409, why);
    assert.equal(w.t.job_cancel_requests.length, ok ? 1 : 0, why);
  }
});

test("before the migration the page offers nothing, and a request is refused, not lost", async () => {
  const w = world({}, { table: false });
  const body = await w.view();
  assert.equal(body.total, 5000, "the quote itself still opens");
  assert.equal("cancelRequest" in body, false);
  assert.equal((await w.ask()).status, 500);
  assert.equal(w.pushed.length, 0);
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
  const $ = (id) => (els[id] ??= { style: { display: id === "cancelAskForm" ? "none" : "" }, textContent: "", value: "" });
  const api = new Function("$", "quote", "LANG", "fetch", `${TABLE}
    const API='https://fn.test', token='${TOKEN}';
    ${["tr", "cancelledText", "renderCancelAsk", "askToCancel"].map(fn).join("\n")}
    renderCancelAsk(); return { askToCancel };`)($, quote, lang, (url, init) => w.call(init));
  return { els, ...api };
}

test("the page names the cost first, sends the request and says it went, in every language", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const w = world();
    const p = openPage(await w.view(), lang, w);
    assert.equal(p.els.cancelAsk.style.display, "");
    assert.equal(p.els.cancelAskDone.style.display, "none");
    assert.match(p.els.cancelAskCost.textContent, /TESTONLY Fence Co/);
    assert.doesNotMatch(p.els.cancelAskCost.textContent, /[$\d]|%s/, "no figure the contract might contradict");

    await p.askToCancel();
    assert.equal(p.els.cancelAskErr.style.display, "block", "no digits typed");
    p.els.cancelAskPhone.value = "0000";
    await p.askToCancel();
    assert.equal(p.els.cancelAskDone.style.display, "none", "a refusal is never shown as sent");
    p.els.cancelAskPhone.value = "4321";
    await p.askToCancel();
    assert.equal(p.els.cancelAskDone.style.display, "");
    assert.match(p.els.cancelAskDone.textContent, /TESTONLY Fence Co/);
    assert.equal(p.els.payBtn.style.display, "none");
    assert.equal(p.els.payHow?.style.display, "none", "nor Zelle, a check or any other way to pay");
    assert.equal(w.t.job_cancel_requests.length, 1);
  }
  const w = world({ status: "COMPLETED" });
  assert.equal(openPage(await w.view(), "en", w).els.cancelAsk.style.display, "none");
});

// ---------------------------------------------------------------- the office
test("the job sheet shows the request safely, and only until the job is cancelled", () => {
  const els = { jobCancelAsked: { className: "", innerHTML: "" } };
  const job = { id: 1, sync_id: "s1", cancelled_at: null };
  const ask = { id: "r", job_sync_id: "s1", asked_at: APPROVED, reason: "<b>moving</b>", phone_checked: false };
  const scope = { $: (id) => els[id], openJob: job, cancelAsks: [{ ...ask, job_sync_id: "other", reason: "not this job" }, ask], dateLocale: () => "en-US", canEdit: () => true,
    tr: (k, ...a) => [k, ...a].join(" "), esc: (s) => String(s).replace(/</g, "&lt;") };
  load(["paintCancelRequest"], scope).paintCancelRequest();
  const html = els.jobCancelAsked.innerHTML;
  for (const k of ["cancelAskedOn", "&lt;b>moving", "cancelAskedUnchecked", "cancelAskedKeep"]) assert.ok(html.includes(k), k);
  job.cancelled_at = APPROVED;
  load(["paintCancelRequest"], scope).paintCancelRequest();
  assert.equal(els.jobCancelAsked.innerHTML, "");
});

test("the office reads only open requests, and a database without the table is not a warning", async () => {
  const run = (res, may = true) => load(["loadCancelRequests", "isNotDeployedYet"], { hasPerm: () => may, pagedRows: async () => res }).loadCancelRequests();
  assert.deepEqual(await run({ data: null, error: { code: "PGRST205" } }), { data: [], error: null });
  assert.equal((await run({ data: null, error: { code: "500", message: "x" } })).error.code, "500", "a real failure is reported");
  assert.deepEqual(await run({ data: [1], error: null }, false), { data: [], error: null });
  assert.match(grab("loadCancelRequests"), /\.is\('resolved_at', null\)/);
  // The alert itself, cut out of renderDash and run.
  const at = src.indexOf("if (alertOn('cancel_requested'))"), block = src.slice(at, src.indexOf("\n  });", at) + 6);
  const items = [];
  new Function("alertOn", "cancelAsks", "jobBySync", "items", "tr", "name", "d", "dateLocale", block)(() => true,
    [{ job_sync_id: "s1", asked_at: APPROVED }, { job_sync_id: "gone", asked_at: APPROVED }], (s) => (s === "s1" ? { id: 7 } : undefined),
    items, (k) => k, () => "Pat", (x) => new Date(x), () => "en-US");
  assert.deepEqual(items.map((i) => [i.key, i.severity]), [["cancel_requested:7", "critical"]]);
  assert.doesNotMatch(/ALERTS_KEPT_WHEN_CANCELLED = new Set\([^)]*\)/.exec(src)[0], /cancel_requested/, "it clears once the job is cancelled");
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["alertCancelRequested", "cancelAskedOn", "cancelAskedWhy", "cancelAskedUnchecked", "cancelAskedKeep", "cancelAskedKeepTitle",
      "cancelAskedKeepBody", "cancelAskedKept"]) assert.ok(TL[lang][k], `${lang}.${k}`);
    assert.equal(TL[lang].alertTxtCancelRequested.split("%s").length, 3, lang);
  }
});

// -------------------------------------------------------------- the migration
test("r84: the customer's day decides the charge, and it is r71 otherwise", () => {
  const strip = (s) => s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  const r71 = strip(read("supabase_r71_cancellation_figure_is_frozen.sql")), r84 = strip(read("supabase_r84_customer_asks_to_cancel.sql"));
  const body = (sql, name) => { const at = sql.indexOf(`create or replace function public.${name}(`); return sql.slice(at, sql.indexOf("$$;", at) > 0 && name !== "freeze_cancellation_retained" ? sql.indexOf("$$;", at) : sql.indexOf("end $$;", at)); };
  for (const name of ["job_cancellation_terms", "freeze_cancellation_retained"]) {
    const mine = body(r84, name);
    assert.ok(mine.length > 500, name);
    const back = mine.replace(/public\.cancellation_notice_at\([^)]*\)/, "now()");
    assert.notEqual(back, mine, name);
    assert.equal(back, body(r71, name), name + " changed something else");
  }
  assert.match(r84, /revoke all on public\.job_cancel_requests from public, anon, authenticated;/);
  assert.match(r84, /alter table public\.job_cancel_requests enable row level security;/);
  const granted = r84.match(/grant [^;]*;/g).filter((g) => /to (authenticated|anon)/.test(g));
  assert.deepEqual(granted, ["grant select on public.job_cancel_requests to authenticated;",
    "grant update (resolved_at, resolved_by) on public.job_cancel_requests to authenticated;"]);
  assert.match(r84, /unique index if not exists job_cancel_requests_one_open on public\.job_cancel_requests \(company_id, job_sync_id\) where resolved_at is null/);
});
