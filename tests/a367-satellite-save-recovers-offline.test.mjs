// THE SATELLITE TOOL'S "SAVE AS A FENCE RUN" COMES BACK AFTER AN OFFLINE FAILURE.
//
// saveSatelliteRun dims #satSave, then awaits the fence_runs insert. A
// refused insert gave Save back, but a THROWN one (offline, a dropped
// connection) escaped as an unhandled rejection: "Saving…" stayed on screen
// and Save stayed dimmed until the tool was closed and reopened. The trace
// was still there, but nothing said why it wouldn't save or let the owner
// try again once the signal came back.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a367-satellite-save-recovers-offline.test.mjs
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

/** The pre-a367 insert line, so a planted copy can be checked to fail. */
const plantOld = (src) => src.replace(
  /let error;\n\s*try \{ \(\{ error \} = await db\.from\('fence_runs'\)\.insert\(row\)\); \}\n\s*catch \(e\) \{ error = \{ message: String\(e\?\.message \|\| e\) \}; \}/,
  "const { error } = await db.from('fence_runs').insert(row);");

function harness({ plant = false, scale = 20, canEdit = true, fromWizard = false } = {}) {
  const pending = [];
  const msgs = [], notes = [];
  let closed = 0, loads = 0, wizHandBack = 0, uuid = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false, checked: false, classList: { contains: () => false } });
  $("satLabel").value = "Back line";
  $("satType").value = "VINYL";
  $("satHeight").value = "6";
  $("satSpacing").value = "8";
  const SAT = { pts: [[0, 0], [10, 0], [10, 10]], gates: [], job: { id: 7, sync_id: "job-1" }, cLat: 40, z: 20, fromWizard };
  const env = {
    SAT, $, canEdit: () => canEdit,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    jobDrawingScale: () => scale,
    encodePointsList: () => "pts", satPointsToRunSpace: () => [],
    encodeGateMarkers: () => "", satGatesToRunSpace: () => [],
    effectiveClosedLoop: () => false,
    runs: [], profile: { company_id: "co-1" },
    crypto: { randomUUID: () => "uuid-" + ++uuid },
    num: (v) => Number(v) || 0,
    db: { from: (table) => ({ insert: (row) => new Promise((resolve, reject) => pending.push({ table, row, resolve, reject })) }) },
    satLength: () => 120, fmtFeet: (f) => f + " ft",
    closeSatelliteOverlay: () => { closed++; },
    savedNote: (t, k) => notes.push({ t, k }),
    loadAll: async () => { loads++; },
    repriceAfterRunChange: async () => false,   // the re-price is a536's
    openJob: null,
    wizUseSatelliteTrace: () => { wizHandBack++; },
  };
  const names = Object.keys(env);
  const src = plant ? plantOld(grab("saveSatelliteRun")) : grab("saveSatelliteRun");
  const save = new Function(...names, grab("runTryId") + grab("runTryResult") + src + "\nreturn saveSatelliteRun;")(...names.map((n) => env[n]));
  const click = () => ($("satSave").disabled ? undefined : save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { save, click, pending, msgs, notes, $, tick, closed: () => closed, loads: () => loads, wiz: () => wizHandBack };
}

test("an offline (thrown) insert gives Save back with a message and leaves the tool open", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.$("satSave").disabled, true, "Save is held while the insert is out");
  assert.deepEqual(h.msgs.at(-1), { box: "satMsg", text: "satSaving", kind: "working" });
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("satSave").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "satMsg", text: "satSaveErr:Failed to fetch", kind: "err" });
  assert.equal(h.closed(), 0, "the trace stays on screen to try again");
  assert.equal(h.loads(), 0);
  assert.equal(h.notes.length, 0, "no 'saved' note for a run that never saved");

  // Signal back: the retry writes one row and closes.
  const retry = h.click(); await h.tick();
  assert.equal(h.pending.length, 2);
  h.pending[1].resolve({ error: null });
  await retry;
  assert.equal(h.closed(), 1);
  assert.equal(h.notes.at(-1).k, "ok");
  assert.equal(h.loads(), 1);
});

test("a thrown non-Error value still gives a readable message", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "satMsg", text: "satSaveErr:network down", kind: "err" });
  assert.equal(h.$("satSave").disabled, false);
});

test("a refused insert behaves as before: message, Save back, tool open", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("satSave").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "satMsg", text: "satSaveErr:new row violates row-level security policy", kind: "err" });
  assert.equal(h.closed(), 0);
});

test("a double tap still writes one run; the wizard, read-only and no-scale paths write nothing", async () => {
  const h = harness();
  const p = h.click(); h.click(); await h.tick();
  assert.equal(h.pending.length, 1, "one insert, not two");
  assert.equal(h.pending[0].table, "fence_runs");
  h.pending[0].resolve({ error: null }); await p;

  const wiz = harness({ fromWizard: true });
  await wiz.save();
  assert.equal(wiz.pending.length, 0); assert.equal(wiz.wiz(), 1);

  const ro = harness({ canEdit: false });
  await ro.save();
  assert.equal(ro.pending.length, 0); assert.equal(ro.$("satSave").disabled, false);

  const noScale = harness({ scale: null });
  await noScale.save();
  assert.equal(noScale.pending.length, 0);
  assert.equal(noScale.$("satSave").disabled, false);
  assert.equal(noScale.msgs.at(-1).text, "satNeedsCalibration");
});

test("PLANTED: the old bare await leaves Save dimmed and the promise rejected", async () => {
  const old = plantOld(grab("saveSatelliteRun"));
  assert.notEqual(old, grab("saveSatelliteRun"), "control: the a367 lines were found and replaced");
  const h = harness({ plant: true });
  const p = h.click(); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.$("satSave").disabled, true, "the defect: Save stuck dimmed");
  assert.equal(h.msgs.at(-1).text, "satSaving", "the defect: 'Saving…' never cleared");
});
