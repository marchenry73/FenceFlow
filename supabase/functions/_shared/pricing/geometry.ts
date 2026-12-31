/**
 * Port of app/src/main/java/com/fenceestimator/app/geometry/FenceGeometry.kt:
 * the FenceCodec decoders and FenceGeometryEngine.analyze, plus the two
 * pieces of GateSpan.kt the takeoff now needs -- closestPointOnSegment and
 * segmentIndexFor. The rest of GateSpan.kt is still absent on purpose: it
 * draws the opening on screen and nothing here reads it.
 *
 * StraightStretch.kt is ported here as well, below analyze, because it is
 * read off the same geometry.
 */
import { coerceAtLeast, doubleSum, f32 } from "./f32.ts";
import { isBlank, toFloatOrNull } from "./kotlin-text.ts";
import { enumValueOf, GATE_MOUNTINGS, GATE_SWINGS } from "./types.ts";
import type { GateMounting, GateSwing } from "./types.ts";

/** A vertex of the drawn fence line, in survey-image pixel space. Both Float. */
export interface FencePoint {
  x: number;
  y: number;
}

/**
 * A gate placed at an exact point on the drawing -- not required to sit on
 * the fence line itself, so it can mark a walk gate, drive gate, or opening
 * anywhere on the property.
 */
export interface GateMarker {
  x: number;
  y: number;
  widthFt: number;
  /** Defaults to the commonest case so older saved gates read sensibly. */
  mounting: GateMounting;
  /** Which way it opens. Older gates were saved without one; IN is the norm. */
  swing: GateSwing;
}

/**
 * Decodes the point list from the compact "x:y,x:y" string Room stores.
 * Anything that is not exactly two float-parsable parts is dropped, not
 * repaired, exactly as mapNotNull drops it on the phone.
 */
export function decodePoints(raw: string): FencePoint[] {
  if (isBlank(raw)) return [];
  const points: FencePoint[] = [];
  for (const pair of raw.split(",")) {
    const parts = pair.split(":");
    if (parts.length !== 2) continue;
    const x = toFloatOrNull(parts[0]);
    if (x === null) continue;
    const y = toFloatOrNull(parts[1]);
    if (y === null) continue;
    points.push({ x, y });
  }
  return points;
}

/**
 * Reads both the old three-part form and the four-part form with mounting.
 *
 * Every gate already drawn was saved without a mounting, and refusing to
 * parse those would silently empty the gate list on jobs that are already
 * quoted. A gate with no recorded mounting is read as LINE, which is what
 * the estimate already assumed when it charged concrete for every gate.
 */
export function decodeGates(raw: string): GateMarker[] {
  if (isBlank(raw)) return [];
  const gates: GateMarker[] = [];
  for (const entry of raw.split(",")) {
    const parts = entry.split(":");
    if (parts.length < 3) continue;
    const x = toFloatOrNull(parts[0]);
    if (x === null) continue;
    const y = toFloatOrNull(parts[1]);
    if (y === null) continue;
    const w = toFloatOrNull(parts[2]);
    if (w === null) continue;
    // runCatching { valueOf(name) }.getOrNull() ?: LINE -- an unknown name
    // falls back rather than dropping the gate.
    const mounting: GateMounting = (parts.length > 3 ? enumValueOf(GATE_MOUNTINGS, parts[3]) : null) ?? "LINE";
    // Same reasoning as mounting above: gates saved before swing was
    // recorded read as IN rather than being dropped.
    const swing: GateSwing = (parts.length > 4 ? enumValueOf(GATE_SWINGS, parts[4]) : null) ?? "IN";
    gates.push({ x, y, widthFt: w, mounting, swing });
  }
  return gates;
}

/** A vertex classified by how sharply the fence line bends there. */
export type VertexKind = "END" | "LINE" | "CORNER";

export interface ClassifiedVertex {
  index: number;
  point: FencePoint;
  kind: VertexKind;
  /** Float. */
  turnDegrees: number;
}

export interface SegmentResult {
  fromIndex: number;
  toIndex: number;
  /** Float. */
  lengthFt: number;
}

export interface FenceGeometryResult {
  /** Float. */
  totalLinearFeet: number;
  segments: SegmentResult[];
  vertices: ClassifiedVertex[];
  cornerCount: number;
  endCount: number;
  lineVertexCount: number;
}

/** Interior turn angles beyond this are treated as a corner post, not a line post. */
export const CORNER_ANGLE_THRESHOLD_DEGREES = 15;

/**
 * java.lang.Math.toDegrees since JDK 9: `angrad * RADIANS_TO_DEGREES` with
 * the constant below, rather than `angrad * 180.0 / PI`. The two can differ
 * by an ulp, and the fixtures are written by a JDK 17 JVM.
 */
const RADIANS_TO_DEGREES = 57.29577951308232;

/**
 * Whether a run marked as a closed loop actually closes on anything.
 *
 * Port of FenceGeometry.kt's enclosesLoop, and the reason is the same: two
 * points cannot enclose a shape, so the second side of a two-point "loop" is
 * the first side walked backwards. Counting it measured 35 ft of fence as
 * 70 ft and, by skipping the endpoint branch, classified both ends by their
 * 180 degree turn -- two corner posts and no end posts on top of double the
 * footage. Three is the smallest point count that can enclose anything.
 *
 * NOT used by resolveGeometry's typed-footage branch, which has no points to
 * count; see the comment there.
 */
export function enclosesLoop(pointCount: number, closedLoop: boolean): boolean {
  return closedLoop && pointCount >= 3;
}

/**
 * Computes real-world lengths and classifies each interior vertex as a corner
 * (sharp direction change -> needs a corner post) or a straight line point
 * (needs only a standard line post), given a pixels-per-foot calibration.
 *
 * Segment length is `sqrt(dx*dx + dy*dy)`, never hypot: hypot is allowed to
 * differ by an ulp between libms, and both engines were pinned to the plain
 * form so they cannot. The Kotlin is
 *
 *     val dx = (b.x - a.x).toDouble()
 *     val dy = (b.y - a.y).toDouble()
 *     val distPx = sqrt(dx * dx + dy * dy).toFloat()
 *
 * so the two subtractions are Float, and everything after them -- the
 * products, the sum, the square root -- is Double, narrowed once at the end.
 * Rounding the products and the sum to Float as well is a different number
 * on any leg that is not axis-aligned.
 */
export function analyze(points: readonly FencePoint[], pixelsPerFoot: number, closedLoop = false): FenceGeometryResult {
  if (points.length < 2 || pixelsPerFoot <= 0) {
    return { totalLinearFeet: 0, segments: [], vertices: [], cornerCount: 0, endCount: 0, lineVertexCount: 0 };
  }

  const segments: SegmentResult[] = [];
  let totalPixels = 0;
  const n = points.length;
  const segmentCount = enclosesLoop(n, closedLoop) ? n : n - 1;
  for (let i = 0; i < segmentCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = f32(b.x - a.x);
    const dy = f32(b.y - a.y);
    const distPx = f32(Math.sqrt(dx * dx + dy * dy));
    totalPixels = f32(totalPixels + distPx);
    segments.push({ fromIndex: i, toIndex: (i + 1) % n, lengthFt: f32(distPx / pixelsPerFoot) });
  }

  const vertices: ClassifiedVertex[] = [];
  for (let i = 0; i < n; i++) {
    const isEndpoint = !enclosesLoop(n, closedLoop) && (i === 0 || i === n - 1);
    if (isEndpoint) {
      vertices.push({ index: i, point: points[i], kind: "END", turnDegrees: 0 });
      continue;
    }
    const prevIdx = (i - 1 + n) % n;
    const nextIdx = (i + 1) % n;
    const prev = points[prevIdx];
    const curr = points[i];
    const next = points[nextIdx];

    // The differences are Float subtractions widened to Double for atan2.
    const angleIn = Math.atan2(f32(curr.y - prev.y), f32(curr.x - prev.x));
    const angleOut = Math.atan2(f32(next.y - curr.y), f32(next.x - curr.x));
    let turnRad = angleOut - angleIn;
    while (turnRad > Math.PI) turnRad -= 2 * Math.PI;
    while (turnRad < -Math.PI) turnRad += 2 * Math.PI;
    const turnDeg = f32(Math.abs(turnRad) * RADIANS_TO_DEGREES);

    const kind: VertexKind = turnDeg >= CORNER_ANGLE_THRESHOLD_DEGREES ? "CORNER" : "LINE";
    vertices.push({ index: i, point: points[i], kind, turnDegrees: turnDeg });
  }

  const totalFeet = f32(totalPixels / pixelsPerFoot);
  return {
    totalLinearFeet: totalFeet,
    segments,
    vertices,
    cornerCount: vertices.filter((v) => v.kind === "CORNER").length,
    endCount: vertices.filter((v) => v.kind === "END").length,
    lineVertexCount: vertices.filter((v) => v.kind === "LINE").length,
  };
}

/**
 * The point on segment a-b closest to (px, py).
 *
 * Port of GateGeometry.closestPointOnSegment. Every operation in the Kotlin
 * is Float, so every operation here is wrapped: the products, the sums, the
 * division and the two coordinates that come back.
 */
export function closestPointOnSegment(px: number, py: number, a: FencePoint, b: FencePoint): FencePoint {
  const t = shareAlongSegment(px, py, a, b);
  return { x: f32(a.x + f32(f32(b.x - a.x) * t)), y: f32(a.y + f32(f32(b.y - a.y) * t)) };
}

/**
 * Port of GateGeometry.shareAlongSegment: how far along the segment the
 * perpendicular lands, 0 at a and 1 at b, clamped so a gate dropped past the
 * end of a run sits at the end rather than off it.
 */
export function shareAlongSegment(px: number, py: number, a: FencePoint, b: FencePoint): number {
  const dx = f32(b.x - a.x);
  const dy = f32(b.y - a.y);
  const lengthSquared = f32(f32(dx * dx) + f32(dy * dy));
  if (lengthSquared <= 0) return 0;
  const raw = f32(f32(f32(f32(px - a.x) * dx) + f32(f32(py - a.y) * dy)) / lengthSquared);
  return raw < 0 ? 0 : (raw > 1 ? 1 : raw);
}

/**
 * Which segment of the run a gate stands on: the nearest one.
 *
 * Port of GateGeometry.segmentIndexFor. A gate is stored as a loose point
 * near the line, so the opening it makes has to come out of whichever side it
 * was dropped against -- taking every gate off the run's total instead lets a
 * gate on the near leg shorten the far one, and at a panel each that is a
 * panel the job does not buy.
 *
 * SQUARED DISTANCES, no square root, which is why the phone drops its hypot
 * here too: Math.hypot and Kotlin's hypot are not the same function to the
 * last bit, and two engines that disagree about which side a gate is on
 * disagree about the price. A tie keeps the earlier segment on both.
 */
export function segmentIndexFor(
  gate: { x: number; y: number },
  points: readonly FencePoint[],
  closedLoop: boolean,
): number {
  const n = points.length;
  if (n < 2) return NO_SEGMENT;
  const segmentCount = enclosesLoop(n, closedLoop) ? n : n - 1;
  let bestIndex = NO_SEGMENT;
  let bestDistanceSquared = FLOAT_MAX_VALUE;
  for (let i = 0; i < segmentCount; i++) {
    const projected = closestPointOnSegment(gate.x, gate.y, points[i], points[(i + 1) % n]);
    const dx = f32(projected.x - gate.x);
    const dy = f32(projected.y - gate.y);
    const distanceSquared = f32(f32(dx * dx) + f32(dy * dy));
    if (distanceSquared < bestDistanceSquared) {
      bestDistanceSquared = distanceSquared;
      bestIndex = i;
    }
  }
  return bestIndex;
}

/** GateGeometry.NO_SEGMENT: the index of a gate that sits on no segment at all. */
export const NO_SEGMENT = -1;

/** Kotlin's Float.MAX_VALUE, which is what the phone seeds the search with. */
const FLOAT_MAX_VALUE = 3.4028234663852886e38;

/**
 * StretchSplit: the straight stretches a drawn run divides into, and which
 * stretch each of its segments belongs to.
 */
export interface StretchSplit {
  /** Float, in drawing order. */
  lengthsFt: number[];
  /** Indexed by segment: the stretch that segment is part of. */
  stretchOfSegment: number[];
}

/**
 * Port of StraightStretch.split.
 *
 * A panel, a bay and a rail are rigid: none of them bends round a corner, so
 * a count of them is taken stretch by stretch rather than once over the whole
 * run. 35 ft and 35 ft in 8 ft panels is five and five, where the 70 ft read
 * as one length is nine.
 *
 * A STRETCH IS NOT A SEGMENT. A curve is drawn as a chain of short straight
 * segments turning a few degrees at a time; counting per segment would price
 * a 50 ft bow as twenty panels. Segments run on through a LINE vertex and
 * break only at a CORNER -- the same CORNER_ANGLE_THRESHOLD_DEGREES that
 * decides whether that vertex gets a corner post, so the post count and the
 * panel count cannot disagree about where a corner is.
 *
 * Empty for a run with no drawing: typed footage has a corner COUNT but no
 * corner anywhere in particular, and the caller falls back to the whole-run
 * figure there.
 */
export function splitIntoStretches(geometry: FenceGeometryResult): StretchSplit {
  const segments = geometry.segments;
  if (segments.length === 0) return { lengthsFt: [], stretchOfSegment: [] };

  const vertices = geometry.vertices;
  const lengths: number[] = [];
  const owner: number[] = new Array(segments.length).fill(0);
  let accumulated = 0;
  let current = 0;

  for (let i = 0; i < segments.length; i++) {
    // Float, added in segment order, because the phone adds the same float32s
    // in the same order.
    accumulated = f32(accumulated + segments[i].lengthFt);
    owner[i] = current;
    const turnsHere = (vertices[segments[i].toIndex]?.kind ?? "END") !== "LINE";
    if (i === segments.length - 1 || turnsHere) {
      lengths.push(accumulated);
      accumulated = 0;
      current++;
    }
  }

  // A closed loop whose first vertex is straight starts in the middle of a
  // stretch and ends in the middle of the same one, so the walk writes it
  // down as two pieces. They are one piece of fence.
  const startsStraight = vertices.length > 0 && vertices[0].kind === "LINE";
  const wrapsRound = segments[segments.length - 1].toIndex === 0;
  if (startsStraight && wrapsRound && lengths.length > 1) {
    const tail = lengths.pop() as number;
    lengths[0] = f32(lengths[0] + tail);
    const tailIndex = current - 1;
    for (let i = 0; i < owner.length; i++) if (owner[i] === tailIndex) owner[i] = 0;
  }

  return { lengthsFt: lengths, stretchOfSegment: owner };
}

/**
 * Port of StraightStretch.netOfGates: the same stretches with each gate's
 * opening taken out of the stretch the gate actually stands on.
 *
 * A gate wider than its stretch empties that stretch and stops there rather
 * than eating into the next one -- an opening too wide for the side it is on
 * is a drawing to fix, not an arithmetic to spread. The run's own net footage
 * is clamped at zero the same way.
 */
export function stretchesNetOfGates(
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  points: readonly FencePoint[],
  closedLoop: boolean,
): number[] {
  const split = splitIntoStretches(geometry);
  if (split.lengthsFt.length === 0) return [];
  const out = split.lengthsFt.slice();
  for (const gate of gates) {
    if (gate.widthFt <= 0) continue;
    const segment = segmentIndexFor(gate, points, closedLoop);
    if (segment < 0 || segment >= split.stretchOfSegment.length) continue;
    const stretch = split.stretchOfSegment[segment];
    out[stretch] = coerceAtLeast(f32(out[stretch] - gate.widthFt), 0);
  }
  return out;
}

/** StraightStretch.MIN_PIECE_FT: less than this is a slip of the finger, not fence. */
const MIN_PIECE_FT = 0.5;
/** StraightStretch.SAME_MARK_FT: half an inch. Two marks closer than this are one post. */
const SAME_MARK_FT = f32(1 / 24);

/** StraightStretch.Walk: one straight side, its segments in walking order. */
interface Walk {
  segments: number[];
  /** Float. */
  feet: number;
}

/** Port of StraightStretch.walk. A loop is walked from a corner, or its first side comes out in two pieces. */
function walkSides(geometry: FenceGeometryResult, loop: boolean): Walk[] {
  const n = geometry.segments.length;
  if (n === 0) return [];
  const start = loop ? Math.max(geometry.vertices.findIndex((v) => v.kind === "CORNER"), 0) : 0;
  const out: Walk[] = [];
  let held: number[] = [];
  for (let step = 0; step < n; step++) {
    const i = (start + step) % n;
    held.push(i);
    if (step === n - 1 || geometry.vertices[geometry.segments[i].toIndex].kind !== "LINE") {
      out.push({ segments: held, feet: f32(doubleSum(held.map((k) => geometry.segments[k].lengthFt))) });
      held = [];
    }
  }
  return out;
}

/** Port of StraightStretch.openings: where the gates open this side, in feet from its start, in order. */
function openingsOn(
  side: Walk,
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  points: readonly FencePoint[],
  closedLoop: boolean,
): [number, number][] {
  const out: [number, number][] = [];
  for (const gate of gates) {
    if (gate.widthFt <= 0) continue;
    const segment = segmentIndexFor(gate, points, closedLoop);
    const place = side.segments.indexOf(segment);
    if (place < 0) continue;
    const before = f32(doubleSum(side.segments.slice(0, place).map((k) => geometry.segments[k].lengthFt)));
    const share = shareAlongSegment(gate.x, gate.y, points[segment], points[(segment + 1) % points.length]);
    const dropped = f32(f32(before + f32(share * geometry.segments[segment].lengthFt)) - f32(gate.widthFt / 2));
    const furthest = coerceAtLeast(f32(side.feet - gate.widthFt), 0);
    const from = dropped < MIN_PIECE_FT ? 0 : f32(furthest - dropped) < MIN_PIECE_FT ? furthest : dropped;
    const to = f32(from + gate.widthFt);
    out.push([from, to > side.feet ? side.feet : to]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * Port of StraightStretch.piecesBetweenPosts: the pieces of fence between
 * posts that have to stand where they stand (an end, a corner, either side of
 * a gate). The posts are divided out piece by piece, because the marks start
 * again from each of those posts. Floats; empty for a run with no drawing.
 */
export function piecesBetweenPosts(
  geometry: FenceGeometryResult,
  gates: readonly GateMarker[],
  points: readonly FencePoint[],
  closedLoop: boolean,
): number[] {
  const out: number[] = [];
  for (const side of walkSides(geometry, enclosesLoop(points.length, closedLoop))) {
    if (side.feet < MIN_PIECE_FT) continue;
    let cursor = 0;
    for (const [opens, closes] of openingsOn(side, geometry, gates, points, closedLoop)) {
      const piece = f32(opens - cursor);
      if (piece >= SAME_MARK_FT) out.push(piece);
      cursor = cursor > closes ? cursor : closes;
    }
    const last = f32(side.feet - cursor);
    if (last >= SAME_MARK_FT) out.push(last);
  }
  return out;
}
