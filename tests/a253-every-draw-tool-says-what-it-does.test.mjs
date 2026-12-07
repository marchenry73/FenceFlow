// a253-every-draw-tool-says-what-it-does -- pick a tool in the draw bar and a sentence under it says what that tool does.
//
// WHY THIS EXISTS. The switcher is ten one-word buttons in a scrolling row (ModeToolGroup). "Adjust", "Attach",
// "Mark Site" and the pair "Move Fence" / "Move View" do not tell a new crew member which tool to pick, and two of
// them differ by one word while one edits the drawing and the other does not.
//
// Six of the ten already had a line under the bar, as separate `if (mode == ...)` blocks. Four -- Draw, Calibrate,
// Gate and Mark Site -- had none at all, and the mechanism had no way to notice: a mode could be added to
// `visibleModes` with no help text and nothing would say so. So the help now comes from ONE function with an
// exhaustive `when`, which is what makes "every tool" true at compile time rather than by inspection.
//
// WHAT IS PROVEN. Every SurveyMode has a description; it is rendered under the bar from that one function; the
// strings exist in all three languages; the buttons carry the sentence to a screen reader; and the two modes whose
// confusion is dangerous say plainly whether the drawing changes.
//
// WHAT IS NOT PROVEN. That it LOOKS right -- this reads source, not pixels. The exhaustiveness of the `when` is
// enforced by the Kotlin compiler, not here; this file checks that the function exists, is the thing the bar uses,
// and names every mode.
//
//   node --test tests/a253-every-draw-tool-says-what-it-does.test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const SCREEN = "app/src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt";
const VM = "app/src/main/java/com/fenceestimator/app/ui/survey/SurveyViewModel.kt";
const LOCALES = ["values", "values-es", "values-fr"];

const stripKt = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
const read = (p) => stripKt(readFileSync(p, "utf8"));
const strings = (loc) => readFileSync(`app/src/main/res/${loc}/strings.xml`, "utf8");

/** Every value of the SurveyMode enum, read from the enum itself rather than copied. */
function modes() {
  const m = read(VM).match(/enum class SurveyMode \{([^}]*)\}/);
  assert.ok(m, "SurveyMode enum not found");
  return m[1].split(",").map((s) => s.trim()).filter(Boolean);
}

/** The body of `modeHelpRes`, which is the single source of the help text. */
function helpFn() {
  const src = read(SCREEN);
  const at = src.indexOf("fun modeHelpRes(");
  assert.notEqual(at, -1, "modeHelpRes does not exist: the bar has no single source of help text");
  const open = src.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  assert.fail("unbalanced braces in modeHelpRes");
}

test("every tool in the switcher has a description, with none left out", () => {
  const fn = helpFn();
  const missing = modes().filter((m) => !new RegExp(`SurveyMode\\.${m}\\b`).test(fn));
  assert.deepEqual(missing, [],
    "these modes have no help text, so picking them says nothing: " + missing.join(", "));
  // There are ten of them; a function that happened to name none would pass
  // the filter above vacuously.
  assert.ok(modes().length >= 10, `only ${modes().length} modes read from the enum -- parser is wrong`);
});

test("the bar actually renders it, under the buttons", () => {
  const src = read(SCREEN);
  assert.match(src, /modeHelpRes\(mode\)/,
    "nothing calls modeHelpRes with the selected mode, so the function is dead code and no help appears");
  // It must be rendered as text, not merely computed.
  assert.match(src, /stringResource\(\s*modeHelpRes\(mode\)\s*\)/,
    "modeHelpRes is called but its result is never resolved to a string");
});

test("a screen reader gets the sentence, not just the one-word label", () => {
  const src = read(SCREEN);
  const at = src.indexOf("private fun ModeToolGroup(");
  const group = src.slice(at, at + 2000);
  assert.match(group, /contentDescription/,
    "the segmented buttons carry no contentDescription, so a screen reader still reads one word");
  assert.match(group, /modeHelpRes/,
    "the buttons' description does not come from the same help text, so the two can drift");
});

test("the dangerous pair says plainly whether the drawing changes", () => {
  // Move Fence and Move View sit next to each other, differ by one word, and
  // one of them edits a priced drawing. With the labels deliberately left
  // alone, these two sentences are the only thing between them.
  const en = strings("values");
  const moveFence = en.match(/<string name="draw_move_all_hint">([^<]*)</)[1];
  const moveView = en.match(/<string name="mode_help_move_view">([^<]*)</)[1];
  assert.match(moveFence, /drawing/i, "Move Fence's sentence does not mention the drawing");
  assert.match(moveView, /nothing|no /i,
    "Move View's sentence does not say that nothing changes, so it reads like Move Fence");
  assert.notEqual(moveFence, moveView, "the two sentences are identical");
  // Remove says WHAT comes off, not "the run".
  const remove = en.match(/<string name="draw_remove_hint">([^<]*)</)[1];
  assert.match(remove, /gate|marker/i, "Remove's sentence does not name what a tap takes off");
});

test("every help string resolves in all three languages", () => {
  const fn = helpFn();
  const keys = [...new Set([...fn.matchAll(/R\.string\.(\w+)/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 10, `modeHelpRes names only ${keys.length} strings -- expected one per mode`);
  for (const loc of LOCALES) {
    const xml = strings(loc);
    for (const k of keys) {
      const m = xml.match(new RegExp(`<string name="${k}">([\\s\\S]*?)</string>`));
      assert.ok(m, `${k} is missing from ${loc}/strings.xml`);
      assert.notEqual(m[1].trim(), "", `${k} is blank in ${loc}/strings.xml`);
    }
  }
});

test("no mode shows two lines saying the same thing", () => {
  // The four non-stateful hints were replaced by the help line, reusing their
  // own resources where the copy was already right, so there is nothing left
  // to drift. Curve and Attach keep theirs ON PURPOSE -- they say which tap
  // comes next, which a static description cannot -- so they are allowed.
  const src = read(SCREEN);
  for (const dead of ["survey_drag_to_move", "misc_survey_adjust_canvas_hint"]) {
    assert.doesNotMatch(src, new RegExp(`CanvasHint\\([^)]*${dead}`),
      `${dead} is still rendered as a canvas hint as well as in the help line -- two lines, one meaning`);
  }
  // Control: the stateful ones ARE still there, so the check above is about
  // duplication and not about having deleted the hint stack.
  assert.match(src, /attach_hint_first/, "control: Attach's step hint is gone, which was not the intent");
  assert.match(src, /draw_curve_hint_start/, "control: Curve's step hint is gone, which was not the intent");
});

// -------------------------------------------------------------------- canaries

test("CANARY: the checks fail when the wiring is taken out", () => {
  const src = read(SCREEN);
  // Remove the call site: the render check must fail.
  const noCall = src.replace(/stringResource\(\s*modeHelpRes\(mode\)\s*\)/, "/*gone*/");
  assert.notEqual(noCall, src, "the call-site plant matched nothing, so that check proves nothing");
  assert.doesNotMatch(noCall, /stringResource\(\s*modeHelpRes\(mode\)\s*\)/,
    "the render check still passes with the call site removed");
  // Remove a mode from the mapping: the coverage check must fail.
  const fn = helpFn();
  const dropped = fn.replace(/SurveyMode\.MARKER\b/, "SurveyMode.NOTHING");
  assert.notEqual(dropped, fn, "the mode plant matched nothing");
  assert.doesNotMatch(dropped, /SurveyMode\.MARKER\b/,
    "coverage would still pass with Mark Site dropped from the mapping");
});

test("CANARY: a blank description is caught", () => {
  // The language check reads the real file; prove it rejects a blank value
  // rather than merely finding the key.
  const xml = strings("values").replace(
    /<string name="mode_help_gate">[\s\S]*?<\/string>/,
    '<string name="mode_help_gate"></string>');
  const m = xml.match(/<string name="mode_help_gate">([\s\S]*?)<\/string>/);
  assert.ok(m, "the blanking plant did not match");
  assert.equal(m[1].trim(), "", "the plant did not actually blank the string");
  // And the real one is not blank -- the control for the above.
  const real = strings("values").match(/<string name="mode_help_gate">([\s\S]*?)<\/string>/);
  assert.notEqual(real[1].trim(), "", "control: Gate's real description is blank");
});
