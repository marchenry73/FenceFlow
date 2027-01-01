// One timeout on the jobs read drew "No jobs yet", "$0.00 still owed" and "All
// clear", with nothing to say the read had failed, and emptied a working screen
// when it happened on the reload that follows a save. The QuickBooks and
// payroll files were made from whatever had arrived. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a649-a-failed-load-is-said-and-never-exported.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab, grabConstLine, src } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const FAILED = { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } };
const REFUSED = { data: null, error: { message: "permission denied", code: "42501" } };

// ---- the lists ------------------------------------------------------------
// The stretch of loadAll that turns fifteen answers into the page's lists.
const all = grab("loadAll");
const stretch = all.slice(all.indexOf("  loadWarnings = [];"), all.indexOf("  timesFullyLoaded = false;"));
const LISTS = { jobs: "j", runs: "r", items: "i", expenses: "x", punch: "p", orders: "o", times: "tm",
  catalog: "c", tiers: "ti", payments: "pay" };

async function reload(answers, held = {}, away = { data: [], error: null }) {
  const ok = { data: [], error: null };
  const strip = { textContent: "", classList: { add() { strip.on = true; }, remove() { strip.on = false; } } };
  const vars = ["e", "mf", "se", "fc", "fjp", ...Object.values(LISTS)];
  const had = { allJobsLoaded: held.jobs || [], declinedAway: held.declinedAway || [], ...Object.fromEntries(Object.keys(LISTS).map((k) => [k, held[k] || []])) };
  // goneCrewLoad and payUnread: who was taken off the crew, and whether the crew's pay could be asked (a823).
  const body = `const goneCrewLoad = Promise.resolve({ data: [], error: null }), payUnread = false;
    let loadWarnings = ["lwOldTimes"], fieldChanges, failedJobPayments, manufacturers, stageEvents, cancelAsks, quoteDeclines;
    ${Object.keys(had).map((k) => `let ${k} = had.${k};`).join("\n")}
    ${grabConstLine("readFailed")}
    ${grab("noteLoad")} ${grab("renderLoadWarnings")}
    return (async () => { ${stretch}
      return { loadWarnings, declinedAway, ${Object.keys(LISTS).join(",")} }; })();`;
  const out = await new Function("had", "crewAccessLoad", "cancelAsksLoad", "quoteDeclinesLoad", "lostReasonsLoad", "crewHoldsLoad", "declinedAwayLoad", "optionMarksLoad", "visibleJobs", "profile",
    "showTestPref", "$", "tr", ...vars, body)(had, ok, ok, ok, ok, ok, away, undefined /* the jobs list's option marks (a759): settles to nothing */, (x) => x, null, () => false, () => strip,
    (k) => DICT.en[k] ?? k, ...vars.map((v) => answers[v] || ok));
  return { ...out, strip };
}

test("every main list that fails is named, and keeps what it held", async () => {
  for (const [list, v] of Object.entries(LISTS)) {
    const r = await reload({ [v]: FAILED }, { [list]: [{ id: 7 }] });
    assert.equal(r.loadWarnings.length, 1, list);
    assert.deepEqual(r[list], [{ id: 7 }], `${list} was emptied by a failed reload`);
    assert.equal(r.strip.on, true, list);
    assert.ok(r.strip.textContent.includes(DICT.en[r.loadWarnings[0]]), list);
  }
});

test("the declined quotes in the trash (a693): a failed read is named and keeps what it held", async () => {
  const r = await reload({}, { declinedAway: [{ id: 9 }] }, FAILED);
  assert.deepEqual([r.declinedAway, r.loadWarnings], [[{ id: 9 }], ["lwDeclinedAway"]]);
  assert.ok(r.strip.textContent.includes(DICT.en.lwDeclinedAway));
  const fine = await reload({}, { declinedAway: [{ id: 9 }] }, { data: [{ id: 4 }], error: null });
  assert.deepEqual([fine.declinedAway, fine.loadWarnings], [[{ id: 4 }], []]);
});

test("a list that really is empty is empty, and nothing is said", async () => {
  const r = await reload({}, { jobs: [{ id: 7 }], payments: [{ id: 7 }] });
  assert.deepEqual([r.jobs, r.payments, r.loadWarnings], [[], [], []]);
  assert.equal(r.strip.on, false);
});

test("refused is not failed: no warning every time for somebody without the permission", async () => {
  const r = await reload({ pay: REFUSED }, { payments: [{ id: 7 }] });
  assert.deepEqual([r.payments, r.loadWarnings], [[], []]);
});

test("with no jobs at all the strip says no figure is real", async () => {
  assert.equal((await reload({ j: FAILED })).strip.textContent, DICT.en.loadJobsFailed);
  assert.notEqual((await reload({ j: FAILED }, { jobs: [{ id: 7 }] })).strip.textContent, DICT.en.loadJobsFailed);
});

test("an empty screen is good news only when everything arrived", () => {
  const key = (w) => new Function("loadWarnings", `${grabConstLine("allClearKey")} return allClearKey();`)(w);
  assert.equal(key([]), "alertAllClearMsg");
  assert.equal(key(["lwJobs"]), "alertAllClearUnsure");
  assert.match(grab("renderJobs"), /loadWarnings\.includes\('lwJobs'\) \? 'loadJobsFailed' : 'jobsEmptyNone'/);
  assert.doesNotMatch(src, /tr\('alertAllClearMsg'\)/, "said without asking whether it is known");
  assert.match(src, /: loadWarnings\.length \? '<div class="a"><span>'[^\n]*alertAllClearUnsure/, 'the Reports page too');
});

// ---- the older rows -------------------------------------------------------
for (const [fn, key, list] of [["ensureFullTimes", "lwOldTimes", "times"], ["ensureFullPayments", "lwOldPayments", "payments"]]) {
  test(`${fn} says when it could not, and takes it back once it could`, async () => {
    let answer = FAILED, asked = 0;
    const q = { select: () => q, is: () => q, order: () => q, range: () => { asked++; return Promise.resolve(answer); } };
    const p = load([fn, fn.replace("ensure", "read"), "noteLoad"], { db: { from: () => q }, timesTable: "t", jobs: [{ sync_id: "J" }], allJobsLoaded: [{ sync_id: "J" }], shiftsOffJobs: () => [], renderLoadWarnings() {}, console: { error() {} } },
      `let timesOffJobs = [], loadWarnings = [], timesFullyLoaded = false, paymentsFullyLoaded = false, fullTimesRead = null, fullPaymentsRead = null, times = [1], payments = [1];`,
      { warnings: "() => loadWarnings", rows: `() => ${list}` });
    assert.equal(await p[fn](), false);
    assert.equal(await p[fn](), false);
    assert.deepEqual(p.warnings(), [key], "said once");
    assert.deepEqual(p.rows(), [1], "what was there stays");
    answer = { data: [{ job_sync_id: "J" }], error: null };
    const before = asked;
    assert.deepEqual(await Promise.all([p[fn](), p[fn]()]), [true, true]);
    assert.equal(asked, before + 1, "two screens, one read, one answer");
    assert.deepEqual(p.warnings(), []);
    assert.equal(await p[fn](), true, "not read twice");
  });
}

// ---- the files ------------------------------------------------------------
async function quickbooks(full, loadWarnings) {
  const files = [], said = [];
  await load(["exportQuickBooks"], { jobs: [], payments: [], loadWarnings, ensureFullPayments: async () => full, owedAgainstOf: () => 0,
    jobBySync: () => null, downloadCsv: (n) => files.push(n), msg: (_i, t, k) => said.push([t, k]), tr: (k) => k }).exportQuickBooks();
  return { files, said };
}

test("QuickBooks gets no file made from part of the payments", async () => {
  for (const r of [await quickbooks(false, []), await quickbooks(true, ["lwJobs"]), await quickbooks(true, ["lwPayments"]), await quickbooks(true, ["lwItems"])])
    assert.deepEqual(r, { files: [], said: [["exportShort", "err"]] });
  assert.equal((await quickbooks(true, [])).files.length, 3, "control: it does export");
  assert.equal((await quickbooks(true, ["lwSuppliers"])).files.length, 3, "a list it does not use stops nothing");
});

test("payroll gets no file made from part of the hours", () => {
  const a = src.indexOf("$('exportPayroll').addEventListener");
  const body = src.slice(a, src.indexOf("downloadCsv('payroll.csv'", a));
  const guard = body.indexOf("tr('exportShort')");
  assert.ok(guard > 0 && guard < body.indexOf("const inWindow"), "asked before any pay is worked out");
  for (const k of ["lwJobs", "lwRuns", "lwTimes", "lwOldTimes"]) assert.ok(body.slice(0, guard).includes(`'${k}'`), k);
  assert.doesNotMatch(body, /'No approved shifts/, "that sentence was English in every language");
});

test("every word the strip can print exists in every language", () => {
  const keys = new Set([...src.matchAll(/'(lw[A-Z]\w+)'/g)].map((m) => m[1]));
  assert.ok(keys.size >= 21, `only ${keys.size} found`);
  for (const l of ["en", "es", "fr"])
    for (const k of [...keys, "loadWarningPrefix", "loadWarningRetry", "loadJobsFailed", "exportShort", "payrollNothing", "alertAllClearUnsure"])
      assert.ok(DICT[l][k], `${l}.${k}`);
});
