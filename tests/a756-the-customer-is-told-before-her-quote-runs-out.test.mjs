// A few days before an unanswered quote runs out (30 days after it was last
// sent, r83), the customer is emailed once: "This price holds until <date>",
// with her quote link. Only when the company switched it on (r131, NOT
// APPLIED), in the language she reads in, and never after a yes.
//
// The real sender, both copies of the rule, the office's panel and r131's own
// lists run here on fakes. No network, no mail, no database.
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

const CO = "c7560000-0000-4000-8000-000000000001";
const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, quote_expiring_enabled: true,
  quote_expiring_days: 3, quiet_hours_start: 0, quiet_hours_end: 0 };

/** Sent 28 days ago and opened, never answered: two days of price left. */
const job = (id, over = {}) => ({ id: "id-" + id, sync_id: id, company_id: CO, status: "SENT", customer_name: "Pat Example",
  email: `${id}@example.test`, address: "12 Elm Street", created_at: days(30), updated_at: days(20), first_contact_at: days(30),
  quote_sent_at: days(28), quote_last_sent_at: days(28), quote_viewed_at: days(27), quote_approved_at: null,
  reapproval_required_at: null, signed_at: null, accepted_total: null, contract_total: 4000, signed_contract_total: null,
  deposit_amount: 1000, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null,
  completed_at: null, review_email_sent_at: null, quote_token: "tok-" + id, ...over });

// The same fake database and sender a745 runs.
async function send({ jobs, settings = SETTINGS, emails = [], log = [] }) {
  const t = { follow_up_settings: [settings], follow_up_log: log, jobs, change_orders: [], quote_approval_emails: emails, quote_view_langs: [], job_cancel_requests: [],
    companies: [{ id: CO, name: "TESTONLY Fence & Co", email: "office@example.test", phone: "555-0100", logo_path: null, is_sandbox: false }] };
  class Query {
    constructor(n) { this.n = n; this.f = []; this.op = "select"; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    not(k, op, v) { if (op === "is") this.f.push((r) => (r[k] ?? null) !== v); return this; }
    insert(p) { this.op = "insert"; this.p = p; return this; }
    update(p) { this.op = "update"; this.p = p; return this; }
    delete() { this.op = "delete"; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.op === "insert") {
        if (t[this.n].some((r) => ["company_id", "job_sync_id", "kind", "stage_key"].every((k) => r[k] === this.p[k]))) return { data: null, error: { code: "23505", message: "duplicate" } };
        const row = { id: "log-" + t[this.n].length, sent_at: days(0), ...this.p }; t[this.n].push(row); return { data: row, error: null };
      }
      const hit = t[this.n].filter((r) => this.f.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.p));
      if (this.op === "delete") t[this.n] = t[this.n].filter((r) => !hit.includes(r));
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
    async (_url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"id":"prov-1"}'); },
    (f) => setImmediate(f), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const run = async () => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
    return { status: r.status, body: await r.json() };
  };
  return { ...(await run()), sent, t, run };
}

const lastDayOf = (j) => server.quoteExpiryOf(j, j, Date.now()).validUntil;
const printed = (ymd, lang = "en") => new Intl.DateTimeFormat(lang, { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" })
  .format(new Date(ymd + "T12:00:00Z"));

test("she is told once until when the price holds, with her quote link", async () => {
  const w = await send({ jobs: [job("a")] });
  assert.equal(w.status, 200);
  assert.equal(w.sent.length, 1);
  const m = w.sent[0];
  assert.deepEqual([m.to, m.reply_to], [["a@example.test"], "office@example.test"]);
  assert.match(m.subject, /^The price on your fence quote ends soon/);
  const until = lastDayOf(w.t.jobs[0]);
  assert.ok(m.text.includes(`This price holds until ${printed(until)}.`), m.text);
  assert.match(m.text, /^Hi Pat, a quick reminder: your fence quote from TESTONLY Fence & Co is still open/);
  assert.ok(m.text.includes("https://site.test/quote.html?t=tok-a"));
  assert.match(m.html, /href="https:\/\/site\.test\/quote\.html\?t=tok-a"/);
  const [row] = w.t.follow_up_log;
  assert.deepEqual([row.kind, row.stage_key], ["quote_expiring", until]);
  await w.run();
  assert.equal(w.sent.length, 1, "the next hour sends nothing");
});

test("in her last days it is the one letter: no 'still thinking' before or after it", async () => {
  const s = { ...SETTINGS, quote_viewed_not_approved_enabled: true, quote_sent_no_view_enabled: true };
  const w = await send({ jobs: [job("a"), job("unseen", { quote_viewed_at: null })], settings: s });
  assert.deepEqual(w.t.follow_up_log.map((r) => r.kind), ["quote_expiring", "quote_expiring"]);
  await w.run();
  await w.run();
  assert.equal(w.sent.length, 2);
  // Off: the old nudges go as before.
  const off = await send({ jobs: [job("a")], settings: { ...s, quote_expiring_enabled: false } });
  assert.deepEqual(off.t.follow_up_log.map((r) => r.kind), ["quote_viewed_not_approved"]);
});

test("only an open quote, sent with a link, inside the days before its last day", async () => {
  const jobs = [
    job("open"),
    job("lastday", { quote_sent_at: days(30.2), quote_last_sent_at: days(30.2) }),
    job("far", { quote_sent_at: days(24), quote_last_sent_at: days(24) }),
    job("ranout", { quote_sent_at: days(32), quote_last_sent_at: days(32) }),
    job("approved", { quote_approved_at: days(1) }),
    job("signed", { signed_at: days(1) }),
    job("accepted", { status: "ACCEPTED" }),
    job("paid", { amount_paid: 500 }),
    job("changed", { reapproval_required_at: days(1) }),
    job("declined", { status: "DECLINED" }),
    job("cancelled", { cancelled_at: days(1) }),
    job("optedout", { opted_out_at: days(1) }),
    job("nolink", { quote_token: null }),
    job("noemail", { email: "" }),
    // Before r83 there is no last-sent date and nothing runs out.
    job("before83", { quote_last_sent_at: undefined }),
  ];
  const w = await send({ jobs });
  assert.deepEqual(w.sent.map((m) => m.to[0].split("@")[0]).sort(), ["lastday", "open"]);
});

test("the days are the company's calendar days before the last day, and the last day itself counts", () => {
  // 10:00 in New York on 4 Jan 2027.
  const now = new Date("2027-01-04T15:00:00Z");
  const due = (sentOn, s = SETTINGS) => {
    const j = job("a", { quote_sent_at: sentOn, quote_last_sent_at: sentOn });
    const e = server.quoteExpiryOf(j, j, now.getTime());
    const map = e.expired || !e.validUntil ? new Map() : new Map([["a", e.validUntil]]);
    const a = server.dueFollowUp(j, s, now, null, null, null, map);
    assert.deepEqual(office.dueFollowUp(j, s, now, null, null, null, map), a, sentOn);
    return a ? `${a.kind} ${a.stageKey}` : null;
  };
  assert.equal(due("2026-12-09T15:00:00Z"), null, "last day 8 Jan: four days on");
  assert.equal(due("2026-12-08T15:00:00Z"), "quote_expiring 2027-01-07", "three days on");
  assert.equal(due("2026-12-07T15:00:00Z"), "quote_expiring 2027-01-06");
  assert.equal(due("2026-12-05T15:00:00Z"), "quote_expiring 2027-01-04", "today is the last day");
  assert.equal(due("2026-12-04T15:00:00Z"), null, "ran out yesterday");
  assert.equal(due("2026-12-08T15:00:00Z", { ...SETTINGS, quote_expiring_days: 1 }), null, "one day asked");
  assert.equal(due("2026-12-09T15:00:00Z", { ...SETTINGS, quote_expiring_days: 99 }), "quote_expiring 2027-01-08", "at most 7");
  assert.equal(due("2026-12-01T15:00:00Z", { ...SETTINGS, quote_expiring_days: 99 }), null, "never after it ran out");
  // No map, or the switch off: never.
  const j = job("a", { quote_sent_at: "2026-12-07T15:00:00Z", quote_last_sent_at: "2026-12-07T15:00:00Z" });
  assert.equal(server.dueFollowUp(j, SETTINGS, now, null, null, null, null), null);
  assert.equal(server.dueFollowUp(j, { ...SETTINGS, quote_expiring_enabled: false }, now, null, null, null, new Map([["a", "2027-01-06"]])), null);
});

test("a quote sent again has a new last day and may be told again", async () => {
  // 29 and 28 days, not 28 and 27: in a New York evening the UTC day has
  // turned, and a quote of 27 days ago has four company days left, not three.
  const w = await send({ jobs: [job("a", { quote_sent_at: days(29), quote_last_sent_at: days(29) })] });
  assert.equal(w.sent.length, 1);
  w.t.jobs[0].quote_last_sent_at = days(28);
  await w.run();
  assert.equal(w.sent.length, 2);
  assert.notEqual(w.t.follow_up_log[0].stage_key, w.t.follow_up_log[1].stage_key);
});

test("it is written in the language she reads her quote in", async () => {
  for (const [lang, subject, body, until] of [
    ["es", /^El precio de su presupuesto de cerca vence pronto/, /^Hola Pat, un recordatorio: su presupuesto de cerca de TESTONLY/, "Este precio es válido hasta el %s."],
    ["fr", /^Le prix de votre devis de clôture expire bientôt/, /^Bonjour Pat, petit rappel : votre devis de clôture de TESTONLY/, "Ce prix est valable jusqu’au %s."]]) {
    const w = await send({ jobs: [job("a")] });
    w.t.quote_view_langs.push({ company_id: CO, job_sync_id: "a", lang, seen_at: days(1) });
    w.t.follow_up_log.length = 0;
    w.sent.length = 0;
    await w.run();
    const m = w.sent[0];
    assert.match(m.subject, subject);
    assert.match(m.text, body);
    assert.ok(m.text.includes(until.replace("%s", printed(lastDayOf(w.t.jobs[0]), lang))), m.text);
  }
});

test("off by default, and never on a database without r131", async () => {
  assert.equal(server.DEFAULT_SETTINGS.quote_expiring_enabled, false);
  assert.equal(office.DEFAULT_SETTINGS.quote_expiring_enabled, false);
  const { quote_expiring_enabled: _a, quote_expiring_days: _b, ...before } = SETTINGS;
  assert.equal((await send({ jobs: [job("a")], settings: before })).sent.length, 0);
  assert.deepEqual(office.FOLLOW_UP_KINDS, server.FOLLOW_UP_KINDS);
  assert.equal(office.QUOTE_EXPIRING_MAX_DAYS, server.QUOTE_EXPIRING_MAX_DAYS);
});

test("r131 adds the switch and the kind, keeps r128's function word for word, and is marked NOT APPLIED", () => {
  const sql = read("supabase_r131_tell_the_customer_before_the_quote_runs_out.sql");
  const r128 = read("supabase_r128_remind_the_customer_before_the_install_date.sql");
  assert.match(sql, /^-- NOT APPLIED\./m);
  assert.match(sql, /add column if not exists quote_expiring_enabled boolean not null default false/);
  assert.match(sql, /add column if not exists quote_expiring_days\s+integer not null default 3/);
  const kinds = (s) => [...s.slice(s.indexOf("add constraint follow_up_log_kind_check"), s.indexOf("]));")).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(kinds(sql), [...kinds(r128), "quote_expiring"]);
  assert.deepEqual(kinds(sql).filter((k) => !["install_reminder", "quote_expiring"].includes(k)).length, 6);
  for (const k of server.FOLLOW_UP_KINDS.filter((k) => k !== "drawing_changed")) assert.ok(kinds(sql).includes(k), k);
  const body = (s) => s.slice(s.indexOf("create or replace function public.set_follow_up_settings"), s.indexOf("$function$;"));
  const mine = body(sql);
  assert.equal(mine.match(/greatest\(1, least\(7, coalesce\(\(p->>'quote_expiring_days'\)::integer, 3\)\)\)/g)?.length, 1);
  assert.match(mine, /quote_expiring_days = greatest\(1, least\(7, coalesce\(/);
  const strip = (s) => s.replace(/--[^\n]*/g, "").split("\n").filter((l) => !l.includes("quote_expiring"))
    .join("\n").replace(/\s+/g, " ");
  assert.equal(strip(mine), strip(body(r128)));
  assert.match(sql, /not like '%quote_expiring%'/);
  assert.match(sql, /column_name = 'install_reminder_days'/, "refuses to run before r128");
  assert.match(sql, /^commit;/m);
  assert.equal(server.QUOTE_EXPIRING_MAX_DAYS, 7);
});

// The page's own panel, run on fakes (a745's way).
const fn = (name) => { const at = page.indexOf(`function ${name}(`); assert.ok(at > 0, name); return page.slice(at, page.indexOf("\n}", at) + 2); };
const defsAt = page.indexOf("const FOLLOW_UP_KIND_DEFS = [");
const KIND_DEFS = new Function(page.slice(defsAt, page.indexOf("\n];", defsAt) + 3) + " return FOLLOW_UP_KIND_DEFS;")();
async function panel({ settings = SETTINGS, jobs = [job("a"), job("fresh", { quote_sent_at: days(2), quote_last_sent_at: days(2) })], log = [], answer } = {}) {
  const els = {};
  const q = new Proxy({}, { get: (_t, m) => (...a) => q });
  const scope = { jobs, orders: [], FOLLOW_UP_KIND_DEFS: KIND_DEFS, untoldDrawingChanges: () => null, db: { from: () => q },
    pagedRows: async (build) => { build(); return answer ? answer(jobs) : { data: jobs, error: null }; }, console: { warn() {} },
    $: (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" }), cancelAsks: [], d: (x) => new Date(x),
    followUpSettings: settings, followUpSettingsReadFailed: false, followUpLog: log, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS,
    canEdit: () => true, esc: String, tr: (k, ...a) => [k, ...a].join(":"), setT() {}, jobBySync: (id) => ({ customer_name: `<${id}>` }),
    fuKindLabel: (k) => k, dateLocale: () => "en-US", dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps,
    countSentToday: office.countSentToday, balanceWrittenLately: office.balanceWrittenLately, installReminderKeys: office.installReminderKeys };
  const real = ["netPaid", "balanceOf", "stillOwed", "stampMs", "anchoredTotalOf", "billableTotalOf", "anchorOrdersOf", "owedOnFinishedJobs", "quoteExpiryOf", "renderFollowUps"];
  const lastDays = await new Function(...Object.keys(scope), `let runOutQuotes = new Set(), quoteLastDays = new Map();
    ${real.map(fn).join("\n")}\nasync ${fn("loadRunOutQuotes")}
    return loadRunOutQuotes().then(() => { renderFollowUps(); return quoteLastDays; });`)(...Object.values(scope));
  const rows = els.fuRulesRows.innerHTML, mine = rows.indexOf('data-fu-enabled="quote_expiring"');
  return { lastDays, mine: mine < 0 ? null : rows.slice(mine), listed: [...els.fuPreviewRows.innerHTML.matchAll(/<(\w+)><\/td>/g)].map((m) => m[1]) };
}

test("the office's panel counts who is waiting and lists them, as the sender would", async () => {
  const shown = await panel();
  assert.deepEqual([...shown.lastDays.keys()], ["a", "fresh"]);
  assert.match(shown.mine, /^[^>]*checked/);
  assert.match(shown.mine, /fuRuleWaiting:1/);
  assert.match(shown.mine, /fuDelayDaysBefore[\s\S]*value="3"/);
  const w = await send({ jobs: [job("a"), job("fresh", { quote_sent_at: days(2), quote_last_sent_at: days(2) })] });
  assert.deepEqual(shown.listed, w.sent.map((m) => m.to[0].split("@")[0]));
  assert.deepEqual(shown.listed, ["a"]);
  // Sent already: nobody waits, nothing listed.
  const a = job("a");
  const sent = await panel({ jobs: [a], log: [{ job_sync_id: "a", kind: "quote_expiring", stage_key: lastDayOf(a), sent_at: days(0) }] });
  assert.deepEqual([sent.listed, /fuRuleWaiting:\d/.test(sent.mine)], [[], false]);
  // The read failed: nobody is counted, nothing listed.
  const failed = await panel({ answer: () => ({ data: [], error: { code: "57014", message: "planted" } }) });
  assert.deepEqual([failed.lastDays.size, failed.listed], [0, []]);
  const { quote_expiring_enabled: _a, quote_expiring_days: _b, ...before } = SETTINGS;
  assert.equal((await panel({ settings: before })).mine, null, "a database without r131 has no switch to offer");
});

test("saving sends the switch and its days, and says when the database could not keep it", async () => {
  const save = async (after) => {
    const said = [], calls = [];
    const scope = { canEdit: () => true, followUpSettings: after, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS, FOLLOW_UP_KIND_DEFS: KIND_DEFS,
      $: () => ({ value: "1", checked: true }), document: { querySelector: (q) => /quote_expiring/.test(q) ? { checked: true, value: "5" } : null },
      db: { rpc: async (_n, a) => { calls.push(a.p); return {}; } }, followUpSettingsReadFailed: false, loadFollowUpSettings: async () => {},
      renderFollowUps() {}, tr: (k) => k, msg: (_e, t) => said.push(t) };
    await new Function(...Object.keys(scope), `return (async ${fn("saveFollowUpSettings")})();`)(...Object.values(scope));
    return [calls[0].quote_expiring_enabled, calls[0].quote_expiring_days, said];
  };
  assert.deepEqual(await save(SETTINGS), [true, 5, ["fuSavedMsg"]]);
  assert.deepEqual(await save({ enabled: true }), [true, 5, ["fuQuoteExpiringNotReady"]]);
});

test("the office's words are there in every language", async () => {
  assert.match(page, /\['drawing_changed', 'balance_unpaid', 'install_reminder', 'quote_expiring'\]\.includes\(def\.key\) \|\| def\.enabledField in s/);
  assert.match(page, /previewDueFollowUps\(chasedJobs, s, nowForPreview, sentToday, untold, owed, followUpLog, lastDays\)/);
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    for (const key of ["fuKindQuoteExpiring", "fuQuoteExpiringNotReady", "fuDelayDaysBefore"]) assert.ok(src.includes(`${key}:'`), `${lang} ${key}`);
  }
});
