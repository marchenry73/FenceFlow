/* Pure per-foot pay/footage maths, moved out of website/dashboard.html as the
   first slice of the split described in docs/OFFICE_SPLIT_PLAN.md.

   No DOM, no Supabase, no globals -- everything here takes its inputs as
   plain arguments, same as it did inline. Moved verbatim; no logic changed.

   Covered by tests/per-foot-pay.test.mjs, tests/downstream-pay-overtime.test.mjs
   and tests/catalog-run-viewer.test.mjs, each of which now reads this file in
   addition to dashboard.html when it lifts a function by name -- see the
   `grab()` helper in each of those files. */

/** FenceCodec.decodePoints, reproduced: "x:y,x:y,..." -> [{x,y}], dropping any
    pair that fails to parse rather than throwing. Pure. */
export function decodeRunPoints(raw){
  if(!raw) return [];
  return raw.split(',').map(pair=>{
    const parts = pair.split(':');
    if(parts.length!==2) return null;
    const x=parseFloat(parts[0]), y=parseFloat(parts[1]);
    if(Number.isNaN(x)||Number.isNaN(y)) return null;
    return {x,y};
  }).filter(Boolean);
}

/** FenceGeometryEngine.pixelLength/analyze's own distance sum, divided by
    the calibration in effect -- 20 px/ft unless the job carries its own
    calibration_pixels_per_foot. Pure. */
/** What the "closed loop" flag MEANS, asked in one place.

    A closed loop is a fence that comes back round to where it started -- a
    yard enclosed, last point joined to the first, no end post at either end.
    That shape needs at least THREE points. With two there is nothing to
    close: the only thing joining point 2 back to point 1 is the leg you
    already walked, so counting it measures the run TWICE and classifies both
    its ends as corners.

    That is reachable. The wizard's "Closed loop" checkbox is disabled only
    once points exist, so ticking it and then dropping two points -- one
    straight side-yard run, the commonest drawing there is -- was measuring
    35 ft of fence as 70, and paying a PER_FOOT crew member for both.

    The flag on the row is left exactly as the office stored it; this is how
    it is READ. website/quote.html's scene builder already guarded the same
    way (`run.closed && P.length>2`); this is that rule, shared, so the
    office, the pay helpers and the drawing cannot drift apart on it.
    tests/a243-two-points-are-not-a-loop.test.mjs pins both directions. */
export function effectiveClosedLoop(points, flag){
  return !!flag && (points || []).length >= 3;
}

export function runLengthFt(points, closedLoop, pxPerFoot){
  const pts = points||[];
  if(pts.length<2 || !pxPerFoot) return 0;
  const list = effectiveClosedLoop(pts, closedLoop) ? pts.concat([pts[0]]) : pts;
  let total=0;
  for(let i=1;i<list.length;i++) total += Math.hypot(list[i].x-list[i-1].x, list[i].y-list[i-1].y);
  return total/pxPerFoot;
}

/* A PER_FOOT crew member earns the job's built footage, split evenly among
   the PER_FOOT people who worked it, times their own $/ft. Mirrors
   CrewPay.kt (perFootShareFeet / perFootPay) and the server's
   per_foot_crew_count(); tests/per-foot-pay.test.mjs lifts these.

   Only a COMPLETED job pays. ACCEPTED means sold, not built -- its footage
   still moves with change orders and field corrections, so paying on it
   would pay for fence that may never go in.

   "Who worked it" is who has a finished, non-rejected shift on the job; a job
   nobody clocked on falls back to its assigned crew member. Built footage is
   the typed length when there is one, else the drawing -- the same order
   CrewPay.builtFeet uses. All pure. */
export function runBuiltFeet(r, pxPerFoot){
  const manual = Number(r.manual_linear_feet || 0);
  if (manual > 0) return manual;
  const pts = decodeRunPoints(r.points_encoded);
  return pts.length > 1 ? runLengthFt(pts, !!r.closed_loop, pxPerFoot) : 0;
}
/** The job's BUILT footage -- the fence that went in, which is what a
    per-foot crew is paid for.

    A TEARDOWN RUN IS NOT BUILT FENCE. `is_teardown` marks the old fence
    coming OUT (supabase_teardown_run_patch.sql): the pricing engine takes it
    out of linearFeet and charges it as teardown instead, so the customer is
    never billed install price for it. The rest of this office already counts
    footage that way everywhere it counts footage -- the installed-feet tally,
    the fence-type breakdown and the per-job feet column in dashboard.html
    all filter it out. This one place did not, and this one place is pay.

    On a replacement job -- 200 ft of old fence out, 200 ft of new fence in,
    the commonest teardown job there is -- it measured 400 ft and paid a
    per-foot crew member $3,200 where the phone paid $1,600. CrewPay.kt:221
    has filtered teardown runs since that exact bug bit on the phone once;
    its comment says so. This is the same rule, on this side.
    tests/a249-teardown-is-not-built-fence.test.mjs pins both directions. */
export function jobBuiltFeet(job, allRuns){
  const px = Number(job.calibration_pixels_per_foot) || 20;
  return (allRuns || []).filter(r => r.job_sync_id === job.sync_id && !r.deleted_at && !r.is_teardown)
    .reduce((s, r) => s + runBuiltFeet(r, px), 0);
}
export function shiftCountsForPay(t){
  return !!t.ended_at && !t.deleted_at && !(t.rejected_at && !t.approved_at);
}
export function perFootShareFeet(jobFeet, workers){
  if (!(jobFeet > 0)) return 0;
  return jobFeet / Math.max(1, Math.floor(Number(workers) || 0));
}
export function perFootPayForJob(jobFeet, workers, rate, completed){
  if (!completed || !(Number(rate) > 0)) return 0;
  return perFootShareFeet(jobFeet, workers) * Number(rate);
}
/* WHICH WEEK A PER-FOOT CREDIT IS PAID IN.

   It was dated by the worker's own last shift on the job, else the job's last
   update. Both were wrong in a way that costs money. A job marked done in the
   week after its last shift put the credit into a week whose payroll file had
   already gone out, so it was in no file at all. A job nobody clocked on was
   dated by updated_at, which every later edit moves: a note typed a month on
   put the same credit into a second week's file.

   Now: the day the job was completed (completed_at, written once by r47's
   trigger, never moved). The old rule stays for jobs that have no completed_at
   (finished before r47) and for any job whose work or completion falls before
   PAY_BY_COMPLETION_SINCE: those credits may already have been paid from the
   week the old rule gave them, and moving them now would pay them twice.
   Move the date to the Sunday the release goes out (both copies:
   PayrollFile.PAY_BY_COMPLETION_SINCE on the phone). Kept inside
   perFootCredits because several tests lift that function on its own.

   The cutover is for somebody who clocked on the job: their old date, the
   last shift, stands still, so it can be kept. Somebody who never clocked on
   it had only updated_at, and no week that gave is worth keeping: it moves
   with every edit, and each move put the same credit into a new week's file.
   So with no shift of theirs the completion dates the credit whenever the job
   has one, before the cutover too. `datedBy` says which of the three it was;
   'edit' (no shift, no completed_at) is the one date that can still move.
   `wasDatedAt` is the edit that dated such a credit before: the week's file
   made just before the change left it for that later week, so the export
   names it there (payrollDatedByCompletion) instead of dropping it unsaid. */
/** One credit per PER_FOOT worker per COMPLETED job: their share and pay,
    dated by the job's completion (the old rule before the cutover, above).

    SOMEBODY TAKEN OFF THE CREW STILL EARNED IT. The page keeps them beside the
    list (`emps.gone`, deleted_at set) and not in it. Read without them, a job
    two people built paid the one still here for both halves. A job nobody
    clocked on is theirs only if it was finished before they were taken off:
    after that somebody else built it. */
export function perFootCredits(jobsIn, shifts, emps, allRuns){
  const PAY_BY_COMPLETION_SINCE = '2027-01-03T00:00:00Z';
  const earnedBy = (completedAt, lastShiftEnd) => {
    const since = Date.parse(PAY_BY_COMPLETION_SINCE);
    const done = completedAt ? Date.parse(completedAt) : NaN;
    if (!lastShiftEnd) return completedAt ? 'completion' : 'edit';
    return done >= since && Date.parse(lastShiftEnd) >= since ? 'completion' : 'shift';
  };
  const earnedAt = (completedAt, lastShiftEnd, updatedAt) => {
    const by = earnedBy(completedAt, lastShiftEnd);
    return (by === 'completion' ? completedAt : by === 'shift' ? lastShiftEnd : updatedAt) || null;
  };
  const out = [], people = [...(emps || []), ...((emps || []).gone || [])];
  (jobsIn || []).forEach(j => {
    if (j.status !== 'COMPLETED' || j.deleted_at) return;
    const mine = (shifts || []).filter(t => t.job_sync_id === j.sync_id && t.employee_sync_id && shiftCountsForPay(t));
    let crew = [...new Set(mine.map(t => t.employee_sync_id))];
    if (!crew.length && j.assigned_employee_sync_id) crew = [j.assigned_employee_sync_id];
    const pf = crew.map(sid => people.find(e => e.sync_id === sid))
      .filter(e => e && e.pay_type === 'PER_FOOT')
      .filter(e => !e.deleted_at || mine.length || Date.parse(j.completed_at) <= Date.parse(e.deleted_at));
    if (!pf.length) return;
    const feet = jobBuiltFeet(j, allRuns);
    pf.forEach(e => {
      const ends = mine.filter(t => t.employee_sync_id === e.sync_id).map(t => t.ended_at).sort();
      const rate = Number(e.per_foot_rate || 0);
      out.push({
        empSyncId: e.sync_id, who: e.name || 'Unknown', jobSyncId: j.sync_id,
        jobFeet: feet, workers: pf.length, share: perFootShareFeet(feet, pf.length),
        rate, pay: perFootPayForJob(feet, pf.length, rate, true),
        lastShiftEnd: ends.length ? ends[ends.length - 1] : null,
        finishedAt: earnedAt(j.completed_at, ends.length ? ends[ends.length - 1] : null, j.updated_at),
        datedBy: earnedBy(j.completed_at, ends.length ? ends[ends.length - 1] : null),
        // The date the rule before this one went by (no shift, finished before
        // the cutover: the last edit). A file made by that rule may have left
        // the credit for the edit's week, where it no longer is.
        ...(!ends.length && j.updated_at && Date.parse(j.completed_at) < Date.parse(PAY_BY_COMPLETION_SINCE)
          ? { wasDatedAt: j.updated_at } : {})
      });
    });
  });
  return out;
}

/* ===================== THE OFFICE RUN EDITOR'S GEOMETRY =====================

   An office manager takes the call: "that side's 38, not 35." Until now the
   only answer was to redraw the run on a phone, because the office's run
   viewer was read-only. These are the pure pieces the editor is built from;
   the DOM and the save live in dashboard.html, and
   tests/a244-the-office-can-correct-a-side.test.mjs pins every rule below.

   What makes this money code rather than drawing code: a run's points ARE its
   footage, and its footage is its price. So two things are deliberate.

   First, every function here REFUSES rather than guesses. A degenerate
   segment has no direction to grow along, a closing leg cannot be stretched
   without tearing the loop open, and a zero scale is not a length. Each of
   those returns null, and the caller shows the reason -- an editor that
   silently produced a plausible-but-wrong number would be the worst available
   outcome, because the number it produced is a price.

   Second, GATES MOVE WITH THE FENCE. A gate is stored as an absolute point,
   not as an offset along a segment, so stretching side 1 of a four-sided run
   and leaving the gates where they were would leave a gate hanging in the
   garden. Every function that moves points moves the gates that sit beyond
   the edit by the same vector.                                              */

/** The run's sides, in order, in feet -- one entry per segment, so a closed
    four-point yard has four and an open one has three. The segment count is
    [effectiveClosedLoop]'s answer, never the raw flag, so a two-point run has
    one side however it is ticked. Empty when there is nothing to measure. */
export function runSideFeet(points, closedLoop, pxPerFoot){
  const pts = points || [];
  const n = pts.length;
  if (n < 2 || !(pxPerFoot > 0)) return [];
  const segs = effectiveClosedLoop(pts, closedLoop) ? n : n - 1;
  const out = [];
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    out.push(Math.hypot(b.x - a.x, b.y - a.y) / pxPerFoot);
  }
  return out;
}

/** The midpoint of one side, where a gate with no position of its own is
    placed -- the same rule autoPlaceGateMarkers uses, so a gate dropped by
    the editor and one auto-placed by the wizard land in the same spot.
    Null when that side does not exist. */
export function sideMidpoint(points, segIndex, closedLoop){
  const pts = points || [];
  const n = pts.length;
  if (n < 2) return null;
  const segs = effectiveClosedLoop(pts, closedLoop) ? n : n - 1;
  if (!(segIndex >= 0) || segIndex >= segs) return null;
  const a = pts[segIndex], b = pts[(segIndex + 1) % n];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Which side a point sits nearest to, by perpendicular distance to the
    segment (not to its endpoints), so a gate near a corner belongs to the
    side it is actually on. -1 when there are no sides. Used to decide which
    gates are "beyond" an edit. */
export function nearestSideIndex(points, p, closedLoop){
  const pts = points || [];
  const n = pts.length;
  if (n < 2 || !p) return -1;
  const segs = effectiveClosedLoop(pts, closedLoop) ? n : n - 1;
  let best = -1, bestD = Infinity;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    // A zero-length side has no interior; fall back to its own endpoint, so a
    // duplicated point cannot make every gate homeless.
    const t = len2 > 0
      ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
      : 0;
    const d = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/**
 * Correct one side's length, keeping every other side exactly as drawn.
 *
 * The side grows or shrinks ALONG ITS OWN DIRECTION, and everything after it
 * -- later points, and the gates sitting on later sides -- is carried by the
 * same vector. So the corner angles, the other sides' lengths and the gates'
 * positions relative to their own sides all survive the edit; only the one
 * side the office was told about changes.
 *
 * Returns `{ points, gates, deltaFt }`, or `null` with nothing changed when
 * the edit is not a thing that can be done:
 *
 *   - fewer than two points, no calibration, or a side that does not exist;
 *   - a target that is not a positive, finite length;
 *   - a side of zero length, which has no direction to grow along. (Redraw
 *     it; there is no information here to preserve.)
 *   - THE CLOSING LEG OF A LOOP. Stretching the side that joins the last
 *     point back to the first cannot be absorbed by moving later points,
 *     because there are none -- it would have to move the first point, which
 *     silently re-lengths the side before it too. The office is told to
 *     correct one of the other sides, or open the loop first.
 *
 * Pure: the arrays passed in are never written to.
 */
export function resizeRunSide(points, gates, segIndex, targetFt, pxPerFoot, closedLoop){
  const pts = points || [];
  const gs = gates || [];
  const n = pts.length;
  if (n < 2 || !(pxPerFoot > 0)) return null;
  if (!Number.isFinite(targetFt) || !(targetFt > 0)) return null;

  const closed = effectiveClosedLoop(pts, closedLoop);
  const segs = closed ? n : n - 1;
  if (!(segIndex >= 0) || segIndex >= segs) return null;
  // The closing leg: see the doc comment. Refused, not approximated.
  if (closed && segIndex === n - 1) return null;

  // (segIndex + 1) % n, not segIndex + 1: the closing leg of a loop runs from
  // the last point back to the FIRST, and reading pts[n] there gives
  // undefined -- which made the explicit refusal above unreachable, because
  // the zero-length check below caught it by accident instead. A canary on 4
  // Dec 2026 deleted that refusal and the tests stayed green, which is the
  // only way to find a guard that was never doing anything.
  const a = pts[segIndex], b = pts[(segIndex + 1) % n];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(len > 0)) return null;

  const targetPx = targetFt * pxPerFoot;
  const scale = (targetPx - len) / len;
  const dx = (b.x - a.x) * scale, dy = (b.y - a.y) * scale;

  const outPts = pts.map((q, i) => (i > segIndex ? { ...q, x: q.x + dx, y: q.y + dy } : { ...q }));
  const outGates = gs.map((g) => {
    const side = nearestSideIndex(pts, g, closedLoop);
    return side > segIndex ? { ...g, x: g.x + dx, y: g.y + dy } : { ...g };
  });
  return { points: outPts, gates: outGates, deltaFt: (targetPx - len) / pxPerFoot };
}
