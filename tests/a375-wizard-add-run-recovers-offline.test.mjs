// THE NEW-JOB WIZARD'S "ADD THIS RUN" COMES BACK AFTER AN OFFLINE FAILURE.
//
// wizAddRun dims #wz_add_run, shows "Saving…", then awaits the
// create_run_from_template call. A refused call gave the button back, but a
// THROWN one (offline, a dropped connection) escaped as an unhandled
// rejection: "Saving…" stayed on screen and the button stayed dimmed until
// the wizard was closed. Every job made in the office goes through this step.
//
// Also: once the run IS saved, the form is cleared even if the reload after
// it throws, so a second tap cannot add the same run twice.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a375-wizard-add-run-recovers-offline.test.mjs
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

/** The pre-a375 call, so a planted copy can be checked to fail. */
const plantOld = (src) => src.replace(
  /let error;\n\s*try \{\n\s*\(\{ error \} = await db\.rpc\('create_run_from_template', \{\n([\s\S]*?)\n\s*\}\)\);\n\s*\} catch \(e\) \{\n[^\n]*\n\s*\}/,
  "const { error } = await db.rpc('create_run_from_template', {\n$1\n  });");

function harness({ plant = false, feet = "120", reloadThrows = false } = {}) {
  const pending = [];
  const msgs = [], warns = [];
  let loads = 0, renders = 0, refreshes = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  const wiz = {
    job: { id: 7, sync_id: "job-1" }, templateSyncId: "tpl-1", spec: {},
    currentRun: { points: null, gates: [], manual_linear_feet: feet, manual_corner_count: "2", label: "Back line" },
  };
  const env = {
    wiz, $, num: (v) => Number(v) || 0,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    // The real rewording for the one shape this test throws.
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    wizSyncRunFieldsFromDom: () => {},
    effectiveClosedLoop: () => false,
    encodePointsList: () => "pts", autoPlaceGateMarkers: () => [], encodeGateMarkers: () => "",
    buildRunOverrides: (spec, o) => o,
    db: { rpc: (fn, args) => new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject })) },
    loadAll: async () => { loads++; if (reloadThrows) throw new TypeError("Failed to fetch"); },
    wizRefreshJob: () => { refreshes++; },
    wizBlankRun: () => ({ points: null, gates: [], manual_linear_feet: "", manual_corner_count: "", label: "" }),
    wizRenderStep: async () => { renders++; },
    wizPriceIsStale: async () => {},
    console: { warn: (...a) => warns.push(a) },
  };
  const names = Object.keys(env);
  const src = plant ? plantOld(grab("wizAddRun")) : grab("wizAddRun");
  const add = new Function(...names, grab("runTryId") + grab("runTryResult") + src + "\nreturn wizAddRun;")(...names.map((n) => env[n]));
  const click = () => ($("wz_add_run").disabled ? undefined : add());
  const tick = () => new Promise((r) => setImmediate(r));
  return { add, click, pending, msgs, warns, wiz, $, tick,
    loads: () => loads, renders: () => renders, refreshes: () => refreshes };
}

test("an offline (thrown) call gives the button back with the network message and keeps the run", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].fn, "create_run_from_template");
  assert.equal(h.$("wz_add_run").disabled, true, "held while the call is out");
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "wizRunSaving", kind: "working" });
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("wz_add_run").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "errNetwork", kind: "err" });
  assert.equal(h.wiz.currentRun.manual_linear_feet, "120", "the typed run is kept to try again");
  assert.equal(h.loads(), 0);

  // Signal back: the retry saves once, clears the form and re-renders.
  const retry = h.click(); await h.tick();
  assert.equal(h.pending.length, 2);
  h.pending[1].resolve({ error: null });
  await retry;
  assert.equal(h.loads(), 1);
  assert.equal(h.refreshes(), 1);
  assert.equal(h.renders(), 1);
  assert.equal(h.wiz.currentRun.manual_linear_feet, "", "form cleared after the save");
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "wizRunAdded", kind: "ok" });
});

test("a thrown non-Error value still gives a readable message; an empty one falls back", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "network down", kind: "err" });
  assert.equal(h.$("wz_add_run").disabled, false);

  const e = harness();
  const q = e.click(); await e.tick();
  e.pending[0].reject("");
  await q;
  assert.equal(e.msgs.at(-1).text, "errNetwork", "never a blank red line");
});

test("a refusal is shown in the server's own words, as before", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "Only owners and managers can add runs." } });
  await p;
  assert.equal(h.$("wz_add_run").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "Only owners and managers can add runs.", kind: "err" });
  assert.equal(h.wiz.currentRun.manual_linear_feet, "120");
});

test("a saved run whose reload throws still clears the form, says Added and re-renders", async () => {
  const h = harness({ reloadThrows: true });
  const p = h.click(); await h.tick();
  h.pending[0].resolve({ error: null });
  await p;   // must not reject
  assert.equal(h.wiz.currentRun.manual_linear_feet, "", "a second tap cannot re-add the same run");
  assert.deepEqual(h.msgs.at(-1), { box: "wizRunMsg", text: "wizRunAdded", kind: "ok" });
  assert.equal(h.renders(), 1);
  assert.equal(h.warns.length, 1, "the reload failure is logged, not swallowed silently");
  assert.equal(h.$("wz_add_run").disabled, false);
});

test("a double tap sends one call; no feet and no trace sends none", async () => {
  const h = harness();
  const p = h.click(); h.click(); await h.tick();
  assert.equal(h.pending.length, 1, "one call, not two");
  h.pending[0].resolve({ error: null }); await p;

  const none = harness({ feet: "" });
  await none.add();
  assert.equal(none.pending.length, 0);
  assert.equal(none.$("wz_add_run").disabled, false);
  assert.equal(none.msgs.at(-1).text, "wizRunNeedsFeet");
});

test("PLANTED: the old bare await leaves the button dimmed and 'Saving…' up", async () => {
  const old = plantOld(grab("wizAddRun"));
  assert.notEqual(old, grab("wizAddRun"), "control: the a375 lines were found and replaced");
  const h = harness({ plant: true });
  const p = h.click(); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.$("wz_add_run").disabled, true, "the defect: button stuck dimmed");
  assert.equal(h.msgs.at(-1).text, "wizRunSaving", "the defect: 'Saving…' never cleared");
});

test("wiring: the button still calls wizAddRun; the key fallback exists in en/es/fr", () => {
  assert.match(SRC, /\$\('wz_add_run'\)\.addEventListener\('click', wizAddRun\)/);
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(dict, /\berrNetwork:/, lang + " has errNetwork");
  }
});
