// The customer is reminded by email a few days before the install date: the
// day, where, what to clear and mark first. Once per date, only for a job she
// agreed to, and only when the company switched it on (r128, NOT APPLIED).
//
// The real sender, both copies of the rule, the office's panel and r128's own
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

const CO = "c7450000-0000-4000-8000-000000000001";
const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, install_reminder_enabled: true,
  install_reminder_days: 2, quiet_hours_start: 0, quiet_hours_end: 0 };

/** Approved and paid its deposit; the crew comes in a day and a half. */
const job = (id, over = {}) => ({ id: "id-" + id, sync_id: id, company_id: CO, status: "ACCEPTED", customer_name: "Pat Example",
  email: `${id}@example.test`, address: "12 Elm Street", created_at: days(30), updated_at: days(5), first_contact_at: days(30),
  quote_sent_at: days(20), quote_viewed_at: days(19), quote_approved_at: days(18), reapproval_required_at: null, signed_at: null,
  accepted_total: 4000, contract_total: 4000, signed_contract_total: null, deposit_amount: 1000, amount_paid: 1000,
  opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null, completed_at: null,
  review_email_sent_at: null, quote_token: "tok-" + id, scheduled_date: days(-1.5), ...over });

// The same fake database and sender a672 runs.
async function send({ jobs, settings = SETTINGS, emails = [], log = [], fail = () => null, mail = () => new Response('{"id":"prov-1"}') }) {
  const t = { follow_up_settings: [settings], follow_up_log: log, jobs, change_orders: [], quote_approval_emails: emails, quote_view_langs: [], job_cancel_requests: [],
    companies: [{ id: CO, name: "TESTONLY Fence & Co", email: "office@example.test", phone: "555-0100", logo_path: null, is_sandbox: false }] };
  const reads = [];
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
      if (this.op === "select") reads.push([this.n, this.cols]);
      const broken = fail(this.n, this.op, this.cols);
      if (broken) return { data: null, error: { code: "57014", message: broken } };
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
    async (_url, init) => { const m = JSON.parse(init.body); sent.push(m); return mail(m); },
    (f) => setImmediate(f), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const run = async () => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
    return { status: r.status, body: await r.json() };
  };
  return { ...(await run()), sent, t, reads, run };
}

const dayOf = (iso, lang = "en") => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "America/New_York" }).format(new Date(iso));

test("the customer is reminded once, with the day, the address and what to clear, and no link or money", async () => {
  const w = await send({ jobs: [job("a")] });
  assert.equal(w.status, 200);
  assert.equal(w.sent.length, 1);
  const m = w.sent[0];
  assert.deepEqual([m.to, m.reply_to], [["a@example.test"], "office@example.test"]);
  assert.equal(m.subject, "Reminder: Your fence is on the schedule - TESTONLY Fence & Co");
  assert.ok(m.text.includes(`Your fence at 12 Elm Street is on the schedule for ${dayOf(w.t.jobs[0].scheduled_date)}.`), m.text);
  assert.match(m.text, /Before we start, please:/);
  assert.match(m.text, /If this date does not suit you/);
  assert.doesNotMatch(m.text + m.html, /quote\.html|\$/, "about the visit, not the quote or the money");
  assert.doesNotMatch(m.html, /<a href=""/, "no empty link in the letter");
  assert.match(m.html, /TESTONLY Fence &amp; Co/);
  const [row] = w.t.follow_up_log;
  assert.deepEqual([row.kind, row.stage_key], ["install_reminder", w.t.jobs[0].scheduled_date]);
  await w.run();
  assert.equal(w.sent.length, 1, "the next hour sends nothing");
  // The read asked for the two columns the letter needs.
  const jobsRead = w.reads.find(([n]) => n === "jobs")[1];
  assert.match(jobsRead, /scheduled_date/);
  assert.match(jobsRead, /address/);
});

test("only a job she agreed to, inside the days before it, and never a day already begun", async () => {
  const jobs = [
    job("accepted"),
    job("signed", { status: "SENT", signed_at: days(3), quote_approved_at: null }),
    job("online", { status: "SENT" }),
    job("edge", { scheduled_date: days(-1.99) }),
    job("draft", { status: "DRAFT", quote_approved_at: null }),
    // Days are the company's calendar days (review 25 Dec): 3.2 days on is
    // three or four of them, past the 2 days asked for whatever the hour.
    job("far", { scheduled_date: days(-3.2) }),
    job("today", { scheduled_date: days(0.1) }),
    job("done", { status: "COMPLETED", completed_at: days(0) }),
    job("cancelled", { cancelled_at: days(1) }),
    job("declined", { status: "DECLINED" }),
    job("changed", { reapproval_required_at: days(1) }),
    job("optedout", { opted_out_at: days(1) }),
    job("nodate", { scheduled_date: null }),
    job("noemail", { email: "" }),
  ];
  const w = await send({ jobs });
  assert.deepEqual(w.sent.map((m) => m.to[0].split("@")[0]).sort(), ["accepted", "edge", "online", "signed"]);
});

test("off by default, off when the switch is off, and never on a database without r128", async () => {
  assert.equal(server.DEFAULT_SETTINGS.install_reminder_enabled, false);
  assert.equal(office.DEFAULT_SETTINGS.install_reminder_enabled, false);
  assert.equal((await send({ jobs: [job("a")], settings: { ...SETTINGS, install_reminder_enabled: false } })).sent.length, 0);
  const { install_reminder_enabled: _a, install_reminder_days: _b, ...before } = SETTINGS;
  const old = await send({ jobs: [job("a")], settings: before });
  assert.equal(old.sent.length, 0);
  assert.doesNotMatch(old.reads.find(([n]) => n === "jobs")[1], /scheduled_date/, "nor asks for the columns");
});

test("a reminded job goes on to its deposit nudge, and a job moved to another day is reminded again", async () => {
  const unpaid = job("a", { amount_paid: 0 });
  const w = await send({ jobs: [unpaid], settings: { ...SETTINGS, approved_no_deposit_enabled: true, install_reminder_days: 7 } });
  assert.deepEqual(w.t.follow_up_log.map((r) => r.kind), ["install_reminder"]);
  await w.run();
  assert.deepEqual(w.t.follow_up_log.map((r) => r.kind), ["install_reminder", "approved_no_deposit"]);
  await w.run();
  assert.equal(w.sent.length, 2);
  // A whole day later: another calendar day whatever the hour now.
  w.t.jobs[0].scheduled_date = days(-2.5);
  await w.run();
  assert.deepEqual(w.t.follow_up_log.map((r) => r.kind), ["install_reminder", "approved_no_deposit", "install_reminder"]);
  assert.equal(w.sent.length, 3);
});

test("the same date written another way is the same reminder", () => {
  const at = "2027-01-04T13:00:00.000Z";
  const keys = server.installReminderKeys([{ job_sync_id: "a", kind: "install_reminder", stage_key: "2027-01-04T13:00:00+00:00" }]);
  const due = server.dueFollowUp(job("a", { scheduled_date: at }), SETTINGS, new Date("2027-01-03T13:00:00Z"), null, null, keys);
  assert.equal(due, null);
});

test("days before are the company's calendar days: never on the install morning, one reminder per day (review 25 Dec)", () => {
  // 08:00 in New York on 4 Jan 2027 (EST, UTC-5).
  const now = new Date("2027-01-04T13:00:00Z");
  const due = (at, s = SETTINGS, log = []) => {
    const j = job("a", { scheduled_date: at });
    const a = server.dueFollowUp(j, s, now, null, null, server.installReminderKeys(log));
    assert.deepEqual(office.dueFollowUp(j, s, now, null, null, office.installReminderKeys(log)), a, at);
    return a?.kind ?? null;
  };
  // The fault: hours before the start, so a 10:00 start was 'still ahead' at 08:00 that morning.
  assert.equal(due("2027-01-04T15:00:00Z"), null, "10:00 today: the day has begun, no reminder");
  assert.equal(due("2027-01-05T04:59:00Z"), null, "23:59 today");
  assert.equal(due("2027-01-05T05:00:00Z"), "install_reminder", "00:00 tomorrow");
  assert.equal(due("2027-01-06T12:00:00Z"), "install_reminder", "07:00 in two days");
  assert.equal(due("2027-01-07T04:59:00Z"), "install_reminder", "23:59 in two days (old rule: 63.98 h, refused)");
  assert.equal(due("2027-01-07T05:00:00Z"), null, "three days on");
  // The company's own zone, not UTC: 19:30 in Los Angeles on 3 Jan is 03:30 UTC on 4 Jan.
  const la = { ...SETTINGS, timezone: "America/Los_Angeles" };
  const evening = new Date("2027-01-04T03:30:00Z");
  const j = job("a", { scheduled_date: "2027-01-04T16:00:00Z" }); // 08:00 on 4 Jan in LA
  assert.equal(server.dueFollowUp(j, la, evening, null, null, new Set())?.kind, "install_reminder", "tomorrow in LA, today in UTC");
  assert.equal(office.dueFollowUp(j, la, evening, null, null, new Set())?.kind, "install_reminder");
  // A start moved within the same day is the same visit: no second letter.
  const sent = [{ job_sync_id: "a", kind: "install_reminder", stage_key: "2027-01-05T13:00:00+00:00" }];
  assert.equal(due("2027-01-05T12:00:00Z", SETTINGS, sent), null, "08:00 moved to 07:00 on 5 Jan");
  assert.equal(due("2027-01-06T13:00:00Z", SETTINGS, sent), "install_reminder", "moved to 6 Jan: a new day, reminded again");
  assert.equal(due("2027-01-05T12:00:00Z", SETTINGS, [{ ...sent[0], job_sync_id: "b" }]), "install_reminder", "another job's reminder does not count");
  assert.equal(due("not a date"), null);
});

test("it is written in the language the customer approved in", async () => {
  for (const [lang, subject, body] of [["es", /^Recordatorio: Su cerca ya tiene fecha/, /^Hola Pat Example,\n\nSu cerca en 12 Elm Street está programada para el /],
    ["fr", /^Rappel : Votre clôture est planifiée/, /^Bonjour Pat Example,\n\nVotre clôture au 12 Elm Street est planifiée pour le /]]) {
    const w = await send({ jobs: [job("a")], emails: [{ company_id: CO, job_sync_id: "a", lang, attempted_at: days(18) }] });
    assert.match(w.sent[0].subject, subject);
    assert.match(w.sent[0].text, body);
    assert.ok(w.sent[0].text.includes(dayOf(w.t.jobs[0].scheduled_date, lang)));
  }
});

test("earlier reminders that cannot be read mean no letter, and the run says so", async () => {
  const w = await send({ jobs: [job("a")], fail: (n, op, c) => n === "follow_up_log" && op === "select" && /stage_key/.test(c ?? "") ? "planted failure" : null });
  assert.deepEqual([w.sent.length, w.body.results[0].skipped, w.t.follow_up_log], [0, "could not read earlier install reminders", []]);
  assert.ok(w.body.error, "so somebody hears of it");
});

test("a job with no company name gets no reminder and nothing is claimed", async () => {
  const w = await send({ jobs: [job("a")] });
  w.t.companies[0].name = "";
  w.t.follow_up_log.length = 0;
  w.sent.length = 0;
  const r = await w.run();
  assert.deepEqual([w.sent.length, w.t.follow_up_log.length, r.body.results[0].skipped], [0, 0, "no_company_name"]);
});

test("the office's copy of the rule answers as the server's", () => {
  const now = new Date();
  const log = [{ job_sync_id: "r", kind: "install_reminder", stage_key: days(-1) }];
  const cases = [job("a"), job("b", { status: "DRAFT", quote_approved_at: null }), job("c", { scheduled_date: days(-3) }),
    job("d", { scheduled_date: days(1) }), job("r", { scheduled_date: log[0].stage_key }), job("e", { amount_paid: 0 })];
  for (const s of [SETTINGS, { ...SETTINGS, install_reminder_days: 7 }, { ...SETTINGS, install_reminder_days: 0 },
    { ...SETTINGS, approved_no_deposit_enabled: true }, { ...SETTINGS, install_reminder_enabled: false }]) {
    for (const j of cases) {
      assert.deepEqual(office.dueFollowUp(j, s, now, null, null, office.installReminderKeys(log)),
        server.dueFollowUp(j, s, now, null, null, server.installReminderKeys(log)), j.sync_id);
    }
  }
  assert.deepEqual(office.FOLLOW_UP_KINDS, server.FOLLOW_UP_KINDS);
  assert.equal(office.INSTALL_REMINDER_MAX_DAYS, server.INSTALL_REMINDER_MAX_DAYS);
  // The preview leaves out a reminder already sent and goes on to the next rule.
  const preview = office.previewDueFollowUps([job("r", { scheduled_date: log[0].stage_key, amount_paid: 0 })],
    { ...SETTINGS, approved_no_deposit_enabled: true }, now, 0, null, null, log);
  assert.deepEqual(preview.map((p) => p.kind), ["approved_no_deposit"]);
});

test("r128 adds the switch and the kind, keeps r113's function word for word, and is marked NOT APPLIED", () => {
  const sql = read("supabase_r128_remind_the_customer_before_the_install_date.sql");
  const r113 = read("supabase_r113_remind_about_an_unpaid_balance.sql");
  assert.match(sql, /^-- NOT APPLIED\./m);
  assert.match(sql, /add column if not exists install_reminder_enabled boolean not null default false/);
  assert.match(sql, /add column if not exists install_reminder_days\s+integer not null default 2/);
  const kinds = (s) => [...s.slice(s.indexOf("add constraint follow_up_log_kind_check"), s.indexOf("]));")).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(kinds(sql), [...kinds(r113), "install_reminder"]);
  const body = (s) => s.slice(s.indexOf("create or replace function public.set_follow_up_settings"), s.indexOf("$function$;"));
  const mine = body(sql);
  assert.equal(mine.match(/greatest\(1, least\(7, coalesce\(/g)?.length, 2, "clamped 1 to 7 on insert and on update");
  // Take the new lines out: what is left is r113's function.
  const strip = (s) => s.replace(/--[^\n]*/g, "").split("\n").filter((l) => !l.includes("install_reminder"))
    .join("\n").replace(/\s+/g, " ");
  assert.equal(strip(mine), strip(body(r113)));
  assert.match(sql, /not like '%install_reminder%'/);
  assert.match(sql, /^commit;/m);
  assert.equal(server.INSTALL_REMINDER_MAX_DAYS, 7);
});

// The page's own panel, run on fakes (a672's way).
const fn = (name) => { const at = page.indexOf(`function ${name}(`); assert.ok(at > 0, name); return page.slice(at, page.indexOf("\n}", at) + 2); };
const defsAt = page.indexOf("const FOLLOW_UP_KIND_DEFS = [");
const KIND_DEFS = new Function(page.slice(defsAt, page.indexOf("\n];", defsAt) + 3) + " return FOLLOW_UP_KIND_DEFS;")();
function panel({ settings = SETTINGS, jobs = [job("a"), job("draft", { status: "DRAFT", quote_approved_at: null })], log = [] } = {}) {
  const els = {};
  const scope = { jobs, orders: [], FOLLOW_UP_KIND_DEFS: KIND_DEFS, untoldDrawingChanges: () => null,
    $: (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" }), cancelAsks: [], runOutQuotes: new Set(), quoteLastDays: new Map(), d: (x) => new Date(x),
    followUpSettings: settings, followUpSettingsReadFailed: false, followUpLog: log, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS,
    canEdit: () => true, esc: String, tr: (k, ...a) => [k, ...a].join(":"), setT() {}, jobBySync: (id) => ({ customer_name: `<${id}>` }),
    fuKindLabel: (k) => k, dateLocale: () => "en-US", dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps,
    countSentToday: office.countSentToday, balanceWrittenLately: office.balanceWrittenLately, installReminderKeys: office.installReminderKeys };
  const real = ["netPaid", "balanceOf", "stillOwed", "stampMs", "anchoredTotalOf", "billableTotalOf", "anchorOrdersOf", "owedOnFinishedJobs", "renderFollowUps"];
  new Function(...Object.keys(scope), real.map(fn).join("\n") + "\nrenderFollowUps();")(...Object.values(scope));
  const rows = els.fuRulesRows.innerHTML, mine = rows.indexOf('data-fu-enabled="install_reminder"');
  return { mine: mine < 0 ? null : rows.slice(mine), listed: [...els.fuPreviewRows.innerHTML.matchAll(/<(\w+)><\/td>/g)].map((m) => m[1]) };
}

test("the office's panel counts who is waiting for a reminder and lists them, as the sender would", async () => {
  const shown = panel();
  assert.match(shown.mine, /^[^>]*checked/);
  assert.match(shown.mine, /fuRuleWaiting:1/);
  assert.match(shown.mine, /fuDelayDaysBefore[\s\S]*value="2"/);
  const w = await send({ jobs: [job("a"), job("draft", { status: "DRAFT", quote_approved_at: null })] });
  assert.deepEqual(shown.listed, w.sent.map((m) => m.to[0].split("@")[0]));
  // Sent already (the database spells the date its own way): nobody waits, nothing listed.
  const a = job("a");
  const sent = panel({ jobs: [a], log: [{ job_sync_id: "a", kind: "install_reminder", stage_key: a.scheduled_date.replace("Z", "+00:00"), sent_at: days(0) }] });
  assert.deepEqual([sent.listed, /fuRuleWaiting:\d/.test(sent.mine)], [[], false]);
  const { install_reminder_enabled: _a, install_reminder_days: _b, ...before } = SETTINGS;
  assert.equal(panel({ settings: before }).mine, null, "a database without r128 has no switch to offer");
});

test("saving sends the switch and its days, and says when the database could not keep it", async () => {
  const save = async (after) => {
    const said = [], calls = [];
    const scope = { canEdit: () => true, followUpSettings: after, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS, FOLLOW_UP_KIND_DEFS: KIND_DEFS,
      $: () => ({ value: "1", checked: true }), document: { querySelector: (q) => /install_reminder/.test(q) ? { checked: true, value: "3" } : null },
      db: { rpc: async (_n, a) => { calls.push(a.p); return {}; } }, followUpSettingsReadFailed: false, loadFollowUpSettings: async () => {},
      renderFollowUps() {}, tr: (k) => k, msg: (_e, t) => said.push(t) };
    await new Function(...Object.keys(scope), `return (async ${fn("saveFollowUpSettings")})();`)(...Object.values(scope));
    return [calls[0].install_reminder_enabled, calls[0].install_reminder_days, said];
  };
  assert.deepEqual(await save(SETTINGS), [true, 3, ["fuSavedMsg"]]);
  assert.deepEqual(await save({ enabled: true }), [true, 3, ["fuInstallReminderNotReady"]]);
});

test("the office offers the switch only once the database has it, in every language", async () => {
  const defs = page.slice(page.indexOf("const FOLLOW_UP_KIND_DEFS = ["), page.indexOf("];", page.indexOf("const FOLLOW_UP_KIND_DEFS = [")));
  assert.match(defs, /key: 'install_reminder', enabledField: 'install_reminder_enabled',\s*delayField: 'install_reminder_days'/);
  assert.match(defs, /labelKey: 'fuKindInstallReminder', delayLabelKey: 'fuDelayDaysBefore'/);
  assert.match(page, /\['drawing_changed', 'balance_unpaid', 'install_reminder', 'quote_expiring'\]\.includes\(def\.key\) \|\| def\.enabledField in s/);
  assert.match(page, /dueFollowUp\(j, only, nowForPreview, untold, owed, reminded, lastDays\)/);
  assert.match(page, /tr\('fuInstallReminderNotReady'\)/);
  assert.match(page, /balanceWrittenLately, installReminderKeys,\n\} from '\.\/js\/lib\/follow-ups\.mjs'/);
  for (const lang of ["en", "es", "fr"]) {
    const words = (await import(`../website/js/i18n/${lang}.mjs`)).default ?? {};
    const all = JSON.stringify(words);
    for (const key of ["fuKindInstallReminder", "fuInstallReminderNotReady", "fuDelayDaysBefore"]) {
      assert.ok(all.includes(`"${key}"`) || read(`website/js/i18n/${lang}.mjs`).includes(`${key}:'`), `${lang} ${key}`);
    }
  }
});
