// What the post-count changes in README.md would move. Reads only: the changes
// are made to the engine's text in memory, never on disk. No network.
//
// NEVER RUN. Written on the night of 1 Jan 2027, where the command was refused.
// README.md's figures were worked out by hand; run this before believing either.
//
// Run:  node docs/post-counts-2027-01-01/measure.mjs
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const ENGINE = new URL("../../supabase/functions/_shared/pricing/", import.meta.url);
const FIXTURES = new URL("../../fixtures/pricing/", import.meta.url);

const swap = (text, old, now) => {
  if (text.split(old).length !== 2) throw new Error("the engine's text has moved, look for: " + old.slice(0, 70));
  return text.replace(old, () => now);
};
/** The exact edits, by file. README.md has them in words and in Kotlin. */
export const CHANGES = {
  // A gate hard against an end or a corner stands on that post.
  a: { "takeoff.ts": (s) => {
    s = swap(s, "postSpansFor(run, geometry, gates, netFt), joinAdjustment,\n  );",
      "postSpansFor(run, geometry, gates, netFt), joinAdjustment,\n    run.fenceType !== \"UNIVERSAL\" && geometry.segments.length > 0,\n  );");
    s = swap(s, "  joinAdjustment: RunPostAdjustment | null = null,\n): PostCounts {",
      "  joinAdjustment: RunPostAdjustment | null = null,\n  drawn = false,\n): PostCounts {");
    s = swap(s, "  const cornerPosts = hasFenceLineForPosts ?", "  let cornerPosts = hasFenceLineForPosts ?");
    s = swap(s, "  const endPosts = hasFenceLineForPosts ?", "  let endPosts = hasFenceLineForPosts ?");
    const line = "  const linePosts = coerceAtLeast(standardPostEstimate - cornerPosts - endPosts, 0);";
    return swap(s, line, `${line}
  if (drawn && gateCount > 0 && hasFenceLineForPosts) {
    const needed = bays + (endPosts === 0 ? 0 : 1) - gateCount;
    const shared = coerceAtLeast(cornerPosts + endPosts - needed, 0);
    const offEnds = Math.min(shared, endPosts);
    endPosts -= offEnds;
    cornerPosts -= Math.min(shared - offEnds, cornerPosts);
  }`);
  } },
  // Under half a foot between two gates is no piece of fence.
  b: { "geometry.ts": (s) => swap(s, "if (piece >= SAME_MARK_FT) out.push(piece);", "if (piece >= MIN_PIECE_FT) out.push(piece);") },
  // A round loop has no corner to start from: its first and last piece are one.
  c: { "geometry.ts": (s) => swap(s, "    if (last >= SAME_MARK_FT) out.push(last);\n  }\n  return out;",
    `    if (last >= SAME_MARK_FT) out.push(last);
  }
  if (out.length > 1 && geometry.cornerCount === 0 && enclosesLoop(points.length, closedLoop)) {
    out[0] = f32(out[0] + (out.pop() as number));
  }
  return out;`) },
};
const VARIANTS = { now: [], a: ["a"], b: ["b"], c: ["c"], all: ["a", "b", "c"] };

registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    const variant = context.parentURL && new URL(context.parentURL).searchParams.get("posts");
    return variant && found.url.startsWith(ENGINE.href) ? { ...found, url: found.url + "?posts=" + variant } : found;
  },
  load(url, context, next) {
    const variant = url.startsWith(ENGINE.href) && new URL(url).searchParams.get("posts");
    if (!variant) return next(url, context);
    const name = new URL(url).pathname.split("/").pop();
    let source = readFileSync(fileURLToPath(url.split("?")[0]), "utf8").replace(/\r\n/g, "\n");
    for (const c of VARIANTS[variant]) if (CHANGES[c][name]) source = CHANGES[c][name](source);
    return { format: "module", source: stripTypeScriptTypes(source), shortCircuit: true };
  },
});
const engines = {};
for (const v of Object.keys(VARIANTS)) engines[v] = await import(ENGINE.href + "index.ts?posts=" + v);
const { postLayout } = await import("../../website/js/lib/post-layout.mjs");

const files = readdirSync(FIXTURES).filter((f) => f.endsWith(".json") && f !== "manifest.json");
const read = (f) => JSON.parse(readFileSync(new URL(f, FIXTURES), "utf8"));
console.log("SHARED PRICE EXAMPLES (" + files.length + ")");
for (const v of Object.keys(VARIANTS)) {
  let moved = 0;
  for (const f of files) {
    const { input, expected } = read(f), got = JSON.parse(JSON.stringify(engines[v].priceJob(input)));
    if (JSON.stringify([got.runs, got.items, got.totals]) === JSON.stringify([expected.runs, expected.items, expected.totals])) continue;
    moved++;
    console.log(`  ${v}  ${f}`);
    expected.runs.forEach((r, i) => { if (JSON.stringify(r.posts) !== JSON.stringify(got.runs[i].posts)) console.log("     ", JSON.stringify(r.posts), "->", JSON.stringify(got.runs[i].posts)); });
    console.log("     ", JSON.stringify(expected.totals), "->", JSON.stringify(got.totals));
  }
  console.log(`  ${v}: ${moved} moved`);
}

// Worked drawings. The ground count is the work order's (post-layout.mjs), a
// count of its own: one post per mark on the tape.
const PX = 20, sample = read("drawn-posts-piece-by-piece.json").input;
function ordered(v, { pts, gates = [], closed = false, type = "WOOD", spacing = 8 }) {
  const run = { ...sample.runs[0], points_encoded: pts.map((p) => `${p[0] * PX}:${p[1] * PX}`).join(","),
    gates_encoded: gates.map((g) => `${g[0] * PX}:${g[1] * PX}:${g[2]}:${g[3] ?? "LINE"}:IN`).join(","),
    closed_loop: closed, fence_type: type, post_spacing_ft: spacing, panel_width_ft: spacing, manual_linear_feet: null, is_teardown: false };
  return engines[v].priceJob({ ...sample, runs: [run], job: { ...sample.job, calibration_pixels_per_foot: PX } }).runs[0].posts;
}
const ground = ({ pts, gates = [], closed = false, type = "WOOD", spacing = 8 }) => postLayout([{ id: 1, closed, spacing, type,
  points: pts.map(([x, y]) => ({ x: x * PX, y: y * PX })),
  gates: gates.map(([x, y, widthFt, mounting = "LINE"]) => ({ x: x * PX, y: y * PX, widthFt, mounting })) }], PX).runs[0]?.posts;
const ring = (n, feet) => Array.from({ length: n }, (_, i) => { const r = feet / (2 * n * Math.sin(Math.PI / n)), t = 2 * Math.PI * i / n; return [50 + r * Math.cos(t), 50 + r * Math.sin(t)]; });
const SQUARE = { pts: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true, type: "CHAIN_LINK", spacing: 10 };
const CASES = {
  "12 ft, 4 ft gate at the house": { pts: [[0, 0], [12, 0]], gates: [[2, 0, 4]] },
  "12 ft, 4 ft gate in the middle": { pts: [[0, 0], [12, 0]], gates: [[6, 0, 4]] },
  "28 ft, 4 ft gate at the house": { pts: [[0, 0], [28, 0]], gates: [[2, 0, 4]] },
  "4 ft side that is all gate": { pts: [[0, 0], [4, 0]], gates: [[2, 0, 4]] },
  "16 ft, a 4 ft gate at each end": { pts: [[0, 0], [16, 0]], gates: [[2, 0, 4], [14, 0, 4]] },
  "10 x 10 kennel, gate in a corner": { ...SQUARE, gates: [[2, 0, 4]] },
  "10 x 10 kennel, gate mid side": { ...SQUARE, gates: [[5, 0, 4]] },
  "12 ft, gate latching to the wall": { pts: [[0, 0], [12, 0]], gates: [[10, 0, 4, "LATCHES_TO_WALL"]] },
  "40 ft, gates at 10 and 14.3 ft": { pts: [[0, 0], [40, 0]], gates: [[10, 0, 4], [14.3, 0, 4]] },
  "40 ft, gates at 10 and 14 ft": { pts: [[0, 0], [40, 0]], gates: [[10, 0, 4], [14, 0, 4]] },
  "round, 50 ft, gate halfway round": { pts: ring(30, 50), closed: true, gates: [[...ring(30, 50)[15], 4]] },
};
console.log("\nWORKED DRAWINGS: posts on the work order, then what each version orders");
for (const [name, c] of Object.entries(CASES)) {
  console.log(`  ${name}: ground ${ground(c)}`);
  for (const v of Object.keys(VARIANTS)) console.log(`     ${v.padEnd(4)}${JSON.stringify(ordered(v, c))}`);
}

// Random drawings with square corners: how often, and is one ever ordered short?
let seed = 825;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const tally = Object.fromEntries(Object.keys(VARIANTS).map((v) => [v, {}]));
let shown = 0;
for (let i = 0; i < 6000; i++) {
  const sides = 1 + Math.floor(rnd() * 4), closed = sides === 4 && rnd() < 0.5, turn = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const pts = [[0, 0]], size = [6 + rnd() * 50, 6 + rnd() * 50];
  for (let s = 0; s < (closed ? 3 : sides); s++) {
    const len = closed ? size[s % 2] : 6 + rnd() * 50 + (s === 2 ? 60 : 0), p = pts.at(-1);
    pts.push([p[0] + turn[s][0] * len, p[1] + turn[s][1] * len]);
  }
  const gates = Array.from({ length: Math.floor(rnd() * 3) }, () => {
    const s = Math.floor(rnd() * (pts.length - (closed ? 0 : 1))), a = pts[s], b = pts[(s + 1) % pts.length], t = rnd() < 0.3 ? 0 : rnd();
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 4];
  });
  const c = { pts, gates, closed }, stands = ground(c);
  for (const v of Object.keys(VARIANTS)) {
    const off = ordered(v, c).total - stands;
    tally[v][off] = (tally[v][off] ?? 0) + 1;
    if (v === "all" && off !== 0 && shown++ < 5) console.log("  still apart:", off, JSON.stringify(c));
  }
}
console.log("\n6000 RANDOM DRAWINGS: ordered minus standing, how many of each");
for (const v of Object.keys(VARIANTS)) console.log("  " + v.padEnd(4), JSON.stringify(tally[v]));
