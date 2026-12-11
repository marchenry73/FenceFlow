// THE PRODUCTION BOARD'S STAGE PICKER COMES BACK AFTER AN OFFLINE FAILURE.
//
// moveProductionStage dims the card's <select>, then awaits
// set_production_stage. A refused call gave the picker back and redrew the
// board, but a THROWN one (offline, a dropped connection) escaped as an
// unhandled rejection: the picker stayed disabled AND kept showing the new
// stage, which was never saved. Now a throw is treated like a refusal: the
// translated network line, the picker live again, and a redraw from the
// stage that is really stored.
//
// Also: once the move IS saved, a reread of the stage events that throws no
// longer swallows the "moved" line or the redraw.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a376-production-stage-picker-recovers-offline.test.mjs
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

/** The pre-a376 call, so a planted copy can be checked to fail. */
const plantOld = (src) => src.replace(
  /let data, error;\n\s*try \{\n\s*\(\{ data, error \} = await db\.rpc\('set_production_stage',\n\s*\{ job_sid: sid, next_stage: next \}\)\);\n\s*\} catch \(e\) \{\n[^\n]*\n[^\n]*\n\s*\}/,
  "const { data, error } = await db.rpc('set_production_stage', { job_sid: sid, next_stage: next });");

function harness({ plant = false, eventsThrow = false } = {}) {
  const pending = [];
  const msgs = [], warns = [];
  let renders = 0, eventLoads = 0;
  const job = { sync_id: "job-1", production_stage: "MATERIALS" };
  // The picker as the browser leaves it after a change: already showing DIG.
  const sel = { dataset: { sid: "job-1" }, value: "DIG", disabled: false };
  const state = { stageEvents: ["old"] };
  const env = {
    jobs: [job],
    db: { rpc: (fn, args) => new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject })) },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    // The real rewording for the one shape this test throws.
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    prodStageLabel: (s) => "L_" + s,
    renderProduction: () => { renders++; },
    loadStageEvents: async () => {
      eventLoads++;
      if (eventsThrow) throw new TypeError("Failed to fetch");
      return { data: ["new"], error: null };
    },
    console: { warn: (...a) => warns.push(a) },
  };
  const names = Object.keys(env);
  const src = plant ? plantOld(grab("moveProductionStage")) : grab("moveProductionStage");
  // stageEvents is a page-level `let`; give the lifted function a real binding.
  const move = new Function(...names, "state",
    "let stageEvents = state.stageEvents;\n" + src +
    "\nreturn async (s) => { await moveProductionStage(s); state.stageEvents = stageEvents; };"
  )(...names.map((n) => env[n]), state);
  const change = () => (sel.disabled ? undefined : move(sel));
  const tick = () => new Promise((r) => setImmediate(r));
  return { change, pending, msgs, warns, sel, job, state, tick,
    renders: () => renders, eventLoads: () => eventLoads };
}

test("an offline (thrown) call gives the picker back, says why and redraws from the stored stage", async () => {
  const h = harness();
  const p = h.change(); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].fn, "set_production_stage");
  assert.deepEqual(h.pending[0].args, { job_sid: "job-1", next_stage: "DIG" });
  assert.equal(h.sel.disabled, true, "held while the call is out");
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.sel.disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "prodMsg", text: "errNetwork", kind: "err" });
  assert.equal(h.job.production_stage, "MATERIALS", "the unsaved stage is not written locally");
  assert.equal(h.renders(), 1, "redrawn, so the picker snaps back to the stored stage");
  assert.equal(h.eventLoads(), 0);

  // Signal back: the retry saves, rereads the events and says Moved.
  const retry = h.change(); await h.tick();
  assert.equal(h.pending.length, 2);
  h.pending[1].resolve({ data: true, error: null });
  await retry;
  assert.equal(h.job.production_stage, "DIG");
  assert.equal(h.eventLoads(), 1);
  assert.deepEqual(h.state.stageEvents, ["new"]);
  assert.deepEqual(h.msgs.at(-1), { box: "prodMsg", text: "prodMovedMsg:L_DIG", kind: "ok" });
  assert.equal(h.renders(), 2);
});

test("a thrown non-Error value still gives a readable message; an empty one falls back", async () => {
  const h = harness();
  const p = h.change(); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "prodMsg", text: "network down", kind: "err" });
  assert.equal(h.sel.disabled, false);

  // An Error with no message must not print its bare name ("Error").
  for (const empty of ["", undefined, null, new Error(""), new TypeError("")]) {
    const e = harness();
    const q = e.change(); await e.tick();
    e.pending[0].reject(empty);
    await q;
    assert.equal(e.msgs.at(-1).text, "errNetwork", "never a blank red line (" + empty + ")");
    assert.equal(e.sel.disabled, false);
  }
});

test("a refusal is shown in the server's own words and redrawn, as before", async () => {
  const h = harness();
  const p = h.change(); await h.tick();
  h.pending[0].resolve({ data: null, error: { message: "That job is not sold yet." } });
  await p;
  assert.equal(h.sel.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "prodMsg", text: "That job is not sold yet.", kind: "err" });
  assert.equal(h.job.production_stage, "MATERIALS");
  assert.equal(h.renders(), 1);
});

test("a no-op move (false) just redraws, with no message", async () => {
  const h = harness();
  const p = h.change(); await h.tick();
  h.pending[0].resolve({ data: false, error: null });
  await p;
  assert.equal(h.msgs.length, 0);
  assert.equal(h.renders(), 1);
  assert.equal(h.sel.disabled, false);
});

test("a saved move whose event reread throws still says Moved and redraws", async () => {
  const h = harness({ eventsThrow: true });
  const p = h.change(); await h.tick();
  h.pending[0].resolve({ data: true, error: null });
  await p;   // must not reject
  assert.equal(h.job.production_stage, "DIG", "the move was saved, so it is kept");
  assert.deepEqual(h.state.stageEvents, ["old"], "old events kept, not wiped");
  assert.deepEqual(h.msgs.at(-1), { box: "prodMsg", text: "prodMovedMsg:L_DIG", kind: "ok" });
  assert.equal(h.renders(), 1);
  assert.equal(h.warns.length, 1, "the reread failure is logged, not swallowed silently");
});

test("a second change while the first is out sends nothing", async () => {
  const h = harness();
  const p = h.change(); h.change(); await h.tick();
  assert.equal(h.pending.length, 1, "one call, not two");
  h.pending[0].resolve({ data: true, error: null }); await p;
});

test("PLANTED: the old bare await leaves the picker disabled on the unsaved stage", async () => {
  const old = plantOld(grab("moveProductionStage"));
  assert.notEqual(old, grab("moveProductionStage"), "control: the a376 lines were found and replaced");
  const h = harness({ plant: true });
  const p = h.change(); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.sel.disabled, true, "the defect: picker stuck disabled");
  assert.equal(h.sel.value, "DIG", "the defect: still showing a stage never saved");
  assert.equal(h.renders(), 0, "the defect: never redrawn");
  assert.equal(h.msgs.length, 0, "the defect: no message");
});

test("wiring: each card's picker still calls moveProductionStage; errNetwork exists in en/es/fr", () => {
  assert.match(SRC, /sel\.addEventListener\('change', \(\) => moveProductionStage\(sel\)\)/);
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(dict, /\berrNetwork:/, lang + " has errNetwork");
  }
});
