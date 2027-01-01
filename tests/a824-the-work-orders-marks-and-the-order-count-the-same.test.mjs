// a824: the work order's post marks and the posts the estimate orders.
//
// Since engine 2026.12.31 the estimate counts posts over the pieces of fence
// between corners, ends and gates, the same pieces the marks are set over. The
// website keeps its own copy of that rule (js/lib/post-layout.mjs, held to the
// phone's figures by a813), so a change to the engine alone would print a count
// beside a materials list that says another. Random drawings through both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { postLayout } from "../website/js/lib/post-layout.mjs";
import { analyze, piecesBetweenPosts } from "../supabase/functions/_shared/pricing/geometry.ts";

const SCALE = 20, SAME_MARK_FT = 1 / 24, SLACK_FT = 0.001;
/** The same drawing every time: a failure has to be met again. */
function randomFrom(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

test("the sections between posts are as many as the engine orders posts for", () => {
  const next = randomFrom(31), upTo = (n) => Math.floor(next() * n);
  let compared = 0, withGate = 0;
  for (let k = 0; k < 4000; k++) {
    const points = Array.from({ length: 2 + upTo(4) }, () => ({ x: upTo(150) * SCALE, y: upTo(150) * SCALE }));
    if (new Set(points.map((p) => p.x + ":" + p.y)).size < points.length) continue;
    const closed = points.length > 2 && upTo(2) === 1, spacing = 6 + upTo(5);
    const gates = upTo(2) ? [{ x: next() * 150 * SCALE, y: next() * 150 * SCALE, widthFt: 3 + upTo(10), mounting: "LINE" }] : [];
    const [mine] = postLayout([{ id: "r", points, gates, spacing, type: "WOOD", closed }], SCALE).runs;
    if (!mine) continue;
    const pieces = piecesBetweenPosts(analyze(points, SCALE, closed), gates, points, closed);
    // Over a whole number of sections by less than half an inch: the two marks
    // fall on one spot, and the engine charges for any overhang a tape can read.
    if (pieces.some((p) => p % spacing < SAME_MARK_FT + SLACK_FT || spacing - p % spacing < SLACK_FT)) continue;
    // A gate as wide as its side, or wider, leaves no fence there.
    if (gates.length && mine.sides.some((s) => s.feet <= gates[0].widthFt)) continue;
    const ordered = pieces.reduce((n, p) => n + Math.ceil((p - SLACK_FT) / spacing), 0);
    // Between two marks is a section, or the gate.
    const marked = mine.sides.reduce((n, s) => n + s.marks.length - 1, 0) - gates.length;
    assert.equal(marked, ordered, JSON.stringify({ points, gates, spacing, closed }));
    compared++;
    withGate += gates.length;
  }
  assert.ok(compared > 2000 && withGate > 700, `only ${compared} drawings were compared, ${withGate} with a gate`);
});
