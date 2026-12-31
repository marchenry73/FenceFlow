// THE SATELLITE TOOL AND THE WIZARD'S CORNER BOX REFUSE A NUMBER BELOW ZERO.
//
// saveSatelliteRun read Height and Posts every as `num(value) || 6` and
// `|| 8`. An emptied box falls back to the default, but "-6" is no empty box:
// num('-6') || 6 is -6, and the run was saved 6 ft below the ground, or with
// posts -8 ft apart. The takeoff counts no sections for a size <= 0
// (unitsToCover), so that fence was quoted with no posts and no panels. a799
// had asked these boxes only about text. The New client wizard's Corners box
// let -2 through too (the engine clamps it to 0, but -2 was stored and shown).
//
// The page's own functions run, with stand-ins for the DOM. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unreadableNumberBox, numberBoxLabel } from "../website/js/lib/number-boxes.mjs";

const SRC = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function grab(name, src = SRC) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(src);
  assert.ok(m, "function not found: " + name);
  const start = m.index + m[1].length, open = src.indexOf("{", src.indexOf(")", start));
  for (let j = open, depth = 0; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && !--depth) return src.slice(start, j + 1);
  }
}
const constOf = (name) => {
  const at = SRC.indexOf("\nconst " + name + " =");
  assert.ok(at > 0, name);
  return SRC.slice(at, SRC.indexOf(";\n", at) + 2);
};
const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
const box = (id, value) => ({ id, value, disabled: false, labels: [{ textContent: id }],
  validity: { badInput: false }, classList: { contains: () => false }, focus() { this.focused = true; } });

/** The satellite save as it stood before a813: no question about a negative. */
const SAT_OLD = (() => {
  const fn = grab("saveSatelliteRun");
  const from = fn.indexOf("  // \"-6\" is no empty box");
  const to = fn.indexOf("  const j = SAT.job;");
  assert.ok(from > 0 && to > from, "control: the a813 lines were found");
  return fn.slice(0, from) + fn.slice(to);
})();

function satellite(height, spacing, { old = false } = {}) {
  const els = {}, msgs = [], rows = [];
  const $ = (id) => (els[id] ||= box(id, ""));
  Object.assign($("satLabel"), { value: "Back line" });
  Object.assign($("satType"), { value: "WOOD" });
  $("satHeight").value = height;
  $("satSpacing").value = spacing;
  const env = {
    SAT: { pts: [[0, 0], [10, 0]], gates: [], job: { id: 7, sync_id: "job-1" }, cLat: 40, z: 20, fromWizard: false },
    $, canEdit: () => true, num, unreadableNumberBox, numberBoxLabel,
    msg: (where, text, kind) => msgs.push({ where, text, kind }),
    tr: (k, ...a) => [k, ...a].join("|"),
    jobDrawingScale: () => 20,
    encodePointsList: () => "pts", satPointsToRunSpace: () => [],
    encodeGateMarkers: () => "", satGatesToRunSpace: () => [],
    effectiveClosedLoop: () => false,
    runs: [], profile: { company_id: "co-1" },
    crypto: { randomUUID: () => "uuid-1" },
    db: { from: () => ({ insert: async (row) => { rows.push(row); return { error: null }; } }) },
    satLength: () => 120, fmtFeet: (f) => f + " ft",
    closeSatelliteOverlay: () => {}, savedNote: () => {}, loadAll: async () => {},
    repriceAfterRunChange: async () => false, openJob: null, wizUseSatelliteTrace: () => {},
  };
  const save = new Function(...Object.keys(env), grab("notANumber") + grab("runTryId") + grab("runTryResult")
    + (old ? SAT_OLD : grab("saveSatelliteRun")) + "\nreturn saveSatelliteRun;")(...Object.values(env));
  return { save, els, msgs, rows };
}

test("satellite: a height or a spacing below zero is refused, said, and nothing is written", async () => {
  for (const [h, s, bad] of [["-6", "8", "satHeight"], ["6", "-8", "satSpacing"], ["-0.5", "-8", "satHeight"]]) {
    const p = satellite(h, s);
    await p.save();
    assert.deepEqual(p.rows, [], `${h} / ${s}`);
    assert.deepEqual(p.msgs, [{ where: "satMsg", text: `numBelowZeroErr|${bad}`, kind: "err" }]);
    assert.ok(p.els[bad].focused);
    assert.equal(p.els.satSave?.disabled ?? false, false, "Save is not held");
  }
});

test("satellite control: sizes above zero, and an emptied box (the default), still save", async () => {
  for (const [h, s, wantH, wantS] of [["6", "8", 6, 8], ["4.5", "7.5", 4.5, 7.5], ["", "", 6, 8], ["0", "0", 6, 8]]) {
    const p = satellite(h, s);
    await p.save();
    assert.equal(p.rows.length, 1, `${h} / ${s}`);
    assert.equal(p.rows[0].panel_height_ft, wantH);
    assert.equal(p.rows[0].post_spacing_ft, wantS);
  }
});

test("CANARY: before a813 the satellite tool saved a fence -6 ft tall with posts -8 ft apart", async () => {
  const p = satellite("-6", "-8", { old: true });
  await p.save();
  assert.equal(p.rows.length, 1, "the defect: it was written");
  assert.equal(p.rows[0].panel_height_ft, -6);
  assert.equal(p.rows[0].post_spacing_ft, -8);
  assert.equal(p.rows[0].fabric_height_ft, -6);
});

function wizard(corners) {
  const els = { wz_run_feet: box("wz_run_feet", "120"), wz_run_corners: box("wz_run_corners", corners),
    wz_add_run: box("wz_add_run", "") };
  const msgs = [], sent = [];
  const env = {
    $: (id) => els[id] || null, num, unreadableNumberBox, numberBoxLabel,
    tr: (k, ...a) => [k, ...a].join("|"), msg: (where, text, kind) => msgs.push({ where, text, kind }),
    wizSyncRunFieldsFromDom() { wiz.currentRun.manual_corner_count = num(els.wz_run_corners.value); },
    effectiveClosedLoop: () => false, encodeGateMarkers: () => "", autoPlaceGateMarkers: () => [],
    buildRunOverrides: (spec, extra) => extra,
    db: { rpc: async (name, args) => { sent.push(args); throw new Error("sent"); } },
  };
  const wiz = { job: { sync_id: "j" }, spec: { fence_type: "WOOD" },
    currentRun: { points: null, gates: [], manual_linear_feet: "120", manual_corner_count: 0 } };
  env.wiz = wiz;
  const add = new Function(...Object.keys(env), constOf("wizRunBoxIds") + grab("notANumber") + grab("wizAddRun")
    + "\nreturn wizAddRun;")(...Object.values(env));
  return { add, els, msgs, sent };
}

test("wizard: a corner count below zero is refused before anything is sent", async () => {
  const w = wizard("-2");
  await w.add().catch(() => {});
  assert.deepEqual(w.sent, []);
  assert.deepEqual(w.msgs, [{ where: "wizRunMsg", text: "numBelowZeroErr|wz_run_corners", kind: "err" }]);
  assert.ok(w.els.wz_run_corners.focused);
  assert.equal(w.els.wz_add_run.disabled, false);
});

test("wizard control: 0 and 3 corners go on to be saved", async () => {
  for (const c of ["0", "3", ""]) {
    const w = wizard(c);
    await w.add().catch(() => {});
    assert.ok(!w.msgs.some((m) => /numBelowZeroErr/.test(m.text)), c);
    assert.ok(w.msgs.some((m) => m.text === "wizRunSaving"), `went on: ${c}`);
  }
});

test("the boxes say min 0 to the browser, and the sentence is in all three languages", () => {
  assert.match(SRC, /id="satHeight" type="number" step="0\.5" min="0"/);
  assert.match(SRC, /id="satSpacing" type="number" step="0\.5" min="0"/);
  assert.match(SRC, /id="wz_run_corners" type="number" step="1" min="0"/);
  for (const l of ["en", "es", "fr"]) {
    assert.match(readFileSync(new URL(`../website/js/i18n/${l}.mjs`, import.meta.url), "utf8"), /numBelowZeroErr:'%s /, l);
  }
});
