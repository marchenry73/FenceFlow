// A LOST REPLY NEVER ADDS THE SAME FENCE TWICE.
//
// The office presses "Add this run" (or Save in the satellite tool), the server
// saves it, and the reply is lost on the way back. The office sees a network
// error and presses again. Each press used to send a new sync_id, so the job
// got the same fence twice and the customer was quoted for both.
//
// The real functions run here against a made-up fence_runs table that keeps the
// real one's rule: one row per sync_id. No network.
//
// Run:  node --test tests/a614-a-lost-reply-never-adds-the-fence-twice.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

const DUPLICATE = { code: "23505",
  message: 'duplicate key value violates unique constraint "fence_runs_company_sync_idx"' };
/** The two ways a lost reply shows up: thrown, or the library's error with no code. */
const LOST = {
  thrown: () => { throw new TypeError("Failed to fetch"); },
  returned: () => ({ error: { message: "TypeError: Failed to fetch", code: "" } }),
};

function office({ newIdEachPress = false } = {}) {
  const table = [], msgs = [], notes = [], repriced = [];
  const next = [];      // what happens to the coming replies; default: delivered
  let closed = 0, html = 0, id = 0;
  const write = async (syncId, row) => {
    const fate = next.shift() || "ok";
    if (fate === "never sent") return LOST.returned();
    if (fate.error) return fate;
    const dup = table.some((r) => r.syncId === syncId);
    if (!dup) table.push({ syncId, ...row });
    if (LOST[fate]) return LOST[fate]();
    return { error: dup ? DUPLICATE : null };
  };
  const els = {};
  const $ = (k) => (els[k] ||= { value: "", disabled: false, checked: false, classList: { contains: () => false } });
  Object.assign($("satType"), { value: "VINYL" }); $("satHeight").value = "6"; $("satSpacing").value = "8";
  const blank = () => ({ points: null, gates: [], manual_linear_feet: "", manual_corner_count: "", label: "" });
  const wiz = { job: { id: 7, sync_id: "job-1" }, templateSyncId: "tpl-1", spec: {},
    currentRun: { ...blank(), manual_linear_feet: "120", label: "Back" } };
  const SAT = { pts: [[0, 0], [10, 0]], gates: [], job: { id: 7, sync_id: "job-1" }, cLat: 40, z: 20 };
  const env = {
    wiz, SAT, $, num: (v) => Number(v) || 0, canEdit: () => true,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    savedNote: (t) => notes.push(t),
    tr: (k) => k, plainError: (t) => t,
    wizSyncRunFieldsFromDom() {}, effectiveClosedLoop: () => false,
    encodePointsList: (p) => JSON.stringify(p), satPointsToRunSpace: (p) => p, satGatesToRunSpace: () => [],
    autoPlaceGateMarkers: () => [], encodeGateMarkers: () => "", jobDrawingScale: () => 20,
    buildRunOverrides: (spec, o) => ({ ...o }),
    crypto: { randomUUID: () => "uuid-" + ++id },
    db: {
      rpc: (fn, a) => write(a.p_overrides.sync_id, { feet: a.p_overrides.manual_linear_feet }),
      from: () => ({ insert: (row) => write(row.sync_id, { points: row.points_encoded }) }),
    },
    runs: [], profile: { company_id: "co-1" }, openJob: null,
    loadAll: async () => {}, wizRefreshJob() {}, wizBlankRun: blank,
    // The real redraw empties the message line.
    wizRenderStep: async () => { html++; msgs.push({ box: "wizRunMsg", text: "", kind: "" }); },
    wizPriceIsStale: async () => {},
    satLength: () => 120, fmtFeet: (f) => f + " ft", closeSatelliteOverlay: () => { closed++; },
    repriceAfterRunChange: async (j, lead) => { repriced.push(lead); },
    console: { warn() {} },
  };
  const names = Object.keys(env);
  const tryId = newIdEachPress ? "function runTryId(){ return crypto.randomUUID(); }" : grab("runTryId");
  const fns = new Function(...names, [tryId, grab("runTryResult"), grab("wizAddRun"), grab("saveSatelliteRun"),
    "return { wizard: wizAddRun, satellite: saveSatelliteRun };"].join("\n"))(...names.map((n) => env[n]));
  return { ...fns, table, next, msgs, notes, repriced, wiz, SAT, $, closed: () => closed,
    said: () => msgs.filter((m) => m.text).at(-1).text, lastLine: () => msgs.at(-1).text };
}

for (const how of ["thrown", "returned"]) {
  test(`wizard: the reply is lost (${how}), pressed again: one fence, and it says added`, async () => {
    const o = office(); o.next.push(how);
    await o.wizard();
    assert.equal(o.table.length, 1, "control: the first press did save");
    assert.equal(o.wiz.currentRun.manual_linear_feet, "120", "the form is kept to try again");
    await o.wizard();
    assert.equal(o.table.length, 1, "not quoted twice");
    assert.equal(o.said(), "wizRunAdded");
    assert.equal(o.wiz.currentRun.manual_linear_feet, "", "the form is cleared");
  });

  test(`satellite: the reply is lost (${how}), pressed again: one fence, and it closes`, async () => {
    const o = office(); o.next.push(how);
    await o.satellite();
    assert.equal(o.closed(), 0);
    await o.satellite();
    assert.equal(o.table.length, 1, "not quoted twice");
    assert.equal(o.closed(), 1);
    assert.match(o.notes.at(-1), /^satSavedRun/);
    assert.equal(o.repriced.length, 1, "the job is priced with it");
  });
}

test("PLANTED: a new id on each press adds the fence twice", async () => {
  for (const tool of ["wizard", "satellite"]) {
    const o = office({ newIdEachPress: true }); o.next.push("returned");
    await o[tool](); await o[tool]();
    assert.equal(o.table.length, 2, tool + ": the defect");
  }
});

test("wizard: changed after the lost try, the office is told and nothing is lost", async () => {
  const o = office(); o.next.push("returned");
  await o.wizard();
  o.wiz.currentRun.manual_linear_feet = "150";
  await o.wizard();
  assert.deepEqual(o.table.map((r) => r.feet), [120]);
  assert.equal(o.lastLine(), "runSavedEarlier", "said after the redraw, so it stays on screen");
  assert.equal(o.wiz.currentRun.manual_linear_feet, "150", "what was typed is still there");
  assert.equal(o.$("wz_add_run").disabled, false);
  // Having read it, pressing again is a second run on purpose.
  await o.wizard();
  assert.deepEqual(o.table.map((r) => r.feet), [120, 150]);
  assert.equal(o.said(), "wizRunAdded");
});

test("satellite: changed after the lost try, the trace stays up and the job is still priced", async () => {
  const o = office(); o.next.push("thrown");
  await o.satellite();
  o.SAT.pts.push([10, 10]);
  await o.satellite();
  assert.equal(o.table.length, 1);
  assert.equal(o.said(), "runSavedEarlier");
  assert.equal(o.closed(), 0);
  assert.equal(o.$("satSave").disabled, false);
  assert.deepEqual(o.repriced, ["runSavedEarlier"]);
});

test("changed after a try that never arrived: the new version is simply saved", async () => {
  const o = office(); o.next.push("never sent");
  await o.wizard();
  o.wiz.currentRun.manual_linear_feet = "150";
  await o.wizard();
  assert.deepEqual(o.table.map((r) => r.feet), [150]);
  assert.equal(o.said(), "wizRunAdded");
});

test("a real refusal is never read as saved, not even another table's duplicate", async () => {
  for (const error of [{ code: "42501", message: "Office roles only" },
    { code: "23505", message: 'duplicate key value violates unique constraint "some_other_idx"' }]) {
    const o = office(); o.next.push({ error });
    await o.wizard();
    assert.equal(o.said(), error.message);
    assert.equal(o.wiz.currentRun.manual_linear_feet, "120");
    // Put right and changed: an ordinary save, since nothing went in before.
    o.wiz.currentRun.manual_linear_feet = "150";
    await o.wizard();
    assert.deepEqual(o.table.map((r) => r.feet), [150]);
    assert.equal(o.said(), "wizRunAdded");
  }
});

test("two runs, one after the other, are two runs", async () => {
  const o = office();
  await o.wizard();
  o.wiz.currentRun.manual_linear_feet = "120";
  await o.wizard();
  assert.equal(o.table.length, 2);
});

test("the server keeps its half: it takes the id, and one id is one row", () => {
  const sql = readFileSync("supabase_build_templates_patch.sql", "utf8");
  assert.match(sql, /sid uuid := coalesce\(nullif\(o->>'sync_id',''\)::uuid, gen_random_uuid\(\)\)/);
  assert.match(readFileSync("supabase/dev/fingerprint-prod.txt", "utf8"),
    /CREATE UNIQUE INDEX fence_runs_company_sync_idx ON public\.fence_runs USING btree \(company_id, sync_id\)/);
});

test("a new trace is a new run, and the sentence exists in every language", () => {
  assert.match(SRC, /SAT\.job = j; SAT\.pts = \[\]; SAT\.z = 20;\s*SAT\.tryId = SAT\.trySent = null;/);
  for (const lang of ["en", "es", "fr"])
    assert.match(readFileSync(`website/js/i18n/${lang}.mjs`, "utf8"), /\brunSavedEarlier:/, lang);
});
