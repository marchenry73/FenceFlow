// When a drawing change withdraws an approval, the customer is emailed to
// approve again -- once, and without anybody pressing a button.
//
// Before this the office had to notice and press "Tell the customer why". Until
// it did, the job stood still: no crew, no deposit, and a customer who believed
// they had said yes.
//
// The real sender, both copies of the rule, the office's panel and the r86
// function's own lists run here on fakes. No network, no mail, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as office from "../website/js/lib/follow-ups.mjs";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("website/dashboard.html");
const fn = (name) => { const at = page.indexOf(`function ${name}(`); assert.ok(at > 0, name); return page.slice(at, page.indexOf("\n}", at) + 2); };

const CO = "c5400000-0000-4000-8000-000000000001", CO2 = "c5400000-0000-4000-8000-000000000002";
const hours = (n) => new Date(Date.now() - n * 3600_000).toISOString();
const days = (n) => hours(n * 24);
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, drawing_changed_enabled: true,
  quote_viewed_not_approved_enabled: true, quiet_hours_start: 0, quiet_hours_end: 0 };

/** Approved ten days ago; the drawing changed five hours ago and took the approval away. */
const job = (id, over = {}) => ({ id: "id-" + id, sync_id: id, company_id: CO, status: "ACCEPTED", customer_name: "Pat Example",
  email: `${id}@example.test`, created_at: days(20), updated_at: hours(5), first_contact_at: days(20), quote_sent_at: days(15),
  quote_viewed_at: days(12), quote_approved_at: null, reapproval_required_at: hours(5), signed_at: null, accepted_total: 4000,
  deposit_amount: 500, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null,
  completed_at: null, review_email_sent_at: null, quote_token: "tok-" + id, ...over });
const change = (id, over = {}) => ({ id: "chg-" + id, company_id: CO, job_id: "id-" + id, job_sync_id: id, run_label: "Back yard",
  resolved_at: null, told_at: null, told_to: "", told_message_id: "", tell_tried_at: null, ...over });

async function send({ jobs, changes, settings = SETTINGS, emails = [], log = [], company = {}, mail = () => new Response('{"id":"prov-1"}'), fail = () => false }) {
  const t = { follow_up_settings: [settings], follow_up_log: log, jobs, quote_reapprovals: changes, quote_approval_emails: emails,
    job_cancel_requests: [], quote_view_langs: [],
    companies: [{ id: CO, name: "TESTONLY Fence & Co", email: "office@example.test", phone: "555-0100", logo_path: null, is_sandbox: false, ...company }] };
  class Query {
    constructor(n) { this.n = n; this.f = []; this.op = "select"; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    in(k, vs) { this.f.push((r) => vs.includes(r[k])); return this; }
    not(k, op, v) { if (op === "is") this.f.push((r) => (r[k] ?? null) !== v); return this; }
    insert(p) { this.op = "insert"; this.p = p; return this; }
    update(p) { this.op = "update"; this.p = p; return this; }
    delete() { this.op = "delete"; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (fail(this.n, this.op, this.p)) return { data: null, error: { code: "57014", message: "planted failure" } };
      if (this.op === "insert") { const row = { id: "log-" + t[this.n].length, sent_at: hours(0), ...this.p }; t[this.n].push(row); return { data: row, error: null }; }
      const hit = t[this.n].filter((r) => this.f.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.p));
      if (this.op === "delete") t[this.n] = t[this.n].filter((r) => !hit.includes(r));
      // Only the columns asked for, so one left off a read shows.
      const cols = this.cols && this.cols !== "*" ? this.cols.split(",").map((c) => c.trim()) : null;
      const out = hit.map((r) => cols ? Object.fromEntries(cols.map((c) => [c, r[c]])) : { ...r });
      return { data: this.one ? out[0] ?? null : out, count: hit.length, error: null };
    }
  }
  for (const m of ["gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  const db = { from: (n) => new Query(n), rpc: async () => ({ data: true, error: null }) };
  const shared = { ...server, ...sandbox, ...customerReply }, names = [];
  const js = stripTypeScriptTypes(read("supabase/functions/send-follow-ups/index.ts"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter((n) => n in shared));
      return "";
    }).replace(/^export /gm, "");
  const env = { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test",
    MAIL_API_URL: "https://mail.test/", SITE_URL: "https://site.test" };
  const sent = [];
  let handler;
  new Function("Deno", "createClient", "fetch", "setTimeout", "console", ...names, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db,
    async (_url, init) => { const m = JSON.parse(init.body); sent.push(m); return mail(m, t); },
    (f) => setImmediate(f), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const run = async () => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
    return { status: r.status, body: await r.json() };
  };
  return { ...(await run()), sent, t, run };
}

test("the customer is asked once to approve the new drawing, and the office can see it", async () => {
  const w = await send({ jobs: [job("a")], changes: [change("a")] });
  assert.equal(w.sent.length, 1);
  const m = w.sent[0];
  assert.deepEqual([m.to, m.reply_to], [["a@example.test"], "office@example.test"]);
  assert.match(m.subject, /approve your updated fence quote from TESTONLY Fence & Co/);
  assert.match(m.text, /Hi Pat Example,/);
  assert.match(m.text, /We updated your drawing on \w+ \d+, \d{4} - the Back yard line changed\./);
  assert.match(m.text, /https:\/\/site\.test\/quote\.html\?t=tok-a/);
  assert.match(m.text, /call TESTONLY Fence & Co at 555-0100/);
  assert.doesNotMatch(m.text, /Payments already taken/, "nothing was paid, so nothing is said about payments");
  assert.match(m.html, /<a href="https:\/\/site\.test\/quote\.html\?t=tok-a">/);
  assert.match(m.html, /TESTONLY Fence &amp; Co/, "what people typed is escaped");
  const row = w.t.quote_reapprovals[0];
  assert.ok(row.told_at && row.tell_tried_at);
  assert.deepEqual([row.told_to, row.told_message_id], ["a@example.test", "prov-1"]);
  assert.deepEqual(w.t.follow_up_log, [], "it does not use up the daily cap");
  await w.run();
  assert.equal(w.sent.length, 1, "the next hour sends nothing");
});

test("nobody is written to who has been told, has approved, or whose job is over", async () => {
  const jobs = [job("told"), job("tried"), job("approved", { quote_approved_at: hours(1), reapproval_required_at: null, amount_paid: 500 }),
    job("cancelled", { cancelled_at: hours(1) }), job("declined", { status: "DECLINED" }), job("built", { status: "COMPLETED" }),
    job("optedout", { opted_out_at: days(3) }), job("old", { reapproval_required_at: days(20), updated_at: days(20) }), job("due")];
  const w = await send({ settings: { ...SETTINGS, quote_viewed_not_approved_enabled: false }, jobs, changes: [
    change("told", { told_at: hours(1) }), change("tried", { tell_tried_at: hours(1) }), change("approved", { resolved_at: hours(1) }),
    ...["cancelled", "declined", "built", "optedout", "old", "due"].map((id) => change(id))] });
  assert.deepEqual(w.sent.map((m) => m.to[0]), ["due@example.test"]);
});

test("off means off, and another company's change is not read", async () => {
  const off = { ...SETTINGS, drawing_changed_enabled: false, quote_viewed_not_approved_enabled: false };
  assert.equal((await send({ settings: off, jobs: [job("a")], changes: [change("a")] })).sent.length, 0);
  const w = await send({ jobs: [job("a")], changes: [change("a", { company_id: CO2 })], settings: { ...SETTINGS, quote_viewed_not_approved_enabled: false } });
  assert.equal(w.sent.length, 0);
});

test("several changes make one letter, which names a line only when there is one", async () => {
  const w = await send({ jobs: [job("a", { amount_paid: 500 })], changes: [change("a"), change("a", { id: "chg-2", run_label: "Left side" })] });
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /We updated your drawing on [^-]+\. Please review/);
  assert.match(w.sent[0].text, /Payments already taken are not affected/);
  assert.ok(w.t.quote_reapprovals.every((r) => r.told_at), "both are told");
});

test("it is written in the language the customer approved in", async () => {
  for (const [lang, subject, date] of [["es", /^Apruebe su presupuesto/, /el \d+ de \w+ de \d{4}/], ["fr", /^Veuillez approuver/, /le \d+ \S+ \d{4}/]]) {
    const w = await send({ jobs: [job("a")], changes: [change("a")], emails: [{ company_id: CO, job_sync_id: "a", lang, attempted_at: days(10) }] });
    assert.match(w.sent[0].subject, subject);
    assert.match(w.sent[0].text, date);
  }
  const unread = await send({ jobs: [job("a")], changes: [change("a")], fail: (n) => n === "quote_approval_emails" });
  assert.match(unread.sent[0].subject, /^Please approve/, "English when it cannot be read; the letter still goes");
});

test("a letter that did not go is never recorded as told", async () => {
  // Certainly not sent: put back, and the next run sends it.
  let status = 401;
  const w = await send({ jobs: [job("a")], changes: [change("a")], mail: () => new Response('{"id":"m"}', { status }) });
  assert.equal(w.status, 502);
  assert.deepEqual([w.t.quote_reapprovals[0].told_at, w.t.quote_reapprovals[0].tell_tried_at], [null, null]);
  status = 200;
  await w.run();
  assert.ok(w.t.quote_reapprovals[0].told_at);
  // Refused, or no answer: not sent again, and the office still reads "not told".
  for (const s of [422, 500]) {
    const r = await send({ jobs: [job("a")], changes: [change("a")], mail: () => new Response("no", { status: s }) });
    await r.run();
    assert.equal(r.sent.length, 1, String(s));
    assert.equal(r.t.quote_reapprovals[0].told_at, null, String(s));
  }
});

test("a claim that could not be put back is said, and one that could not be taken sends nothing", async () => {
  const stuck = await send({ jobs: [job("a")], changes: [change("a")], mail: () => new Response("no", { status: 401 }),
    fail: (n, op, p) => n === "quote_reapprovals" && op === "update" && p.tell_tried_at === null });
  assert.match(stuck.body.error, /quote_reapprovals row chg-a could not be put back/);
  const none = await send({ jobs: [job("a")], changes: [change("a")], fail: (n, op) => n === "quote_reapprovals" && op === "update" });
  assert.deepEqual([none.sent.length, none.status], [0, 502]);
  const unread = await send({ jobs: [job("a")], changes: [change("a")], fail: (n, op) => n === "quote_reapprovals" && op === "select" });
  assert.deepEqual([unread.sent.length, unread.body.results[0].skipped], [0, "could not read drawing changes"]);
});

test("a letter that went but could not be written down says so", async () => {
  const w = await send({ jobs: [job("a")], changes: [change("a")], fail: (n, op, p) => n === "quote_reapprovals" && op === "update" && "told_at" in p });
  assert.equal(w.sent.length, 1);
  assert.match(w.body.results[0].warning, /not told/);
  await w.run();
  assert.equal(w.sent.length, 1, "and is not sent twice");
});

test("a missing company name or a bad address is left for the office to put right", async () => {
  const noName = await send({ jobs: [job("a")], changes: [change("a")], company: { name: "" } });
  const badTo = await send({ jobs: [job("a", { email: "not an address" })], changes: [change("a")] });
  for (const [w, why] of [[noName, "no_company_name"], [badTo, "bad_address"]]) {
    assert.deepEqual([w.sent.length, w.body.results[0].skipped, w.t.quote_reapprovals[0].tell_tried_at], [0, why, null]);
  }
});

test("the daily cap stops nudges, not this letter", async () => {
  const nudge = job("nudge", { status: "SENT", reapproval_required_at: null });
  const w = await send({ settings: { ...SETTINGS, daily_cap: 1 }, jobs: [nudge, job("a")], changes: [change("a")],
    log: [{ id: "l", company_id: CO, job_sync_id: "x", kind: "quote_sent_no_view", sent_at: hours(0) }] });
  assert.deepEqual(w.sent.map((m) => m.to[0]), ["a@example.test"]);
});

test("the rule: it waits for the drawing to settle, holds the nudge back, and both copies agree", () => {
  const now = new Date(), untold = new Set(["a"]);
  const kind = (over, set = untold, s = SETTINGS) => {
    const j = job("a", over), got = server.dueFollowUp(j, s, now, set);
    assert.deepEqual(office.dueFollowUp(j, s, now, set), got, JSON.stringify(over));
    return got?.kind ?? null;
  };
  assert.equal(kind({}), "drawing_changed");
  assert.equal(kind({ reapproval_required_at: hours(1), updated_at: hours(1) }), null, "still within its two hours, and no nudge meanwhile");
  assert.equal(kind({ updated_at: hours(0.2) }), null, "somebody is still working on the job");
  assert.equal(kind({ reapproval_required_at: hours(30), updated_at: hours(0.2) }), "drawing_changed", "but not for more than a day");
  assert.equal(kind({ signed_at: days(10) }), "drawing_changed", "a signature on the phone was for the old drawing");
  // Told: the reminder counts from the change, not from the day the old quote was opened.
  assert.equal(kind({}, new Set()), null);
  assert.equal(kind({ reapproval_required_at: days(4) }, new Set()), "quote_viewed_not_approved");
  assert.equal(server.dueFollowUp(job("a", { reapproval_required_at: days(4) }), SETTINGS, now, new Set()).stageKey.slice(0, 13), days(4).slice(0, 13));
  // With the switch off everything is as it was.
  assert.equal(kind({}, null, { ...SETTINGS, drawing_changed_enabled: false }), "quote_viewed_not_approved");
  assert.equal(server.CHANGE_MAX_AGE_DAYS, office.CHANGE_MAX_AGE_DAYS);
});

// ------------------------------------------------------------------ office --

const KIND_DEFS = new Function(page.slice(page.indexOf("const FOLLOW_UP_KIND_DEFS = ["), page.indexOf("\n];", page.indexOf("const FOLLOW_UP_KIND_DEFS = [")) + 3) + " return FOLLOW_UP_KIND_DEFS;")();

function panel({ settings = SETTINGS, outstanding = [change("a"), change("b", { told_at: hours(1) })] } = {}) {
  const els = {};
  const scope = { jobs: [job("a"), job("b")], reapprovalsOutstanding: outstanding, owedOnFinishedJobs: () => null, FOLLOW_UP_KIND_DEFS: KIND_DEFS,
    $: (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" }), cancelAsks: [], runOutQuotes: new Set(), quoteLastDays: new Map(),
    followUpSettings: settings, followUpSettingsReadFailed: false, followUpLog: [], FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS,
    canEdit: () => true, esc: String, tr: (k, ...a) => [k, ...a].join(":"), setT() {}, jobBySync: (id) => ({ customer_name: `<${id}>` }),
    fuKindLabel: (k) => k, dateLocale: () => "en-US", dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps, countSentToday: office.countSentToday,
    installReminderKeys: office.installReminderKeys };
  new Function(...Object.keys(scope), `${fn("untoldDrawingChanges")}\n${fn("renderFollowUps")}\nrenderFollowUps();`)(...Object.values(scope));
  return { rows: els.fuRulesRows.innerHTML, preview: els.fuPreviewRows.innerHTML };
}

test("the office offers the switch, says who is waiting, and lists who would be written to", () => {
  const { rows, preview } = panel();
  const mine = rows.slice(rows.indexOf('data-fu-enabled="drawing_changed"'));
  assert.match(mine, /fuRuleWaiting:1/);
  assert.match(preview, /<a><\/td><td>drawing_changed/);
  assert.doesNotMatch(preview, /<b>/, "b has been told");
  assert.doesNotMatch(panel({ outstanding: null }).preview, /drawing_changed/, "not read: nobody is claimed to be waiting");
  const { drawing_changed_enabled: _a, drawing_changed_hours: _b, ...before } = SETTINGS;
  assert.doesNotMatch(panel({ settings: before }).rows, /drawing_changed/, "a database without r86 has no switch to offer");
});

test("saving keeps the new setting, and says when the database could not", async () => {
  const save = async ({ shown = true, after }) => {
    const said = [], calls = [], els = {};
    const scope = { canEdit: () => true, followUpSettings: SETTINGS, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS, FOLLOW_UP_KIND_DEFS: KIND_DEFS,
      $: (id) => (els[id] ??= { value: "1", checked: true }), document: { querySelector: (q) => (/drawing_changed|balance_unpaid|install_reminder|quote_expiring/.test(q) && !shown ? null : { checked: true, value: "6" }) },
      db: { rpc: async (_n, a) => { calls.push(a.p); return {}; } }, followUpSettingsReadFailed: false, loadFollowUpSettings: async () => {},
      renderFollowUps() {}, tr: (k) => k, msg: (_e, t, kind) => said.push([t, kind]) };
    scope.followUpSettings = after;
    await new Function(...Object.keys(scope), `return (async ${fn("saveFollowUpSettings")})();`)(...Object.values(scope));
    return { p: calls[0], said };
  };
  const ok = await save({ after: SETTINGS });
  assert.deepEqual([ok.p.drawing_changed_enabled, ok.p.drawing_changed_hours, ok.said], [true, 6, [["fuSavedMsg", "ok"]]]);
  assert.deepEqual((await save({ after: { enabled: true } })).said, [["fuDrawingChangedNotReady", "err"]]);
  const hidden = await save({ shown: false, after: { enabled: true } });
  assert.equal("drawing_changed_enabled" in hidden.p, false);
  assert.deepEqual(hidden.said, [["fuSavedMsg", "ok"]]);
});

test("the office's own letter names the fence line, not a whole sentence about it", async () => {
  const write = async (outstanding) => {
    let facts;
    const j = job("a", { reapproval_reason: "The drawing changed on 2026-12-01 after Pat Example approved this quote (Back yard). It needs approving again." });
    const scope = { openJob: j, canUseMail: true, reapprovalsOutstanding: outstanding, d: (x) => new Date(x), dateLocale: () => "en-US",
      netPaid: () => 0, jobLifecycleMailCompose: async (_j, _t, extra) => { facts = extra; } };
    await new Function(...Object.keys(scope), `return (async ${fn("offerReapprovalEmail")})();`)(...Object.values(scope));
    return server.buildJobEmail("reapproval_needed", { companyName: "TESTONLY", quoteUrl: "https://site.test/q", ...facts }, "en").text;
  };
  assert.match(await write([change("a")]), / - the Back yard line changed\. Please review/);
  for (const o of [null, [], [change("a", { run_label: "" })], [change("a"), change("a", { run_label: "Left" })]]) {
    assert.match(await write(o), /We updated your drawing on [^-]+\. Please review/);
  }
  assert.match(page, /from\('quote_reapprovals'\)\.select\('job_id,told_at,run_label'\)/, "the label is read with the rest");
});

test("r86 saves both settings in all three lists, keeps the review rules, and clears an emptied link", () => {
  const sql = read("supabase_r86_tell_the_customer_the_drawing_changed.sql"), r50 = read("supabase_r50_review_settings_can_be_saved.sql");
  const body = (s) => s.slice(s.indexOf("create or replace function public.set_follow_up_settings"), s.indexOf("$function$;"));
  const b = body(sql);
  const into = b.slice(b.indexOf("insert into"), b.indexOf("values ("));
  const values = b.slice(b.indexOf("values ("), b.indexOf("on conflict"));
  const update = b.slice(b.indexOf("on conflict"));
  for (const c of ["drawing_changed_enabled", "drawing_changed_hours"]) {
    for (const part of [into, values, update]) assert.ok(part.includes(c), c);
    assert.ok(update.includes(`follow_up_settings.${c}`), `${c}: an old page that does not send it leaves it alone`);
  }
  // Nothing r50 had was dropped on the way. Comments may be reworded.
  const code = (s) => s.split("\n").map((l) => l.replace(/--.*$/, "").trim()).filter(Boolean);
  const mine = new Set(code(b));
  assert.deepEqual(code(body(r50)).filter((l) => !mine.has(l)), ["clean_url := null;"], "the one line changed on purpose");
  assert.match(b, /clean_url := case when p \? 'review_url' then '' end;/);
  assert.match(sql, /drawing_changed_enabled boolean not null default false/);
});
