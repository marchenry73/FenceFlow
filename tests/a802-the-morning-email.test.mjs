// The morning email (r143, NOT APPLIED): off until an owner or manager switches
// it on, once a day, to their own login address, silent when there is nothing
// to say. The letter's rules, the real function against stand-ins, and the SQL
// read. No network, no Postgres.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as mail from "../supabase/functions/_shared/morning-email.ts";
import * as deposit from "../supabase/functions/_shared/quote-deposit.ts";
import { permissionFor, SEES_ALL_JOBS_PERMISSIONS } from "../supabase/functions/_shared/job-push.ts";
import { isSandbox } from "../supabase/functions/_shared/sandbox.ts";
import { siteDays } from "../website/js/lib/crew-days-off.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const FN = read("supabase/functions/morning-email/index.ts");
const SQL = read("supabase_r143_the_morning_email.sql");
const { morningFacts, buildMorningEmail, nothingToSay } = mail;

const NY = "America/New_York";
const NOW = new Date("2026-12-29T11:05:00Z"); // 6:05 in New York
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
let n = 0;
const job = (over = {}) => ({ id: ++n, sync_id: "j" + n, status: "DRAFT", customer_name: "Pat " + n, address: n + " Test St",
  created_at: ago(40), ...over });
const facts = (jobs, over = {}) => morningFacts(jobs, { now: NOW, timeZone: NY, seesMoney: true, ...over });
const names = (lines) => lines.map((l) => l.name);

test("today is the reader's day: tonight's late start counts, tomorrow's does not", () => {
  const f = facts([
    job({ customer_name: "Early", status: "ACCEPTED", scheduled_date: "2026-12-29T13:00:00Z", assigned_employee_sync_id: "E-1" }),
    job({ customer_name: "Late", status: "ACCEPTED", scheduled_date: "2026-12-30T04:30:00Z" }), // 23:30 on the 29th
    job({ customer_name: "Tomorrow", status: "ACCEPTED", scheduled_date: "2026-12-30T13:00:00Z" }),
    job({ customer_name: "Off", status: "ACCEPTED", scheduled_date: "2026-12-29T13:00:00Z", cancelled_at: ago(1) }),
  ], { crewNames: new Map([["e-1", "Ana"]]) });
  assert.deepEqual(names(f.today), ["Early", "Late"]);
  assert.deepEqual(f.today.map((l) => l.crew), ["Ana", ""]);
});

test("a job of several days is on every one of them, by the calendar's own rule", () => {
  for (const start of ["2026-12-26", "2026-12-27", "2026-12-28", "2027-02-27"]) for (const hours of [null, 0, 8, 8.5, "24", 60, 900]) {
    assert.deepEqual(mail.siteDays(start, hours), siteDays(start, hours), `${start} ${hours}`);
  }
  const at = (day, over) => job({ status: "ACCEPTED", scheduled_date: day + "T13:00:00Z", estimated_duration_hours: 24, ...over });
  const f = facts([
    at("2026-12-29", { customer_name: "Starts" }), at("2026-12-26", { customer_name: "Ends" }), // Sat, Mon, Tue
    at("2026-12-25"), at("2026-12-28", { status: "COMPLETED" }), at("2026-12-28", { estimated_duration_hours: 8 }), // all over
    at("2026-12-28", { cancelled_at: ago(1) }), at("2026-12-29", { customer_name: "Short", estimated_duration_hours: null }),
  ]);
  assert.deepEqual(f.today.map((l) => [l.name, l.part]),
    [["Ends", { day: 3, of: 3 }], ["Starts", { day: 1, of: 3 }], ["Short", undefined]]);
  const say = (lang) => buildMorningEmail(f, { lang, companyName: "T", now: NOW, timeZone: NY, officeUrl: "https://example.com/" }).text;
  assert.match(say("en"), /day 3 of 3/);
  assert.match(say("es"), /día 3 de 3/);
  assert.match(say("fr"), /jour 3 sur 3/);
});

test("a website request is listed until somebody answers it, and not for ever", () => {
  const web = { referral_source: "Website", created_at: ago(2) };
  const f = facts([job({ ...web, customer_name: "Waiting" }), job({ ...web, first_contact_at: ago(1) }), job({ ...web, quote_sent_at: ago(1), status: "SENT" }),
    job({ ...web, created_at: ago(20) }), job({ created_at: ago(2) })]);
  assert.deepEqual(names(f.requests), ["Waiting"]);
  assert.equal(f.requests[0].days, 2);
});

test("agreed with no day: any kind of yes, but not one a drawing change took back", () => {
  const f = facts([
    job({ customer_name: "Online", status: "SENT", quote_approved_at: ago(5) }), job({ customer_name: "Signed", signed_at: ago(9) }),
    job({ customer_name: "Told", status: "ACCEPTED" }), job({ status: "ACCEPTED", reapproval_required_at: ago(1) }),
    job({ status: "COMPLETED", signed_at: ago(9) }), job({ status: "ACCEPTED", scheduled_date: ago(-9) }),
  ]);
  assert.deepEqual(names(f.unscheduled), ["Signed", "Online", "Told"]);
});

test("quotes: three days since the last send, not run out, one line for a Good/Better/Best", () => {
  const sent = (d, over) => job({ status: "SENT", quote_sent_at: ago(d), quote_last_sent_at: ago(d), ...over });
  const f = facts([
    sent(5, { customer_name: "Ana", address: "1 Elm", quote_viewed_at: ago(4) }), sent(5, { customer_name: "ana", address: "1 elm" }),
    sent(2), sent(45), sent(10, { quote_last_sent_at: ago(1) }), sent(9, { customer_name: "Old" }), sent(9, { status: "DECLINED" }),
    sent(9, { quote_approved_at: ago(1), scheduled_date: ago(-3) }),
  ]);
  assert.deepEqual(f.quotes.map((l) => [l.name, l.days, l.opened]), [["Old", 9, false], ["Ana", 5, true]]);
});

test("money is the agreed price less what was paid, and only for who may see money", () => {
  const jobs = [job({ customer_name: "Owes", status: "COMPLETED", signed_at: ago(9), accepted_total: 5000, contract_total: 200, amount_paid: 1000 }),
    job({ status: "COMPLETED", contract_total: 100, amount_paid: 100 })];
  const f = facts(jobs, { orders: [{ job_sync_id: jobs[0].sync_id, additional_cost: 250, signed_at: ago(3) }] });
  assert.deepEqual([names(f.owed), f.owed[0].owed, f.owedTotal], [["Owes"], 4250, 4250]);
  assert.ok(nothingToSay(facts(jobs, { seesMoney: false })));
});

test("money her bank took back is marked as in dispute until it is decided", () => {
  const taken = { status: "COMPLETED", contract_total: 3000, amount_paid: 3000, refunded_amount: 3000, dispute_opened_at: ago(3) };
  const f = facts([job({ ...taken, customer_name: "Open" }), job({ ...taken, customer_name: "Lost", dispute_closed_at: ago(1) })]);
  assert.deepEqual(f.owed.map((l) => [l.name, l.owed, !!l.disputed]), [["Open", 3000, true], ["Lost", 3000, false]]);
  for (const [lang, words] of [["en", "card payment in dispute"], ["es", "pago con tarjeta en disputa"], ["fr", "paiement par carte contesté"]]) {
    const { text } = buildMorningEmail(f, { lang, companyName: "T", now: NOW, timeZone: NY, officeUrl: "https://example.com/" });
    assert.equal(text.split(words).length, 2, lang);
  }
  for (const c of ["dispute_opened_at", "dispute_closed_at"]) assert.ok(mail.MORNING_JOB_COLUMNS.includes(c));
});

test("the letter: every language, six lines and a count, nothing of a stranger's left as markup", () => {
  const many = Array.from({ length: 8 }, () => job({ status: "ACCEPTED", scheduled_date: NOW.toISOString() }));
  const evil = job({ referral_source: "Website", created_at: ago(1), customer_name: "<b>x</b>\nBcc: a", address: "" });
  const f = facts([...many, evil, job({ status: "COMPLETED", contract_total: 1234.5 })]);
  const at = { companyName: "TESTONLY Fence", now: NOW, timeZone: NY, officeUrl: "https://example.com/dashboard.html" };
  const said = {};
  for (const lang of ["en", "es", "fr"]) {
    const m = buildMorningEmail(f, { ...at, lang });
    said[lang] = m;
    assert.match(m.subject, /8 /);
    assert.doesNotMatch(m.subject + m.text + m.html, /undefined|NaN|\[object/);
    assert.match(m.html, /&lt;b&gt;x&lt;\/b&gt; Bcc: a/);
    assert.doesNotMatch(m.html, /<b>x/);
    assert.match(m.text, /\$1,234\.50/);
    assert.equal(m.html.match(/<li/g).length, 7 + 1 + 1, "six and 'more', one request, one owed");
  }
  assert.match(said.en.text, /and 2 more/);
  assert.match(said.en.subject, /^Tuesday, December 29: 8 jobs today$/);
  assert.equal(new Set(Object.values(said).map((m) => m.text)).size, 3);
  const quiet = buildMorningEmail(facts([evil]), { ...at, lang: "en" });
  assert.match(quiet.subject, /no jobs today/);
  assert.match(quiet.text, /Nothing is booked for today/);
});

/* ---- the function ---- */

const DUE = (id, over = {}) => ({ profile_id: id, company_id: "co-1", timezone: NY, lang: "en", day: "2026-12-29", was: null, ...over });
function server({ due = [[DUE("p1")]], profiles = {}, jobs, answers = [], fail = () => false, allowed = true, sandbox = false, door = true, reads = [] } = {}) {
  jobs ??= [job({ status: "ACCEPTED", scheduled_date: new Date().toISOString() })];
  const sent = [], back = [];
  const env = { SUPABASE_URL: "https://p.test", SUPABASE_SERVICE_ROLE_KEY: "k", MAIL_API_KEY: "made_up", MAIL_FROM: "a@example.com" };
  const rows = (t) => t === "jobs" ? jobs : [];
  const db = {
    rpc: async (name) => name === "morning_email_door_ok" ? { data: door, error: null }
      : name === "company_allowed" ? { data: allowed, error: null }
      : { data: due.shift() ?? [], error: null },
    auth: { admin: { getUserById: async (id) => ({ data: { user: { email: id + "@example.org" } }, error: null }) } },
    from: (t) => {
      let id = null, patch = null, cols = "";
      const q = {
        select: (c) => { cols = c; reads.push([t, c]); return q; }, is: () => q, order: () => q,
        eq: (k, v) => { if (k === "id" || k === "profile_id") id = v; return q; },
        update: (p) => { patch = p; return q; },
        then: (ok) => { if (patch) back.push([id, patch.last_day]); ok({ error: null }); },
        range: async (from) => fail(t, id) ? { data: null, error: { message: "timeout" } } : { data: from ? [] : rows(t), error: null },
        maybeSingle: async () => fail(t, id) ? { data: null, error: { message: "timeout" } }
          : { data: t === "profiles" ? { company_id: "co-1", role: "OWNER", permission_overrides: "", ...profiles[id] }
            : { name: "TESTONLY Fence", is_sandbox: sandbox }, error: null },
      };
      return q;
    },
  };
  let handler;
  const deps = { ...mail, ...deposit, permissionFor, SEES_ALL_JOBS_PERMISSIONS, isSandbox, createClient: () => db, console: { error() {}, log() {} },
    Deno: { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, setTimeout: (f) => f(),
    fetch: async (_u, init) => {
      const a = answers.shift() ?? 200;
      if (a instanceof Error) throw a;
      sent.push({ key: init.headers["Idempotency-Key"], ...JSON.parse(init.body) });
      return new Response("{}", { status: a });
    } };
  const js = stripTypeScriptTypes(FN).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, "");
  new Function(...Object.keys(deps), js)(...Object.values(deps));
  const run = async () => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-morning": "s" }, body: "{}" }));
    return { status: r.status, body: await r.json() };
  };
  return { run, sent, back, reads };
}

test("one letter to the person's own login address, under a key for that day", async () => {
  const s = server();
  assert.deepEqual(await s.run(), { status: 200, body: { ok: true, sent: 1, nothing: 0, skipped: 0, handed_back: 0 } });
  assert.deepEqual([s.sent[0].to, s.sent[0].key], [["p1@example.org"], "morning-p1-2026-12-29"]);
  assert.deepEqual(s.back, []);
});

test("nobody gets one who should not: wrong door, crew, moved company, lapsed or sandbox company, an empty day", async () => {
  const shut = server({ door: false });
  assert.equal((await shut.run()).status, 401);
  for (const s of [server({ profiles: { p1: { role: "CREW" } } }), server({ profiles: { p1: { role: "SALES" } } }), server({ profiles: { p1: { company_id: "co-2" } } }),
    server({ allowed: false }), server({ allowed: null }), server({ sandbox: true })]) {
    assert.equal((await s.run()).body.skipped, 1);
    assert.equal(s.sent.length, 0);
  }
  const empty = server({ jobs: [] });
  assert.equal((await empty.run()).body.nothing, 1);
  assert.equal(empty.sent.length + shut.sent.length, 0);
});

test("a manager whose money was taken away: no price is even read", async () => {
  const s = server({ profiles: { p1: { role: "MANAGER", permission_overrides: "-SEE_MONEY" } } });
  await s.run();
  assert.equal(s.sent.length, 1);
  assert.ok(!s.reads.some(([t, c]) => t === "change_orders" || (t === "jobs" && /contract_total, refunded/.test(c))));
});

test("a manager kept to their own jobs gets no letter naming everybody's, and no job is read", async () => {
  const s = server({ profiles: { p1: { role: "MANAGER", permission_overrides: "-SEE_MONEY,-EDIT_JOBS,-SCHEDULE_AND_ASSIGN" } } });
  assert.equal((await s.run()).body.skipped, 1);
  assert.equal(s.sent.length, 0);
  assert.ok(!s.reads.some(([t]) => t === "jobs"));
  // Control: one of the three is enough, as sees_all_jobs() has it.
  const one = server({ profiles: { p1: { role: "MANAGER", permission_overrides: "-SEE_MONEY,-EDIT_JOBS" } } });
  await one.run();
  assert.equal(one.sent.length, 1);
  const set = SQL.slice(SQL.indexOf("function public.set_my_morning_email"), SQL.indexOf("function private.morning_email_due"));
  assert.match(set, /or not coalesce\(public\.sees_all_jobs\(\), false\)/);
  assert.ok(set.indexOf("delete from public.morning_emails") < set.indexOf("r not in ('OWNER', 'MANAGER')"), "off is not refused to anybody");
  assert.match(SQL.slice(SQL.indexOf("function public.my_morning_email"), SQL.indexOf("function public.set_my_morning_email")),
    /when not coalesce\(public\.sees_all_jobs\(\), false\) then null/);
});

test("a read that failed hands the day back and the others still get theirs", async () => {
  const s = server({ due: [[DUE("p1", { was: "2026-12-28" }), DUE("p2")]], fail: (t, id) => t === "profiles" && id === "p1" });
  const r = await s.run();
  assert.deepEqual([r.status, r.body.sent, r.body.handed_back], [200, 1, 1]);
  assert.deepEqual(s.back, [["p1", "2026-12-28"]]);
});

test("the provider refuses the lot (429, a bad key): stop, and everybody not written to is handed back", async () => {
  for (const code of [429, 401]) {
    const s = server({ due: [[DUE("p1"), DUE("p2"), DUE("p3")]], answers: [200, code] });
    const r = await s.run();
    assert.deepEqual([r.status, r.body.sent], [502, 1]);
    assert.deepEqual(s.back.map(([id]) => id), ["p2", "p3"]);
  }
});

test("a letter that may have gone is not sent twice; only the ones after it are handed back", async () => {
  for (const a of [500, new Error("timeout")]) {
    const s = server({ due: [[DUE("p1"), DUE("p2")]], answers: [a] });
    assert.equal((await s.run()).status, 502);
    assert.deepEqual(s.back.map(([id]) => id), ["p2"]);
  }
});

/* ---- the office's switch ---- */

function office(answers) {
  const PAGE = read("website/dashboard.html");
  const at = PAGE.indexOf("const morningEmail = {");
  const src = PAGE.slice(at, PAGE.indexOf("\nfunction renderAlertPrefs(){", at));
  const els = {}, asked = [];
  const $ = (id) => (els[id] ||= { innerHTML: "", value: "7", addEventListener(_e, f) { this.change = f; } });
  const db = { rpc: async (name, args) => { asked.push([name, args]); const a = answers.shift(); if (a instanceof Error) throw a; return a; } };
  const api = new Function("$", "db", "profile", "tr", "esc", "dateLocale", "LANG", "console",
    src + "\nreturn { draw: renderMorningEmail, box: () => $('morningEmailBox').innerHTML };")(
    $, db, { id: "p1" }, (k) => k, (s) => String(s), () => "en-US", "es", { warn() {} });
  return { ...api, $, asked };
}
const settle = () => new Promise((r) => setImmediate(r));

test("the switch: asked once, saved with this browser's zone and the office's language", async () => {
  const o = office([{ data: { on: false, hour: 6 } }, { data: { on: true, hour: 7 } }]);
  o.draw(); await settle(); o.draw(); await settle();
  assert.equal(o.asked.length, 1, "one read, however often Settings is drawn");
  assert.doesNotMatch(o.box(), /checked/);
  o.$("morningEmailOn").change({ target: { checked: true } }); await settle();
  assert.deepEqual(o.asked[1], ["set_my_morning_email", { p_on: true, p_hour: 7,
    p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_lang: "es" }]);
  assert.match(o.box(), /checked/);
  assert.match(o.box(), /morningEmailIsOn/);
});

test("the switch: not for them, or no r143 yet, draws nothing; a save that failed goes back and says so", async () => {
  for (const a of [{ data: null, error: null }, { error: { code: "PGRST202" } }]) {
    const o = office([a]);
    o.draw(); await settle(); o.draw();
    assert.equal(o.box(), "");
    assert.equal(o.asked.length, 1);
  }
  const f = office([{ data: { on: false, hour: 6 } }, new Error("offline")]);
  f.draw(); await settle();
  f.$("morningEmailOn").change({ target: { checked: true } }); await settle();
  assert.doesNotMatch(f.box(), /checked|disabled/);
  assert.match(f.box(), /alertPrefSaveFailed/);
});

/* ---- the SQL ---- */

test("r143: own row only, owner and managers only, claimed and marked in one statement", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /enable row level security/);
  assert.doesNotMatch(SQL, /create policy/);
  const set = SQL.slice(SQL.indexOf("function public.set_my_morning_email"), SQL.indexOf("function private.morning_email_due"));
  assert.match(set, /r not in \('OWNER', 'MANAGER'\)/);
  assert.match(set, /delete from public\.morning_emails where profile_id = auth\.uid\(\)/);
  assert.match(SQL, /for update skip locked/);
  assert.match(SQL, /revoke all\s+on function public\.claim_morning_emails\(integer\) from public, anon, authenticated/);
  assert.match(SQL, /'x-fenceflow-morning', s\)/);
  assert.match(FN, /headers\.get\("x-fenceflow-morning"\)/);
  assert.match(read("supabase/config.toml"), /\[functions\.morning-email\]\s+verify_jwt = false/);
});
