// "ADD THIS RUN" LANDING AFTER THE WIZARD WAS CLOSED STILL RELOADS THE OFFICE.
//
// a375 moved `wiz.currentRun = wizBlankRun()` ahead of the reload, so that a
// saved run clears the form even if the reload throws. But wizClose() sets
// `wiz = null`. If the owner closed the wizard while the call was out, the
// saved run then threw a TypeError before loadAll() ran, and the new run
// stayed off the jobs list until the next load. (Before a375 the reload ran
// first, so this was a regression on the night branch.) Closing and opening
// the wizard on another job meant the late reply cleared THAT job's form.
//
// Also: a thrown Error("") or null now falls back to errNetwork, the a376
// form, instead of printing "Error" or "null" in red.
//
// This lifts the REAL wizAddRun out of the office with a live, reassignable
// `wiz` binding, and runs it against a hand-answered db stub. No network.
//
// Run:  node --test tests/a379-wizard-add-run-survives-close.test.mjs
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

/** The a375 shape (no `started` check), so a planted copy can be checked to fail. */
const plantA375 = (src) => src.replace(/\n\s*if \(wiz !== started\) \{[\s\S]*?\n\s*return;\n\s*\}/, "");

const newWiz = (id, feet = "120") => ({
  job: { id, sync_id: "job-" + id }, templateSyncId: "tpl-1", spec: {},
  currentRun: { points: null, gates: [], manual_linear_feet: feet, manual_corner_count: "2", label: "Back line" },
});

function harness({ plant = false } = {}) {
  const pending = [], msgs = [], warns = [];
  let loads = 0, renders = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  const env = {
    $, num: (v) => Number(v) || 0,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    wizSyncRunFieldsFromDom: () => {},
    effectiveClosedLoop: () => false,
    encodePointsList: () => "pts", autoPlaceGateMarkers: () => [], encodeGateMarkers: () => "",
    buildRunOverrides: (spec, o) => o,
    db: { rpc: (fn, args) => new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject })) },
    loadAll: async () => { loads++; },
    wizRefreshJob: () => {},
    wizBlankRun: () => ({ points: null, gates: [], manual_linear_feet: "", manual_corner_count: "", label: "" }),
    wizRenderStep: async () => { renders++; },
    wizPriceIsStale: async () => {},
    console: { warn: (...a) => warns.push(a) },
    __w0: newWiz(7),
  };
  const names = Object.keys(env);
  const src = plant ? plantA375(grab("wizAddRun")) : grab("wizAddRun");
  const out = new Function(...names,
    "let wiz = __w0;\n" + grab("runTryId") + grab("runTryResult") + src +
    "\nreturn { add: wizAddRun, getWiz: () => wiz, setWiz: (v) => { wiz = v; } };")(
    ...names.map((n) => env[n]));
  const tick = () => new Promise((r) => setImmediate(r));
  return { ...out, pending, msgs, warns, $, tick, loads: () => loads, renders: () => renders };
}

test("closed while the call was out: the saved run still reloads the office, and nothing throws", async () => {
  const h = harness();
  const p = h.add(); await h.tick();
  assert.equal(h.pending.length, 1);
  h.setWiz(null);                       // wizClose()
  h.pending[0].resolve({ error: null });
  await p;                              // must not reject
  assert.equal(h.loads(), 1, "the jobs list picks up the new run");
  assert.equal(h.renders(), 0, "no wizard to redraw");
  assert.equal(h.$("wz_add_run").disabled, false);
  assert.ok(!h.msgs.some((m) => m.text === "wizRunAdded"), "no 'added' line into a closed wizard");
});

test("closed and reopened on another job: the late reply leaves the new wizard's form alone", async () => {
  const h = harness();
  const p = h.add(); await h.tick();
  const other = newWiz(9, "45");
  h.setWiz(other);
  h.pending[0].resolve({ error: null });
  await p;
  assert.equal(other.currentRun.manual_linear_feet, "45", "the other job's typed run is kept");
  assert.equal(h.getWiz(), other);
  assert.equal(h.loads(), 1);
  assert.equal(h.renders(), 0);
});

test("still open: the saved run clears the form, reloads and redraws, as a375", async () => {
  const h = harness();
  const w = h.getWiz();
  const p = h.add(); await h.tick();
  h.pending[0].resolve({ error: null });
  await p;
  assert.equal(w.currentRun.manual_linear_feet, "");
  assert.equal(h.loads(), 1);
  assert.equal(h.renders(), 1);
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "wizRunAdded", kind: "ok" });
});

test("closed and the call refused: no reload, no throw", async () => {
  const h = harness();
  const p = h.add(); await h.tick();
  h.setWiz(null);
  h.pending[0].resolve({ error: { message: "nope" } });
  await p;
  assert.equal(h.loads(), 0);
  assert.equal(h.$("wz_add_run").disabled, false);
});

for (const [label, thrown] of [["Error('')", new Error("")], ["TypeError('')", new TypeError("")],
  ["null", null], ["undefined", undefined], ["''", ""]]) {
  test(`a thrown ${label} falls back to errNetwork, never "Error" or "null"`, async () => {
    const h = harness();
    const p = h.add(); await h.tick();
    h.pending[0].reject(thrown);
    await p;
    assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "errNetwork", kind: "err" });
    assert.equal(h.$("wz_add_run").disabled, false);
  });
}

test("PLANTED: the a375 shape throws when the wizard is closed mid-call and skips the reload", async () => {
  assert.notEqual(plantA375(grab("wizAddRun")), grab("wizAddRun"), "control: the a379 guard was found and removed");
  const h = harness({ plant: true });
  const p = h.add(); await h.tick();
  h.setWiz(null);
  h.pending[0].resolve({ error: null });
  await assert.rejects(p, TypeError);
  assert.equal(h.loads(), 0, "the defect: the office list is never reloaded");
});
