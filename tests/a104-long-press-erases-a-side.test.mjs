// a104: LONG-PRESS A SIDE TO ERASE IT.
//
// He asked to be able to remove a fence from the drawing and chose
// long-press-and-confirm. The erase ITSELF already existed -- a bin in the top
// tool bar, acting on the selected run, behind session.canDelete -- but that
// bar overflows, so the control sat off the end of it and was effectively
// unreachable. This is a second way to reach the same dialog, not a second
// delete path.
//
// THE TRAP THIS FILE EXISTS FOR. `pendingRunErase` was
// `remember(selectedRunId)`: a boolean meaning "erase the selected one". The
// obvious implementation -- select the pressed side, then raise the flag --
// SILENTLY FAILS, because changing the selection rebuilds that state and
// resets it to false, so the dialog never opens. And it would have passed a
// casual test, because long-pressing the ALREADY-SELECTED side changes no key
// and works. viewZoom and viewPan are keyed the same way, so selecting on
// long-press would also have thrown away his zoom and pan on every press.
//
// So the run id travels instead and nothing touches the selection.
//
// Source-level, like a95/a100/a103: a Compose gesture and a ViewModel needing
// a repository and a coroutine scope. The GESTURE ITSELF CANNOT BE PROVEN
// HERE -- whether a long press is felt, and whether consuming the lift really
// stops the tap layer dropping a corner, is a device question. What is pinned
// is everything that would be wrong on ANY device.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const SCREEN = read("app/src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt");
const VM = read("app/src/main/java/com/fenceestimator/app/ui/survey/SurveyViewModel.kt");
const LIST_VM = read("app/src/main/java/com/fenceestimator/app/ui/runs/FenceRunListViewModel.kt");

test("the erase target is carried by ID, not keyed on the selection", () => {
  assert.match(SCREEN, /var pendingEraseRunId by remember \{ mutableStateOf<Long\?>\(null\) \}/,
    "the pending-erase state must be a run id and must NOT be remember(selectedRunId)");
  assert.ok(!/var pendingRunErase by remember\(selectedRunId\)/.test(SCREEN),
    "the selection-keyed boolean is back; the dialog will never open for a long-pressed side");
});

/**
 * Where the long-press hit test is, by what it DOES rather than by the name of
 * the function it calls.
 *
 * This file pinned the literal `val hit = viewModel.runNearest(at, reach)` in
 * two places. runNearest() became a one-line delegate to wallNearest() -- which
 * also answers WHICH SIDE was hit, the thing pendingEraseWall needs -- and the
 * screen was moved onto it. The behaviour did not change in any way; both
 * assertions went red and reported "the hit test is gone" about a hit test
 * sitting right there. A guard pinned to a name is a guard a rename silently
 * turns off, so this accepts either name and is named once.
 */
function hitTestAt(src) {
  const at = src.search(/val hit = viewModel\.(wallNearest|runNearest)\(at, reach\)/);
  assert.ok(at > 0, "the long-press hit test is gone");
  return at;
}

test("the long-press does not touch the selection", () => {
  // Selecting would reset pendingEraseRunId only if it were keyed -- but it
  // would still throw away viewZoom and viewPan, which ARE keyed.
  const i = hitTestAt(SCREEN);
  const branch = SCREEN.slice(i, i + 700);
  assert.ok(!/selectRun\(/.test(branch), "the long-press must not select the run it is about to erase");
  // hit is a (run, wallIndex) pair now that the hit test answers which SIDE
  // was pressed, so the run id is hit.first.id. Either spelling is accepted
  // for the same reason hitTestAt accepts either name: what matters is that
  // the id comes from the thing that was pressed and not from the selection.
  assert.match(branch, /pendingEraseRunId = hit(\.first)?\.id/);
});

test("the dialog erases the run it NAMED, not the selected one", () => {
  assert.match(VM, /fun eraseRun\(runId: Long\)/, "there should be an erase-by-id");
  assert.match(SCREEN, /viewModel\.eraseRun\(target\)/,
    "the confirm button must erase the id the dialog is about, not the selection");
  assert.match(SCREEN, /val target = eraseTarget\.id/);
});

test("both ways in ask the permission, and so does the dialog", () => {
  // Three layers. A guard that lives only on the path you happened to read is
  // a guard the other path does not have.
  assert.match(SCREEN, /if \(session\.canDelete\) \{/, "the toolbar button stays gated");
  assert.match(SCREEN, /pendingEraseRunId != null && session\.canDelete/, "the dialog re-reads it");
  assert.match(SCREEN, /if \(session\.canDelete && eraseMode\)/, "the gesture layer is gated");
  const eraseById = VM.slice(VM.indexOf("fun eraseRun(runId: Long)"));
  assert.match(eraseById.slice(0, 200), /if \(!viewerMayDelete\(\)\) return/,
    "eraseRun must ask viewerMayDelete() first, like eraseSelectedRun does");
  const eraseSel = VM.slice(VM.indexOf("fun eraseSelectedRun()"));
  assert.match(eraseSel.slice(0, 160), /if \(!viewerMayDelete\(\)\) return/,
    "eraseSelectedRun must keep its own first check -- GuestReadOnlyTest pins it");
});

test("erasing a side he long-pressed does not move the selection out from under him", () => {
  const body = VM.slice(VM.indexOf("fun eraseRun(runId: Long)"));
  assert.match(body.slice(0, 1800), /if \(_selectedRunId\.value == run\.id\) \{/,
    "the selection should only be reassigned when the erased run WAS the selected one");
});

test("the hit test takes the NEAREST side, and scales its reach with zoom", () => {
  assert.match(VM, /fun runNearest\(p: FencePoint, reach: Float\): FenceRun\?/);
  // runNearest DELEGATES -- it is `wallNearest(p, reach)?.first` and has been
  // since a wall index was needed as well as a run. So the nearest-wins rule
  // is read from wallNearest, whose body holds it. This used to read 900
  // characters from runNearest and happened to reach into wallNearest below
  // it; a doc comment grew and the check went red with nothing wrong, which
  // is a guard pinned to a layout rather than to a rule.
  assert.match(VM, /fun runNearest\([^)]*\): FenceRun\? = wallNearest\(p, reach\)\?\.first/,
    "runNearest no longer delegates to wallNearest -- re-read this check");
  const from = VM.indexOf("fun wallNearest(");
  assert.ok(from > 0, "wallNearest is gone");
  const near = VM.slice(from, VM.indexOf("fun gateNearest("));
  assert.ok(near.length > 300 && near.length < 4000, `wallNearest read ${near.length} chars`);
  assert.match(near, /bestDistance/, "it must keep the closest, not the first within reach");
  assert.match(near, /if \(d <= bestDistance\)/,
    "it no longer compares each candidate against the best so far");
  // A fixed distance in drawing units makes every side pressable at once when
  // zoomed out, and none of them reachable when zoomed in.
  assert.match(SCREEN, /VERTEX_HIT_RADIUS_PX \/ transform\.scale/,
    "the reach must be divided by the view scale so it is constant on screen");
});

test("a zero-length segment does not divide by zero", () => {
  // Two coincident points is exactly what a double-tap used to leave behind.
  const d = VM.slice(VM.indexOf("private fun distanceToSegment("));
  assert.match(d.slice(0, 700), /if \(lengthSq <= 0f\) return/);
});

test("the gesture is its own layer, so a slow tap still places a corner", () => {
  // Compose does not fire onTap after a long press, so onLongPress on the
  // shared detectTapGestures would swallow a slow, careful tap -- and in GATE
  // and MARKER a held finger IS a placement.
  assert.ok(!/detectTapGestures\(\s*onLongPress/.test(SCREEN),
    "the long press must not be bolted onto the shared tap detector");
  assert.match(SCREEN, /awaitLongPressOrCancellation\(down\.id\)/);
  // On a miss: nothing consumed, so every existing gesture behaves as before.
  const i = hitTestAt(SCREEN);
  assert.match(SCREEN.slice(i, i + 900), /if \(hit != null\) \{/,
    "consuming must be conditional on a hit");
});

test("a duplicated run gets its own cloud identity", () => {
  // Not this feature, found while building it: run.copy() does not re-evaluate
  // the syncId default, so a copy carried the ORIGINAL's id. Deleting the copy
  // would then tombstone the original on every phone -- which long-press erase
  // makes a great deal easier to do by accident.
  const dup = LIST_VM.slice(LIST_VM.indexOf("fun duplicateRun("));
  assert.match(dup.slice(0, 2600), /syncId = java\.util\.UUID\.randomUUID\(\)\.toString\(\)/,
    "a duplicate must get a fresh syncId, or deleting it kills the original everywhere");
  assert.match(dup.slice(0, 2600), /startJoint = ""/, "a copy is not standing at the original's shared post");
  assert.match(dup.slice(0, 2600), /endJoint = ""/);
});

test("and so does a side copied on the drawing screen", () => {
  // THE SECOND COPY PATH. Copy Side on the drawing screen carries exactly the
  // hazard the test above was written for, so the rule lives beside it rather
  // than in a file of its own: a third copy path anywhere means a third block
  // here.
  //
  // This one was built with the rule already in it, so unlike most of this
  // file it was never seen failing against real code. It is here to stop the
  // rule being lost later, and its teeth were checked by mutation instead.
  const i = VM.indexOf("fun copySelectedRun()");
  assert.ok(i > 0, "copySelectedRun is gone -- if Copy Side moved, move this with it");
  const copy = VM.slice(i, i + 2200);

  assert.match(
    copy,
    /syncId = java\.util\.UUID\.randomUUID\(\)\.toString\(\)/,
    "a copied side must get a fresh syncId, or deleting the copy kills the " +
      "original on every phone",
  );
  assert.match(
    copy,
    /startJoint = ""/,
    "an inherited start joint makes the engine deduct a post for a corner the " +
      "copy does not have",
  );
  assert.match(copy, /endJoint = ""/, "the same for the far end");

  // And it goes through the guarded edit path rather than writing straight to
  // the repository: that is where the guest-demo refusal, the drawing lock and
  // the fresh re-read of the row come from.
  assert.match(
    copy,
    /editRun\(_selectedRunId\.value\)/,
    "copySelectedRun writes outside editRun, so it has lost the guest refusal " +
      "and the drawing lock",
  );
});
