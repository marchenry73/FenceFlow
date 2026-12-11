/**
 * A TWO-POINT RUN IS NOT A CLOSED LOOP -- and the office must not bill or pay
 * for the way back.
 *
 * "Closed loop" means the fence comes back round to where it started: a yard
 * enclosed, so the last point joins the first and there is no end post at
 * either end. That shape needs at least THREE corners. With two points there
 * is nothing to close -- the only thing joining point 2 back to point 1 is
 * the leg you already walked.
 *
 * The office believed it anyway. Every consumer of the flag counted
 * `closedLoop ? n : n-1` segments, so a 35 ft two-point run ticked "Closed
 * loop" measured as SEVENTY feet: out and back along one line of fence.
 *
 * That is reachable, not theoretical. The wizard's "Closed loop" checkbox is
 * disabled only ONCE points exist (`${cr.points?'disabled':''}`), so the
 * ordinary way to get here is to tick the box first and then drop two points
 * -- a single straight side-yard run, the commonest drawing there is.
 *
 * And the doubling does not stop at a label:
 *
 *     runBuiltFeet -> jobBuiltFeet -> perFootShareFeet -> perFootPayForJob
 *
 * A PER_FOOT crew member on a completed job of one 35 ft run would be paid
 * for 70 ft. At $2/ft that is $70 instead of $35 -- money out the door, on a
 * figure that looks like a plausible length of fence, which is the kind of
 * wrong nobody notices. The vertex classification is wrong in the same
 * breath: both points come out CORNER with zero ENDs, so the takeoff buys two
 * corner posts and no end posts for a straight single leg.
 *
 * Fixed by routing every reading of the flag through one predicate --
 * `effectiveClosedLoop(points, flag)` -- so there is a single place that
 * decides what the flag MEANS, rather than seven places that each remember
 * to check. The quote viewer already guarded (`run.closed && P.length>2`);
 * this brings the office and the shared pay helpers up to it.
 *
 * Every check below has its matching "and a real loop still closes", because
 * a guard that answers `false` to everything would pass the first half of
 * this file and silently un-close every genuine enclosure on the page.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};
const near = (label, got, want, tol = 0.01) =>
  ok(label, Math.abs(got - want) <= tol, `got ${got}, want ${want}`);

const src = readFileSync("website/dashboard.html", "utf8");
const moduleSrc = readFileSync("website/js/lib/pay.mjs", "utf8");

/* Same grab()/new Function() idiom as tests/catalog-run-viewer.test.mjs. */
const grab = (name) => {
  for (const [text, prefix] of [[src, "function "], [moduleSrc, "export function "]]) {
    const start = text.indexOf(prefix + name + "(");
    if (start < 0) continue;
    let i = text.indexOf("{", start), depth = 0;
    for (let j = i; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") { depth--; if (!depth) return text.slice(start + (prefix.length - "function ".length), j + 1); }
    }
    throw new Error("unbalanced: " + name);
  }
  throw new Error("not found: " + name);
};

const names = ["effectiveClosedLoop", "decodeRunPoints", "runLengthFt", "runBuiltFeet",
  "jobBuiltFeet", "perFootShareFeet", "perFootPayForJob", "classifyRunVertices",
  "runFootageLabel", "nearestPointOnSegment", "nearestPointOnPolyline",
  "autoPlaceGateMarkers", "encodePointsList"];
// runFootageLabel reads feet through the page's fmtFeet and words through tr;
// this stand-in tr fills %s the way the real one does, in English.
const lineOf = (s) => { const i = src.indexOf(s); if (i < 0) throw new Error("missing: " + s);
  const end = src.slice(i).search(/;\r?\n/); return src.slice(i, i + end + 1); };
const EN = (await import(new URL("../website/js/i18n/en.mjs", import.meta.url).href)).default;
const M = new Function(
  "const LANG = 'en';\n" +
  ["const HRS_LOCALE =", "const fmtHrs =", "const fmtFeet ="].map(lineOf).join("\n") + "\n" +
  "const EN = " + JSON.stringify(EN) + ";\n" +
  "const tr = (k, ...a) => { let i = 0; return (EN[k] ?? k).replace(/%s/g, m => i < a.length ? String(a[i++]) : m); };\n" +
  names.map(grab).join("\n") +
  `\nreturn {${names.join(",")}};`
)();

/* 100px at 20px/ft = 5 ft... but a fence run is measured in feet of fence,
   so use a 35 ft leg: 700px at 20px/ft, the figure the prose above uses. */
const PX = 20;
const TWO = [{ x: 0, y: 0 }, { x: 700, y: 0 }];                                 // one 35 ft leg
const THREE = [{ x: 0, y: 0 }, { x: 700, y: 0 }, { x: 700, y: 700 }];           // 35 + 35, a real L
const ONE = [{ x: 0, y: 0 }];

/* ---------- 1. the predicate itself ---------- */

ok("two points cannot close a loop, whatever the flag says",
   M.effectiveClosedLoop(TWO, true) === false);
ok("one point cannot either", M.effectiveClosedLoop(ONE, true) === false);
ok("no points at all is not a crash", M.effectiveClosedLoop(null, true) === false);
ok("POSITIVE CONTROL: three points with the flag set IS a closed loop",
   M.effectiveClosedLoop(THREE, true) === true);
ok("and the flag is still what decides it -- three points unticked stays open",
   M.effectiveClosedLoop(THREE, false) === false);

/* ---------- 2. measured footage ---------- */

near("a two-point 35 ft leg ticked 'closed loop' measures 35 ft, not 70",
     M.runLengthFt(TWO, true, PX), 35);
near("the same leg unticked measures the same 35 ft",
     M.runLengthFt(TWO, false, PX), 35);
near("POSITIVE CONTROL: a three-point L ticked closed really does come back round",
     M.runLengthFt(THREE, true, PX), 35 + 35 + Math.hypot(700, 700) / PX);
near("and open, the same three points are just the two legs",
     M.runLengthFt(THREE, false, PX), 70);

/* ---------- 3. what a crew member is PAID ---------- */

const run2 = { sync_id: "r1", job_sync_id: "j1", points_encoded: M.encodePointsList(TWO), closed_loop: true };
const job = { sync_id: "j1", calibration_pixels_per_foot: PX };

near("built footage for the two-point loop is one leg", M.runBuiltFeet(run2, PX), 35);
near("and so is the job's", M.jobBuiltFeet(job, [run2]), 35);
near("ONE per-foot worker on that completed job is paid for 35 ft at $2, so $70.00",
     M.perFootPayForJob(M.jobBuiltFeet(job, [run2]), 1, 2, true), 70);
ok("not the $140.00 the doubled footage would have paid",
   M.perFootPayForJob(M.jobBuiltFeet(job, [run2]), 1, 2, true) !== 140);

/* ---------- 4. posts: ends, not corners ---------- */

{
  const v = M.classifyRunVertices(TWO, true);
  const kinds = v.map(x => x.kind).join(",");
  ok("both ends of a straight two-point run are END posts", kinds === "END,END", kinds);
  ok("so it buys no corner post at all", v.filter(x => x.kind === "CORNER").length === 0);
}
{
  const v = M.classifyRunVertices(THREE, true);
  ok("POSITIVE CONTROL: a real closed L has no end posts and three corners",
     v.filter(x => x.kind === "END").length === 0 &&
     v.filter(x => x.kind === "CORNER").length === 3,
     v.map(x => x.kind).join(","));
}

/* ---------- 5. the footage the office SHOWS ---------- */

ok("the Fence Runs panel says 35 ft measured, matching what it bills",
   M.runFootageLabel({ closed_loop: true }, TWO, PX) === "35 ft measured",
   M.runFootageLabel({ closed_loop: true }, TWO, PX));

/* ---------- 6. segment numbering agrees with itself ---------- */

{
  /* nearestPointOnPolyline and autoPlaceGateMarkers must agree about what
     "segment 2" means -- their own comments say so. A two-point run has
     exactly one segment, so a gate on it lands at that leg's midpoint. */
  const g = M.autoPlaceGateMarkers(TWO, true, [{ widthFt: 4, mounting: "A", swing: "B" }]);
  near("a gate on the two-point loop sits at the midpoint of its one leg", g[0].x, 350);
  near("and on the line, not off it", g[0].y, 0);

  const placed = M.autoPlaceGateMarkers(THREE, true, [
    { widthFt: 4 }, { widthFt: 4 }, { widthFt: 4 }]);
  ok("POSITIVE CONTROL: a real closed L still offers three segments to place on",
     new Set(placed.map(p => `${p.x},${p.y}`)).size === 3,
     placed.map(p => `${p.x},${p.y}`).join(" "));

  const near2 = M.nearestPointOnPolyline({ x: 350, y: 400 }, TWO, true);
  ok("and the click target for the two-point loop is that same one leg",
     near2 && Math.abs(near2.segIndex) === 0, JSON.stringify(near2));
}

/* ---------- 7. the flag is not WRITTEN for a shape that cannot hold it --- */

{
  /* The wizard's save path reads the checkbox once, into `closedLoop`, and
     puts that straight into the run row. Read out of the source, because the
     save is an async function that talks to Supabase. */
  const at = src.indexOf("const closedLoop = ");
  const line = src.slice(at, src.indexOf("\n", at));
  ok("the wizard stores the flag through the predicate, not the raw checkbox",
     /effectiveClosedLoop\(/.test(line), line.trim());
}

/* ---------- 8. nobody reads the raw flag behind the predicate's back ----- */

{
  /* Strip comments first: this file's own prose quotes the broken form, and
     so does dashboard.html's. (my-check-matched-my-own-comment) */
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:'"`\\])\/\/[^\n]*/g, "$1 ");
  const raw = [...bare.matchAll(/!!\s*(?:r|run|cr|j)\.closed_loop/g)].length;
  ok("every reading of run.closed_loop in the office goes through the predicate",
     raw === 0, `${raw} bare !!x.closed_loop reading(s) left`);
}

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
