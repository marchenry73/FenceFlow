// a730: the office sees the crew's checklists (walkthrough with the customer,
// install, final walkthrough). Found open by the 23 Dec inventory: the phone
// syncs job_steps and nothing in website/ read the table.
//
// js/lib/job-steps.mjs runs against a fake database; the job sheet's paint is
// run for real in a vm with the page's own tr(); the wiring is read as text.
// Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  STEP_KINDS, shippedStepText, stepText, jobStepGroups, readJobSteps, JOB_STEP_COLUMNS,
} from "../website/js/lib/job-steps.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const DICT = {};
for (const lang of ["en", "es", "fr"]) DICT[lang] = (await import(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url))).default;

const phoneSteps = (lang) => {
  const xml = read(`app/src/main/res/values${lang === "en" ? "" : "-" + lang}/strings_steps.xml`);
  const out = {};
  for (const m of xml.matchAll(/<string name="step_(\w+)">([^<]*)<\/string>/g))
    out[m[1]] = m[2].replace(/\\'/g, "'").replace(/&amp;/g, "&");
  return out;
};

test("every shipped step reads as the phone's own words, in en, es and fr", () => {
  const keys = Object.keys(phoneSteps("en"));
  assert.equal(keys.length, 25);
  // The keys the phone seeds with (DefaultJobSteps.kt) are the resource names.
  const seeds = [...read("app/src/main/java/com/fenceestimator/app/data/DefaultJobSteps.kt")
    .matchAll(/Step\(\s*"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...seeds].sort(), [...keys].sort());
  for (const lang of ["en", "es", "fr"]) {
    const phone = phoneSteps(lang);
    assert.equal(Object.keys(phone).length, 25, lang);
    for (const k of keys) assert.equal(shippedStepText(k, lang), phone[k], `${lang} ${k}`);
  }
  assert.equal(shippedStepText("in_dig_post_holes", "de"), "Dig post holes", "an unknown language is English");
  assert.equal(shippedStepText("nope", "en"), null);
  assert.equal(shippedStepText("toString", "en"), null, "no prototype names");
  assert.equal(shippedStepText(null, "en"), null);
});

test("stepText: the shipped words for a known key, else the crew's text as written", () => {
  assert.equal(stepText({ step_key: "in_dig_post_holes", description: "Excave los hoyos" }, "en"), "Dig post holes");
  assert.equal(stepText({ step_key: "in_dig_post_holes", description: "Dig post holes" }, "fr"), "Creusez les trous de poteaux");
  assert.equal(stepText({ step_key: null, description: "  Move the dog\u0007 kennel  " }, "es"), "Move the dog kennel");
  assert.equal(stepText({ step_key: "unknown_key", description: "Our own step" }, "fr"), "Our own step", "a key the app does not know is not guessed at");
  assert.equal(stepText({ description: "a‮b" }, "en"), "a b", "no bidi override reaches the office");
  assert.equal(stepText({ description: "x".repeat(900) }, "en").length, 500);
  assert.equal(stepText(null, "en"), "");
});

test("jobStepGroups: the crew's order, counts, days, and the customer's checks", () => {
  const rows = [
    { kind: "INSTALL", step_key: "in_set_posts_concrete", sort_order: 3, checked: false },
    { kind: "WALKTHROUGH", step_key: "wt_walk_fence_line", sort_order: 0, checked: true,
      completed_at: "2026-12-20T15:00:00Z", verified_with_customer: true },
    { kind: "INSTALL", step_key: "in_dig_post_holes", sort_order: 2, checked: true, completed_at: "2026-12-21T09:00:00Z" },
    { kind: "FINAL_WALKTHROUGH", step_key: null, description: "Hand over the gate keys", sort_order: 9, checked: false },
    { kind: "INSTALL", step_key: "in_verify_property_line", sort_order: 0, checked: true, completed_at: "garbage" },
  ];
  const g = jobStepGroups(rows, "en");
  assert.deepEqual(g.map((x) => x.kind), STEP_KINDS);
  assert.deepEqual(g.map((x) => [x.done, x.total]), [[1, 1], [2, 3], [0, 1]]);
  assert.deepEqual(g[1].steps.map((s) => s.text), ["Verify property line before digging", "Dig post holes", "Set posts and concrete"]);
  assert.equal(g[0].steps[0].withCustomer, true);
  assert.equal(g[0].steps[0].at.toISOString(), "2026-12-20T15:00:00.000Z");
  assert.equal(g[1].steps[0].done, true);
  assert.equal(g[1].steps[0].at, null, "ticked with no readable day: done, no day");
  assert.equal(g[1].steps[2].at, null);
  assert.equal(g[2].steps[0].text, "Hand over the gate keys");

  assert.deepEqual(jobStepGroups([], "en"), []);
  assert.deepEqual(jobStepGroups(null, "en"), []);
  const only = jobStepGroups([{ kind: "FINAL_WALKTHROUGH", step_key: "fw_check_gates" }], "es");
  assert.deepEqual(only.map((x) => x.kind), ["FINAL_WALKTHROUGH"], "an empty list is left out");
  assert.equal(only[0].steps[0].text, "Verifique que cada portón abra, cierre y trabe bien");
  assert.equal(jobStepGroups([{ kind: "WHATEVER", description: "x" }], "en")[0].kind, "INSTALL", "the phone's rule for an unknown kind");
  assert.equal(jobStepGroups([{ kind: "INSTALL", description: "x", checked: "true" }], "en")[0].done, 0, "only a real true is a tick");
  assert.deepEqual(jobStepGroups([{ kind: "INSTALL", description: "   " }, 7, null], "en"), [], "nothing to say, nothing shown");
});

test("a job two old phones both seeded: one row per shipped step, ticked when any copy was", () => {
  const rows = [
    { kind: "WALKTHROUGH", step_key: "wt_gate_locations", sort_order: 1, checked: false },
    { kind: "WALKTHROUGH", step_key: "wt_gate_locations", sort_order: 1, checked: true, completed_at: "2026-12-22T10:00:00Z" },
    { kind: "WALKTHROUGH", step_key: "wt_gate_locations", sort_order: 1, checked: true, completed_at: "2026-12-21T10:00:00Z", verified_with_customer: true },
    { kind: "FINAL_WALKTHROUGH", step_key: "wt_gate_locations", sort_order: 0, checked: false },
    { kind: "INSTALL", description: "Same words", sort_order: 0 },
    { kind: "INSTALL", description: "Same words", sort_order: 1 },
  ];
  const g = jobStepGroups(rows, "en");
  assert.equal(g[0].total, 1);
  assert.equal(g[0].done, 1);
  assert.equal(g[0].steps[0].at.toISOString(), "2026-12-21T10:00:00.000Z", "the earliest tick is its day");
  assert.equal(g[0].steps[0].withCustomer, true);
  assert.equal(g.find((x) => x.kind === "FINAL_WALKTHROUGH").total, 1, "the same key in another list is its own step");
  assert.equal(g.find((x) => x.kind === "INSTALL").total, 2, "hand-typed rows are all shown");
});

function fakeDb(rows, opts = {}) {
  const calls = [];
  return {
    calls,
    from(tb) {
      calls.push(["from", tb]);
      const filters = [];
      const api = {
        select(c) { calls.push(["select", c]); return api; },
        eq(k, v) { calls.push(["eq", k, v]); filters.push((r) => r[k] === v); return api; },
        is(k, v) { calls.push(["is", k, v]); filters.push((r) => (r[k] ?? null) === v); return api; },
        order(k, o) { calls.push(["order", k, o]); return api; },
        then(a, b) {
          const run = async () => {
            if (opts.throws) throw new Error(opts.throws);
            if (opts.error) return { data: null, error: { message: opts.error } };
            return { data: opts.nullData ? null : rows.filter((r) => filters.every((f) => f(r))), error: null };
          };
          return run().then(a, b);
        },
      };
      return api;
    },
  };
}

test("readJobSteps reads one job's live rows; a failed read throws", async () => {
  const rows = [{ job_sync_id: "J1", kind: "INSTALL" }, { job_sync_id: "J1", deleted_at: "2026-12-01", kind: "INSTALL" },
    { job_sync_id: "J2", kind: "INSTALL" }];
  const db = fakeDb(rows);
  assert.equal((await readJobSteps(db, "J1")).length, 1);
  assert.deepEqual(db.calls, [["from", "job_steps"], ["select", JOB_STEP_COLUMNS], ["eq", "job_sync_id", "J1"],
    ["is", "deleted_at", null], ["order", "sort_order", { ascending: true }]]);
  assert.equal(JOB_STEP_COLUMNS, "sync_id, kind, description, checked, verified_with_customer, sort_order, completed_at, step_key");
  assert.deepEqual(await readJobSteps(fakeDb([], { nullData: true }), "J1"), []);
  await assert.rejects(readJobSteps(fakeDb([], { error: "denied" }), "J1"));
  await assert.rejects(readJobSteps(fakeDb([], { throws: "offline" }), "J1"));
});

// ------------------------------------------------------------ the office --

const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};
const trFor = (lang) => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};

function sheet({ lang = "en", read = async () => [] } = {}) {
  const src = fnBody("let jobSteps = {", "\nasync function showJob(id){");
  const box = { innerHTML: "" };
  const ctx = {
    box, LANG: lang, tr: trFor(lang), db: {}, openJob: null,
    $: (id) => (id === "jobStepsRows" ? box : null),
    esc: (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    stateChip: (state, label) => `[${state}:${label}]`,
    dateLocale: () => ({ en: "en-US", es: "es-US", fr: "fr-CA" }[lang]),
    jobStepGroups, readJobSteps: (db, sid) => read(sid),
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.loadJobSteps = loadJobSteps; this.paintJobSteps = paintJobSteps;" +
    "\nthis.open = (j) => { openJob = j; };", ctx);
  return ctx;
}

test("the panel: reading, then the lists; a failed read and an empty job each say so", async () => {
  const rows = [
    { kind: "WALKTHROUGH", step_key: "wt_walk_fence_line", checked: true, completed_at: "2026-12-20T15:00:00Z", verified_with_customer: true },
    { kind: "INSTALL", description: "<img src=x onerror=alert(1)>", checked: false },
  ];
  let release;
  const s = sheet({ read: () => new Promise((r) => { release = () => r(rows); }) });
  const j = { id: 1, sync_id: "J1" };
  s.open(j);
  const p = s.loadJobSteps(j);
  assert.match(s.box.innerHTML, /Reading the crew checklist/);
  release(); await p;
  const html = s.box.innerHTML;
  assert.match(html, /Walkthrough with the customer<span class="sub"> · 1 of 1 done/);
  assert.match(html, /\[ready:Checked with the customer\]/);
  assert.match(html, /\[ready:Done 12\/20\/2026\]/);
  assert.match(html, /Install<span class="sub"> · 0 of 1 done/);
  assert.match(html, /\[na:Not done\]/);
  assert.doesNotMatch(html, /<img/, "the crew's words are escaped");

  const failed = sheet({ read: async () => { throw new Error("offline"); } });
  failed.open(j); await failed.loadJobSteps(j);
  assert.match(failed.box.innerHTML, /could not be read/);
  const none = sheet({ read: async () => [] });
  none.open(j); await none.loadJobSteps(j);
  assert.match(none.box.innerHTML, /the checklist starts when the crew opens this job on the phone/);
});

test("a job switched while the read was out is never painted with the old job's ticks", async () => {
  const waiting = {};
  const s = sheet({ read: (sid) => new Promise((r) => { waiting[sid] = r; }) });
  const a = { id: 1, sync_id: "J1" }, b = { id: 2, sync_id: "J2" };
  s.open(a);
  const p = s.loadJobSteps(a);
  s.open(b);
  const q = s.loadJobSteps(b);
  waiting.J1([{ kind: "INSTALL", description: "old job step" }]); await p;
  assert.doesNotMatch(s.box.innerHTML, /old job step/);
  assert.match(s.box.innerHTML, /Reading the crew checklist/);
  waiting.J2([{ kind: "INSTALL", description: "this job step" }]); await q;
  assert.match(s.box.innerHTML, /this job step/);
});

test("a language change repaints the lists from memory, in the new words", async () => {
  const s = sheet({ lang: "en", read: async () => [{ kind: "INSTALL", step_key: "in_dig_post_holes", checked: false }] });
  const j = { id: 1, sync_id: "J1" };
  s.open(j); await s.loadJobSteps(j);
  assert.match(s.box.innerHTML, /Dig post holes/);
  s.LANG = "fr"; s.tr = trFor("fr");
  s.paintJobSteps();
  assert.match(s.box.innerHTML, /Creusez les trous de poteaux/);
  assert.match(s.box.innerHTML, /Pose<span class="sub"> · 0 sur 1 faits/);

  const repaint = fnBody("function repaintJobSheetForLang(){", "\n}\n");
  assert.match(repaint, /paintJobSteps,/);
  const paint = fnBody("function paintJobSteps(){", "\n}\n");
  assert.doesNotMatch(paint, /\bdb\b|await|readJobSteps/, "the paint never fetches");
});

test("the wiring: its own read once per opening, the panel in the sheet, the office never writes a tick", () => {
  assert.match(DASH, /import \{ jobStepGroups, readJobSteps \} from '\.\/js\/lib\/job-steps\.mjs';/);
  assert.match(DASH, /\n  paintCrewHold\(openJob\);\n  loadJobSteps\(openJob\);/);
  const header = fnBody("function renderJobHeader(){", "\n}\n");
  assert.doesNotMatch(header, /loadJobSteps/);
  const panel = fnBody('<div class="panel" id="panelJobSteps">', '<div class="panel" id="panelPunch">');
  assert.match(panel, /data-t="jobSecSteps"/);
  assert.match(panel, /<div id="jobStepsRows"><\/div>/);
  assert.doesNotMatch(panel, /<button|<input/, "read only");
  assert.doesNotMatch(DASH, /from\('job_steps'\)\.(?:update|insert|upsert|delete)/);
  assert.doesNotMatch(read("website/js/lib/job-steps.mjs"), /\.(?:update|insert|upsert|delete)\(/);
});

test("every new office text in en, es and fr", () => {
  const keys = ["jobSecSteps", "jobStepsBody", "jobStepsReading", "jobStepsUnread", "jobStepsNone", "jobStepsKindWalk",
    "jobStepsKindInstall", "jobStepsKindFinal", "jobStepsCount", "jobStepsDone", "jobStepsDoneOn", "jobStepsNotDone",
    "jobStepsWithCustomer"];
  const used = [...DASH.matchAll(/(?:tr\(|data-t="|:)'?(jobSteps\w+|jobSecSteps)\b/g)].map((m) => m[1]);
  for (const k of used) assert.ok(keys.includes(k), `${k} is listed here`);
  for (const lang of ["en", "es", "fr"]) {
    for (const k of keys) assert.ok(typeof DICT[lang][k] === "string" && DICT[lang][k].length > 0, `${lang} ${k}`);
    assert.equal((DICT[lang].jobStepsCount.match(/%s/g) ?? []).length, 2, `${lang} jobStepsCount`);
    assert.equal((DICT[lang].jobStepsDoneOn.match(/%s/g) ?? []).length, 1, `${lang} jobStepsDoneOn`);
  }
});
