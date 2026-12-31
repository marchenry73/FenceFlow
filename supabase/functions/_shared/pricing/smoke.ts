/**
 * Hand-computed cases for the port, checkable with a pencil.
 *
 * These are NOT the parity gate -- parity.ts replays the Kotlin fixtures
 * and is the only thing that proves the two engines agree. This file
 * exists so the port can be exercised before the fixtures land, and so a
 * regression in the arithmetic is caught by numbers a person worked out
 * rather than by numbers the code itself produced. Every expected value
 * below was derived by hand from the rules in EstimateEngine.kt.
 *
 *   npx -y tsx supabase/functions/_shared/pricing/smoke.ts
 *   deno run -A supabase/functions/_shared/pricing/smoke.ts
 */
import { createHash } from "node:crypto";
import process from "node:process";
import { f32 } from "./f32.ts";
import { analyze, decodeGates, decodePoints } from "./geometry.ts";
import { equalsIgnoreCase, kotlinFloatToString, toFloatOrNull } from "./kotlin-text.ts";
import { PRICING_ENGINE_VERSION, priceJob } from "./index.ts";
import type { FenceRunRow, JobRow, LineItemRow, MaterialItemRow, PricingInput } from "./index.ts";
import { md5, nameUUIDFromString } from "./uuid3.ts";

let failures = 0;
let checks = 0;

function describe(v: unknown): string {
  if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
  return JSON.stringify(v) ?? String(v);
}

function check(name: string, actual: unknown, expected: unknown): void {
  checks++;
  const same = typeof actual === "number" && typeof expected === "number"
    ? Object.is(actual, expected)
    : JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) {
    failures++;
    console.log(`FAIL ${name}\n     expected ${describe(expected)}\n     actual   ${describe(actual)}`);
  }
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

// java.util.UUID.nameUUIDFromBytes("hello".getBytes()) -- the textbook vector.
check("uuid3 hello", nameUUIDFromString("hello"), "5d41402a-bc4b-3a76-b971-9d911017c592");
for (const text of ["", "a", "fenceflow-line:run:PANEL:4.0", "x".repeat(55), "y".repeat(56), "z".repeat(64), "w".repeat(1000)]) {
  const ours = Array.from(md5(new TextEncoder().encode(text))).map((b) => b.toString(16).padStart(2, "0")).join("");
  check(`md5 ${JSON.stringify(text.slice(0, 12))}(${text.length})`, ours, createHash("md5").update(text, "utf8").digest("hex"));
}

const floatStrings: Array<[number, string]> = [
  [3.5, "3.5"], [4, "4.0"], [5, "5.0"], [10, "10.0"], [12, "12.0"], [0, "0.0"], [-0, "-0.0"],
  [7.99, "7.99"], [0.1, "0.1"], [0.3, "0.3"], [100, "100.0"], [-2.5, "-2.5"], [0.0025, "0.0025"],
  [1e7, "1.0E7"], [9999999, "9999999.0"], [1234567, "1234567.0"], [1e-4, "1.0E-4"], [1e-5, "1.0E-5"],
  [0.001, "0.001"], [0.00123, "0.00123"], [123456789, "1.23456792E8"], [16777216, "1.6777216E7"],
  [3.4028235e38, "3.4028235E38"], [1.4e-45, "1.4E-45"],
];
for (const [value, text] of floatStrings) check(`Float.toString(${describe(value)})`, kotlinFloatToString(value), text);

const floatParses: Array<[string, number | null]> = [
  ["5.0f", 5], [" 5 ", 5], ["\t12.5D\n", 12.5], ["abc", null], ["", null], ["1e2", 100], ["0x1p3", 8],
  ["+.5", 0.5], ["5.", 5], [".", null], ["-0", -0], ["1.5e", null], ["Infinity", Infinity], ["-Infinity", -Infinity],
  ["3662.2285", f32(3662.2285)], ["7.99", f32(7.99)],
  // Exactly the midpoint between 1.0f and the next float: a tie, rounded to even (1.0f).
  ["1.000000059604644775390625", 1],
  // A hair above the midpoint: Java rounds up; a double-then-float round would not.
  ["1.0000000596046447753907", 1.0000001192092896],
  // A hair below: down.
  ["1.0000000596046447753906", 1],
];
for (const [text, expected] of floatParses) {
  const actual = toFloatOrNull(text);
  check(`toFloatOrNull(${JSON.stringify(text)})`, actual, expected);
}
check("toFloatOrNull NaN", Number.isNaN(toFloatOrNull("NaN")), true);

check("equalsIgnoreCase white", equalsIgnoreCase("White", "white"), true);
check("equalsIgnoreCase accents", equalsIgnoreCase("Whité", "WHITÉ"), true);
check("equalsIgnoreCase length", equalsIgnoreCase("White", "Whites"), false);

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

check("decodePoints drops malformed", decodePoints("0:0,10:0,bad,1:2:3,,x:1,5:5").length, 3);
const gates = decodeGates("1:2:3.5,4:5:4:WALL,6:7:5:LINE_TO_WALL:OUT,8:9,junk,10:11:x,12:13:6:SIDEWAYS:UPSIDE");
check("decodeGates count", gates.length, 4);
check("decodeGates 3-part", [gates[0].widthFt, gates[0].mounting, gates[0].swing], [3.5, "LINE", "IN"]);
check("decodeGates 4-part", [gates[1].widthFt, gates[1].mounting, gates[1].swing], [4, "WALL", "IN"]);
check("decodeGates 5-part", [gates[2].widthFt, gates[2].mounting, gates[2].swing], [5, "LINE_TO_WALL", "OUT"]);
check("decodeGates unknown names fall back", [gates[3].mounting, gates[3].swing], ["LINE", "IN"]);

// A 1000 px leg, then a bend: atan(266/1000) = 14.9 degrees is a line post, atan(270/1000) = 15.1 is a corner.
const bendLine = analyze([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 2000, y: 266 }], 20, false);
check("14.9 degree bend is LINE", [bendLine.cornerCount, bendLine.endCount, bendLine.lineVertexCount], [0, 2, 1]);
const bendCorner = analyze([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 2000, y: 270 }], 20, false);
check("15.1 degree bend is CORNER", [bendCorner.cornerCount, bendCorner.endCount, bendCorner.lineVertexCount], [1, 2, 0]);
const square = analyze([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }], 20, true);
check("closed square: 4 corners, 80 ft", [square.cornerCount, square.endCount, square.totalLinearFeet], [4, 0, 80]);
check("uncalibrated is nothing", analyze([{ x: 0, y: 0 }, { x: 400, y: 0 }], 0, false).totalLinearFeet, 0);
// TWO POINTS CANNOT ENCLOSE ANYTHING, so the closed-loop flag is inert on
// them. It was read raw -- `segmentCount = closedLoop ? n : n - 1` -- which
// walked the one side twice: 35 ft of fence measured and priced as 70 ft. The
// same arithmetic also skipped the endpoint branch, so each end was
// classified by turn angle instead, and the turn at an end of a two-point
// loop is 180 degrees against a 15 degree threshold. A two-point fence was
// therefore quoted at double its footage with two corner posts and no end
// posts.
const twoPointLoop = analyze([{ x: 0, y: 0 }, { x: 700, y: 0 }], 20, true);
check("2-point loop measures one side", [twoPointLoop.segments.length, twoPointLoop.totalLinearFeet], [1, 35]);
check("2-point loop has two ends, no corners", [twoPointLoop.cornerCount, twoPointLoop.endCount, twoPointLoop.lineVertexCount], [0, 2, 0]);
// THE BOUNDARY, and the control that must not move: three points is the
// smallest count that can enclose anything, so all three sides stay. An
// off-by-one in the guard would turn every triangular enclosure into an open
// run and drop a side off the quote -- the same defect pointed the other way.
const triangleLoop = analyze([{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 0, y: 800 }], 20, true);
check("3-point loop keeps three sides", [triangleLoop.segments.length, triangleLoop.endCount, triangleLoop.totalLinearFeet], [3, 0, 120]);

// ---------------------------------------------------------------------------
// Whole-job cases
// ---------------------------------------------------------------------------

function item(sync_id: string, role: string, fence_type: string, unit_price: number, extra: Partial<MaterialItemRow> = {}): MaterialItemRow {
  return {
    sync_id, name: sync_id, category: "MISC", role, fence_type, color_or_finish: "", unit: "EA",
    unit_price, taxable: true, covers_ft: null, is_active: true, manufacturer_sync_id: null, ...extra,
  };
}

const CATALOG: MaterialItemRow[] = [
  item("Panel 6 White", "PANEL", "VINYL", 52.35, { color_or_finish: "White", taxable: false, covers_ft: 6, category: "PANEL" }),
  item("Panel 8 White", "PANEL", "VINYL", 71.40, { color_or_finish: "White", covers_ft: 8, category: "PANEL" }),
  item("Panel 6 Tan", "PANEL", "VINYL", 60.00, { color_or_finish: "Tan", covers_ft: 6, category: "PANEL" }),
  item("Line Post White", "LINE_POST", "VINYL", 16.56, { color_or_finish: "White" }),
  item("Line Post White placeholder", "LINE_POST", "VINYL", 0, { color_or_finish: "White" }),
  item("End Post White", "END_POST", "VINYL", 16.56, { color_or_finish: "White" }),
  item("Corner Post White", "CORNER_POST", "VINYL", 16.56, { color_or_finish: "White" }),
  item("Blank Post White", "BLANK_POST", "VINYL", 16.56, { color_or_finish: "White" }),
  item("Post Cap White", "POST_CAP", "VINYL", 0.74, { color_or_finish: "White" }),
  item("Gate 5 White", "GATE_PANEL", "VINYL", 145.05, { color_or_finish: "White", taxable: false, covers_ft: 5 }),
  item("Gate 10 White", "GATE_PANEL", "VINYL", 290.00, { color_or_finish: "White", covers_ft: 10 }),
  item("Hinge Set", "HINGE_SET", "VINYL", 32.25, { unit: "BOX" }),
  item("Latch", "LATCH", "VINYL", 25.87, { unit: "BOX" }),
  item("Handle", "HANDLE", "VINYL", 5.00),
  item("Brace", "BRACE", "VINYL", 6.50),
  item("Stiffener", "STIFFENER", "VINYL", 52.75),
  item("Trim", "TRIM", "VINYL", 2.00),
  item("Concrete 60lb", "CONCRETE_BAG", "UNIVERSAL", 4.75, { unit: "BAG", category: "CONCRETE" }),
  item("Hole Plug", "HOLE_PLUG", "UNIVERSAL", 0.15),
  item("Picket", "WOOD_PICKET", "WOOD", 3.25),
  item("Rail 2x4x8", "WOOD_RAIL", "WOOD", 6.50),
  item("Wood Line Post", "LINE_POST", "WOOD", 9.50),
  item("Wood End Post", "END_POST", "WOOD", 9.50),
  item("Wood Corner Post", "CORNER_POST", "WOOD", 9.50),
  item("Wood Cap", "POST_CAP", "WOOD", 2.25),
  item("Wood Gate Kit 4", "GATE_FRAME_KIT", "WOOD", 65.00, { covers_ft: 4 }),
  item("Wood Hinge", "HINGE_SET", "WOOD", 14.00),
  item("Wood Latch", "LATCH", "WOOD", 9.00),
];

function job(overrides: Partial<JobRow> = {}): JobRow {
  return {
    calibration_pixels_per_foot: null,
    tax_rate_percent: 7, markup_percent: 0, discount_percent: 0,
    labor_rate_per_ft: 8, labor_flat_fee: 0, minimum_job_charge: 0, minimum_labor_charge: 0,
    waste_percent: 0, gate_rate_per_ft: 20, trash_haul_fee: 0,
    teardown_enabled: false, teardown_flat_fee: 0, teardown_rate_per_ft: 0, teardown_feet: 0,
    preferred_manufacturer_sync_id: null,
    ...overrides,
  };
}

function run(sync_id: string, overrides: Partial<FenceRunRow> = {}): FenceRunRow {
  return {
    sync_id, label: sync_id, fence_type: "VINYL", color_or_finish: "",
    points_encoded: "", gates_encoded: "", closed_loop: false,
    manual_linear_feet: null, manual_corner_count: 0,
    panel_width_ft: 6, panel_height_ft: 6, post_spacing_ft: 6, concrete_bags_per_post: 1,
    aluminum_style: "RACKABLE", wood_style: "PRIVACY", wood_rail_count: 3, picket_width_in: 5.5, picket_gap_in: 0,
    fabric_height_ft: 4, include_top_rail: true, include_tension_wire: false, include_barbed_wire_arms: false,
    include_privacy_slats: false, split_rail_count: 2, suppressed_roles: "", is_teardown: false, sort_order: 0,
    ...overrides,
  };
}

function input(jobRow: JobRow, runs: FenceRunRow[], existing: LineItemRow[] = [], changeOrders: PricingInput["change_orders"] = []): PricingInput {
  return {
    engine_version: PRICING_ENGINE_VERSION, pixels_per_foot: jobRow.calibration_pixels_per_foot ?? 20,
    job: jobRow, runs, catalog: CATALOG, manufacturers: [], change_orders: changeOrders, existing_items: existing,
  };
}

const entriesOf = (out: ReturnType<typeof priceJob>, i = 0) => out.runs[i].entries.map((e) => [e.role, e.quantity, e.prefer_covers_ft, e.covers_linear_ft]);
const itemsOf = (out: ReturnType<typeof priceJob>) => out.items.map((i) => [i.sort_order, i.role, i.quantity, i.unit_price, i.supplier_unit_price, i.auto_generated]);

// Case 1: 100 ft open vinyl run typed in, 6 ft panels on 6 ft spacing, no gates.
//   bays = ceil(100/6) = 17; open run so 18 posts: 16 line + 2 end; 17 panels;
//   18 caps; 18 bags. The $0 line-post placeholder must lose to the priced one.
{
  const out = priceJob(input(job(), [run("run-1", { manual_linear_feet: 100, color_or_finish: "White" })]));
  check("case1 linear_feet", out.linear_feet, 100);
  check("case1 feet", [out.runs[0].gross_feet, out.runs[0].gate_feet, out.runs[0].net_feet], [100, 0, 100]);
  check("case1 geometry", out.runs[0].geometry, { corner_count: 0, end_count: 2, line_vertex_count: 0, segments: [], vertices: [] });
  check("case1 posts", out.runs[0].posts, { line: 16, corner: 0, end: 2, gate: 0, terminal: 2, total: 18 });
  check("case1 entries", entriesOf(out), [
    ["PANEL", 17, 6, 100], ["LINE_POST", 16, null, null], ["CORNER_POST", 0, null, null],
    ["END_POST", 2, null, null], ["POST_CAP", 18, null, null], ["CONCRETE_BAG", 18, null, null],
  ]);
  check("case1 items", itemsOf(out), [
    [0, "PANEL", 17, 52.35, null, true], [1, "LINE_POST", 16, 16.56, null, true], [2, "END_POST", 2, 16.56, null, true],
    [3, "POST_CAP", 18, 0.74, null, true], [4, "CONCRETE_BAG", 18, 4.75, null, true],
  ]);
  check("case1 panel sync id", out.items[0].sync_id, nameUUIDFromString("fenceflow-line:run-1:PANEL"));
  check("case1 unmatched", out.unmatched_roles, []);
  check("case1 zero_priced", out.zero_priced, []);
  const materials = 17 * 52.35 + 16 * 16.56 + 2 * 16.56 + 18 * 0.74 + 18 * 4.75;
  const taxable = 16 * 16.56 + 2 * 16.56 + 18 * 0.74 + 18 * 4.75;
  check("case1 materials", out.totals.materials_subtotal, materials);
  check("case1 taxable", out.totals.taxable_subtotal, taxable);
  check("case1 tax", out.totals.tax, taxable * (7 / 100));
  check("case1 labor", out.totals.labor_cost, 800);
  check("case1 gate charge", out.totals.gate_charge, 0);
  // 1286.85 + 27.783 + 800 = 2114.633, exact to the cent: 2114.63. (Rounded up
  // to 2120 until engine 2026.10.1.)
  check("case1 grand total", out.totals.grand_total, 2114.63);
  check("case1 billable", out.billable_linear_feet, 100);
}

// Case 2: 120 ft closed wood loop with 4 corners, 8 ft bays, one 4 ft LINE gate,
//   10% waste, a rail line edited by hand (1 at $7.00), a supplier-quoted
//   post price, a change order, teardown along the new fence, markup then
//   discount.
//   net = 116; bays = ceil(14.5) = 15; closed so standard = 15 - 1 gate = 14;
//   line = 14 - 4 corners = 10; gate posts 2; total 16; terminal 6.
//   pickets ceil(116*12/5.5 = 253.09) = 254 -> waste ceil(279.4) = 280;
//   rails 15*3 = 45 -> ceil(49.5) = 50; bags 14*1.1 + 2.5*1.1 = 18.15 -> 19.
{
  const existing: LineItemRow[] = [
    { sync_id: "old-rail", fence_run_sync_id: "run-2", role: "WOOD_RAIL", description: "Rail", quantity: 1, unit: "EA", unit_price: 7.00, supplier_unit_price: null, taxable: true, auto_generated: false, sort_order: 0 },
    { sync_id: "old-post", fence_run_sync_id: "run-2", role: "LINE_POST", description: "Post", quantity: 1, unit: "EA", unit_price: 9.50, supplier_unit_price: 8.00, taxable: true, auto_generated: true, sort_order: 1 },
    { sync_id: "other-run", fence_run_sync_id: "run-9", role: "WOOD_PICKET", description: "Picket", quantity: 1, unit: "EA", unit_price: 1.00, supplier_unit_price: 1.00, taxable: true, auto_generated: false, sort_order: 2 },
  ];
  const out = priceJob(input(
    job({ tax_rate_percent: 0, labor_rate_per_ft: 5, gate_rate_per_ft: 25, waste_percent: 10, markup_percent: 10, discount_percent: 5,
      teardown_enabled: true, teardown_flat_fee: 100, teardown_rate_per_ft: 2, trash_haul_fee: 50 }),
    [run("run-2", { fence_type: "WOOD", manual_linear_feet: 120, manual_corner_count: 4, closed_loop: true, post_spacing_ft: 8,
      gates_encoded: "100:100:4.0:LINE:IN" })],
    existing,
    [{ sync_id: "co-1", additional_feet: 10, additional_cost: 200, material_cost: 50 }],
  ));
  check("case2 feet", [out.runs[0].gross_feet, out.runs[0].gate_feet, out.runs[0].net_feet], [120, 4, 116]);
  check("case2 geometry", out.runs[0].geometry, { corner_count: 4, end_count: 0, line_vertex_count: 0, segments: [], vertices: [] });
  check("case2 posts", out.runs[0].posts, { line: 10, corner: 4, end: 0, gate: 2, terminal: 6, total: 16 });
  // STALE EXPECTATION, re-derived by hand and corrected 24 Oct 2026. Two engine
  // changes moved this list after it was written, both of them on BOTH engines:
  //
  //   * engine 2026.10.7 (1 Oct 2026; see the bump note in index.ts) stopped the
  //     takeoff asking for a BRACE or a STIFFENER on a fence type whose gate
  //     does not take one. takeoff.ts BRACED_GATE_TYPES and
  //     STIFFENED_GATE_TYPES are VINYL alone, and this run is WOOD, whose leaf
  //     is kept square by the steel-reinforced GATE_FRAME_KIT already billed
  //     below -- asking for a brace as well billed the same function twice, and
  //     against a white vinyl extrusion at that. Both roles were unmatched on
  //     every non-vinyl catalog in production, so no money moved; what went was
  //     the unmatched-role noise. Hence no BRACE and no STIFFENER here.
  //
  //   * engine 2026.10.9 (4 Oct 2026, commit "One gate, one gate post") settled
  //     which row each of a LINE gate's two posts bills from: GATE_POST 1 (the
  //     hinge side, which carries the leaf) + END_POST 1 (the latch side, where
  //     the fence connects), not END_POST 2. GATE_POST first appeared in
  //     2026.10.4 as GATE_POST 2; 10.9 corrected that to one. The post COUNT is
  //     untouched -- "case2 posts" above still reads gate: 2, total: 16, and the
  //     16 POST_CAPs and 19 bags below are unchanged -- only the catalog row.
  check("case2 entries", entriesOf(out), [
    ["WOOD_PICKET", 280, null, null], ["WOOD_RAIL", 50, null, null], ["LINE_POST", 10, null, null], ["CORNER_POST", 4, null, null],
    ["END_POST", 0, null, null], ["POST_CAP", 16, null, null], ["GATE_FRAME_KIT", 1, 4, null], ["HINGE_SET", 1, null, null],
    ["LATCH", 1, null, null], ["HANDLE", 1, null, null], ["GATE_POST", 1, null, null], ["END_POST", 1, null, null],
    ["CONCRETE_BAG", 19, null, null],
  ]);
  // The edited rail line stands in for the built one (the only WOOD_RAIL
  // the run builds), so the built 50 is not written and the typed 1 at
  // $7.00 is listed last, exactly as it was. The quote on the replaced
  // generated post still carries onto the rebuilt LINE_POST.
  //
  // TWO posts at 9.50 again, with the roles 2026.10.9 gave them: a GATE_POST
  // for the hinge side and an END_POST for the latch side. The GATE_POST line
  // exists even though this CATALOG stocks no GATE_POST row, because
  // PRICING_FALLBACK_ROLE borrows the end-post row for it -- which is what the
  // old END_POST 2 was really charging for all along, under one role
  // -- pinned in "case2 gate posts bill nothing without a GATE_POST row" below.
  check("case2 items", itemsOf(out), [
    [0, "WOOD_PICKET", 280, 3.25, null, true], [2, "LINE_POST", 10, 9.50, 8.00, true],
    [3, "CORNER_POST", 4, 9.50, null, true], [4, "POST_CAP", 16, 2.25, null, true], [5, "GATE_FRAME_KIT", 1, 65, null, true],
    [6, "HINGE_SET", 1, 14, null, true], [7, "LATCH", 1, 9, null, true],
    [8, "GATE_POST", 1, 9.50, null, true], [9, "END_POST", 1, 9.50, null, true],
    [10, "CONCRETE_BAG", 19, 4.75, null, true], [0, "WOOD_RAIL", 1, 7.00, null, false],
  ]);
  // items[10], not [9]: the borrowed GATE_POST line pushed the hand-written
  // rail one place along. It is still last, and still the typed one.
  check("case2 the edited rail line is the one written by hand", [out.items[10].sync_id, out.items[10].description], ["old-rail", "Rail"]);
  // BRACE and STIFFENER left this list in engine 2026.10.7 because the takeoff
  // stopped asking for them at all on wood. GATE_POST was here too, for the
  // months when the takeoff asked for it and nothing priced it; it bills off
  // the end-post row now and has left this list. HANDLE
  // is the one that was always here: this file's CATALOG has no WOOD HANDLE row.
  check("case2 unmatched", out.unmatched_roles, [
    // GATE_POST is no longer here: it bills off the END_POST row through
    // PRICING_FALLBACK_ROLE. HANDLE remains, because this catalog genuinely
    // stocks no WOOD HANDLE and nothing stands in for it.
    { run_sync_id: "run-2", role: "HANDLE" },
  ]);
  // A CATALOG WITH NO GATE_POST ROW BILLS NOTHING FOR ITS GATE POSTS. Pinned
  // deliberately, because it is a known open decision rather than an accident:
  // the matcher's PRICING_FALLBACK_ROLE map (line-items.ts, and
  // EstimateEngine.PRICING_FALLBACK_ROLE) wires BLANK_POST -> GATE_POST and
  // deliberately does NOT wire GATE_POST -> END_POST, awaiting the owner. Both
  // engines behave identically, so parity stays green either way -- which is
  // exactly why it needs an assertion of its own and not a shrug. The owner's
  // own catalog HAS GATE_POST rows, so his quotes do bill the post.
  // A CATALOG WITH NO GATE_POST ROW NOW BILLS THE POST OFF ITS END POST.
  // This pinned the opposite until the owner decided: the gate's hinge post
  // matched nothing and no line appeared, so one post per gate was quietly
  // free. The line keeps role GATE_POST and takes its price and description
  // from the end-post row actually chosen.
  check("case2 gate post bills off the end post", out.items.filter((i) => i.role === "GATE_POST").length, 1);
  check("case2 the borrowed gate post costs what an end post costs",
    out.items.find((i) => i.role === "GATE_POST")!.unit_price, 9.5);
  // The built rows come to 910 + 80 + 38 + 36 + 65 + 14 + 9 + 9.50 + 90.25
  // = 1251.75, and the kept rail line 1 x 7.00. The "other-run" row names a
  // run this job does not carry, so it is job-level: a regenerate never
  // touches it, and it stays on the job and in the totals at 1 x its $1.00
  // supplier price. 1251.75 + 7 + 1 = 1259.75.
  //
  // Was 1269.25 until 24 Oct 2026: the END_POST term was 2 x 9.50 = 19, and the
  // gate's hinge post has billed off GATE_POST since engine 2026.10.9 (see the
  // entries note above), which this CATALOG does not stock. 1269.25 - 9.50.
  // 1269.25 again: two posts at 9.50 (one GATE_POST borrowed from the end-post
  // row, one END_POST), as it was before 2026.10.9 stopped billing the first.
  check("case2 materials", out.totals.materials_subtotal, 1269.25);
  // sort_order, then sync id: a uuid sorts before "old-rail" and "other-run".
  const idOf = (role: string) => out.items.find((i) => i.role === role && i.auto_generated)!.sync_id;
  check("case2 totals order", out.totals_items, [
    idOf("WOOD_PICKET"), "old-rail", idOf("LINE_POST"), "other-run", idOf("CORNER_POST"), idOf("POST_CAP"),
    idOf("GATE_FRAME_KIT"), idOf("HINGE_SET"), idOf("LATCH"), idOf("GATE_POST"), idOf("END_POST"), idOf("CONCRETE_BAG"),
  ]);
  check("case2 change order", [out.totals.change_order_cost, out.totals.change_order_feet], [200, 10]);
  check("case2 billable", out.billable_linear_feet, 130);
  check("case2 gate", [out.totals.gate_feet, out.totals.gate_charge], [4, 100]);
  check("case2 labor", out.totals.labor_cost, 630);
  check("case2 teardown", [out.totals.teardown_cost, out.totals.trash_haul_fee], [410, 50]);
  // 1259.75 materials + 630 labour + 410 teardown (100 flat + 2 x 130 billable
  // ft + 50 trash haul) + 200 change order + 100 gate. Tax is 0 on this job.
  // Was 2609.25: the same 9.50 end post, stale since engine 2026.10.9.
  check("case2 pre-markup", out.totals.pre_markup_total, 2609.25);
  // 2599.75 * 1.10 = 2859.725, less 5% of that (142.98625) = 2716.73875, exact
  // to the cent: 2716.74. (2730 until engine 2026.10.1, when the total stopped
  // being rounded up to the next ten. The comment used to say 2726.16625 -- a
  // typo the old rounding up to ten swallowed.)
  // Was 2726.67 until 24 Oct 2026: 2609.25 pre-markup x 1.10 less 5%. The
  // $9.50 end post is worth $9.93 here once the 10% markup and 5% discount run
  // over it, which is the whole of the 2726.67 -> 2716.74 move.
  // 2609.25 * 1.10 = 2870.175, less 5% (143.50875) = 2726.66625 -> 2726.67.
  check("case2 grand total", out.totals.grand_total, 2726.67);
}

// Case 3: a drawn L at 20 px/ft (two 1000 px legs = 100 ft, one 90 degree corner)
//   with an 8 ft LINE_TO_WALL gate and a 12 ft WALL gate, lowercase colour.
//   net = 80; bays = ceil(13.33) = 14; open so standard = 14 + 1 - 2 = 13;
//   line = 13 - 1 - 2 = 10; gate posts: LINE_TO_WALL takes 3 (its own hinge
//   and latch posts, plus the one where the rest of the run terminates at
//   the wall a second time), WALL takes 2 (a blank post plus an end post) --
//   3 + 2 = 5, not the flat "2 per gate" this used to assume before the
//   LINE_TO_WALL post-cap fix (tests/a18-gate-post-cap-parity-fix.test.mjs);
//   total 18; 14 panels; 13 fence bags + 3.5 + 1 = 17.5 -> 18 (concrete was
//   never short -- gateAreaEntries already bagged the third LINE_TO_WALL
//   post correctly, only POST_CAP undercounted it). Both gates are wide, so
//   two braces and two hinge sets each; the two widths keep two GATE_PANEL
//   lines with width-qualified ids.
//   Those counts are all unchanged. WHICH ROW each gate post bills from is
//   not: since engine 2026.10.9 (4 Oct 2026) the LINE_TO_WALL's three are
//   GATE_POST 1 + END_POST 2 rather than END_POST 3, so the expectations below
//   read one fewer END_POST and one more entry than they did. VINYL is in
//   BRACED_GATE_TYPES and STIFFENED_GATE_TYPES, so this case keeps its braces
//   and stiffeners where case2's wood gate lost them in 2026.10.7.
//   POSTS SINCE ENGINE 2026.12.31 (counted piece by piece, the owner's yes of
//   31 Dec 2026): the two gates cut the legs into 21, 21, 19 and 19 ft. Each
//   piece needs 4 bays of at most 6 ft (3.5 and 3.17 rounded up), so 3 line
//   posts each: line = 4 x 3 = 12, not the 10 that one division over the 80 ft
//   gave; total 12 + 1 + 2 + 5 = 20, caps 20, bags 15 + 3.5 + 1 = 19.5 -> 20.
//   Where the paragraph above says 14 + 1 - 2, 10 and 18, it is the old count.
//   Panels do not move.
{
  const out = priceJob(input(
    job({ calibration_pixels_per_foot: 20, labor_rate_per_ft: 10 }),
    [run("run-3", { points_encoded: "0:0,1000:0,1000:1000", gates_encoded: "500:0:8.0:LINE_TO_WALL:IN,1000:500:12:WALL", color_or_finish: "white" })],
  ));
  check("case3 linear_feet", out.linear_feet, 100);
  check("case3 feet", [out.runs[0].gross_feet, out.runs[0].gate_feet, out.runs[0].net_feet], [100, 20, 80]);
  check("case3 geometry", out.runs[0].geometry, {
    corner_count: 1, end_count: 2, line_vertex_count: 0,
    segments: [{ from_index: 0, to_index: 1, length_ft: 50 }, { from_index: 1, to_index: 2, length_ft: 50 }],
    vertices: [{ index: 0, kind: "END", turn_degrees: 0 }, { index: 1, kind: "CORNER", turn_degrees: 90 }, { index: 2, kind: "END", turn_degrees: 0 }],
  });
  check("case3 posts", out.runs[0].posts, { line: 12, corner: 1, end: 2, gate: 5, terminal: 8, total: 20 });
  // 29, not 28, and one entry later for the concrete line: stale since engine
  // 2026.10.4/2026.10.9 (see the case2 entries note). A LINE_TO_WALL gate's
  // three posts used to be a single END_POST 3 entry; they are now GATE_POST 1
  // (the hinge side) + END_POST 2 (the latch side, where the fence connects,
  // and the one where the run terminates at the wall a second time). One entry
  // became two. The COUNT of posts, caps and bags is unchanged -- "case3 posts"
  // above still reads gate: 5 (total and POST_CAP were 18 then, 20 since
  // 2026.12.31).
  check("case3 entry count", out.runs[0].entries.length, 29);
  check("case3 last entry is the one concrete line", entriesOf(out)[28], ["CONCRETE_BAG", 20, null, null]);
  // END_POST is 5, not 6, and for the same reason: the fence's own 2, plus the
  // LINE_TO_WALL gate's 2 (was 3), plus the WALL gate's latch post. The sixth
  // is now a GATE_POST entry, which this CATALOG cannot price -- pinned below.
  check("case3 items", itemsOf(out), [
    [0, "PANEL", 14, 52.35, null, true], [1, "LINE_POST", 12, 16.56, null, true], [2, "CORNER_POST", 1, 16.56, null, true],
    [3, "END_POST", 5, 16.56, null, true], [4, "POST_CAP", 20, 0.74, null, true], [5, "GATE_PANEL", 1, 290, null, true],
    [6, "HINGE_SET", 4, 32.25, null, true], [7, "LATCH", 2, 25.87, null, true], [8, "HANDLE", 2, 5, null, true],
    [9, "BRACE", 4, 6.5, null, true], [10, "TRIM", 8, 2, null, true], [11, "STIFFENER", 2, 52.75, null, true],
    // GATE_POST at 12, borrowed from the END_POST row at its price. Everything
    // after it shifts by one.
    [12, "GATE_POST", 1, 16.56, null, true],
    [13, "GATE_PANEL", 1, 290, null, true], [14, "BLANK_POST", 1, 16.56, null, true], [15, "HOLE_PLUG", 4, 0.15, null, true],
    [16, "CONCRETE_BAG", 20, 4.75, null, true],
  ]);
  check("case3 colour narrowing picked White", out.items[0].description, "Panel 6 White");
  // 13, not 12: the borrowed GATE_POST line sits in front of the second gate.
  check("case3 nearest gate width", [out.items[5].description, out.items[13].description], ["Gate 10 White", "Gate 10 White"]);
  check("case3 gate ids qualified by width", [out.items[5].sync_id, out.items[13].sync_id], [
    nameUUIDFromString("fenceflow-line:run-3:GATE_PANEL:8.0"), nameUUIDFromString("fenceflow-line:run-3:GATE_PANEL:12.0"),
  ]);
  check("case3 single-role ids unqualified", out.items[1].sync_id, nameUUIDFromString("fenceflow-line:run-3:LINE_POST"));
  // The END_POST term is 5 x 16.56, not 6: stale since engine 2026.10.9, see
  // the note on "case3 items" above. The terms are in the order the engine
  // builds the lines, so the sum reproduces its double exactly -- do not
  // re-order them to tidy the arithmetic.
  // The extra 16.56 is the gate post, billed off the end-post row. Kept in the
  // order the engine builds the lines so the sum reproduces its double
  // exactly -- do not re-order them to tidy the arithmetic.
  const materials = 14 * 52.35 + 12 * 16.56 + 1 * 16.56 + 5 * 16.56 + 20 * 0.74 + 290 + 4 * 32.25 + 2 * 25.87 + 2 * 5
    + 4 * 6.5 + 8 * 2 + 2 * 52.75 + 16.56 + 290 + 16.56 + 4 * 0.15 + 20 * 4.75;
  check("case3 materials", out.totals.materials_subtotal, materials);
  // The GATE_POST this run now asks for, and the post it bills nothing for.
  // Same open decision as case2 -- see the long note there.
  // Nothing is unmatched now: the gate post bills off the end-post row.
  check("case3 nothing is unmatched", out.unmatched_roles, []);
  check("case3 gate", [out.totals.gate_feet, out.totals.gate_charge], [20, 400]);
  check("case3 labor on 80 ft", out.totals.labor_cost, 800);
  // One more $0.74 cap than before the LINE_TO_WALL post-cap fix.
  // Materials 2032.08, taxable 1299.18 x 7% = 90.9426 tax.
  // 2032.08 + 90.9426 + 800 + 400 = 3323.0226, exact to the cent: 3323.02.
  // (Rounded up to 3350 until engine 2026.10.1.)
  //
  // Was 3340.74 until 24 Oct 2026, from materials 2048.64 and taxable 1315.74.
  // Both were one $16.56 end post higher: that post has billed off the
  // GATE_POST row since engine 2026.10.9 (4 Oct 2026, commit "One gate, one
  // gate post") and this file's CATALOG stocks none, so it bills nothing here.
  // 16.56 of material + 1.1592 of tax = the 17.72 that 3340.74 - 3323.02 is.
  // Since 2026.12.31: two more posts (33.12), caps (1.48) and bags (9.50) are
  // 44.10 of material and 3.087 of tax: 3340.74 + 47.19 = 3387.93.
  check("case3 grand total", out.totals.grand_total, 3387.93);
}

// Case 3b: the same drawing with the calibration missing. FIXED: this used
//   to bill zero labour for the very run whose materials the takeoff had
//   already measured at the grid's 20 px/ft fallback -- linearFeet()
//   (totals.ts footageOf) now shares that same fallback, so an uncalibrated
//   GRID run bills the same 100 ft on both halves of the estimate instead of
//   full materials and zero labour for it.
//   This fixture has no survey photo -- the JobRow contract this engine
//   reads has no such field at all, so every uncalibrated case this file can
//   express is a grid case. An uncalibrated PHOTO job is a different rule
//   (refuse rather than guess, since a photo has no real scale the way a
//   grid square does) that the phone now applies (EstimateEngine.linearFeet,
//   via DrawingScale.isPhotoJob) and this server engine still cannot --
//   see the comment on footageOf in totals.ts for why.
{
  const out = priceJob(input(
    job({ labor_rate_per_ft: 10 }),
    [run("run-3", { points_encoded: "0:0,1000:0,1000:1000" })],
  ));
  check("case3b takeoff still measures", out.runs[0].net_feet, 100);
  check("case3b job footage now bills the same 100 ft the takeoff measures",
    [out.linear_feet, out.billable_linear_feet, out.totals.labor_cost], [100, 100, 1000]);
}

// Case 4: a suppressed role stays gone, and PANEL is re-derived when the
//   catalog only stocks the colour at a different width (Tan is 6 ft only;
//   the run asks for 8 ft panels over 100 ft: 13 at 8 ft, but 17 at 6 ft).
{
  const out = priceJob(input(
    job(),
    [run("run-4", { manual_linear_feet: 100, color_or_finish: "Tan", panel_width_ft: 8, post_spacing_ft: 8, suppressed_roles: "POST_CAP, BOGUS,CONCRETE_BAG" })],
  ));
  const roles = out.items.map((i) => i.role);
  check("case4 suppressed roles absent", [roles.includes("POST_CAP"), roles.includes("CONCRETE_BAG")], [false, false]);
  check("case4 takeoff asked for 13 x 8 ft", entriesOf(out)[0], ["PANEL", 13, 8, 100]);
  check("case4 priced 17 x 6 ft Tan", [out.items[0].description, out.items[0].quantity], ["Panel 6 Tan", 17]);
}

// Case 5: minimum_labor_charge floors labour before markup/tax/discount, and
//   materials must not help reach it. The run's own roles are suppressed so
//   its 4 ft contributes only labour feet; $180 of materials rides in as a
//   job-level extra so the floor cannot be satisfied by them. Owner-approved
//   worked example: $180 materials + 4 ft fence (labour 8*4 = $32, floored to
//   the $200 minimum) = $380.
{
  const existing: LineItemRow[] = [
    { sync_id: "materials-180", fence_run_sync_id: null, role: "NONE", description: "Materials", quantity: 1, unit: "EA", unit_price: 180, supplier_unit_price: null, taxable: false, auto_generated: false, sort_order: 0 },
  ];
  const out = priceJob(input(
    job({ minimum_labor_charge: 200 }),
    [run("run-5", { manual_linear_feet: 4, suppressed_roles: "PANEL,LINE_POST,END_POST,CORNER_POST,POST_CAP,CONCRETE_BAG" })],
    existing,
  ));
  check("case5 no material lines built for the run", out.items.length, 0);
  check("case5 raw labour would have been 32", 8 * 4, 32);
  check("case5 labour floored to the minimum", out.totals.labor_cost, 200);
  check("case5 materials untouched by the floor", out.totals.materials_subtotal, 180);
  check("case5 worked example: $380", out.totals.grand_total, 380);
}

// Case 5b: 0 means off -- the same job with no minimum_labor_charge set bills
//   the raw labour figure, byte-for-byte what the arithmetic was before the
//   setting existed.
{
  const existing: LineItemRow[] = [
    { sync_id: "materials-180", fence_run_sync_id: null, role: "NONE", description: "Materials", quantity: 1, unit: "EA", unit_price: 180, supplier_unit_price: null, taxable: false, auto_generated: false, sort_order: 0 },
  ];
  const out = priceJob(input(
    job(),
    [run("run-5b", { manual_linear_feet: 4, suppressed_roles: "PANEL,LINE_POST,END_POST,CORNER_POST,POST_CAP,CONCRETE_BAG" })],
    existing,
  ));
  check("case5b 0 means off: raw labour bills", out.totals.labor_cost, 32);
  // $180 of materials + $32 of labour = $212 exactly. (220 until engine
  // 2026.10.1, when the total was still rounded up to the next ten.)
  check("case5b grand total unaffected by any floor", out.totals.grand_total, 212);
}

// Case 6: the total is EXACT, and exact means cents, not float dust.
//   1000.00 + 1269.32 is 2269.3199999999997 in doubles. The old ceil to the
//   next ten hid that (it read 2270); with the rounding gone, the dust has to
//   be cleaned by roundToCents or it would be stored, signed and billed.
//   Labour 0 and tax 0 so the lines are the whole job.
{
  const lump = (id: string, price: number): LineItemRow => ({
    sync_id: id, fence_run_sync_id: null, role: "NONE", description: id, quantity: 1, unit: "EA",
    unit_price: price, supplier_unit_price: null, taxable: false, auto_generated: false, sort_order: 0,
  });
  const noMaterials = "PANEL,LINE_POST,END_POST,CORNER_POST,POST_CAP,CONCRETE_BAG";
  const out = priceJob(input(
    job({ labor_rate_per_ft: 0, tax_rate_percent: 0 }),
    [run("run-6", { manual_linear_feet: 4, suppressed_roles: noMaterials })],
    [lump("a", 1000), lump("b", 1269.32)],
  ));
  check("case6 the double sum really is dust (1000 + 1269.32)", 1000 + 1269.32 === 2269.32, false);
  check("case6 materials are the raw double sum", out.totals.materials_subtotal, 1000 + 1269.32);
  check("case6 grand total is exactly 2269.32, not 2270 and not 2269.3199999999997", out.totals.grand_total, 2269.32);
}

// Case 7: the minimum job charge is applied before the rounding, so a job that
//   falls to the minimum reads EXACTLY the minimum -- the figure quoted most
//   often on small jobs -- and a job above it is not pulled to it.
{
  const lump = (id: string, price: number): LineItemRow => ({
    sync_id: id, fence_run_sync_id: null, role: "NONE", description: id, quantity: 1, unit: "EA",
    unit_price: price, supplier_unit_price: null, taxable: false, auto_generated: false, sort_order: 0,
  });
  const noMaterials = "PANEL,LINE_POST,END_POST,CORNER_POST,POST_CAP,CONCRETE_BAG";
  const small = priceJob(input(
    job({ labor_rate_per_ft: 0, tax_rate_percent: 0, minimum_job_charge: 450 }),
    [run("run-7", { manual_linear_feet: 4, suppressed_roles: noMaterials })],
    [lump("small", 183.47)],
  ));
  check("case7 below the minimum: reads exactly the minimum", small.totals.grand_total, 450);
  const big = priceJob(input(
    job({ labor_rate_per_ft: 0, tax_rate_percent: 0, minimum_job_charge: 450 }),
    [run("run-7", { manual_linear_feet: 4, suppressed_roles: noMaterials })],
    [lump("big", 2269.32)],
  ));
  check("case7 above the minimum: the minimum does not touch it", big.totals.grand_total, 2269.32);
  const atIt = priceJob(input(
    job({ labor_rate_per_ft: 0, tax_rate_percent: 0, minimum_job_charge: 450 }),
    [run("run-7", { manual_linear_feet: 4, suppressed_roles: noMaterials })],
    [lump("at", 450)],
  ));
  check("case7 exactly at the minimum: still exactly the minimum", atIt.totals.grand_total, 450);
}

// Case 8: a drawn L, 35 ft and 35 ft, vinyl in 8 ft panels on 8 ft spacing.
//   A PANEL DOES NOT BEND ROUND A CORNER. Each leg takes its own whole
//   panels: ceil(35/8) = 5 and 5, which is ten. Read as one 70 ft length it
//   is ceil(70/8) = 9, and the ninth panel leaves the crew 5 ft short on the
//   day. Ten bays plus one post to finish an open run is eleven posts: one
//   corner, two ends, eight line. The same L drawn as two joined runs always
//   said ten and eleven, so this is the drawing agreeing with itself.
{
  const L = run("run-8", {
    points_encoded: "0:0,700:0,700:700", color_or_finish: "White",
    panel_width_ft: 8, post_spacing_ft: 8,
  });
  const out = priceJob(input(job({ calibration_pixels_per_foot: 20 }), [L]));
  check("case8 feet", [out.runs[0].gross_feet, out.runs[0].gate_feet, out.runs[0].net_feet], [70, 0, 70]);
  check("case8 one corner, two ends", [out.runs[0].geometry.corner_count, out.runs[0].geometry.end_count], [1, 2]);
  check("case8 posts", out.runs[0].posts, { line: 8, corner: 1, end: 2, gate: 0, terminal: 3, total: 11 });
  check("case8 ten panels, not nine", entriesOf(out)[0], ["PANEL", 10, 8, 70]);
  check("case8 caps and bags follow the posts", [
    out.runs[0].entries.find((e) => e.role === "POST_CAP")?.quantity,
    out.runs[0].entries.find((e) => e.role === "CONCRETE_BAG")?.quantity,
  ], [11, 11]);
  const materials = 10 * 71.40 + 8 * 16.56 + 1 * 16.56 + 2 * 16.56 + 11 * 0.74 + 11 * 4.75;
  check("case8 materials", out.totals.materials_subtotal, materials);
  check("case8 labor", out.totals.labor_cost, 70 * 8);
}

// Case 9: the same L in Tan, where the catalog stocks ONE Tan panel and it is
//   not the width the run is spec'd at.
//   Legs of 50 ft, spec'd at 8 ft: ceil(50/8) = 7 a leg, FOURTEEN panels
//   where the 100 ft read as one length is thirteen, and fifteen posts. The
//   only Tan panel is 6 ft, so the line is then re-counted at the width
//   actually being bought -- ceil(50/6) = 9 a leg, EIGHTEEN. Over the 100 ft
//   as one length that re-count gives ceil(100/6) = 17: right in the takeoff
//   and one panel short on the bill, which is the worse of the two.
{
  const L = run("run-9", {
    points_encoded: "0:0,1000:0,1000:1000", color_or_finish: "Tan",
    panel_width_ft: 8, post_spacing_ft: 8,
  });
  const out = priceJob(input(job({ calibration_pixels_per_foot: 20 }), [L]));
  check("case9 feet", out.runs[0].net_feet, 100);
  check("case9 fourteen panels at the spec width", entriesOf(out)[0], ["PANEL", 14, 8, 100]);
  check("case9 posts", out.runs[0].posts, { line: 12, corner: 1, end: 2, gate: 0, terminal: 3, total: 15 });
  const panelLine = out.items.find((i) => i.role === "PANEL");
  check("case9 re-counted at the 6 ft the catalog stocks", [panelLine?.description, panelLine?.quantity], ["Panel 6 Tan", 18]);
}

// Case 10: the same 35 + 35 L with an 8 ft gate halfway along the near leg.
//   The opening comes out of the leg it stands on: that leg has 27 ft of
//   fence left and takes ceil(27/8) = 4 panels, the far leg is untouched at
//   5, so nine. Taken off the run as one total instead -- which is all the
//   net footage can do -- 62 ft comes to ceil(62/8) = 8, and the gate on the
//   near leg has shortened the far one.
//   Posts: 4 + 5 = 9 bays, one more to finish the open run, one fewer for the
//   gate that splits it = 9 along the line (1 corner, 2 ends, 6 line), plus
//   the gate's own two = 11.
{
  const L = run("run-10", {
    points_encoded: "0:0,700:0,700:700", gates_encoded: "350:0:8:LINE",
    color_or_finish: "White", panel_width_ft: 8, post_spacing_ft: 8,
  });
  const out = priceJob(input(job({ calibration_pixels_per_foot: 20 }), [L]));
  check("case10 feet", [out.runs[0].gross_feet, out.runs[0].gate_feet, out.runs[0].net_feet], [70, 8, 62]);
  check("case10 nine panels", entriesOf(out)[0], ["PANEL", 9, 8, 62]);
  check("case10 posts", out.runs[0].posts, { line: 6, corner: 1, end: 2, gate: 2, terminal: 5, total: 11 });
}

// Case 11: a closed 80 ft square whose FIRST point sits partway along a side.
//   Walking from it starts in the middle of a side and ends in the middle of
//   the same one, so the sides come out as 50, 80, 80, 80 and 30 -- and the
//   50 and the 30 are one 80 ft side. Counted as one: 10 panels, 40 for the
//   yard. Counted as two: ceil(50/8) + ceil(30/8) = 7 + 4 = 11, and the yard
//   buys 41 panels and stands on 41 posts for a shape with four sides.
{
  const ring = run("run-11", {
    points_encoded: "600:0,1600:0,1600:1600,0:1600,0:0", closed_loop: true,
    color_or_finish: "White", panel_width_ft: 8, post_spacing_ft: 8,
  });
  const out = priceJob(input(job({ calibration_pixels_per_foot: 20 }), [ring]));
  check("case11 feet", out.runs[0].net_feet, 320);
  check("case11 four corners, one straight-through point, no ends", [
    out.runs[0].geometry.corner_count,
    out.runs[0].geometry.line_vertex_count,
    out.runs[0].geometry.end_count,
  ], [4, 1, 0]);
  check("case11 forty panels, not forty-one", entriesOf(out)[0], ["PANEL", 40, 8, 320]);
  check("case11 posts", out.runs[0].posts, { line: 36, corner: 4, end: 0, gate: 0, terminal: 4, total: 40 });
}

console.log(`smoke: ${checks - failures} of ${checks} checks passed (engine ${PRICING_ENGINE_VERSION})`);
process.exit(failures === 0 ? 0 : 1);
