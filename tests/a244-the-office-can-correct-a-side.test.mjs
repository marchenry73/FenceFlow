/**
 * THE OFFICE RUN EDITOR: correcting one side must not re-price the others.
 *
 * "That side's 38, not 35" used to mean redrawing the run on a phone, because
 * the office's run viewer was read-only. The editor added on 4 Dec 2026
 * corrects four things -- a side's length, the gates, the teardown flag, and
 * which other run each end joins to -- and every one of them changes money:
 *
 *   - a run's points ARE its footage, and its footage is its price;
 *   - a gate's width comes off the labour footage and is charged at the gate
 *     rate instead;
 *   - a teardown run is demolition, not fence;
 *   - a joint bills the shared post once rather than twice.
 *
 * So the editor's geometry is pinned here rather than trusted. Three
 * properties matter more than the arithmetic:
 *
 * 1. ONLY THE SIDE THAT WAS CORRECTED CHANGES. The side grows along its own
 *    direction and the rest of the polyline is carried by the same vector, so
 *    the other sides keep their lengths AND the corners keep their angles. An
 *    editor that re-scaled the whole run, or that moved one point and left
 *    the neighbouring side longer by a hypotenuse, would silently re-price
 *    fence nobody mentioned on the phone.
 *
 * 2. GATES TRAVEL WITH THE FENCE. A gate is stored as an absolute point, not
 *    as an offset along its side. Stretching side 1 of a four-sided yard and
 *    leaving the gates behind would leave a gate hanging in the garden -- and
 *    because the takeoff charges gate footage out of labour footage, a gate
 *    that drifts onto another side changes what that side costs.
 *
 * 3. A REFUSAL IS A REFUSAL. Every impossible edit returns null and changes
 *    nothing, because the alternative is producing a plausible number, and
 *    the number is a price. The closing leg of a loop is the interesting one:
 *    it cannot be stretched by moving later points, since there are none, so
 *    it would have to move the FIRST point -- which re-lengths the side
 *    before it too, without being asked.
 *
 * Every check that could pass vacuously has a positive control beside it.
 */
import { readFileSync } from "node:fs";
import { pageWithTable } from "./a27-pricelist-lib.mjs";
import {
  runSideFeet, sideMidpoint, nearestSideIndex, resizeRunSide, effectiveClosedLoop,
} from "../website/js/lib/pay.mjs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};
const near = (label, got, want, tol = 1e-9) =>
  ok(label, Math.abs(got - want) <= tol, `got ${got}, want ${want}`);

const PX = 20;                                   // 20 px per foot
const L = (ft) => ft * PX;
/* A three-sided open run: 35 ft east, 35 ft south, 35 ft west. */
const OPEN = [{ x: 0, y: 0 }, { x: L(35), y: 0 }, { x: L(35), y: L(35) }, { x: 0, y: L(35) }];
/* The same four points as a closed yard. */
const YARD = OPEN;

/* ---------- 1. the sides, counted the way the engine counts them -------- */

near("side 1 of the open run is 35 ft", runSideFeet(OPEN, false, PX)[0], 35);
ok("an open four-point run has three sides", runSideFeet(OPEN, false, PX).length === 3);
ok("the same four points closed have four", runSideFeet(YARD, true, PX).length === 4);
near("and the fourth is the leg back to the start", runSideFeet(YARD, true, PX)[3], 35);
ok("a two-point run has one side however it is ticked",
   runSideFeet([{ x: 0, y: 0 }, { x: L(35), y: 0 }], true, PX).length === 1);
ok("no calibration measures nothing rather than dividing by zero",
   runSideFeet(OPEN, false, 0).length === 0);

/* ---------- 2. correcting one side -------------------------------------- */

{
  const r = resizeRunSide(OPEN, [], 0, 38, PX, false);
  ok("the correction is accepted", !!r);
  const after = runSideFeet(r.points, false, PX);
  near("side 1 is now exactly 38 ft", after[0], 38);
  near("side 2 is untouched", after[1], 35);
  near("side 3 is untouched", after[2], 35);
  near("so the run grew by exactly the 3 ft that was corrected",
       after.reduce((a, b) => a + b, 0) - runSideFeet(OPEN, false, PX).reduce((a, b) => a + b, 0), 3);
  near("and the editor reports that same delta", r.deltaFt, 3);

  /* The corners, which is what a whole-run rescale would have destroyed. */
  const ang = (pts, i) => {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    return Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
  };
  near("the first corner is still a right angle", ang(r.points, 1), ang(OPEN, 1));
  near("and so is the second", ang(r.points, 2), ang(OPEN, 2));

  ok("PURE: the points passed in were not written to", OPEN[1].x === L(35));
}

{
  /* Shrinking is the same operation with the sign flipped -- a crew that
     found 32 ft where the quote said 35. */
  const r = resizeRunSide(OPEN, [], 1, 32, PX, false);
  const after = runSideFeet(r.points, false, PX);
  near("a side can be corrected DOWN too", after[1], 32);
  near("without disturbing the side before it", after[0], 35);
  near("or the one after", after[2], 35);
}

/* ---------- 3. gates travel with the fence ------------------------------ */

{
  /* One gate on side 1 (before the edit) and one on side 3 (beyond it). */
  const g1 = { ...sideMidpoint(OPEN, 0, false), widthFt: 4, mounting: "LINE", swing: "IN" };
  const g3 = { ...sideMidpoint(OPEN, 2, false), widthFt: 4, mounting: "LINE", swing: "IN" };
  ok("the fixture gates really are on sides 1 and 3",
     nearestSideIndex(OPEN, g1, false) === 0 && nearestSideIndex(OPEN, g3, false) === 2);

  const r = resizeRunSide(OPEN, [g1, g3], 1, 45, PX, false);   // side 2 grows 10 ft
  ok("the gate on the side BEFORE the edit did not move",
     r.gates[0].x === g1.x && r.gates[0].y === g1.y);
  ok("the gate BEYOND the edit is still on side 3 afterwards",
     nearestSideIndex(r.points, r.gates[1], false) === 2,
     `landed on side ${nearestSideIndex(r.points, r.gates[1], false) + 1}`);
  ok("and it moved, rather than being left behind in the garden",
     r.gates[1].x !== g3.x || r.gates[1].y !== g3.y);
  ok("it is still the midpoint of its own side",
     Math.abs(r.gates[1].x - sideMidpoint(r.points, 2, false).x) < 1e-9 &&
     Math.abs(r.gates[1].y - sideMidpoint(r.points, 2, false).y) < 1e-9);
  ok("PLANTED: a gate left un-translated would NOT be its side's midpoint",
     Math.abs(g3.x - sideMidpoint(r.points, 2, false).x) > 1e-9 ||
     Math.abs(g3.y - sideMidpoint(r.points, 2, false).y) > 1e-9);
  ok("the gate's width is carried through untouched", r.gates[1].widthFt === 4);
  ok("and so is its mounting and swing",
     r.gates[1].mounting === "LINE" && r.gates[1].swing === "IN");
}

/* ---------- 4. every refusal, and that it changes nothing --------------- */

const refuses = [
  ["the closing leg of a loop", () => resizeRunSide(YARD, [], 3, 40, PX, true)],
  ["a side that does not exist", () => resizeRunSide(OPEN, [], 9, 40, PX, false)],
  ["a negative index", () => resizeRunSide(OPEN, [], -1, 40, PX, false)],
  ["a target of zero", () => resizeRunSide(OPEN, [], 0, 0, PX, false)],
  ["a negative target", () => resizeRunSide(OPEN, [], 0, -5, PX, false)],
  ["a target that is not a number", () => resizeRunSide(OPEN, [], 0, NaN, PX, false)],
  ["no calibration", () => resizeRunSide(OPEN, [], 0, 40, 0, false)],
  ["fewer than two points", () => resizeRunSide([{ x: 0, y: 0 }], [], 0, 40, PX, false)],
  ["a side of zero length, which has no direction to grow along",
    () => resizeRunSide([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: L(10), y: 0 }], [], 0, 40, PX, false)],
];
for (const [what, run] of refuses) ok(`refused: ${what}`, run() === null);

ok("POSITIVE CONTROL: the side BEFORE the closing leg of the same loop is accepted",
   resizeRunSide(YARD, [], 2, 40, PX, true) !== null);
ok("and a two-point loop's one side is correctable, since it is not a loop",
   resizeRunSide([{ x: 0, y: 0 }, { x: L(35), y: 0 }], [], 0, 38, PX, true) !== null);

/* ---------- 5. the midpoint rule the wizard already uses ---------------- */

{
  const m = sideMidpoint(OPEN, 0, false);
  ok("a gate with no position lands at its side's midpoint",
     m.x === L(17.5) && m.y === 0, JSON.stringify(m));
  ok("a side that does not exist has no midpoint", sideMidpoint(OPEN, 9, false) === null);
  ok("the closing leg of a loop still HAS a midpoint, even though it cannot be resized",
     sideMidpoint(YARD, 3, true) !== null);
  ok("but an open run has no fourth side to put one on", sideMidpoint(OPEN, 3, false) === null);
}

/* ---------- 6. which side a point is on -------------------------------- */

ok("a point just off side 1 belongs to side 1",
   nearestSideIndex(OPEN, { x: L(10), y: 4 }, false) === 0);
ok("a point just off side 2 belongs to side 2",
   nearestSideIndex(OPEN, { x: L(35) - 4, y: L(10) }, false) === 1);
ok("distance is measured to the side, not to its corners",
   nearestSideIndex(OPEN, { x: L(17.5), y: 2 }, false) === 0);
ok("a run with no sides has no answer", nearestSideIndex([{ x: 0, y: 0 }], { x: 0, y: 0 }, false) === -1);

/* ---------- 7. the editor itself, read out of the page ----------------- */

const page = pageWithTable(readFileSync("website/dashboard.html", "utf8"));
const bare = page.replace(/<!--[\s\S]*?-->/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");

ok("the run card offers the correction", /data-runedit=/.test(bare));
ok("there is a sheet to correct it in", /id="runEditOverlay"/.test(bare));
ok("the save writes through the one fence_runs update",
   /db\.from\('fence_runs'\)\s*\.update\(patch\)/.test(bare));

{
  /* THE EDITOR'S OWN SAVE, not the first `const patch` on a 36,000-line page
     -- the first one belongs to the shift-correction sheet, and reading it
     here reported five fields missing from code that has them. Scope the
     search to the region, never the body. */
  const from = bare.indexOf("$('re_save').addEventListener");
  ok("the save handler was found at all", from > 0);
  const region = bare.slice(from, from + 2500);
  const at = region.indexOf("const patch = {");
  ok("and it builds a patch", at > 0);
  const patch = region.slice(at, region.indexOf("};", at));
  for (const field of ["points_encoded", "gates_encoded", "is_teardown", "start_joint", "end_joint"]) {
    ok(`the save carries ${field}`, patch.includes(field + ":"), patch.slice(0, 160));
  }
  ok("PLANTED: the region check would notice a field that is absent",
     !patch.includes("closed_loop:"),
     "closed_loop is deliberately NOT written -- the editor corrects a side, " +
     "it does not open or close a loop");
}

ok("the sheet warns when the customer has already approved",
   /re_warn.*\n?.*quote_approved_at|quote_approved_at[\s\S]{0,400}re_warn/.test(bare)
   || (bare.includes("reApprovedWarn") && bare.includes("quote_approved_at")));

ok("a refused correction is reported rather than swallowed",
   /reSideRefused/.test(bare) && bare.includes("if (!next) {"));

ok("the sheet re-reads after saving instead of patching this page's copy",
   /await loadAll\(\);[\s\S]{0,200}showJob\(jobId\)/.test(bare));

ok("the messages have somewhere to appear", /id="jobRunsMsg"/.test(page),
   "msg() returns early when its element is missing, so every success and " +
   "failure would be lost in silence");

{
  /* Every key the sheet asks tr() for must exist in all three tables, or a
     Spanish office sees an empty string where the warning should be. */
  const keys = [...new Set([...bare.matchAll(/tr\('(re[A-Z][A-Za-z]*)'/g)].map((m) => m[1]))];
  ok("the editor's own keys were found", keys.length >= 15, `${keys.length} keys`);
  const missing = keys.filter((k) => (page.match(new RegExp("\\s" + k + ":", "g")) || []).length !== 3);
  ok("and every one is in all three languages", missing.length === 0, missing.join(", "));
}

/* ---------- 8. only an owner or manager may re-measure a job ------------ */

/* The server cannot make this decision. `fence_runs_update` on the live
   database is `company_id = current_company_id()`: every signed-in account of
   the company may write a run, because the crew draw them in the field. So
   this page is the only thing deciding who may re-measure a job FROM A DESK --
   and a saved correction re-prices the job AND withdraws the customer's
   approval.

   Until 7 Dec 2026 the Edit button was rendered for everyone who could open a
   job, with no gate at all, so a CREW login could un-approve a signed quote
   from the office page. Nothing in the suite noticed, because every check
   here was about the geometry. */
{
  /* All three gates read off one scan, so the canary below can run the very
     same scan over a copy with the guards taken out. A gate check is a regex
     over source text: one that stops matching reports "not gated", but one
     that matches something harmless reports "gated" on a page that is not. */
  const gates = (text) => {
    const head = (needle, n) => {
      const at = text.indexOf(needle);
      return at < 0 ? "" : text.slice(at, at + n);
    };
    const card = text.indexOf("data-runedit=");
    const openHead = head("function runEditOpen(", 1400);
    const saveHead = head("$('re_save').addEventListener", 900);
    const before = (hay, first, second) => {
      const a = hay.indexOf(first), b = hay.indexOf(second);
      return a >= 0 && b >= 0 && a < b;
    };
    return {
      button: card > 0 && /canEdit\(\)\s*\?/.test(text.slice(Math.max(0, card - 160), card)),
      // The refusal must come before the run is even looked up.
      open: before(openHead, "if (!canEdit())", "(runs || [])"),
      // ...and before anything that could reach the write.
      save: before(saveHead, "if (!canEdit())", "const patch = {"),
    };
  };

  const g = gates(bare);
  ok("8a the Edit button is only rendered for someone who may use it", g.button);
  ok("8b runEditOpen refuses before it reads the run", g.open);
  ok("8c the save refuses too, in case the role changed while the sheet was open", g.save);

  /* CANARY: take the two guards out of a copy and the scan must say so. */
  const ungated = bare
    .split("if (!canEdit()) { msg('jobRunsMsg', tr('attnCannotFlip'), 'err'); return; }").join("")
    .split("if (!canEdit()) { msg('re_msg', tr('attnCannotFlip'), 'err'); return; }").join("")
    .split("${canEdit() ? `<button").join("${`<button");
  const u = gates(ungated);
  ok("8d CANARY: with the guards removed, all three checks go the other way",
     !u.button && !u.open && !u.save,
     `button=${u.button} open=${u.open} save=${u.save}`);

  /* The borrowed key has to exist everywhere, like the editor's own. */
  const n = (page.match(/\sattnCannotFlip:/g) || []).length;
  ok("8e the refusal is written in all three languages", n === 3, `${n} definitions`);
  ok("8f and it says who may do it, rather than just refusing",
     /attnCannotFlip:'[^']*owner[^']*'/.test(page));
}

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
