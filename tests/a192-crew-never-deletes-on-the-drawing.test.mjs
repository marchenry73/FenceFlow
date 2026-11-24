// A192 -- TWO THINGS A CREW PHONE COULD STILL DELETE ON THE DRAWING.
//
// The owner's standing rule, which he was asked to decide twice: crew never
// delete anything. It is already enforced on three sibling controls on this
// very screen --
//
//   * the run-delete icon in the toolbar:  if (session.canDelete) { ... }
//   * the REMOVE tool in the mode picker:  if (canDeleteHere) add(SurveyMode.ERASE ...)
//   * the gate-removal question:           if (!session.canDelete) pendingGateErase = null
//
// -- and each of those is HIDDEN rather than greyed out, deliberately: a
// disabled delete invites a crew member to ask the office to switch on
// something that was never meant to be theirs.
//
// Two ways through were left open:
//
//   (a) THE SITE-MARKER X. The "already marked" list inside the marker dialog
//       puts an X beside every marker, wired straight to
//       viewModel.deleteSiteMarker. Its only guard was viewerIsGuestDemo(),
//       which refuses a VISITOR and says nothing about a crew member. No
//       confirmation either -- while the tap-to-remove path for the same
//       marker raises a dialog, re-reads the permission and re-finds the
//       marker before writing.
//
//   (b) THE "CLEAR" ACTION in the property panel. Shown on `editable`, which
//       is `!session.isGuestDemo` -- the guest question again, not the delete
//       question -- and clearPoints() goes through editRun, which is
//       guest-only too. So a crew phone could wipe every point and every gate
//       off a priced side, which is the drawing the takeoff, the post count,
//       the material order and the price are all built from.
//
// Both are fixed the way the gate dialog does it: gated on session.canDelete,
// hidden not greyed, AND checked again at the action rather than only at the
// button -- because a permission read once further up a screen and acted on
// further down survives a recomposition with a different session, and this
// screen stays open across a role change the office pushes down.
//
// A check on the SOURCE, like tests/a125, which covers the three siblings:
// exercising these needs a canvas, a finger and a live session. Each
// assertion names the exact expression that shipped, and there is a canary
// per fix, so a revert reads as a failure rather than as a clean file.
//
// Run: node --test tests/a192-crew-never-deletes-on-the-drawing.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const SCREEN = read("app/src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt");
const VM = read("app/src/main/java/com/fenceestimator/app/ui/survey/SurveyViewModel.kt");

/** Comments out. A comment saying crew may not delete is not a gate. */
const code = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1 ");

const SCREEN_CODE = code(SCREEN);
const VM_CODE = code(VM);

/** The text from [marker] to the brace that closes the block it opens. */
function blockAt(text, marker, what) {
  const start = text.indexOf(marker);
  assert.ok(start >= 0, `the gate being checked for is gone or was renamed: ${what} (looked for \`${marker}\`)`);
  const open = text.indexOf("{", start + marker.length - 1);
  assert.ok(open >= 0, `no block opens after ${what}`);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  assert.fail(`unbalanced braces after ${what}`);
}

/** A call's argument list: `Name(` to its matching `)`. */
function callAt(text, marker, what) {
  const start = text.indexOf(marker);
  assert.ok(start >= 0, `${what} is gone (looked for \`${marker}\`)`);
  const open = start + marker.length - 1;
  assert.equal(text[open], "(", `the marker for ${what} must end in its own \`(\``);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return text.slice(start, i + 1);
  }
  assert.fail(`unbalanced parens after ${what}`);
}

/** A composable's own text: its `private fun Name(` to its closing brace. */
function fnBody(text, name) {
  const at = text.indexOf(`private fun ${name}(`);
  assert.ok(at > 0, `${name} is gone from the screen -- re-read this file`);
  // Past the parameter list's matching ')' first: default values can contain
  // braces of their own.
  let i = text.indexOf("(", at), depth = 0, close = -1;
  for (; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) { close = i; break; }
  }
  assert.ok(close > 0, `could not find the end of ${name}'s parameter list`);
  const open = text.indexOf("{", close);
  depth = 0;
  for (let j = open; j < text.length; j++) {
    if (text[j] === "{") depth++;
    else if (text[j] === "}" && --depth === 0) return text.slice(at, j + 1);
  }
  assert.fail(`unbalanced braces in ${name}`);
}

test("POSITIVE CONTROL: the screen, both controls and the three siblings are all found", () => {
  assert.ok(SCREEN_CODE.length > 50000, `the screen read ${SCREEN_CODE.length} chars -- check the path`);
  assert.match(SCREEN_CODE, /private fun SiteMarkerDialog\(/, "SiteMarkerDialog is gone");
  assert.match(SCREEN_CODE, /private fun PropertyInfoPanel\(/, "PropertyInfoPanel is gone");
  assert.match(SCREEN_CODE, /onClick = onClear/, "the Clear button is gone");
  assert.match(VM_CODE, /fun deleteSiteMarker\(marker: SiteMarker\)/, "deleteSiteMarker is gone");
  assert.match(VM_CODE, /fun clearPoints\(\)/, "clearPoints is gone");
  // The three that were already right. If the shape being copied has moved,
  // everything below is copying the wrong thing.
  assert.match(VM_CODE, /private fun viewerMayDelete\(\): Boolean/, "viewerMayDelete is gone");
  assert.match(VM_CODE, /fun eraseRun\(runId: Long\) \{\s*\n\s*if \(!viewerMayDelete\(\)\) return/,
    "eraseRun no longer opens with the delete refusal -- the shape being copied has changed");
  assert.match(SCREEN_CODE, /if \(!session\.canDelete\) \{\s*\n\s*pendingGateErase = null/,
    "the gate dialog no longer re-checks canDelete -- the shape being copied has changed");
});

// -------------------------------------------------------------------------
// (a) THE SITE-MARKER X
// -------------------------------------------------------------------------

test("the marker X is hidden from anyone who may not delete", () => {
  const body = fnBody(SCREEN_CODE, "SiteMarkerDialog");
  assert.match(body, /canDelete: Boolean/,
    "SiteMarkerDialog does not take canDelete: it cannot tell a crew member from an owner");
  // Hidden, not greyed -- the convention the run-delete icon and Remove mode
  // both follow on this screen.
  assert.ok(!/IconButton\(\s*enabled = canDelete/.test(body),
    "the marker X is merely disabled for crew: this screen hides deletes rather than greying them");
  const gate = blockAt(body, "if (canDelete)", "the marker X's canDelete gate");
  assert.match(gate, /IconButton\(onClick = \{ pendingMarkerDelete = marker \}\)/,
    "the marker X is not inside the canDelete gate");
  // And the shipped wiring is gone: a tap straight to the delete.
  assert.ok(!/IconButton\(onClick = \{ onDelete\(marker\) \}\)/.test(body),
    "the marker X still calls onDelete on the tap -- an ungated, unconfirmed delete");
});

test("the marker X asks first, and re-checks the permission when answered", () => {
  const body = fnBody(SCREEN_CODE, "SiteMarkerDialog");
  const confirm = blockAt(body, "pendingMarkerDelete?.let", "the marker X's confirmation");
  assert.ok(confirm.length > 300, `the confirmation block read ${confirm.length} chars`);
  // The gate dialog's exact shape: re-read the permission AND re-find the
  // target, so a marker that went while the question was up cannot be
  // answered for, and a role change while it is up cannot be acted on.
  assert.match(confirm, /if \(!canDelete \|\| existing\.none \{ it\.id == marker\.id \}\)/,
    "the confirmation does not re-check canDelete and re-find the marker when answered");
  assert.match(confirm, /AlertDialog\(/, "the marker X no longer raises a dialog at all");
  assert.match(confirm, /onDelete\(marker\)/, "the confirmation does not actually delete on confirm");
  // Nothing deletes before the question is answered.
  const beforeConfirm = body.slice(0, body.indexOf("pendingMarkerDelete?.let"));
  assert.ok(!/onDelete\(/.test(beforeConfirm),
    "onDelete is called somewhere before the confirmation: that is a delete with no question");
});

test("the caller hands SiteMarkerDialog the live session's answer", () => {
  // Read from the session, not invented, and not a constant true.
  const call = blockAt(SCREEN_CODE, "markerDialogPoint?.let", "the marker dialog's call site");
  assert.match(call, /canDelete = session\.canDelete/,
    "the marker dialog is not told the live session's delete permission");
  assert.ok(!/canDelete = true/.test(call), "the marker dialog is handed a hardcoded `true`");
});

test("deleteSiteMarker refuses in the view model too, not only on the screen", () => {
  const fn = VM_CODE.slice(
    VM_CODE.indexOf("fun deleteSiteMarker(marker: SiteMarker)"),
    VM_CODE.indexOf("fun addGate("),
  );
  assert.ok(fn.length > 40 && fn.length < 2000, `deleteSiteMarker read ${fn.length} chars`);
  // The guest refusal stays FIRST -- the guest demo carries capabilities a
  // real crew member does not, so asking "may I delete" first would let a
  // visitor through. Same ordering setTeardownCharge uses.
  const guestAt = fn.indexOf("if (viewerIsGuestDemo()) return");
  const deleteAt = fn.indexOf("if (!viewerMayDelete()) return");
  assert.ok(guestAt > 0, "deleteSiteMarker lost its guest refusal");
  assert.ok(deleteAt > 0,
    "deleteSiteMarker has no delete-permission refusal: its only guard is the guest check, " +
    "which says nothing about a crew member");
  assert.ok(guestAt < deleteAt, "the guest refusal must come first, before the delete check");
  // And both come before anything is written.
  const writeAt = fn.indexOf("repository.deleteSiteMarker(");
  assert.ok(writeAt > deleteAt, "the marker is deleted before the permission is checked");
});

// -------------------------------------------------------------------------
// (b) "CLEAR" -- EVERY POINT AND GATE ON A PRICED SIDE
// -------------------------------------------------------------------------

test("Clear is hidden from anyone who may not delete", () => {
  const body = fnBody(SCREEN_CODE, "PropertyInfoPanel");
  assert.match(body, /canDelete: Boolean/,
    "PropertyInfoPanel does not take canDelete: it cannot tell a crew member from an owner");
  // Two separate questions, deliberately nested rather than `&&`-ed: editable
  // is "is this a visitor", canDelete is "may this person delete". The guest
  // gate is also what GuestReadOnlyTest reads, by that exact text.
  const editableGate = blockAt(body, "if (editable) {", "the Clear button's guest gate");
  assert.match(editableGate, /onClick = onClear/,
    "the Clear button left its editable gate: a guest can clear a drawing again");
  const deleteGate = blockAt(editableGate, "if (canDelete) {", "the Clear button's canDelete gate");
  assert.match(deleteGate, /onClick = onClear/,
    "the Clear button is not inside a canDelete gate: a crew phone can wipe a priced side");
  assert.ok(!/OutlinedButton\(\s*onClick = onClear,\s*enabled = canDelete/.test(body),
    "Clear is merely disabled for crew: this screen hides deletes rather than greying them");
});

test("the caller hands PropertyInfoPanel the live session's answer", () => {
  // The call site, not the declaration: the panel is mounted once, above the
  // canvas, and it is that mount that has to read the session.
  const call = callAt(SCREEN_CODE, "PropertyInfoPanel(", "the property panel's call site");
  assert.ok(call.length > 500 && !call.includes("private fun"),
    `the slice is not the call site -- read ${call.length} chars`);
  assert.match(call, /canDelete = session\.canDelete/,
    "the property panel is not told the live session's delete permission");
  assert.ok(!/canDelete = true/.test(call), "the property panel is handed a hardcoded `true`");
});

test("clearPoints refuses in the view model too", () => {
  const fn = VM_CODE.slice(
    VM_CODE.indexOf("fun clearPoints()"),
    VM_CODE.indexOf("fun toggleClosedLoop("),
  );
  assert.ok(fn.length > 40 && fn.length < 2000, `clearPoints read ${fn.length} chars`);
  const deleteAt = fn.indexOf("if (!viewerMayDelete()) return");
  assert.ok(deleteAt > 0,
    "clearPoints has no delete-permission refusal: it only goes through editRun, which is " +
    "guest-only, so a crew phone can still wipe every point and gate on a priced side");
  // Still through the funnel, which is where the guest refusal and the undo
  // step live -- a Clear that cannot be undone is worse, not better.
  const editRunAt = fn.indexOf("editRun(");
  assert.ok(editRunAt > deleteAt,
    "clearPoints writes before the permission is checked, or stopped using the editRun funnel");
  assert.match(fn, /commitEdit\(run, run\.copy\(pointsEncoded = "", gatesEncoded = ""\)\)/,
    "Clear no longer records one undo step for the whole run: a mistaken Clear is unrecoverable");
});

// -------------------------------------------------------------------------
// TEETH
// -------------------------------------------------------------------------

test("CANARY: the shipped marker X is detected", () => {
  const pretend = `
    existing.forEach { marker ->
      Row {
        IconButton(onClick = { onDelete(marker) }) {
          Icon(Icons.Filled.Clear, contentDescription = null)
        }
      }
    }`;
  assert.ok(/IconButton\(onClick = \{ onDelete\(marker\) \}\)/.test(pretend),
    "THE CANARY DID NOT FIRE: a tap wired straight to the delete read as gated");
  assert.ok(!/if \(canDelete\)/.test(pretend),
    "THE CANARY DID NOT FIRE: a snippet with no canDelete gate read as having one");
});

test("CANARY: Clear gated on editable alone is detected", () => {
  const pretend = `
                if (editable) {
                    OutlinedButton(onClick = onClear, modifier = Modifier.align(Alignment.End)) {
                        Icon(Icons.Filled.Clear, contentDescription = null)
                        Text(" " + stringResource(R.string.draw_clear))
                    }
                }`;
  const gate = blockAt(pretend, "if (editable) {", "planted guest gate");
  assert.match(gate, /onClick = onClear/, "THE CANARY DID NOT FIRE: the planted gate was not found");
  assert.ok(!/if \(canDelete\) \{/.test(gate),
    "THE CANARY DID NOT FIRE: Clear behind the guest gate alone read as behind a delete gate");
});

test("CANARY: a view-model guard made only of the guest check is detected", () => {
  const pretend = `
    fun deleteSiteMarker(marker: SiteMarker) {
        if (viewerIsGuestDemo()) return
        viewModelScope.launch { repository.deleteSiteMarker(marker) }
    }`;
  assert.ok(pretend.indexOf("if (viewerIsGuestDemo()) return") > 0,
    "THE CANARY DID NOT FIRE: the guest check was not found in the planted body");
  assert.equal(pretend.indexOf("if (!viewerMayDelete()) return"), -1,
    "THE CANARY DID NOT FIRE: a body with only the guest check read as having the delete check");
});
