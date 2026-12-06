import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * THE CHROME OVER THE DRAWING IS ONE BAR, AND CONSOLIDATING IT DID NOT
 * QUIETLY DELETE A CONTROL.
 *
 * The drawing screen floats everything over the canvas rather than reserving
 * strips above it -- two earlier passes moved the mode switcher off a
 * full-width row and collapsed the property panel to one line. What was left
 * was a STACK at TOP-CENTER: the mode switcher, then a second row holding
 * Undo and Redo, then the snap chip, then whatever hints the current mode
 * wanted. Three rows of chrome, about 136dp, painted over the top of the
 * fence on every phone in every mode -- and the top of the drawing is where
 * somebody is working, because that is where the next point goes.
 *
 * Merging the mode switcher and the Undo/Redo pair onto ONE bar gives that
 * back. It is a trade, not a free win, and the trade is the reason this file
 * exists: the bar now has to hold two 48dp buttons as well, so on a 360dp
 * phone the scrolling mode group sees about 248dp instead of the full width
 * and shows fewer tools before it scrolls. Vertical canvas height for
 * horizontal scroll extent, which is the exchange rate the brief asked for
 * -- but an exchange where one side can silently become "the control is
 * gone" or "the control scrolled off the end and cannot be got back".
 *
 * WHAT WAS WATCHED FAILING: check 1. Against the stacked version the mode
 * switcher and Undo sat in different containers -- Undo's nearest enclosing
 * Row held only Undo and Redo -- and the check named both containers. That is
 * the change.
 *
 * WHAT WAS NOT WATCHED FAILING, and is not counted as evidence for this
 * change: checks 2 and 3 describe properties that held BEFORE the merge as
 * well. They are here because they are what the merge could break, so they
 * were proved falsifiable by mutation instead:
 *
 *   - deleting the Layers button from the right-edge column
 *       -> check 2 red, naming Layers
 *   - wrapping the new bar's Row in Modifier.horizontalScroll(...)
 *       -> check 3 red
 *
 * SurveyDrawScreen.kt was restored byte-identical afterwards. Both mutations
 * use APIs the file already imports, so neither is the kind that only breaks
 * the build; but only the UNMUTATED tree was compiled, so that is a statement
 * about the mutations' shape and not a build result.
 *
 * AND CHECK 3 DID NOT WORK THE FIRST TIME. The scroll mutation was applied
 * and all three checks stayed green, because `enclosingRow` returned only the
 * brace body and a Row's `modifier =` sits in its ARGUMENTS, ahead of the
 * brace -- so the one thing check 3 exists to see was the one thing it could
 * not see. It read as a passing check for as long as nobody tried to break
 * it. That is recorded here rather than quietly fixed because a check that
 * cannot fail is worse than no check: it occupies the place where a real one
 * would go. See the note on `enclosingRow`.
 *
 * WHY CHECK 3 IS NOT PEDANTRY. The mode group scrolls horizontally by design
 * -- six tools never fit a phone and scrolling is better than shrinking them.
 * The obvious way to fit Undo and Redo onto the same bar is to drop them in
 * that scrolling row, and it looks right on a tablet. On a narrow phone it
 * puts the one control that takes back a mistake off the end of a scroll
 * nobody knows is there. Undo has already been unreachable twice on this
 * screen -- once behind a full-screen check, once under an opaque panel; see
 * FullScreenUndoRedoTest, which pins the invariants rather than the corner
 * and which this change leaves passing untouched. A third way to lose it is
 * worth one check.
 *
 * This file reads source text, so it normalizes line endings: the worktrees
 * here are CRLF and at least one older guard goes red for that reason alone.
 */

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8").replace(/\r\n/g, "\n");

const SCREEN = "app/src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt";

/**
 * Comments and string literals blanked, so brace matching below counts only
 * real structure. Strings are blanked FIRST because this screen contains
 * literals with `/*` inside them -- the naive order swallows whole blocks and
 * reports a tidy, wrong answer. (A first draft of a sibling guard did exactly
 * that and lost a section; see a242.)
 */
function code(src) {
  return src
    .replace(/"""[\s\S]*?"""/g, '""')
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

/**
 * The source between two of the overlay's band comments, stripped ready for
 * brace matching.
 *
 * The anchors are COMMENTS, so they have to be found in the raw text and the
 * slice stripped afterwards -- stripping first deletes the very thing being
 * searched for. (It did, on the first run of this file: all three checks went
 * red saying the band comment was gone, which is a guard failing for a reason
 * that has nothing to do with what it guards.)
 */
function band(raw, from, to) {
  const start = raw.indexOf(from);
  assert.ok(start >= 0, `band comment ${from} is gone -- move this guard with it`);
  const end = raw.indexOf(to, start + 1);
  assert.ok(end > start, `band comment ${to} is gone -- move this guard with it`);
  return code(raw.slice(start, end));
}

/**
 * The innermost `Row(...) { ... }` that encloses `at`, ARGUMENT LIST AND ALL.
 * Walks every Row in the text, matches its braces, and keeps the shortest
 * span that contains the position -- which is the innermost one.
 *
 * Returning the argument list and not just the brace body is the whole
 * difference between check 3 working and check 3 being decoration. A Row's
 * `modifier =` lives in its arguments, BEFORE the opening brace, so a version
 * of this that returned only the body could never see a scroll added to the
 * bar -- and it didn't: the mutation that wraps the bar in
 * horizontalScroll(rememberScrollState()) was applied and all three checks
 * stayed green. The mutation is what found that; the check's own green told
 * me nothing, which is the point of running them.
 */
function enclosingRow(text, at) {
  let best = null;
  for (const m of text.matchAll(/\bRow\s*\(/g)) {
    // Skip the argument list by matching its parentheses.
    let i = m.index + m[0].length - 1;
    let depth = 0;
    for (; i < text.length; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") {
        depth--;
        if (depth === 0) break;
      }
    }
    // The lambda body opens at the next brace.
    const open = text.indexOf("{", i);
    if (open < 0) continue;
    let b = 0;
    let close = -1;
    for (let j = open; j < text.length; j++) {
      if (text[j] === "{") b++;
      else if (text[j] === "}") {
        b--;
        if (b === 0) {
          close = j;
          break;
        }
      }
    }
    if (close < 0) continue;
    if (at > open && at < close) {
      // From `Row(` itself, so the modifier chain is inside the span.
      const span = text.slice(m.index, close);
      if (best === null || span.length < best.length) best = span;
    }
  }
  return best;
}

test("the mode switcher and undo/redo are on one bar, not stacked", () => {
  const raw = read(SCREEN);
  const top = band(raw, "// TOP-CENTER:", "// TOP-END:");

  const mode = top.indexOf("ModeToolGroup(");
  const undo = top.indexOf("Icons.Filled.Undo");
  const redo = top.indexOf("Icons.Filled.Redo");
  assert.ok(mode >= 0, "the mode switcher left the top-centre band");
  assert.ok(undo >= 0, "Undo left the top-centre band");
  assert.ok(redo >= 0, "Redo left the top-centre band");

  const bar = enclosingRow(top, undo);
  assert.ok(bar !== null, "Undo is not inside a Row at all");

  assert.ok(
    bar.includes("ModeToolGroup("),
    "Undo/Redo are in a Row of their own below the mode switcher, so the " +
      "chrome over the drawing is two rows where it could be one -- that " +
      "second row costs the canvas about 56dp on every phone, in every mode"
  );
  assert.ok(
    bar.includes("Icons.Filled.Redo"),
    "Redo is no longer on the same bar as Undo"
  );
});

/**
 * Every control that was reachable on the drawing screen before the chrome
 * was consolidated. A merge that frees canvas height by losing a tool has
 * not freed anything.
 *
 * Each entry is a needle that must appear at least once in the screen's
 * source. These are call sites and icon names rather than a count, because
 * the point is "it is still rendered somewhere", not "it is still in the
 * place it used to be" -- the mistake that made FullScreenUndoRedoTest's own
 * first version fail the moment Undo moved for a good reason.
 */
const CONTROLS = [
  ["the mode switcher", "ModeToolGroup("],
  ["Undo", "Icons.Filled.Undo"],
  ["Redo", "Icons.Filled.Redo"],
  ["the snap chip and its cue", "SnapStrip("],
  ["full screen", "Icons.Filled.OpenInFull"],
  ["Layers", "Icons.Filled.Layers"],
  ["zoom in", "ZoomButton(Icons.Filled.Add)"],
  ["zoom out", "ZoomButton(Icons.Filled.Remove)"],
  ["reset the view", "ZoomButton(Icons.Filled.MyLocation)"],
  ["the property panel", "PropertyInfoPanel("],
  ["the nudge pad", "NudgePad("],
  ["the fit bar", "FitBar("],
  ["the way on to the estimate", "R.string.draw_to_estimate"],
  ["the run selector", "RunSelector("],
  ["mode hints", "CanvasHint("],
];

test("no control was lost in the consolidation", () => {
  const src = code(read(SCREEN));
  const missing = CONTROLS.filter(([, needle]) => !src.includes(needle)).map(
    ([name]) => name
  );
  assert.deepEqual(
    missing,
    [],
    "these controls are no longer rendered anywhere on the drawing screen: " +
      missing.join(", ")
  );
});

test("undo and redo are not inside a horizontal scroll", () => {
  const raw = read(SCREEN);
  const top = band(raw, "// TOP-CENTER:", "// TOP-END:");
  const undo = top.indexOf("Icons.Filled.Undo");
  assert.ok(undo >= 0, "Undo left the top-centre band");

  const bar = enclosingRow(top, undo);
  assert.ok(bar !== null, "Undo is not inside a Row at all");

  assert.ok(
    !bar.includes("horizontalScroll"),
    "Undo and Redo sit inside a horizontally scrolling row. The mode group " +
      "scrolls because six tools do not fit a phone; putting Undo in that " +
      "scroll puts the control that takes back a mistake off the end of it. " +
      "Keep the scroll inside ModeToolGroup and pin the buttons outside it."
  );

  // The scroll itself must still exist where it belongs -- the fix for the
  // line above must not be "stop the mode group scrolling", which would
  // shrink six tools to fit instead.
  assert.ok(
    code(raw).includes("horizontalScroll"),
    "the mode group no longer scrolls horizontally, so on a narrow phone the " +
      "tools have to shrink or be dropped instead"
  );
});
