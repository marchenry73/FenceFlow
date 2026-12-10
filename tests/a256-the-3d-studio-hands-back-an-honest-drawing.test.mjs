/**
 * THE 3D STUDIO MEASURES AND HANDS BACK; IT DOES NOT PRICE.
 *
 * website/fence3d.html draws a fence on photorealistic 3D ground and gives the
 * shape to whoever opened it. Everything money-bearing is derived downstream
 * from the POINTS it sends, by the one implementation that already owns each
 * rule. This file holds that boundary, because the boundary is the whole
 * design and nothing else enforces it.
 *
 * The prototype this page came from had three defects that all share a shape:
 * state that stops agreeing with itself.
 *
 *   1. Undo popped a point and left `closedLoop` true. Its own display was
 *      right (the closing leg was guarded on the point count), but the SAVED
 *      payload said "closed loop" about two points. That is the exact row the
 *      office spent b395024 learning to distrust -- a 35 ft out-and-back read
 *      as 70 ft and paid a per-foot crew member for both.
 *   2. A gate stored only lat/lng/bearing, so undoing the corner it was
 *      snapped to left it hanging over ground with no fence on it: still
 *      drawn, still counted, still saved.
 *   3. Undo chose between a point and a gate from the ACTIVE TOOL, so placing
 *      gates, switching back to Draw and pressing Undo ate your corners.
 *
 * Each is pinned below, each with a canary that is RUN -- the file is spawned
 * against a page broken that one way and the NAMED check must go red.
 *
 *   node tests/a256-the-3d-studio-hands-back-an-honest-drawing.test.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
/* THE REAL PREDICATE, not a copy of it. If effectiveClosedLoop ever changes,
   this test changes with it rather than pinning a stale duplicate -- which is
   the failure it exists to prevent in the first place. */
import { effectiveClosedLoop } from "../website/js/lib/pay.mjs";

const PAGE = process.env.A256_PAGE || "website/fence3d.html";
const src = readFileSync(PAGE, "utf8");

let passed = 0, failed = 0;
const ok = (id, what, cond, detail = "") => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? ` -- ${detail}` : ""}`); }
};

/* Comments stripped before every must-not-contain question. This page explains
   each refusal in prose that names the thing being refused, so asking the raw
   source "does it mention a corner count?" is answered yes by the paragraph
   saying it must not have one. */
const stripComments = (s) => s
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  /* `[^:]` before the slashes, or `https://maps.googleapis.com/...` is read as
     a comment and the host disappears from the text being searched. That is
     exactly what happened: check 5d looked for a URL this stripper had just
     eaten, found -1, and compared -1 against a position -- and its canary went
     red for the wrong reason, because -1 < -1 is false whichever way the page
     is written. A detector that cannot find the thing it is judging must fail
     loudly, which is why 5d now refuses a missing index below. */
  .split("\n").map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1")).join("\n");
const code = stripComments(src);

/* ------------------------------------------------------- lifting the maths
 *
 * The geometry sits in a module that also talks to Google. Slice out the pure
 * part by name and run it over mutable state, the way catalog-run-viewer.mjs
 * lifts the office's helpers. A name that cannot be found is a FAILURE, never
 * a skip: a harness that silently lifts nothing passes everything. */
function slice(name) {
  const re = new RegExp(`(?:^|\\n)\\s*(?:const|function)\\s+${name}\\b`);
  const m = re.exec(src);
  if (!m) throw new Error(`could not find ${name} in ${PAGE}`);
  const start = m.index + m[0].indexOf(name) - (m[0].includes("function") ? "function ".length : "const ".length);
  let i = src.indexOf(name, m.index), depth = 0, seenBody = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "(" || c === "{" || c === "[") { depth++; seenBody = true; }
    else if (c === ")" || c === "}" || c === "]") {
      depth--;
      if (depth === 0 && seenBody && src[i] === "}" && /function|=>/.test(src.slice(m.index, i))) {
        /* a block body closed at depth 0: a function declaration ends here,
           an arrow const still needs its semicolon */
        const after = src.slice(i + 1, i + 3);
        if (after.trimStart().startsWith(";")) return src.slice(start, src.indexOf(";", i) + 1);
        return src.slice(start, i + 1);
      }
    } else if (c === ";" && depth === 0 && seenBody) {
      return src.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced ${name} in ${PAGE}`);
}

const LIFTED = ["toLocal", "toGeo", "distFt", "segments", "totalLf", "pruneOrphanGates", "buildPayload"];
let M;
try {
  const body = LIFTED.map(slice).join("\n\n");
  M = new Function("effectiveClosedLoop", "state", `
    const FT_TO_M = 0.3048, M_TO_FT = 3.280839895;
    let points = state.points, gates = state.gates, closedLoop = state.closedLoop;
    let currentAddress = state.address || '';
    const STYLES = { T: { fenceType: 'VINYL', color: 'White' } };
    const $ = (id) => ({ value: id === 'sel-style' ? 'T' : '6' });
    ${body}
    return {
      segments, totalLf, buildPayload,
      pruneOrphanGates: () => { const d = pruneOrphanGates(); state.gates = gates; return d; },
      setClosed: (v) => { closedLoop = v; },
      setPoints: (p) => { points = p; state.points = p; },
      distFt,
    };
  `);
} catch (e) {
  ok("0a", "the pure geometry can be lifted out of the page", false, e.message);
}
ok("0a", "the pure geometry can be lifted out of the page", Boolean(M));
if (!M) { console.log(`\nFAIL  ${passed} passed, ${failed} failed`); process.exit(1); }

const mk = (pts, gts, closed) => M(effectiveClosedLoop,
  { points: pts.slice(), gates: (gts || []).slice(), closedLoop: !!closed });

/* A 10 m square, in degrees, near Tampa. Side lengths are equal by
   construction so the open/closed difference is exactly one side. */
const O = { lat: 27.8661, lng: -82.3265 };
const d = 10 / 111320;
const dLng = 10 / (111320 * Math.cos(O.lat * Math.PI / 180));
const SQUARE = [
  { lat: O.lat, lng: O.lng },
  { lat: O.lat, lng: O.lng + dLng },
  { lat: O.lat + d, lng: O.lng + dLng },
  { lat: O.lat + d, lng: O.lng },
];
const TWO = SQUARE.slice(0, 2);

console.log("\n1. THE CLOSING LEG IS THE SHARED PREDICATE'S DECISION, NOT THE BUTTON'S");
{
  const open = mk(SQUARE, [], false);
  const closed = mk(SQUARE, [], true);
  ok("1a", "four corners, open: three segments", open.segments().length === 3,
     `got ${open.segments().length}`);
  ok("1b", "four corners, closed: four segments", closed.segments().length === 4,
     `got ${closed.segments().length}`);
  const oneSide = closed.totalLf() - open.totalLf();
  ok("1c", "closing adds exactly one side (~32.8 ft)", Math.abs(oneSide - 32.808) < 0.2,
     `the closing leg measured ${oneSide.toFixed(3)} ft`);

  /* THE FIX. Two points with the flag still set, which is what an undo leaves
     behind: no closing leg, and the payload must not claim one either. */
  const stale = mk(TWO, [], true);
  ok("1d", "two points with the flag still set: one segment, not two",
     stale.segments().length === 1, `got ${stale.segments().length}`);
  ok("1e", "and the SAVED payload says closedLoop false, not what the button said",
     stale.buildPayload().closedLoop === false,
     `payload closedLoop = ${JSON.stringify(stale.buildPayload().closedLoop)}`);
  ok("1f", "a real four-point loop still saves as closed",
     mk(SQUARE, [], true).buildPayload().closedLoop === true);
}

console.log("\n2. A GATE BELONGS TO A SEGMENT, AND GOES WHEN THE SEGMENT GOES");
{
  const closed = mk(SQUARE, [{ ...O, bearing: 0, widthFt: 4, segIndex: 3 }], true);
  ok("2a", "a gate on the closing leg survives while the loop is closed",
     closed.pruneOrphanGates() === 0);

  const opened = mk(SQUARE, [{ ...O, bearing: 0, widthFt: 4, segIndex: 3 }], false);
  ok("2b", "and is dropped the moment the loop is opened",
     opened.pruneOrphanGates() === 1);

  const short = mk(TWO, [{ ...O, bearing: 0, widthFt: 4, segIndex: 2 }], false);
  ok("2c", "a gate on a segment undone out of existence is dropped",
     short.pruneOrphanGates() === 1);

  const kept = mk(SQUARE, [{ ...O, bearing: 0, widthFt: 4, segIndex: 0 }], false);
  ok("2d", "a gate on a segment that still exists is kept",
     kept.pruneOrphanGates() === 0);
}

console.log("\n3. WHAT LEAVES THE PAGE, AND WHAT MUST NOT");
{
  const p = mk(SQUARE, [{ ...O, bearing: 0, widthFt: 4, segIndex: 0 }], true).buildPayload();
  ok("3a", "every point carries both the earth and metres from a named origin",
     p.points.length === 4 && p.origin &&
     p.points.every((q) => ["lat", "lng", "xM", "yM"].every((k) => typeof q[k] === "number")));
  ok("3b", "the origin is the first point, so the offsets have a stated zero",
     p.origin.lat === SQUARE[0].lat && p.origin.lng === SQUARE[0].lng &&
     p.points[0].xM === 0 && p.points[0].yM === 0);
  ok("3c", "it reports the footage it measured", Math.abs(p.linearFeet - 131.2) < 0.4,
     `linearFeet = ${p.linearFeet}`);
  ok("3d", "and carries the fence identity the office needs",
     p.fenceType === "VINYL" && p.heightFt === 6 && p.schema === "fenceflow.3d.layout/1");

  /* NO CORNER COUNT AND NO PRICE. Corners buy corner posts; a second corner
     rule here would agree today and drift later. */
  const keys = JSON.stringify(p);
  ok("3e", "no corner count rides along", !/corner/i.test(keys), keys.slice(0, 160));
  ok("3f", "and no price, rate or total", !/(price|cost|total[A-Z]|rate)/.test(keys));
}

console.log("\n4. THE PAGE OWNS NO RULE IT SHOULD BE IMPORTING");
{
  ok("4a", "it imports effectiveClosedLoop from the shared lib",
     /import\s*\{[^}]*\beffectiveClosedLoop\b[^}]*\}\s*from\s*['"]\.\/js\/lib\/pay\.mjs['"]/.test(code));
  ok("4b", "and does not define a closed-loop rule of its own",
     !/(function|const)\s+effectiveClosedLoop/.test(code));
  ok("4c", "and classifies no vertices itself",
     !/classifyRunVertices|CORNER_DEG|cornerCount/.test(code));
  ok("4d", "the closing leg is decided by the predicate, never by the raw flag",
     /effectiveClosedLoop\(points,\s*closedLoop\)/.test(code) &&
     !/if\s*\(\s*closedLoop\s*&&\s*points\.length/.test(code));
}

console.log("\n5. IT HOLDS NO SESSION, WHICH IS WHY IT MAY LOAD GOOGLE'S CODE AT ALL");
{
  ok("5a", "no Supabase client is created here",
     !/createClient\s*\(/.test(code));
  ok("5b", "and no auth call", !/\bauth\s*\.\s*(getSession|signIn|setSession|onAuthStateChange)/.test(code));
  ok("5c", "the drawing is posted to this site's own origin, never '*'",
     /postMessage\([^)]*,\s*location\.origin\s*\)/.test(code) &&
     !/postMessage\([^)]*,\s*['"]\*['"]\s*\)/.test(code));
  const atKey = code.indexOf("if (!MAPS_KEY)");
  const atScript = code.indexOf("maps.googleapis.com");
  ok("5d", "nothing is fetched from Google before the key has been checked",
     atKey >= 0 && atScript >= 0 && atKey < atScript,
     atScript < 0 ? "the Google script URL is not in the stripped source at all -- this check cannot see what it is judging"
       : atKey < 0 ? "there is no `if (!MAPS_KEY)` guard"
       : `the guard sits after the script (key check ${atKey}, script ${atScript})`);
  ok("5e", "the key comes from config, not a literal in the page",
     /CFG\.MAPS_KEY/.test(code) && !/AIza[0-9A-Za-z_-]{10}/.test(code));
  ok("5f", "and there is no alert() -- this site talks through the page",
     !/\balert\s*\(/.test(code));
}

console.log("\n6. THE UNDO STACK IS AN ORDER, NOT A GUESS FROM THE ACTIVE TOOL");
{
  ok("6a", "an explicit stack records what was added",
     /const\s+actions\s*=\s*\[\]/.test(code) &&
     /actions\.push\('POINT'\)/.test(code) && /actions\.push\('GATE'\)/.test(code));
  ok("6b", "undo pops that stack", /const\s+last\s*=\s*actions\.pop\(\)/.test(code));
  ok("6c", "and does not branch on the active tool",
     !/tool\.startsWith\(\s*['"]GATE['"]\s*\)/.test(code));
  /* `history` is a global. The first version of this page used it as the undo
     stack, so the very first click would have called window.history.push. */
  ok("6d", "the stack is not named `history`, which is window.history",
     !/\bhistory\.(push|pop)\s*\(/.test(code));
}

/* ------------------------------------------------------------- the canaries
 *
 * Each breaks the page one way, spawns this file against it, and requires the
 * NAMED check to go red. Red alone is not enough: a crash would be red too. */
if (!process.env.A256_CHILD) {
  console.log("\n7. CANARIES -- EACH ONE RUN, NOT ASSERTED");
  const dir = mkdtempSync(join(tmpdir(), "a256-mutants-"));
  const MUTATIONS = [
    ["1e", "the payload echoes the button instead of the predicate",
      "    closedLoop: closed,", "    closedLoop: closedLoop,"],
    ["1d", "the closing leg trusts the raw flag again",
      "  if (effectiveClosedLoop(points, closedLoop)) s.push([points[points.length - 1], points[0]]);",
      "  if (closedLoop) s.push([points[points.length - 1], points[0]]);"],
    ["2b", "orphan gates are kept",
      "  const kept = gates.filter((g) => g.segIndex < live);",
      "  const kept = gates.slice();"],
    ["3e", "a corner count is computed here after all",
      "    linearFeet: Math.round(totalLf() * 10) / 10,",
      "    linearFeet: Math.round(totalLf() * 10) / 10,\n    cornerCount: points.length,"],
    ["5c", "the drawing is posted to any origin",
      "location.origin);", "'*');"],
    ["5d", "the map script is appended before the key is checked",
      "if (!MAPS_KEY) {", "if (false) {"],
  ];

  for (const [id, what, from, to] of MUTATIONS) {
    const n = src.split(from).length - 1;
    if (n !== 1) {
      ok("7-" + id, `CANARY: ${what}`, false,
         `anchor found ${n} times, expected 1 -- the canary is stale and proves nothing`);
      continue;
    }
    const p = join(dir, `mutant-${id}.html`);
    writeFileSync(p, src.split(from).join(to), "utf8");
    let out = "", red = false;
    try {
      out = execFileSync(process.execPath, [process.argv[1]],
        { env: { ...process.env, A256_PAGE: p, A256_CHILD: "1" }, encoding: "utf8" });
    } catch (e) { red = true; out = String(e.stdout || ""); }
    const named = out.split("\n").filter((l) => l.startsWith("  FAIL"))
      .some((l) => l.includes(`  ${id} `));
    ok("7-" + id, `CANARY: ${what} -- ${id} goes red`, red && named,
       red ? `it failed, but not on ${id}` : "the file still passed");
  }
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
