// a806: the report takes rent, insurance, trucks and office pay off what the
// installed jobs made (r144, NOT APPLIED). The sums, the box and its save run
// for real, lifted from the page; the SQL is read. No network, no Postgres.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { runningCostShare, leftAfterRunningCosts } from "../website/js/lib/running-costs.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("website/dashboard.html");
const SQL = read("supabase_r144_monthly_running_costs.sql");
const DAY = 864e5, at = (s) => Date.parse(s);

test("a year is twelve months of it, and a report's dates take their share", () => {
  const now = at("2026-12-31T00:00:00Z");
  const year = runningCostShare({ monthly: 1000, from: now - 365.25 * DAY, to: now, now });
  assert.ok(Math.abs(year.cost - 12000) < 40, String(year.cost));
  // December's days are each a 31st of the month (a810; 3043.75 was an average month's 100 a day).
  const week = runningCostShare({ monthly: 3100, from: now - 7 * DAY, to: now, now });
  assert.deepEqual(week, { days: 7, cost: 700 });
});

test("no rent for days that have not come, or before the first job", () => {
  const now = at("2026-12-03T12:00:00Z");
  const share = (o) => runningCostShare({ monthly: 3043.75, now, ...o }).days;
  assert.equal(share({ from: at("2026-12-01T12:00:00Z"), to: at("2026-12-31T12:00:00Z") }), 2);
  assert.equal(share({ from: 0, to: now, first: now - 30 * DAY }), 30, "All time");
  assert.equal(share({ from: now + DAY, to: now + 9 * DAY }), 0);
  assert.equal(share({ from: now - DAY / 24, to: now }), 1, "today counts as a day");
});

test("only jobs installed in the dates pay for them, and a loss is a loss", () => {
  const now = at("2026-12-31T12:00:00Z");
  const base = { from: now - 30 * DAY, to: now, now, monthly: 3100, installed: [{ sync_id: "a" }],
    rows: [{ job_sync_id: "a", projected_profit: "2000.50" }, { job_sync_id: "won-only", projected_profit: 9000 }] };
  assert.deepEqual(leftAfterRunningCosts(base), { days: 30, cost: 3000, made: 2000.5, left: -999.5, jobs: 1 });
  assert.equal(leftAfterRunningCosts({ ...base, installed: [] }).left, -3000, "nothing built still pays the rent");
  for (const monthly of [0, null, undefined]) assert.equal(leftAfterRunningCosts({ ...base, monthly }), null);
});

// ------------------------------------------------------------------ the page
const from = html.indexOf("/* RUNNING COSTS (r144)"), to = html.indexOf("/* END RUNNING COSTS */");
assert.ok(from > 0 && to > from, "the page's running-costs block");
const BLOCK = html.slice(from, to);

function page({ answers = [], typed = "", bad = false, lang = "en", dict } = {}) {
  const asked = [], said = [], els = {};
  const el = (id) => (els[id] ??= { id, value: "", innerHTML: "", disabled: false, addEventListener(k, f) { this["on" + k] = f; }, focus() {} });
  el("bizRunningCosts"); el("bizRunMonthly").value = typed; el("bizRunSave"); el("bizRunMsg");
  let drawn = 0;
  const ctx = vm.createContext({ console: { warn() {} }, profile: { id: "p1" }, esc: String,
    $: (id) => els[id], num: (v) => Number(v) || 0,
    tr: (k, ...a) => { assert.ok(!dict || dict[k], `${lang} ${k}`); return [k, ...a].join("|"); },
    msg: (_id, text, kind) => said.push([text, kind]),
    notANumber: () => { if (bad) said.push(["unreadable", "err"]); return bad; },
    renderBizReport: async () => { drawn++; },
    db: { rpc: async (name, args) => { asked.push([name, args]); const a = answers.shift(); if (a instanceof Error) throw a; return a; } } });
  vm.runInContext(BLOCK + "\nglobalThis.state = runningCosts;", ctx);
  return { ctx, els, asked, said, drawn: () => drawn, run: (code) => vm.runInContext(code, ctx) };
}

test("before r144, or for somebody who may not see money, nothing is drawn and it is asked once", async () => {
  for (const answer of [{ error: { code: "PGRST202" } }, { data: null }]) {
    const p = page({ answers: [answer] });
    await p.run("loadRunningCosts()"); await p.run("loadRunningCosts()");
    p.run("drawRunningCosts()");
    assert.equal(p.asked.length, 1);
    assert.equal(p.els.bizRunningCosts.innerHTML, "");
  }
});

test("a read that failed is asked again at the next report, and never throws", async () => {
  const p = page({ answers: [new Error("offline"), { data: { monthly: 500, may_edit: true } }] });
  await p.run("loadRunningCosts()");
  await p.run("loadRunningCosts()");
  assert.equal(p.ctx.state.state.monthly, 500);
});

test("the owner gets the box with the number in it; a salesperson who sees money gets no box", async () => {
  for (const [may_edit, box] of [[true, true], [false, false]]) {
    const p = page({ answers: [{ data: { monthly: 6400, may_edit } }] });
    await p.run("loadRunningCosts()");
    p.run("drawRunningCosts()");
    assert.equal(p.els.bizRunningCosts.innerHTML.includes('id="bizRunMonthly"'), box);
    if (box) assert.match(p.els.bizRunningCosts.innerHTML, /value="6400"/);
  }
});

test("saving asks the database, draws the report again and says so", async () => {
  const p = page({ typed: "6400.5", answers: [{ data: { monthly: 0, may_edit: true } }, { data: { monthly: 6400.5, may_edit: true } }] });
  await p.run("loadRunningCosts()");
  await p.run("saveRunningCosts()");
  assert.equal(JSON.stringify(p.asked[1]), JSON.stringify(["set_my_running_costs", { p_monthly: 6400.5 }]));
  assert.equal(p.ctx.state.state.monthly, 6400.5);
  assert.equal(p.drawn(), 1);
  assert.deepEqual(p.said.at(-1), ["bizRunSaved", "ok"]);
});

test("what cannot be a monthly amount is refused before anything is sent", async () => {
  for (const o of [{ typed: "-5" }, { typed: "20000000" }, { typed: "", bad: true }]) {
    const p = page({ ...o, answers: [{ data: { monthly: 100, may_edit: true } }] });
    await p.run("loadRunningCosts()");
    await p.run("saveRunningCosts()");
    assert.equal(p.asked.length, 1, JSON.stringify(o));
    assert.equal(p.said.at(-1)[1], "err");
  }
});

test("a save that failed says so, keeps the old number and gives the button back", async () => {
  for (const answer of [{ error: { message: "no" } }, new Error("offline")]) {
    const p = page({ typed: "900", answers: [{ data: { monthly: 100, may_edit: true } }, answer] });
    await p.run("loadRunningCosts()");
    await p.run("saveRunningCosts()");
    assert.deepEqual([p.ctx.state.state.monthly, p.drawn(), p.els.bizRunSave.disabled], [100, 0, false]);
    assert.deepEqual(p.said.at(-1), ["bizRunSaveFailed", "err"]);
  }
});

test("the report leaves it out when it is narrowed to some of the jobs", () => {
  assert.match(html, /const left = \(empId \|\| typeId \|\| statusId \|\| srcId\) \? null\s*: leftAfterRunningCosts\(/);
  assert.match(html, /installed: H\.installed/);
});

test("every sentence is in every language", async () => {
  const keys = [...new Set(html.match(/\bbizRun[A-Z]\w+(?=')/g))].filter((k) => !["bizRunMonthly", "bizRunSave", "bizRunMsg"].includes(k));
  assert.ok(keys.length >= 9, keys.join());
  const seen = [];
  for (const lang of ["en", "es", "fr"]) {
    const dict = (await import(`../website/js/i18n/${lang}.mjs`)).default;
    for (const k of keys) assert.ok(dict[k], `${lang} ${k}`);
    seen.push(dict.bizRunHow);
  }
  assert.equal(new Set(seen).size, 3);
});

test("the SQL: not applied, the table closed, reading and writing each behind its own rule", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /enable row level security;\nrevoke all on public\.company_running_costs from public, anon, authenticated;/);
  const fn = (name) => SQL.slice(SQL.indexOf("create or replace function public." + name), SQL.indexOf("$f$;", SQL.indexOf("function public." + name)));
  assert.match(fn("my_running_costs"), /has_permission\('SEE_MONEY'\)/);
  const set = fn("set_my_running_costs");
  assert.match(set, /r not in \('OWNER', 'MANAGER'\)/);
  assert.match(set, /has_permission\('SEE_MONEY'\)/);
  for (const f of ["my_running_costs", "set_my_running_costs"]) assert.match(fn(f), /security definer set search_path to ''/);
});
