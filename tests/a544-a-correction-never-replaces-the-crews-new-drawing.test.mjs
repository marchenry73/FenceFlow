// "Correct this run" wrote the office's copy of a fence over whatever the row
// held by then. A run the crew had deleted was "corrected" all the same, and one
// they had just re-measured was replaced by the older drawing, with no word.
//
// Runs the page's own handler and check against a fake database. No network.
//   node --test tests/a544-a-correction-never-replaces-the-crews-new-drawing.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, loadTL, src } from "./a27-pricelist-lib.mjs";

const HEAD = "$('re_save').addEventListener('click', async () => {";
const body = src.slice(src.indexOf(HEAD) + HEAD.length, src.indexOf("\n});", src.indexOf(HEAD)));
const RUN = { id: "run-7", points_encoded: "0,0;10,0", gates_encoded: "", closed_loop: false, is_teardown: false,
  start_joint: "", end_joint: null, manual_linear_feet: null, manual_corner_count: 0, color_or_finish: "Tan", label: "Back", deleted_at: null };

/** Opens run 7, lets `now` happen to the stored row, presses Save. */
async function correct(now = {}, { read, cancel } = {}) {
  const row = now === null ? null : { ...RUN, ...now }, seen = { writes: [], msgs: [], loads: 0, painted: 0 };
  const save = { disabled: false };
  let page;
  page = load(["runChangedElsewhere"], {
    $: (id) => (id === "re_save" ? save : { classList: { contains: () => false } }), canEdit: () => true, ask: async () => true,
    openJob: { id: "job-1" }, tr: (k, ...a) => [k, ...a].join(":"), plainError: (s) => s, console: { warn() {} },
    msg: (id, text, kind) => seen.msgs.push({ id, text, kind }), encodePointsList: () => "NEW", encodeGateMarkers: () => "",
    loadAll: async () => { seen.loads++; }, paintJobRuns: () => { seen.painted++; }, showJob() {}, repriceAfterRunChange: async () => true,
    db: { from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => {
        if (cancel) page.close();
        return read ? read() : { data: row, error: null };
      } }) }),
      update: (patch) => ({ eq: async () => { seen.writes.push(patch); return { error: null }; } }),
    }) },
  }, `let runEdit = { dirty: true, run: ${JSON.stringify(RUN)}, points: [], gates: [], teardown: false, startJoint: "", endJoint: "" };
    const runEditClose = () => { runEdit = null; };
    const press = async () => {${body}\n};`, { press: "press", close: "runEditClose", editor: "() => runEdit" });
  await page.press();
  return { ...seen, save, open: !!page.editor() };
}

test("a run re-measured or deleted on a phone meanwhile is not written over", async () => {
  for (const [now, why] of [[{ points_encoded: "0,0;25,0" }, "reRunMoved"], [{ gates_encoded: "5,4" }, "reRunMoved"],
    [{ manual_linear_feet: 80 }, "reRunMoved"], [{ deleted_at: "2026-12-12T10:00:00Z" }, "reRunGone"], [null, "reRunGone"]]) {
    const w = await correct(now);
    assert.equal(w.writes.length, 0, JSON.stringify(now));
    assert.deepEqual(w.msgs.at(-1), { id: "re_msg", text: "reSaveFailed:" + why, kind: "err" });
    assert.deepEqual([w.open, w.save.disabled], [true, false], "the edit stays on screen");
    assert.deepEqual([w.loads, w.painted], [1, 1], "opening it again shows the new drawing");
  }
});

test("an unchanged run, or one given a new colour or label, is corrected as before", async () => {
  for (const now of [{}, { color_or_finish: "White", label: "Rear" }, { end_joint: "" }]) {
    const w = await correct(now);
    assert.equal(w.writes.length, 1, JSON.stringify(now));
    assert.deepEqual([w.msgs.at(-1).text, w.open], ["reSaved", false]);
  }
});

test("if the run can't be read nothing is written, and the reason is shown", async () => {
  const refused = await correct({}, { read: () => ({ data: null, error: { message: "no answer" } }) });
  const offline = await correct({}, { read: () => { throw new TypeError(""); } });
  assert.deepEqual([refused.writes.length, offline.writes.length], [0, 0]);
  assert.equal(refused.msgs.at(-1).text, "reSaveFailed:no answer");
  assert.equal(offline.msgs.at(-1).text, "reSaveFailed:errNetwork");
  assert.deepEqual([refused.save.disabled, offline.save.disabled], [false, false]);
});

test("Cancel pressed while that is being asked writes nothing", async () => {
  const w = await correct({}, { cancel: true });
  assert.deepEqual([w.writes.length, w.save.disabled], [0, false]);
});

test("the sentence exists in all three languages", () => {
  const TL = loadTL();
  assert.equal(new Set(["en", "es", "fr"].map((l) => TL[l].reRunMoved)).size, 3);
});
