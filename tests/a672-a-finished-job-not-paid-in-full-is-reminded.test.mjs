// A finished job that is not paid in full: the customer is reminded by email, at
// most three times, a week apart, and only when the company switched it on.
//
// The real sender, both copies of the rule, the office's panel and the r113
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

const CO = "c6720000-0000-4000-8000-000000000001";
const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, balance_unpaid_enabled: true,
  approved_no_deposit_enabled: true, quiet_hours_start: 0, quiet_hours_end: 0 };

/** Approved at $4,000, $1,000 paid, finished eight days ago. */
const job = (id, over = {}) => ({ id: "id-" + id, sync_id: id, company_id: CO, status: "COMPLETED", customer_name: "Pat Example",
  email: `${id}@example.test`, created_at: days(60), updated_at: days(8), first_contact_at: days(60), quote_sent_at: days(50),
  quote_viewed_at: days(49), quote_approved_at: days(48), reapproval_required_at: null, signed_at: null, accepted_total: 4000,
  contract_total: 4000, signed_contract_total: null, deposit_amount: 1000, amount_paid: 1000, refunded_amount: 0, dispute_amount: 0,
  opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null, completed_at: days(8),
  review_email_sent_at: null, quote_token: "tok-" + id, ...over });
const order = (id, over = {}) => ({ id: "co-" + id, company_id: CO, job_sync_id: id, additional_cost: 500, signed_at: days(20),
  deleted_at: null, in_accepted_total: false, ...over });

async function send({ jobs, orders = [], settings = SETTINGS, emails = [], log = [], asks = [], fail = () => null, mail = () => new Response('{"id":"prov-1"}') }) {
  const t = { follow_up_settings: [settings], follow_up_log: log, jobs, change_orders: orders, quote_approval_emails: emails, quote_view_langs: [], job_cancel_requests: asks,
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
        // follow_up_log's own unique key.
        if (t[this.n].some((r) => ["company_id", "job_sync_id", "kind", "stage_key"].every((k) => r[k] === this.p[k]))) return { data: null, error: { code: "23505", message: "duplicate" } };
        const row = { id: "log-" + t[this.n].length, sent_at: days(0), ...this.p }; t[this.n].push(row); return { data: row, error: null };
      }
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
    async (_url, init) => { const m = JSON.parse(init.body); sent.push(m); return mail(m); },
    (f) => setImmediate(f), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const run = async () => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
    return { status: r.status, body: await r.json() };
  };
  return { ...(await run()), sent, t, reads, run };
}

test("the customer is written to once for this week, with a link and no figure", async () => {
  const w = await send({ jobs: [job("a")] });
  assert.equal(w.sent.length, 1);
  const m = w.sent[0];
  assert.deepEqual([m.to, m.reply_to, m.subject], [["a@example.test"], "office@example.test", "A payment is still open for your fence"]);
  assert.match(m.text, /^Hi Pat,\n\nYour fence from TESTONLY Fence & Co is finished, and our records show it is not paid in full yet\./);
  assert.match(m.text, /https:\/\/site\.test\/quote\.html\?t=tok-a/);
  assert.match(m.text, /already paid/);
  assert.match(m.text, /rather not receive these/);
  assert.doesNotMatch(m.text + m.subject, /\$|3,?000/, "the page works out what is left, not the letter");
  assert.match(m.html, /<a href="https:\/\/site\.test\/quote\.html\?t=tok-a">/);
  assert.match(m.html, /TESTONLY Fence &amp; Co/, "what people typed is escaped");
  const [row] = w.t.follow_up_log;
  assert.deepEqual([row.kind, row.stage_key], ["balance_unpaid", w.t.jobs[0].completed_at + "#1"]);
  await w.run();
  assert.equal(w.sent.length, 1, "the next hour sends nothing");
});

test("only people who still owe are written to, by the price they agreed to", async () => {
  const jobs = [
    job("owes"),
    job("paid", { amount_paid: 4000 }),
    job("drifted", { amount_paid: 4000, contract_total: 9000 }),           // the live price moved after the yes
    job("extra", { amount_paid: 4000 }),                                   // extra work signed for later
    job("unsigned", { amount_paid: 4000 }),                                // extra work nobody signed
    job("refunded", { amount_paid: 4000, refunded_amount: 300 }),
    job("cents", { amount_paid: 3999.5 }),
    job("dispute", { dispute_amount: 1000 }),
    job("notpriced", { accepted_total: null, contract_total: null }),
    job("cancelled", { cancelled_at: days(1) }), job("optedout", { opted_out_at: days(1) }), job("nolink", { quote_token: null }),
    job("changed", { reapproval_required_at: days(1) }), job("early", { completed_at: days(6) }), job("old", { completed_at: days(61) }),
    job("asked"), job("building", { status: "ACCEPTED", completed_at: null }),
  ];
  const w = await send({ jobs, orders: [order("extra"), order("unsigned", { signed_at: null })], asks: [{ id: "q", company_id: CO, job_sync_id: "asked", resolved_at: null }] });
  assert.deepEqual(w.sent.map((m) => m.to[0].split("@")[0]), ["owes", "extra", "refunded"]);
});

test("it is written in the language the customer approved in", async () => {
  for (const [lang, subject, body] of [["es", /^Queda un pago pendiente/, /^Hola Pat,\n\nSu cerca de TESTONLY/], ["fr", /^Un paiement reste/, /^Bonjour Pat,\n\nVotre clôture par TESTONLY/]]) {
    const w = await send({ jobs: [job("a")], emails: [{ company_id: CO, job_sync_id: "a", lang, attempted_at: days(48) }] });
    assert.match(w.sent[0].subject, subject);
    assert.match(w.sent[0].text, body);
    assert.match(w.sent[0].html, /<a href="https:\/\/site\.test\/quote\.html\?t=tok-a">/);
  }
  const nameless = await send({ jobs: [job("a", { customer_name: "" })] });
  assert.match(nameless.sent[0].text, /^Hi there,/);
});

test("change orders that cannot be read mean no letter, and the run says so", async () => {
  const w = await send({ jobs: [job("a")], fail: (n) => n === "change_orders" ? "planted failure" : null });
  assert.deepEqual([w.sent.length, w.body.results[0].skipped, w.t.follow_up_log], [0, "could not read change orders", []]);
  assert.ok(w.body.error, "so somebody hears of it");
  const older = await send({ jobs: [job("a")], fail: (n, _op, c) => n === "change_orders" && /in_accepted_total/.test(c) ? "column change_orders.in_accepted_total does not exist" : null });
  assert.equal(older.sent.length, 1, "a database without that column still works");
});

test("a letter that was refused for certain is sent next time", async () => {
  let status = 401;
  const w = await send({ jobs: [job("a")], mail: () => new Response('{"id":"m"}', { status }) });
  assert.deepEqual([w.status, w.t.follow_up_log], [502, []]);
  status = 200;
  await w.run();
  assert.equal(w.t.follow_up_log.length, 1);
});

test("a first letter that went late is not followed by the second within the week", async () => {
  // Switched on when the job was 13.9 days done: letter 1 went just before the
  // second one's week began.
  const a = job("a", { completed_at: days(14.1) });
  const letter = (ago) => ({ id: "log-1", company_id: CO, job_sync_id: "a", kind: "balance_unpaid", stage_key: a.completed_at + "#1", sent_at: days(ago) });
  const soon = await send({ jobs: [a, job("other")], log: [letter(0.2)] });
  assert.deepEqual(soon.sent.map((m) => m.to[0].split("@")[0]), ["other"], "only the customer just written to waits");
  const later = await send({ jobs: [a], log: [letter(7.1)] });
  assert.equal(later.sent.length, 1, "a week on, the next one goes");
  const otherKind = await send({ jobs: [a], log: [{ ...letter(0.2), kind: "job_done_review", stage_key: a.completed_at }] });
  assert.equal(otherKind.sent.length, 1, "another kind of letter does not count");

  const blind = await send({ jobs: [a], fail: (n, op, c) => n === "follow_up_log" && op === "select" && /sent_at/.test(c) ? "planted failure" : null });
  assert.deepEqual([blind.sent.length, blind.body.results[0].skipped, blind.t.follow_up_log], [0, "could not read earlier reminders", []]);
  assert.ok(blind.body.error, "so somebody hears of it");
});

test("it counts toward the daily cap", async () => {
  const w = await send({ jobs: [job("a"), job("b")], settings: { ...SETTINGS, daily_cap: 1 } });
  assert.equal(w.sent.length, 1);
});

test("off, or a database without r113, leaves everything as it was", async () => {
  const { balance_unpaid_enabled: _a, balance_unpaid_days: _b, ...before } = SETTINGS;
  for (const settings of [{ ...SETTINGS, balance_unpaid_enabled: false }, before]) {
    const w = await send({ jobs: [job("a"), job("nothingpaid", { amount_paid: 0 })], settings });
    assert.deepEqual(w.t.follow_up_log.map((r) => [r.job_sync_id, r.kind]), [["nothingpaid", "approved_no_deposit"]]);
    assert.ok(!w.reads.some(([n]) => n === "change_orders"), "nothing extra is read");
  }
});

test("the rule: three letters a week apart, then silence, and both copies agree", () => {
  const done = "2026-10-01T15:00:00.000Z", owed = new Map([["a", 3000]]);
  const s = { ...SETTINGS, review_url: "" };
  const on = (day, over = {}, set = s, o = owed) => {
    const now = new Date(Date.parse(done) + day * 86_400_000), j = job("a", { completed_at: done, quote_approved_at: "2026-09-01T00:00:00Z", ...over });
    const got = server.dueFollowUp(j, set, now, null, o);
    assert.deepEqual(office.dueFollowUp(j, set, now, null, o), got, `day ${day}`);
    return got && `${got.kind}${got.stageKey.slice(done.length)}`;
  };
  const seen = [];
  for (let day = 0; day <= 90; day += 0.5) { const got = on(day); if (got && got !== seen.at(-1)?.[1]) seen.push([day, got]); }
  assert.deepEqual(seen, [[7, "balance_unpaid#1"], [14, "balance_unpaid#2"], [21, "balance_unpaid#3"]]);
  assert.deepEqual([on(60), on(60.5)], ["balance_unpaid#3", null]);
  // The same money is not asked for by two letters.
  assert.deepEqual([on(3, { amount_paid: 0 }), on(8, { amount_paid: 0 }), on(70, { amount_paid: 0 })], [null, "balance_unpaid#1", null]);
  assert.equal(on(8, { amount_paid: 0 }, s, null), "approved_no_deposit", "nobody worked out what is owed: the old rule stands");
  // The review is asked first, once.
  const both = { ...s, job_done_review_enabled: true, review_url: "https://example.test/r" };
  assert.equal(on(8, {}, both), "job_done_review");
  assert.equal(on(8, { review_email_sent_at: done }, both), "balance_unpaid#1");
  for (const k of ["BALANCE_MAX_LETTERS", "BALANCE_EVERY_DAYS", "BALANCE_MAX_AGE_DAYS"]) assert.equal(server[k], office[k], k);
});

// ------------------------------------------------------------------ office --

const at = page.indexOf("const FOLLOW_UP_KIND_DEFS = [");
const KIND_DEFS = new Function(page.slice(at, page.indexOf("\n];", at) + 3) + " return FOLLOW_UP_KIND_DEFS;")();

function panel({ settings = SETTINGS, jobs = [job("a"), job("paid", { amount_paid: 4000 }), job("extra", { amount_paid: 4000 }), job("dispute", { dispute_amount: 5 })], log = [] } = {}) {
  const els = {};
  const scope = { jobs, orders: [order("extra")], FOLLOW_UP_KIND_DEFS: KIND_DEFS, untoldDrawingChanges: () => null,
    $: (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" }), cancelAsks: [], runOutQuotes: new Set(), quoteLastDays: new Map(), d: (x) => new Date(x),
    followUpSettings: settings, followUpSettingsReadFailed: false, followUpLog: log, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS,
    canEdit: () => true, esc: String, tr: (k, ...a) => [k, ...a].join(":"), setT() {}, jobBySync: (id) => ({ customer_name: `<${id}>` }),
    fuKindLabel: (k) => k, dateLocale: () => "en-US", dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps, countSentToday: office.countSentToday,
    balanceWrittenLately: office.balanceWrittenLately, installReminderKeys: office.installReminderKeys };
  const real = ["netPaid", "balanceOf", "stillOwed", "stampMs", "anchoredTotalOf", "billableTotalOf", "anchorOrdersOf", "owedOnFinishedJobs", "renderFollowUps"];
  new Function(...Object.keys(scope), real.map(fn).join("\n") + "\nrenderFollowUps();")(...Object.values(scope));
  const rows = els.fuRulesRows.innerHTML, mine = rows.indexOf('data-fu-enabled="balance_unpaid"');
  return { mine: mine < 0 ? null : rows.slice(mine), listed: [...els.fuPreviewRows.innerHTML.matchAll(/<(\w+)><\/td>/g)].map((m) => m[1]) };
}

test("the office offers the switch, counts who is waiting, and lists the people the sender writes to", async () => {
  const shown = panel();
  assert.match(shown.mine, /^[^>]*checked/);
  assert.match(shown.mine, /fuRuleWaiting:2/);
  const jobs = [job("a"), job("paid", { amount_paid: 4000 }), job("extra", { amount_paid: 4000 }), job("dispute", { dispute_amount: 5 })];
  const w = await send({ jobs, orders: [order("extra")] });
  assert.deepEqual(shown.listed, w.sent.map((m) => m.to[0].split("@")[0]));
  const { balance_unpaid_enabled: _a, balance_unpaid_days: _b, ...before } = SETTINGS;
  assert.equal(panel({ settings: before }).mine, null, "a database without r113 has no switch to offer");
});

test("a letter already sent this week is not listed, and last week's does not hide this week's", () => {
  const a = job("a", { completed_at: days(15) });
  const log = (n, ago) => [{ job_sync_id: "a", kind: "balance_unpaid", stage_key: `${a.completed_at}#${n}`, sent_at: days(ago) }];
  const first = panel({ jobs: [a], log: log(1, 8) });
  assert.deepEqual([first.listed, /fuRuleWaiting:1/.test(first.mine)], [["a"], true]);
  // This week's letter has gone; or last week's went late, two days ago.
  for (const sent of [log(2, 1), log(1, 2)]) {
    const none = panel({ jobs: [a], log: sent });
    assert.deepEqual([none.listed, /fuRuleWaiting:\d/.test(none.mine)], [[], false]);
  }
  assert.match(page, /from\('follow_up_log'\)\s*\.select\('[^']*\bstage_key\b/, "the stage is read with the rest");
});

test("saving says when the database could not keep the setting", async () => {
  const save = async (after) => {
    const said = [], calls = [];
    const scope = { canEdit: () => true, followUpSettings: after, FOLLOW_UP_DEFAULT_SETTINGS: office.DEFAULT_SETTINGS, FOLLOW_UP_KIND_DEFS: KIND_DEFS,
      $: () => ({ value: "1", checked: true }), document: { querySelector: (q) => /balance_unpaid/.test(q) ? { checked: true, value: "10" } : null },
      db: { rpc: async (_n, a) => { calls.push(a.p); return {}; } }, followUpSettingsReadFailed: false, loadFollowUpSettings: async () => {},
      renderFollowUps() {}, tr: (k) => k, msg: (_e, t) => said.push(t) };
    await new Function(...Object.keys(scope), `return (async ${fn("saveFollowUpSettings")})();`)(...Object.values(scope));
    return [calls[0].balance_unpaid_enabled, calls[0].balance_unpaid_days, said];
  };
  assert.deepEqual(await save(SETTINGS), [true, 10, ["fuSavedMsg"]]);
  assert.deepEqual(await save({ enabled: true }), [true, 10, ["fuBalanceUnpaidNotReady"]]);
});

test("r113 saves both settings in all three lists and drops nothing r86 and r49 had", () => {
  const sql = read("supabase_r113_remind_about_an_unpaid_balance.sql"), r86 = read("supabase_r86_tell_the_customer_the_drawing_changed.sql");
  const body = (s) => s.slice(s.indexOf("create or replace function public.set_follow_up_settings"), s.indexOf("$function$;"));
  const b = body(sql);
  const update = b.slice(b.indexOf("on conflict"));
  for (const c of ["balance_unpaid_enabled", "balance_unpaid_days"]) {
    for (const part of [b.slice(b.indexOf("insert into"), b.indexOf("values (")), b.slice(b.indexOf("values ("), b.indexOf("on conflict")), update]) assert.ok(part.includes(c), c);
    assert.ok(update.includes(`follow_up_settings.${c}`), `${c}: an old page that does not send it leaves it alone`);
  }
  const code = (s) => s.split("\n").map((l) => l.replace(/--.*$/, "").trim()).filter(Boolean);
  const mine = new Set(code(b));
  assert.deepEqual(code(body(r86)).filter((l) => !mine.has(l)), []);
  assert.match(sql, /balance_unpaid_enabled boolean not null default false/);
  const kinds = sql.slice(sql.indexOf("check (kind = any"), sql.indexOf("]));"));
  // The install reminder came after r113: r128 makes the list again with it (a745 checks r128 keeps all of r113's).
  const r128 = read("supabase_r128_remind_the_customer_before_the_install_date.sql");
  const r128Kinds = r128.slice(r128.indexOf("check (kind = any"), r128.indexOf("]));"));
  // And the quote-runs-out letter after r128: r131 (a756 checks r131 keeps all of r128's).
  const r131 = read("supabase_r131_tell_the_customer_before_the_quote_runs_out.sql");
  const r131Kinds = r131.slice(r131.indexOf("check (kind = any"), r131.indexOf("]));"));
  for (const k of server.FOLLOW_UP_KINDS) if (k !== "drawing_changed") {
    assert.ok((k === "install_reminder" ? r128Kinds : k === "quote_expiring" ? r131Kinds : kinds).includes(`'${k}'`), k);
  }
});
