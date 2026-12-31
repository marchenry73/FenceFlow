/**
 * Port of EstimateEngine.suggestQuantities and everything under it
 * (app/src/main/java/com/fenceestimator/app/estimate/EstimateEngine.kt).
 *
 * Turns a calibrated fence run (drawing + gate placements + type/spec) into
 * suggested material quantities. These are starting numbers meant to be
 * reviewed and adjusted by the contractor before pricing -- not a guarantee
 * of exact takeoff.
 *
 * Function names, order of operations and even the known oddities are the
 * phone's. Nothing here is "fixed": a behaviour change is a versioned change
 * to both engines with regenerated fixtures.
 */
import { ceilRoundToInt, coerceAtLeast, doubleSum, f32 } from "./f32.ts";
/**
 * `EstimateEngine.COUNT_TOLERANCE_FT`: a thousandth of a foot, which is a
 * hundredth of an inch, of slack before any count of bays, panels or pickets
 * rounds up.
 *
 * The phone's constant carries the reasoning and the measurements. The short
 * version: a count is `ceil(span / size)`, a side whose length is an exact
 * multiple of the size is exactly N, and float32 arithmetic can hand back a
 * length a hair over -- which buys a post, a panel, a cap and a bag of
 * concrete that are not there. 0.001 ft is 2.5x the worst drift measured and
 * still charges for any overhang a tape could read.
 */
const COUNT_TOLERANCE_FT = 0.001;

/** The same slack in inches, for the picket pitch. */
const COUNT_TOLERANCE_IN = f32(COUNT_TOLERANCE_FT * 12);

/**
 * `EstimateEngine.unitsToCover`, arithmetic for arithmetic: the ONE place a
 * bay, panel or picket count is worked out on this side.
 *
 * `tolerance` is in the same unit as `span` -- feet for a bay or a panel,
 * inches for a picket pitch.
 *
 * The slack is only taken off a span bigger than it, which is the phone's rule
 * and matters here for a second reason: `Math.ceil` of a small negative gives
 * -0, `Math.round(-0)` is -0, and -0 serialises where Kotlin writes 0. That
 * would fail the parity gate on a value neither engine got wrong.
 */
function unitsToCover(span: number, size: number, tolerance: number): number {
  if (size <= 0) return 0;
  const measured = span > tolerance ? f32(span - tolerance) : span;
  return ceilRoundToInt(f32(measured / size));
}
import { analyze, decodeGates, decodePoints, piecesBetweenPosts, stretchesNetOfGates } from "./geometry.ts";
import type { FenceGeometryResult, GateMarker } from "./geometry.ts";
import { applyJoinAdjustment } from "./joins.ts";
import type { RunPostAdjustment } from "./joins.ts";
import type { FenceRun, FenceType, MaterialRole } from "./types.ts";

/** One suggested catalog role + quantity, optionally preferring an item covering a specific width/height. */
export interface QtyEntry {
  role: MaterialRole;
  /** Double. */
  quantity: number;
  /** Float. */
  preferCoversFt: number | null;
  /**
   * The run of fence this entry has to cover, in feet.
   *
   * Carried because quantity has already been rounded up to whole units at
   * one width, and re-deriving feet from it (quantity x width) inherits that
   * rounding -- which buys an extra panel every time the catalog stocks a
   * different width than the run was spec'd for. The true footage does not
   * have that problem. Float.
   */
  coversLinearFt: number | null;
  /**
   * The straight stretches coversLinearFt divides into, when the run was
   * drawn and this is a fence built from rigid pieces. Floats.
   *
   * Null for everything counted over the run as one length. Carried for the
   * same reason as coversLinearFt: line-items.ts re-counts PANEL at the width
   * the catalog actually stocks, and a re-count over one length would quietly
   * undo the per-stretch count the takeoff was built from -- right in the
   * takeoff and wrong on the bill.
   */
  coversSpansFt?: number[] | null;
}

function qty(
  role: MaterialRole,
  quantity: number,
  preferCoversFt: number | null = null,
  coversLinearFt: number | null = null,
  coversSpansFt: number[] | null = null,
): QtyEntry {
  return { role, quantity, preferCoversFt, coversLinearFt, coversSpansFt };
}

export interface PostCounts {
  linePosts: number;
  cornerPosts: number;
  endPosts: number;
  gatePosts: number;
  terminalPosts: number;
  totalPosts: number;
}

/** Headings on the takeoff, in the order someone actually works through them. */
export const TAKEOFF_GROUPS = ["SITE", "POSTS", "PANELS", "CONCRETE", "GATES", "OTHER"] as const;
export type TakeoffGroup = (typeof TAKEOFF_GROUPS)[number];

/** One "8 line posts" style readout for the takeoff summary. */
export interface TakeoffLine {
  label: string;
  /** Double. */
  quantity: number;
  unit: string;
  /** Which heading this belongs under. */
  group: TakeoffGroup;
}

export interface EstimateSuggestions {
  geometry: FenceGeometryResult;
  /** Float. */
  netLinearFeet: number;
  entries: QtyEntry[];
  /** Plain-English counts, shown to the contractor whether or not the catalog has a matching item. */
  takeoff: TakeoffLine[];
  // The three below are private intermediates on the phone. They are kept
  // on the result so the fixture can assert them stage by stage.
  gates: GateMarker[];
  /** Float: the gate openings taken out of the gross footage. */
  gateWidthTotal: number;
  postCounts: PostCounts;
}

/** Fence types whose gate uses a built gate-frame kit rather than a matching panel. */
const FRAME_KIT_GATE_TYPES: ReadonlySet<FenceType> = new Set(["WOOD", "CHAIN_LINK", "SPLIT_RAIL", "COMPOSITE"]);

/**
 * Fence types whose gate needs an Econo STIFFENER -- inside the HINGE POST.
 *
 * CORRECTED 17 Nov 2026. This said the stiffener goes in the gate LEAF and
 * "stops the leaf racking out of square". It does not, and the paragraph
 * below already had the evidence: the part is "an H-frame 5x5x96 ... which
 * fits a 5x5 vinyl post" -- 96 inches long and sized to a POST, not to a gate.
 * It slides inside the hinge post so the post can carry the gate's weight.
 * The owner: "the gate post and the end posts are the same, except that post
 * has the Econo Stiffener in there." His supplier's Estimate 66420 (Hartford
 * Fence Supply, 17 Nov 2026) quotes one ECONO STIFFENER H-FRAME for one gate,
 * alongside a gate kit that carries its OWN two P-channel stiffeners for the
 * leaf -- a different part, already inside the kit's price.
 *
 * One per hinge post. Every gate this engine models has exactly one, so this
 * is one per gate -- the count below did not change, only where it is said
 * to go.
 *
 * VINYL alone, and for a physical reason rather than a seeding accident. A
 * vinyl gate arrives as a hollow extruded leaf, and the part that stiffens it
 * is sized to the post it bolts to: the one in every catalog here is a 5" econo
 * stiffener (an H-frame 5x5x96, both suppliers' own wording -- see
 * SUPPLIER_QUOTES_2026-10-01.md), which fits a 5x5 vinyl post and fits nothing
 * else. Every other type's gate is already rigid when it reaches site:
 * CHAIN_LINK is a welded tube frame, ALUMINUM and ORNAMENTAL_IRON arrive as a
 * welded factory gate panel, and WOOD, SPLIT_RAIL and COMPOSITE are built on a
 * GATE_FRAME_KIT (FRAME_KIT_GATE_TYPES) -- the seeded wood one is literally
 * "Steel-Reinforced", which IS the member that keeps the leaf square.
 *
 * The takeoff asked all seven for one anyway, and six of them had nothing to
 * price it against: the role landed in unmatched_roles and billed nothing.
 * Seeding a stiffener for those six instead would have been the dishonest fix
 * -- a 5x5 vinyl H-frame on a chain-link quote is a part he would order and
 * could not fit.
 *
 * The phone's copy is EstimateEngine.STIFFENED_GATE_TYPES.
 */
const STIFFENED_GATE_TYPES: ReadonlySet<FenceType> = new Set(["VINYL"]);

/**
 * Fence types whose gate needs a BRACE -- the diagonal that stops the leaf
 * sagging on its hinges.
 *
 * Deliberately a SECOND set with the same single member as
 * STIFFENED_GATE_TYPES and not one shared constant: a stiffener and a brace
 * answer different problems (racking against sagging) and the day a type needs
 * one and not the other, one list cannot say so.
 *
 * VINYL, for the same reason: the seeded "Gate Support Brace, 8'" is a vinyl
 * part, not a generic one. It is White, it is 8 ft, and the equivalent on the
 * other supplier's list is a "V-brace white bevelled gate brace 8'" -- a
 * bevelled white extrusion that goes inside a vinyl gate frame. Neither
 * supplier quotes it on anything but vinyl.
 *
 * A WOOD gate does need bracing, and that is exactly why it is not here: its
 * brace is not this product. It comes in the steel-reinforced GATE_FRAME_KIT
 * the takeoff already asks for, so asking for a BRACE as well would bill the
 * same function twice -- and on the starting catalog it would bill it against a
 * white vinyl extrusion. Same for SPLIT_RAIL and COMPOSITE, whose kits carry
 * their own structure, and for CHAIN_LINK, ALUMINUM and ORNAMENTAL_IRON, whose
 * gates arrive welded. (CHAIN_LINK's BRACE_BAND is a terminal-post fitting and
 * an unrelated role; it is seeded and asked for already.)
 *
 * The phone's copy is EstimateEngine.BRACED_GATE_TYPES.
 */
const BRACED_GATE_TYPES: ReadonlySet<FenceType> = new Set(["VINYL"]);

/**
 * Roles bought by length or by the piece, where an extra cut-and-waste
 * allowance makes sense. Posts, caps, and hardware are deliberately absent:
 * you buy those as whole units off an exact count.
 */
const WASTE_ROLES: ReadonlySet<MaterialRole> = new Set([
  "PANEL", "WOOD_PICKET", "WOOD_RAIL",
  "CHAIN_FABRIC", "TOP_RAIL", "TENSION_WIRE",
  "PRIVACY_SLAT", "CONCRETE_BAG", "TRIM",
]);

/** Holes drilled through the stiffener into the blank post, each needing a plug. */
const WALL_MOUNT_HOLES = 4.0;

/**
 * Concrete for the two posts a gate hangs between.
 *
 * Only the hinge post carries the gate's weight and its swing, so only
 * that one is dug deep and wide enough to want the extra half bag. The
 * latch side is holding a catch, not a gate, and takes an ordinary post's
 * bag whether it stands in the fence line or on its own.
 *
 * This was a flat two bags for each, which quietly over-ordered half a bag
 * on every gate. The total is rounded up to whole bags by wholeBags.
 */
const GATE_HINGE_BAGS = 1.5;
const GATE_LATCH_BAGS = 1.0;

/**
 * @param wastePercent extra allowance applied to cut-and-waste roles only.
 * @param joinAdjustment how THIS run's post counts move because of the
 *   joints the owner has made between its ends and other runs' ends. Null is
 *   "no joint touches this run" and prices exactly as before joints existed.
 *   The caller computes it ONCE over every run of the job (`adjustJoins` in
 *   joins.ts) and hands each run its own slice, because the run billed a
 *   shared post is chosen across runs -- see priceJob in index.ts.
 */
export function suggestQuantities(
  run: FenceRun,
  pixelsPerFoot: number,
  wastePercent = 0.0,
  joinAdjustment: RunPostAdjustment | null = null,
): EstimateSuggestions {
  const gates = decodeGates(run.gatesEncoded);
  const geometry = resolveGeometry(run, pixelsPerFoot);
  // sumOf { it.widthFt.toDouble() }.toFloat()
  const gateWidthTotal = f32(doubleSum(gates.map((g) => g.widthFt)));
  const netFt = coerceAtLeast(f32(geometry.totalLinearFeet - gateWidthTotal), 0);
  const countSpans = countSpansFor(run, geometry, gates, netFt);

  const postCounts = computePostCounts(
    geometry, gates, run.postSpacingFt, postSpansFor(run, geometry, gates, netFt), joinAdjustment,
  );

  let entries: QtyEntry[] = [];
  switch (run.fenceType) {
    case "VINYL":
    case "ALUMINUM":
    case "ORNAMENTAL_IRON":
      entries = entries.concat(panelBasedEntries(run, countSpans, netFt, postCounts));
      break;
    case "WOOD":
    case "COMPOSITE":
      entries = entries.concat(picketAndRailEntries(run, netFt, postCounts));
      break;
    case "CHAIN_LINK":
      entries = entries.concat(chainLinkEntries(run, netFt, postCounts));
      break;
    case "SPLIT_RAIL":
      entries = entries.concat(splitRailEntries(run, netFt, postCounts));
      break;
    case "UNIVERSAL":
      break;
  }

  // Gate posts are left out here and paid for by the gate itself.
  //
  // They were counted in both places: totalPosts includes the two posts
  // per gate, and the gate area then added its own bags for the same two
  // holes. Every gate on every job carried a double charge for concrete.
  const nonGatePosts = coerceAtLeast(postCounts.totalPosts - postCounts.gatePosts, 0);
  entries.push(qty("CONCRETE_BAG", nonGatePosts * run.concreteBagsPerPost));

  // hasFenceLine: is there any fence for a latch post to connect TO? A
  // gate-only run (a standalone gate sale, no line drawn) has none, and its
  // second post is a blank rather than the end of a fence that is not there.
  const hasFenceLine = geometry.totalLinearFeet > 0;
  // How many of the end posts stand at a gate -- counted from the gates' own
  // entries, before suppressedRoles is applied below. See the Kotlin twin.
  let gateEndPosts = 0;
  for (const gate of gates) {
    const gateOwn = gateEntries(run.fenceType, gate, hasFenceLine);
    gateEndPosts += Math.trunc(doubleSum(gateOwn.filter((e) => e.role === "END_POST").map((e) => e.quantity)));
    entries = entries.concat(gateOwn);
  }

  const withWaste = applyWaste(entries, wastePercent);
  const kept = wholeBags(withWaste).filter((e) => !run.suppressedRoles.has(e.role));

  return {
    geometry,
    netLinearFeet: netFt,
    entries: kept,
    takeoff: buildTakeoff(geometry, gates.length, postCounts, kept, gateEndPosts),
    gates,
    gateWidthTotal,
    postCounts,
  };
}

/**
 * The counts a contractor actually reads off before ordering. Every line is
 * listed and the zero ones dropped, so a label's presence is itself a fact
 * the fixtures pin (PricingRunner reads the post counts back off these).
 */
function buildTakeoff(
  geometry: FenceGeometryResult,
  gateCount: number,
  posts: PostCounts,
  entries: readonly QtyEntry[],
  gateEndPosts: number,
): TakeoffLine[] {
  const qtyOf = (role: MaterialRole): number => doubleSum(entries.filter((e) => e.role === role).map((e) => e.quantity));
  const line = (label: string, quantity: number, unit: string, group: TakeoffGroup): TakeoffLine => ({ label, quantity, unit, group });
  return [
    line("Fence length", geometry.totalLinearFeet, "ft", "SITE"),
    line("Gates", gateCount, "", "SITE"),

    // The posts the quote BUYS, role by role -- not the geometric split.
    // See the Kotlin twin for why, at length.
    line("Line posts", qtyOf("LINE_POST"), "", "POSTS"),
    line("Corner posts", qtyOf("CORNER_POST"), "", "POSTS"),
    line(gateEndPosts > 0 ? `End posts (${gateEndPosts} gate)` : "End posts", qtyOf("END_POST"), "", "POSTS"),
    // Kept beginning "Gate posts": both engines' tests find these lines by
    // prefix. What follows is what the owner asked it to say.
    line("Gate posts (end post + Econo Stiffener)", qtyOf("GATE_POST"), "", "POSTS"),
    line("Blank posts (nothing connects)", qtyOf("BLANK_POST"), "", "POSTS"),
    line("Total posts", posts.totalPosts, "", "POSTS"),
    line("Post caps", qtyOf("POST_CAP"), "", "POSTS"),

    line("Panels", qtyOf("PANEL"), "", "PANELS"),
    line("Pickets", qtyOf("WOOD_PICKET"), "", "PANELS"),
    line("Rails", qtyOf("WOOD_RAIL"), "", "PANELS"),
    line("Chain link fabric", qtyOf("CHAIN_FABRIC"), "ft", "PANELS"),

    line("Concrete", qtyOf("CONCRETE_BAG"), "bags", "CONCRETE"),

    line("Hinge sets", qtyOf("HINGE_SET"), "", "GATES"),
    line("Latches", qtyOf("LATCH"), "", "GATES"),
    line("Gate handles", qtyOf("HANDLE"), "", "GATES"),
    line("Gate braces", qtyOf("BRACE"), "", "GATES"),
    line("Econo stiffeners (one inside each gate post)", qtyOf("STIFFENER"), "", "GATES"),
    line("Hole plugs", qtyOf("HOLE_PLUG"), "", "GATES"),
  ].filter((t) => t.quantity > 0.0);
}

/**
 * Footage either comes from the drawing or is typed in. Typed-in footage
 * wins outright, which is what lets a run be quoted with no drawing and no
 * calibration -- corners are taken from the run's own count instead of being
 * measured off vertices that don't exist.
 */
export function resolveGeometry(run: FenceRun, pixelsPerFoot: number): FenceGeometryResult {
  const manual = run.manualLinearFeet;
  if (manual !== null && manual > 0) {
    return {
      totalLinearFeet: manual,
      segments: [],
      vertices: [],
      cornerCount: coerceAtLeast(run.manualCornerCount, 0),
      // A closed loop has no loose ends; an open run has two.
      //
      // THE RAW FLAG, ON PURPOSE. analyze() reads it through enclosesLoop
      // because two points cannot enclose anything -- but there are no points
      // on this branch. The footage was typed, `vertices` is empty, and
      // decodePoints is never called. A run quoted at a typed 120 ft with the
      // loop box ticked has nothing to count, and guarding this on a point
      // count would buy it two end posts it has not got. smoke.ts case2 pins
      // end_count 0 for this exact shape, so writing the guard here turns
      // that check red rather than shipping quietly.
      endCount: run.closedLoop ? 0 : 2,
      lineVertexCount: 0,
    };
  }
  return analyze(decodePoints(run.pointsEncoded), pixelsPerFoot, run.closedLoop);
}

/**
 * Concrete, rounded up to bags you can actually buy.
 *
 * The yard sells a 60lb bag whole. A takeoff asking for 2.5 bags cannot be
 * ordered and cannot be priced honestly -- and it happened on every job
 * with no waste allowance set, because applyWaste returns early at 0%
 * and nothing else rounded.
 *
 * Summed BEFORE rounding, deliberately. Rounding each entry on its own
 * turns a 1.2-bag run and a 1.3-bag gate into four bags instead of three,
 * and that error repeats on every gate of every job.
 */
function wholeBags(entries: QtyEntry[]): QtyEntry[] {
  const total = doubleSum(entries.filter((e) => e.role === "CONCRETE_BAG").map((e) => e.quantity));
  if (total <= 0.0) return entries;
  return entries.filter((e) => e.role !== "CONCRETE_BAG").concat([qty("CONCRETE_BAG", Math.ceil(total))]);
}

function applyWaste(entries: QtyEntry[], wastePercent: number): QtyEntry[] {
  if (wastePercent <= 0.0) return entries;
  const factor = 1.0 + wastePercent / 100.0;
  return entries.map((entry) => {
    if (!WASTE_ROLES.has(entry.role)) return entry;
    // Concrete is rounded once, after every entry has been summed
    // -- that is wholeBags' whole point. Rounding it here as
    // well rounded it twice, so a 1.2-bag run and a 1.3-bag gate
    // came to four bags instead of three, on every gated job.
    if (entry.role === "CONCRETE_BAG") return { ...entry, quantity: entry.quantity * factor };
    return { ...entry, quantity: Math.ceil(entry.quantity * factor) };
  });
}

/**
 * @param joinAdjustment applied LAST, to the finished counts, and only when
 *   the owner has attached this run's end to another run's end. It is not fed
 *   into the estimate below: corner and end posts are CARVED OUT of one fixed
 *   pool (`standardPostEstimate`) and line posts are whatever is left, so
 *   lowering the end count before that runs hands the same number back as
 *   line posts and the total does not move at all. See joins.ts.
 */
export function computePostCounts(
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  postSpacingFt: number,
  /**
   * The spans the bays are counted over (postSpansFor), or the net footage
   * on its own.
   *
   * A BARE NUMBER IS ONE SPAN -- the whole run -- which is what every caller
   * outside this file means by it and what the phone passes as
   * `listOf(netFt)`. Five test files call this directly with the net
   * footage to hold the post count to their own reckoning of it; taking
   * both shapes leaves those checks exactly as they were rather than
   * rewriting them to suit a signature. The phone's own function is private
   * and takes the list only.
   */
  countSpans: number | readonly number[],
  joinAdjustment: RunPostAdjustment | null = null,
): PostCounts {
  const spans: readonly number[] = typeof countSpans === "number" ? [countSpans] : countSpans;
  const gateCount = gates.length;
  // Two end posts per gate, except LINE_TO_WALL, which ends the fence line a
  // SECOND time -- gateAreaEntries adds a third END_POST for that mounting
  // alone (its own two, plus the one where the rest of the run terminates at
  // the wall). This count is what POST_CAP is priced off (totalPosts below),
  // so it has to agree with what gateAreaEntries actually builds, or a
  // LINE_TO_WALL gate stands one more post than it bills a cap for -- which
  // it did, until now. WALL and LINE both still take exactly two.
  // A STANDALONE GATE STANDS ON TWO POSTS, WHATEVER THE MOUNTING SAYS.
  // The twin of the same rule in EstimateEngine.computePostCounts. With no
  // fence there is no second place for the line to end, so the third post has
  // nothing to be -- and leaving it made a standalone LINE_TO_WALL gate bill
  // THREE post caps standing on TWO posts.
  const hasFenceLineForPosts = geometry.totalLinearFeet > 0;
  // MUST AGREE WITH gateAreaEntries, post for post: POST_CAP is priced off
  // totalPosts and the line concrete off totalPosts - gatePosts, so a
  // disagreement bills caps and bags for posts that are not in the ground.
  const gatePostsFor = (m: string): number =>
    m === "LATCHES_TO_WALL" ? 1 : (m === "LINE_TO_WALL" && hasFenceLineForPosts ? 3 : 2);
  const gatePosts = gates.reduce((sum, g) => sum + gatePostsFor(g.mounting), 0);
  const cornerPosts = hasFenceLineForPosts ? geometry.cornerCount : 0;
  // NO FENCE LINE, NO END OF ONE.
  //
  // endCount counts VERTICES classified END, which depends only on how many
  // points the run has. hasFenceLineForPosts is length. Those two disagree for
  // a run that has points and no length -- and that run is not a theory: a
  // double-tap on the drawing drops a point BEFORE the dialog opens, so a run
  // made that way has two coincident points, two "ends" and zero feet.
  //
  // Put a single gate on it and the quote read: BLANK_POST 2 from the
  // standalone gate rule, plus END_POST 2 from here. Four posts, four caps and
  // their concrete, for a gate that stands on two. Reported from the field on
  // 5 Oct 2026 as "I put a gate on there and it showed 2 end posts and 2 blank
  // ones", and reproduced exactly from a run with two coincident points.
  //
  // The gate code already reasons this way -- "no post can be the END of a
  // line that is not there" -- and this is the same sentence applied to the
  // count beside it. Corners go too, for the identical reason: a vertex
  // between two zero-length segments is not a corner of anything.
  const endPosts = hasFenceLineForPosts ? geometry.endCount : 0;

  // A closed loop needs no closing post -- the last bay lands back on the
  // first one -- so only an open run gets the extra post on the end.
  // A BAY DOES NOT BEND ROUND A CORNER either, so this is a count per
  // piece between fixed posts rather than one over the whole run. postSpansFor
  // hands over a single span -- the net footage -- for typed footage, and that
  // case is arithmetic for arithmetic with what was here before. Int sum; no
  // f32, because these are counts.
  let bays = 0;
  for (const span of spans) bays += unitsToCover(span, postSpacingFt, COUNT_TOLERANCE_FT);
  // Each gate splits the fence, and the two posts either side of the
  // opening ARE posts of that fence line -- they are not extra. Counting
  // the line as unbroken and then adding two posts per gate on top
  // bought one surplus post, one cap and a bag of concrete for every
  // gate on every job, which then rode back to the yard.
  //
  // Take one out of the run-length estimate per gate; gatePosts adds the
  // pair back below.
  const standardPostEstimate =
    bays === 0 ? 0
    : endPosts === 0 ? coerceAtLeast(bays - gateCount, 0)
    : coerceAtLeast(bays + 1 - gateCount, 0);

  // Gate posts are NOT subtracted here: the gate openings were already
  // taken out of netFt, so those posts sit outside this count. Subtracting
  // them was wiping out the line posts on short runs.
  const linePosts = coerceAtLeast(standardPostEstimate - cornerPosts - endPosts, 0);
  const totalPosts = linePosts + cornerPosts + endPosts + gatePosts;

  const counts: PostCounts = {
    linePosts,
    cornerPosts,
    endPosts,
    gatePosts,
    terminalPosts: cornerPosts + endPosts + gatePosts,
    totalPosts,
  };
  // Two sides the owner has joined share ONE post, so the second one -- and
  // its cap, and its bag of concrete -- come off here, and the two end posts
  // that met become one corner post, which is a different catalog row.
  return joinAdjustment === null ? counts : applyJoinAdjustment(counts, joinAdjustment);
}

/**
 * The spans each count of whole pieces is taken over.
 *
 * Port of EstimateEngine.countSpansFor. For PANELS; posts have their own,
 * shorter pieces (postSpansFor). One entry is "count it over the run as one
 * length", which is what every count did before and what rails, pickets and
 * fabric still do.
 *
 * A PANEL FENCE IS COUNTED STRETCH BY STRETCH, because a panel does not bend
 * round a corner. 35 ft and 35 ft in 8 ft panels is five a leg, ten, where
 * the 70 ft read as one length is nine -- and the same L drawn as two joined
 * runs always said ten.
 *
 * NOT EXTENDED TO THE OTHER TYPES' RAILS: they are cut to length, so an
 * off-cut goes round the corner.
 *
 * TYPED FOOTAGE FALLS BACK to the whole run: a typed 70 ft with "one corner"
 * says there is a corner but not where.
 */
function countSpansFor(
  run: FenceRun,
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  netFt: number,
): number[] {
  switch (run.fenceType) {
    case "VINYL":
    case "ALUMINUM":
    case "ORNAMENTAL_IRON": {
      const stretches = stretchesNetOfGates(
        geometry,
        gates,
        decodePoints(run.pointsEncoded),
        run.closedLoop,
      );
      return stretches.length === 0 ? [netFt] : stretches;
    }
    case "WOOD":
    case "COMPOSITE":
    case "CHAIN_LINK":
    case "SPLIT_RAIL":
    case "UNIVERSAL":
      return [netFt];
  }
}

/**
 * Port of EstimateEngine.postSpansFor: the spans the POSTS are divided over,
 * for every type of fence. The owner's decision, 31 Dec 2026: the crew's
 * layout needed 14 posts where the estimate said 13. Typed footage, and a run
 * with no fence type yet, is one length.
 */
function postSpansFor(
  run: FenceRun,
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  netFt: number,
): number[] {
  if (run.fenceType === "UNIVERSAL") return [netFt];
  const pieces = piecesBetweenPosts(geometry, gates, decodePoints(run.pointsEncoded), run.closedLoop);
  return pieces.length === 0 ? [netFt] : pieces;
}

/** Vinyl, aluminum, ornamental iron: fence built from discrete panels. */
function panelBasedEntries(
  run: FenceRun,
  countSpans: readonly number[],
  netFt: number,
  posts: PostCounts,
): QtyEntry[] {
  // Stretch by stretch: see countSpansFor. A straight run and a typed run
  // arrive as one span and count exactly as they did before.
  let panelCount = 0;
  for (const span of countSpans) panelCount += unitsToCover(span, run.panelWidthFt, COUNT_TOLERANCE_FT);
  return [
    qty("PANEL", panelCount, run.panelWidthFt, netFt, countSpans.slice()),
    qty("LINE_POST", posts.linePosts),
    qty("CORNER_POST", posts.cornerPosts),
    qty("END_POST", posts.endPosts),
    qty("POST_CAP", posts.totalPosts),
  ];
}

/** Wood and composite: picket-and-rail construction between posts. */
function picketAndRailEntries(run: FenceRun, netFt: number, posts: PostCounts): QtyEntry[] {
  const bays = unitsToCover(netFt, run.postSpacingFt, COUNT_TOLERANCE_FT);
  const railQty = bays * run.woodRailCount;
  const picketPitchIn = coerceAtLeast(f32(run.picketWidthIn + run.picketGapIn), 0.5);
  // Inches here, so the slack is in inches too.
  const picketQty = unitsToCover(f32(netFt * 12), picketPitchIn, COUNT_TOLERANCE_IN);
  return [
    qty("WOOD_PICKET", picketQty),
    qty("WOOD_RAIL", railQty),
    qty("LINE_POST", posts.linePosts),
    qty("CORNER_POST", posts.cornerPosts),
    qty("END_POST", posts.endPosts),
    qty("POST_CAP", posts.totalPosts),
  ];
}

/** Split-rail: just rails between posts, no pickets or caps. */
function splitRailEntries(run: FenceRun, netFt: number, posts: PostCounts): QtyEntry[] {
  const bays = unitsToCover(netFt, run.postSpacingFt, COUNT_TOLERANCE_FT);
  const railQty = bays * run.splitRailCount;
  return [
    qty("WOOD_RAIL", railQty),
    qty("LINE_POST", posts.linePosts),
    qty("CORNER_POST", posts.cornerPosts),
    qty("END_POST", posts.endPosts),
  ];
}

function chainLinkEntries(run: FenceRun, netFt: number, posts: PostCounts): QtyEntry[] {
  const bandsPerTerminalPost = coerceAtLeast(ceilRoundToInt(run.fabricHeightFt), 1);
  const entries: QtyEntry[] = [
    qty("CHAIN_FABRIC", netFt, run.fabricHeightFt),
    qty("LINE_POST", posts.linePosts),
    qty("CORNER_POST", posts.cornerPosts),
    qty("END_POST", posts.endPosts),
    qty("POST_CAP", posts.totalPosts),
    qty("TENSION_BAND", posts.terminalPosts * bandsPerTerminalPost),
    qty("BRACE_BAND", posts.terminalPosts),
  ];
  if (run.includeTopRail) {
    entries.push(qty("TOP_RAIL", netFt));
    entries.push(qty("RAIL_END", posts.terminalPosts));
  }
  if (run.includeTensionWire) entries.push(qty("TENSION_WIRE", netFt));
  if (run.includeBarbedWireArms) entries.push(qty("BARBED_WIRE_ARM", posts.terminalPosts));
  if (run.includePrivacySlats) entries.push(qty("PRIVACY_SLAT", netFt));
  return entries;
}

/**
 * Every gate gets its hinges, latch and handle whatever the fence is made of
 * -- forgetting one of those is what sends a crew back to the supply house
 * mid-install. Anything the contractor doesn't want is removed on the estimate
 * and stays removed (see FenceRun.suppressedRoles).
 *
 * The BRACE is NOT one of the three. It used to be, for all seven types, and
 * six of them had nothing in any catalog to price it against -- the role was
 * reported unmatched and billed nothing. See BRACED_GATE_TYPES for why the
 * honest fix is to stop asking rather than to seed a white vinyl extrusion for
 * a chain-link gate. HINGE_SET, LATCH and HANDLE stay universal because they
 * genuinely are: a hinge, a catch and a pull fit any leaf, and every fence
 * type's starting catalog already prices a hinge set and a latch.
 *
 * Order is load-bearing, not style. A line item's sort order follows the order
 * a role is first seen in these entries, so the branches below are arranged to
 * leave a VINYL gate's sequence byte for byte what it was -- panel, hinges,
 * latch, handle, brace, (second brace, second hinge set), trim. Only the
 * non-vinyl types, which never had a brace line to begin with, see anything
 * change.
 */
function gateEntries(fenceType: FenceType, gate: GateMarker, hasFenceLine: boolean): QtyEntry[] {
  const panelRole: MaterialRole = FRAME_KIT_GATE_TYPES.has(fenceType) ? "GATE_FRAME_KIT" : "GATE_PANEL";
  const entries: QtyEntry[] = [qty(panelRole, 1.0, gate.widthFt)];
  entries.push(qty("HINGE_SET", 1.0));
  entries.push(qty("LATCH", 1.0));
  entries.push(qty("HANDLE", 1.0));
  const braced = BRACED_GATE_TYPES.has(fenceType);
  if (braced) entries.push(qty("BRACE", 1.0));
  // A wide gate sags without a second brace and a heavier hinge set. The
  // heavier hinge set is wanted whatever the leaf is made of; the second brace
  // only where the first one was asked for at all.
  if (gate.widthFt >= 8) {
    if (braced) entries.push(qty("BRACE", 1.0));
    entries.push(qty("HINGE_SET", 1.0));
  }
  if (fenceType === "VINYL") {
    entries.push(qty("TRIM", 4.0));
  }
  return entries.concat(gateAreaEntries(fenceType, gate, hasFenceLine));
}

/**
 * What the gate area itself is built from, which depends on where the gate
 * hangs rather than on the fence type.
 *
 * A VINYL gate takes one econo stiffener, and only a vinyl one does --
 * STIFFENED_GATE_TYPES has the reason, which is that the part is sized to a
 * 5x5 vinyl post and every other type's gate reaches site already rigid. This
 * asked for one on all seven types; the other six had nothing to price it
 * against, so the role was reported unmatched and billed nothing. The posts,
 * plugs and concrete below are unchanged and still depend only on where the
 * gate hangs.
 *
 * After that the three cases are genuinely different builds, and treating
 * them alike is a truck going back to the yard:
 *
 *  - **On the wall**: the hinge side bolts through a blank post. Four 5/8"
 *    holes are drilled through the leaf (through the stiffener, where there is
 *    one) into that post, so it needs plugs to close them -- which is why the
 *    plugs do NOT follow the stiffener out on a non-vinyl wall gate: the holes
 *    are in the post either way. Whether a 5/8" plug is the right part for a
 *    steel or timber post is a separate question nobody has put to him;
 *    HOLE_PLUG is seeded UNIVERSAL and has always billed on every type.
 *    Nothing is set in the ground, so **no concrete** --
 *    this is the case the old code got most wrong, since it charged concrete
 *    for every gate regardless. Takes a blank post plus the latch post.
 *  - **In the line**: two posts at the opening, set in concrete -- two bags.
 *  - **In the line with the fence carrying on to a wall**: the run
 *    terminates twice, so the gate's own two posts plus an end post, still
 *    in concrete.
 *
 * WHICH ROLE EACH OF THOSE POSTS IS, which decides which catalog row gets
 * billed. Counted the same either way -- computePostCounts' gatePosts is
 * untouched by this -- but a post standing at a gate opening is a GATE_POST
 * and is not the post where a fence line terminates:
 *
 *  - THE GATE HANGS FROM ONE POST. The hinge side carries the whole leaf
 *    and the econo stiffener, and that one is the GATE_POST. The owner's
 *    rule, confirmed 4 Oct 2026 and settled by engine 2026.10.9.
 *  - The OTHER post of the pair is whatever the fence makes it: an END_POST
 *    where the fence connects to it, a BLANK_POST where nothing does. On a
 *    WALL gate the hinge side is instead the BLANK_POST bolted to the wall,
 *    so the pair is BLANK_POST + END_POST.
 *  - The THIRD post on a LINE_TO_WALL is an END_POST too, and genuinely so:
 *    it is where the rest of the run terminates against the wall, nowhere
 *    near the gate leaf. GateMounting.LINE_TO_WALL's own wording is "the run
 *    terminates twice and needs a second end post". So LINE_TO_WALL is
 *    GATE_POST 1 + END_POST 2, and never GATE_POST 3.
 *
 * THIS PARAGRAPH SAID THE OPPOSITE until 26 Oct 2026, in the present tense,
 * while the code a dozen lines below already carried the correction in its
 * own words: "a gate post and an end post are different catalog rows at
 * different prices, so billing two of one kind bills the wrong row once per
 * gate on every job." The COUNTS were never wrong -- gatePosts, POST_CAP and
 * the concrete are all untouched -- only the prose about which row each post
 * is billed from.
 *
 * This used to ask for END_POST for all of them, which meant nothing could
 * ever reach a GATE_POST row: the enum has the role, the catalog editor
 * offers it, the seed ships one per fence type, and the takeoff never asked.
 * The owner's own catalog has ten GATE_POST rows with prices typed into them
 * -- including both suppliers' blank posts, which are separate SKUs from
 * their end posts -- and no estimate could reach any of them. His gate post
 * and end post happen to cost the same today, so no money moved; the next
 * supplier to price them apart would have made every gated estimate wrong
 * with nothing on screen looking wrong.
 *
 * A catalog with no GATE_POST row must still get its gate posts. That
 * fallback is NOT here -- the takeoff cannot see the catalog (no catalog
 * argument, by design) and emitting both roles would bill four posts for a
 * two-post gate. It is a role preference in the line-item matcher, which
 * picks END_POST candidates when a GATE_POST entry has none. See the report:
 * that matcher is line-items.ts buildLineItems / EstimateEngine.buildLineItems
 * and this change MUST NOT ship before it.
 *
 * Gate posts are counted separately by computePostCounts; these are the
 * posts the gate area needs on top of that.
 */
function gateAreaEntries(fenceType: FenceType, gate: GateMarker, hasFenceLine: boolean): QtyEntry[] {
  const entries: QtyEntry[] = [];
  // The post opposite the hinge. His rule in full: an END POST where the fence
  // connects to it, a BLANK where nothing does.
  const latchPost: MaterialRole = hasFenceLine ? "END_POST" : "BLANK_POST";
  if (STIFFENED_GATE_TYPES.has(fenceType)) entries.push(qty("STIFFENER", 1.0));

  // A GATE STANDING ON ITS OWN: two blank posts, both in the ground.
  //
  // The twin of the block in EstimateEngine.gateAreaEntries -- both or
  // neither, and the parity fixtures are what hold them together.
  //
  // The owner's rule, 5 Oct 2026, in his words: "if a gate is a stand alone
  // and nothing else, it should be 2 blank post and the gate, and the
  // hardwares."
  //
  // "AND NOTHING ELSE" IS LOAD-BEARING, and this is the second attempt. The
  // first applied the rule to every mounting whenever no fence was drawn, which
  // broke the one case that was already right: a gate marked WALL is bolted to
  // a wall, which IS something else. It keeps its branch below, where the hinge
  // side is a blank post bolted through the stiffener (hence HOLE_PLUG) and set
  // in nothing (hence latch concrete only). Treating it as standalone billed a
  // second bag for a post not in the ground and dropped the four plugs holding
  // the gate up -- an overcharge AND a missing part.
  //
  // With WALL excluded this is about a gate attached to nothing. LINE and
  // LINE_TO_WALL both describe how a gate meets a FENCE, and with none drawn
  // there is nothing to describe: no post is the END of a line that is not
  // there and neither carries one, so both are posts in the ground with a gate
  // between them, and both take their bag. Before this, LINE billed
  // GATE + BLANK and LINE_TO_WALL billed GATE + END + END -- three posts for a
  // gate that stands on two.
  // WALL and LATCHES_TO_WALL are both attached to a wall, and a wall is still
  // there when no fence is -- so neither is "a stand alone and nothing else".
  const attachedToAWall = gate.mounting === "WALL" || gate.mounting === "LATCHES_TO_WALL";
  if (!hasFenceLine && !attachedToAWall) {
    entries.push(qty("BLANK_POST", 2.0));
    entries.push(qty("CONCRETE_BAG", GATE_HINGE_BAGS + GATE_LATCH_BAGS));
    return entries;
  }

  switch (gate.mounting) {
    case "WALL":
      entries.push(qty("BLANK_POST", 1.0));
      // The latch side is an END POST, and the owner said so plainly on
      // 1 Oct 2026: "if it's against the wall, it's a blank post, and then an
      // end post for the fence line that the gate latches to."
      //
      // This read GATE_POST for a few hours earlier that day, on the reasoning
      // that a post at an opening is not the end of a fence. That reasoning is
      // wrong HERE and right for LINE below, and the difference is what the
      // fence does on the far side. On a WALL gate the hinge side is the wall,
      // so the fence line runs up to the latch post and STOPS: that post IS the
      // end of the line. On a LINE gate the fence carries on past both posts,
      // so neither is an end.
      //
      // END_POST only while a fence line EXISTS to end. `latchPost` is
      // END_POST when it does and BLANK_POST when it does not, which is the
      // owner's own wording applied to the wall case: "an end post if it is
      // connected to the fence, or a blank if disconnected." So a wall gate
      // with no fence drawn bills a blank on the hinge side and a blank on the
      // latch side -- the two blank posts he asked for on 5 Oct 2026 -- while
      // keeping the plugs it is bolted up with and the single bag for the one
      // post actually in the ground. This was a hardcoded END_POST, so a wall
      // gate with no fence billed the end of a line that was not there.
      entries.push(qty(latchPost, 1.0));
      entries.push(qty("HOLE_PLUG", WALL_MOUNT_HOLES));
      // The hinge side is bolted to the wall and set in nothing. The
      // latch side is still a post in a hole and still takes its bag.
      entries.push(qty("CONCRETE_BAG", GATE_LATCH_BAGS));
      break;
    case "LINE":
      // THE GATE HANGS FROM ONE POST, NOT TWO. His rule, confirmed 4 Oct 2026:
      // the gate and its econo stiffener belong to the hinge post, which carries
      // the weight. What the OTHER post is depends on what the fence does there
      // -- an end post where the fence connects to it, a blank where nothing
      // does.
      //
      // This read GATE_POST 2, on the reasoning that both posts stand at the
      // opening so neither is the end of anything. True of the geometry, wrong
      // about what he buys: a gate post and an end post are different catalog
      // rows at different prices.
      //
      // The COUNT is unchanged -- two posts still go in the ground -- so
      // computePostCounts' gatePosts, POST_CAP and the concrete all stay as
      // they are. Only the row each post is billed from moves.
      entries.push(qty("GATE_POST", 1.0));
      entries.push(qty(latchPost, 1.0));
      entries.push(qty("CONCRETE_BAG", GATE_HINGE_BAGS + GATE_LATCH_BAGS));
      break;
    case "LINE_TO_WALL":
      // The gate's hinge post and its latch post, plus the one where the rest
      // of the run terminates at the wall. Three posts, as before --
      // computePostCounts' gatePosts counts all three, so POST_CAP still
      // matches what stands in the ground -- but the latch side is now an
      // END_POST for the same reason it is on a LINE gate: the fence connects
      // to it.
      entries.push(qty("GATE_POST", 1.0));
      entries.push(qty("END_POST", 2.0));
      entries.push(qty("CONCRETE_BAG", GATE_HINGE_BAGS + GATE_LATCH_BAGS + GATE_LATCH_BAGS));
      break;
    case "LATCHES_TO_WALL":
      // ONE POST. The fence runs up to it, it carries the gate, and the gate
      // closes the gap to the wall:
      //
      //     fence ---------[gate post]  (gate)  ||wall||
      //
      // The owner's answers, 5 Oct 2026: the fence STOPS at the gate; the post
      // bills off the GATE_POST row because it carries the gate; one post in
      // the ground means one lot of hinge bags; the latch side uses the same
      // wall-mount hole plugs a wall-hung gate does.
      //
      // NO END_POST, even though the fence line ends here -- the post is
      // already billed once as the gate post, and billing it again is the
      // surplus-post mistake this file has made twice.
      entries.push(qty("GATE_POST", 1.0));
      entries.push(qty("HOLE_PLUG", WALL_MOUNT_HOLES));
      // The wall side is bolted and set in nothing, so only the hinge post
      // takes concrete. The mirror of WALL above.
      entries.push(qty("CONCRETE_BAG", GATE_HINGE_BAGS));
      break;
  }
  return entries;
}
