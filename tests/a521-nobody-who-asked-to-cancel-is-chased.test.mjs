// Automatic follow-ups and a customer who has asked to cancel (r84).
//
// The sender read only the job, so a customer waiting for an answer to "please
// cancel" could still be emailed "the next step is the deposit". And the
// office's "who would be emailed" list had missed the server's rule about
// cancelled and declined jobs, so it counted people who are never emailed.
//
// The real sender and the real panel run here on fakes. No network, no mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as office from "../website/js/lib/follow-ups.mjs";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const CO = "c0000000-0000-4000-8000-000000000001";
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, approved_no_deposit_enabled: true,
  quiet_hours_start: 0, quiet_hours_end: 0 };
const job = (id, over = {}) => ({ id, sync_id: id, company_id: CO, status: "ACCEPTED", customer_name: "Pat", email: `${id}@example.test`,
  created_at: ago(9), first_contact_at: ago(9), quote_sent_at: ago(8), quote_viewed_at: ago(7), quote_approved_at: ago(6),
  deposit_amount: 500, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null, quote_token: id, ...over });

async function send({ jobs, asks = [], asksError = null }) {
  const t = { follow_up_settings: [SETTINGS], follow_up_log: [], jobs, job_cancel_requests: asks,
    companies: [{ id: CO, name: "Test Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false }] };
  class Query {
    constructor(n) { this.n = n; this.f = []; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    insert(p) { this.add = p; return this; }
    update(p) { this.patch = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.n === "job_cancel_requests" && asksError) return { data: null, error: asksError };
      if (this.add) { const row = { id: "log-" + t[this.n].length, ...this.add }; t[this.n].push(row); return { data: row, error: null }; }
      const hit = (t[this.n] ?? []).filter((r) => this.f.every((f) => f(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      return { data: this.one ? hit[0] ?? null : hit, count: hit.length, error: null };
    }
  }
  for (const m of ["select", "not", "gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  const db = { from: (n) => new Query(n), rpc: async () => ({ data: true, error: null }) };
  const shared = { ...server, ...sandbox, ...customerReply }, names = [];
  const js = stripTypeScriptTypes(read("supabase/functions/send-follow-ups/index.ts"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter((n) => n in shared));
      return "";
    }).replace(/^export /gm, "");
  const env = { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test", MAIL_API_URL: "https://mail.test/" };
  const mail = [];
  let handler;
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db,
    async (_url, init) => { mail.push(JSON.parse(init.body).to[0]); return new Response('{"id":"m"}'); },
    { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
  return { mail, log: t.follow_up_log, body: await r.json() };
}

const ask = (id, over = {}) => ({ id: "ask-" + id, company_id: CO, job_sync_id: id, resolved_at: null, ...over });

test("a customer waiting for an answer to a request to cancel is not asked for a deposit", async () => {
  const r = await send({ jobs: [job("asked"), job("other")], asks: [ask("asked")] });
  assert.deepEqual(r.mail, ["other@example.test"]);
  assert.deepEqual(r.log.map((l) => l.job_sync_id), ["other"], "nothing is used up, so it can still go if the job is kept");
});

test("once the office keeps the job, the letter goes as before", async () => {
  const r = await send({ jobs: [job("asked")], asks: [ask("asked", { resolved_at: ago(1) })] });
  assert.deepEqual(r.mail, ["asked@example.test"]);
});

test("a database without the table sends as before; any other failed read sends nothing", async () => {
  for (const code of ["PGRST205", "42P01"]) {
    assert.equal((await send({ jobs: [job("a")], asksError: { code, message: "no such table" } })).mail.length, 1, code);
  }
  const r = await send({ jobs: [job("a")], asksError: { code: "57014", message: "timeout" } });
  assert.deepEqual([r.mail.length, r.log.length], [0, 0]);
  assert.equal(r.body.results[0].skipped, "could not read requests to cancel");
});

test("the office's copy of the rule answers exactly as the sender's, for every kind and state", () => {
  const all = { ...SETTINGS, new_lead_not_contacted_enabled: true, quote_sent_no_view_enabled: true,
    quote_viewed_not_approved_enabled: true, job_done_review_enabled: true, review_url: "https://example.test/r" };
  // An unanswered quote is SENT; an ACCEPTED one is a yes and gets no quote letter (a532).
  const stages = [{}, { quote_approved_at: null, status: "SENT" }, { quote_approved_at: null, quote_viewed_at: null, status: "SENT" },
    { quote_approved_at: null, quote_viewed_at: null, quote_sent_at: null, first_contact_at: null, status: "DRAFT" },
    { status: "COMPLETED", completed_at: ago(5) }];
  const ends = [{}, { cancelled_at: ago(1) }, { status: "DECLINED" }, { deleted_at: ago(1) }, { opted_out_at: ago(1) }, { email: "" }];
  const now = new Date(), kinds = new Set();
  for (const s of stages) for (const e of ends) {
    const j = job("x", { ...s, ...e }), want = server.dueFollowUp(j, all, now);
    assert.deepEqual(office.dueFollowUp(j, all, now), want, JSON.stringify({ ...s, ...e }));
    if (want) kinds.add(want.kind);
  }
  assert.equal(kinds.size, 5, "every kind was reached, so the two copies were really compared");
});

test("the office's list and counts leave out a customer who asked to cancel", () => {
  const src = read("website/dashboard.html");
  const at = src.indexOf("function renderFollowUps(){"), body = src.slice(at, src.indexOf("\n}", at) + 2);
  const draw = (cancelAsks) => {
    const els = {};
    const $ = (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" });
    const scope = { $, cancelAsks, runOutQuotes: new Set(), quoteLastDays: new Map(), jobs: [job("asked")], followUpSettings: SETTINGS, followUpSettingsReadFailed: false, followUpLog: [],
      FOLLOW_UP_DEFAULT_SETTINGS: SETTINGS, canEdit: () => true, esc: String, tr: (k, ...a) => [k, ...a].join(":"), setT() {},
      FOLLOW_UP_KIND_DEFS: [{ key: "approved_no_deposit", enabledField: "approved_no_deposit_enabled", delayField: "approved_no_deposit_days" }],
      untoldDrawingChanges: () => null, owedOnFinishedJobs: () => null, jobBySync: () => ({ customer_name: "Pat" }), fuKindLabel: (k) => k, dateLocale: () => "en-US",
      dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps, countSentToday: office.countSentToday,
      installReminderKeys: office.installReminderKeys };
    new Function(...Object.keys(scope), body + "\nrenderFollowUps();")(...Object.values(scope));
    return [/fuRuleWaiting:1/.test(els.fuRulesRows.innerHTML), /Pat/.test(els.fuPreviewRows.innerHTML)];
  };
  assert.deepEqual(draw([]), [true, true], "control: without a request they are listed");
  assert.deepEqual(draw([ask("asked")]), [false, false]);
});
