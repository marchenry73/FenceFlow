// a813: the office's work order says where the posts go, with the same marks as
// the crew's phone (estimate/PostLayout.kt).
//
// The cases and figures of the first half are PostLayoutTest.kt's own, so the
// paper and the phone cannot tell a crew two different places to dig. The
// second half: random shapes measured by the server's port of the phone's
// geometry, and the page and the paper themselves. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { letterFor, layoutSvg, postLayout, tapeWords } from "../website/js/lib/post-layout.mjs";
import { workOrderHtml } from "../website/js/lib/job-paper.mjs";
import { decodeRunPoints } from "../website/js/lib/pay.mjs";
import { analyze, splitIntoStretches } from "../supabase/functions/_shared/pricing/geometry.ts";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SCALE = 20;
let id = 1;
const gate = (x, y, widthFt, mounting = "LINE") => ({ x: x * SCALE, y: y * SCALE, widthFt, mounting });
const run = (points, { gates = [], spacing = 8, type = "VINYL", closed = false, ...more } = {}) =>
  ({ id: "r" + id++, points: points.map(([x, y]) => ({ x: x * SCALE, y: y * SCALE })), gates, spacing, type, closed, ...more });
const one = (r) => postLayout([r], SCALE).runs[0];
const half = (ft) => Math.round(ft * 24) / 24;
const at = (side) => side.marks.map((m) => half(m.feet));

test("the phone's cases: full sections then the short one, a corner is one post, a gate keeps its width", () => {
  const straight = one(run([[0, 0], [42, 0]]));
  assert.deepEqual([straight.sides[0].from, straight.sides[0].to, straight.posts], ["A", "B", 7]);
  assert.deepEqual(at(straight.sides[0]), [0, 8, 16, 24, 32, 40, 42]);
  assert.deepEqual(straight.sides[0].shorts.map(half), [2]);
  assert.deepEqual(one(run([[0, 0], [40, 0]])).sides[0].shorts, []);

  const bend = one(run([[0, 0], [16, 0], [16, 24]]));
  assert.deepEqual(bend.sides.map((s) => s.from + s.to), ["AB", "BC"]);
  assert.deepEqual(bend.sides.map(at), [[0, 8, 16], [0, 8, 16, 24]]);
  assert.equal(bend.posts, 6);

  const gated = one(run([[0, 0], [28, 0]], { gates: [gate(10, 1, 4)] }));
  assert.deepEqual(at(gated.sides[0]), [0, 8, 12, 20, 28]);
  assert.deepEqual(gated.sides[0].marks.map((m) => m.atGate), [false, true, true, false, false]);
  const off = one(run([[0, 0], [20, 0]], { gates: [gate(8, 0, 4)] }));
  assert.deepEqual([at(off.sides[0]), off.sides[0].shorts.map(half), off.posts], [[0, 6, 10, 18, 20], [6, 2], 5]);
  assert.equal(one(run([[0, 0], [35, 0], [35, 35]], { type: "WOOD" })).posts, 11);
});

test("the phone's cases: a gate by a corner, gates side by side, one too wide, one on a wall", () => {
  const near = one(run([[0, 0], [20, 0]], { gates: [gate(2.2, 0, 4)] })).sides[0];
  assert.deepEqual([at(near), near.marks[0].atGate], [[0, 4, 12, 20], true]);
  const far = one(run([[0, 0], [20, 0]], { gates: [gate(17.7, 0, 4)] })).sides[0];
  assert.deepEqual([at(far), far.marks.map((m) => m.atGate)], [[0, 8, 16, 20], [false, false, true, true]]);
  assert.deepEqual(at(one(run([[0, 0], [24, 0]], { gates: [gate(12, 0, 4), gate(16, 0, 4)] })).sides[0]), [0, 8, 10, 14, 18, 24]);
  assert.deepEqual(at(one(run([[0, 0], [10, 0]], { gates: [gate(5, 0, 16)] })).sides[0]), [0, 10]);
  const wall = one(run([[0, 0], [20, 0]], { gates: [gate(18, 0, 4, "LATCHES_TO_WALL")] }));
  assert.deepEqual([at(wall.sides[0]), wall.posts, wall.gateOnWall], [[0, 8, 16, 20], 3, true]);
});

test("the phone's cases: a loop has no loose end wherever it was started, and joined sides share a letter", () => {
  const square = one(run([[0, 0], [16, 0], [16, 16], [0, 16]], { closed: true }));
  assert.deepEqual([square.sides.length, square.sides.at(-1).to, square.posts], [4, "A", 8]);
  const midway = one(run([[8, 0], [16, 0], [16, 16], [0, 16], [0, 0]], { closed: true }));
  assert.deepEqual([midway.sides.map((s) => s.feet), midway.posts], [[16, 16, 16, 16], 8]);
  const two = postLayout([run([[0, 0], [16, 0]]), run([[16, 0], [16, 16]])], SCALE);
  assert.deepEqual(two.runs.map((r) => r.sides[0].from + r.sides[0].to), ["AB", "BC"]);
  assert.deepEqual(two.letters.map((l) => l.letter), ["A", "B", "C"]);
  assert.deepEqual([25, 26, 27].map(letterFor), ["Z", "AA", "AB"]);
});

test("nothing is made up where nothing was measured", () => {
  const line = [[0, 0], [42, 0]];
  assert.deepEqual(postLayout([run(line)], null).runs, []);
  for (const more of [{ typedFeet: 60 }, { teardown: true }, { type: "UNIVERSAL" }, { type: null }, { spacing: 0 }, { spacing: "x" }]) {
    assert.deepEqual(postLayout([run(line, more)], SCALE), { runs: [], letters: [] }, JSON.stringify(more));
  }
  assert.deepEqual(postLayout([run([]), run([[5, 5], [5, 5]], { gates: [gate(5, 5, 4)] })], SCALE), { runs: [], letters: [] });
  assert.deepEqual(postLayout([run([[0, 0], [1e9, 0]])], SCALE).runs, []);
});

test("any shape: the sides are the ones the takeoff measures, and the marks run from 0 to the end", () => {
  let seed = 29;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  let seen = 0;
  for (let k = 0; k < 400; k++) {
    const pts = Array.from({ length: 2 + rnd(5) }, () => [rnd(120), rnd(120)]).filter((p, i, all) => all.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i);
    if (pts.length < 2) continue;
    const gates = Array.from({ length: rnd(4) }, () => gate(rnd(120), rnd(120), 3 + rnd(14)));
    const r = run(pts, { gates, spacing: 6 + rnd(3), closed: rnd(2) === 1 });
    const mine = one(r);
    const theirs = splitIntoStretches(analyze(r.points, SCALE, r.closed)).lengthsFt.filter((f) => f >= 0.5);
    const sort = (a) => [...a].sort((x, y) => x - y);
    const lengths = sort(mine.sides.map((s) => s.feet)), wanted = sort(theirs);
    assert.equal(lengths.length, wanted.length);
    lengths.forEach((f, i) => assert.ok(Math.abs(f - wanted[i]) < 0.01));
    for (const s of mine.sides) {
      assert.equal(s.marks[0].feet, 0);
      assert.ok(Math.abs(s.marks.at(-1).feet - s.feet) < 0.05);
      s.marks.slice(1).forEach((m, i) => {
        const prev = s.marks[i];
        assert.ok(m.feet > prev.feet);
        if (!(m.atGate && prev.atGate)) assert.ok(m.feet - prev.feet <= r.spacing + 0.05);
      });
    }
    seen++;
  }
  assert.ok(seen > 300);
});

test("a tape is read in feet, inches and halves", () => {
  assert.deepEqual([0, 8, 7.5, 6 + 1 / 24, 7.999, 47.5 + 1 / 24, 1 / 12].map(tapeWords),
    ["0'", "8'", `7' 6"`, `6' 0 1/2"`, "8'", `47' 6 1/2"`, `0' 1"`]);
});

const words = (lang) => (key, ...args) => { let i = 0; return (lang[key] || key).replace(/%s/g, () => String(args[i++])); };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const paper = (posts, lang = en) => workOrderHtml({ lang: "en", company: {}, ref: "FF-1", printedOn: "d", customer: {}, sides: [], locate: {}, posts },
  { t: words(lang), esc, qty: String });

test("the paper shows the plan, the marks and the count, in three languages, and no money", () => {
  const r = run([[0, 0], [20, 0]], { gates: [gate(18, 0, 4, "WALL")] });
  const posts = { layout: postLayout([r], SCALE), names: { [r.id]: "<b>Back</b>" } };
  for (const lang of [en, es, fr]) {
    const html = paper(posts, lang), t = words(lang);
    for (const s of [t("paperPosts"), t("paperPostsCount", 4), t("paperPostsSide", "A", "B", "20'"), t("paperPostsWall")]) assert.ok(html.includes(esc(s)), s);
    assert.ok(html.includes(esc(t("paperPostsGate", "16'"))));
    assert.doesNotMatch(html, /\$|<b>Back|undefined|NaN/);
  }
  const svg = layoutSvg(posts.layout);
  assert.match(svg, /<polyline points="28,28 672,28"/);
  assert.equal((svg.match(/<circle/g) || []).length, 1);
  assert.deepEqual([...svg.matchAll(/>([A-Z]+)<\/text>/g)].map((m) => m[1]), ["A", "B"]);
  // Review 30 Dec: three sides end to end along one back line. Pushed away from
  // the middle of the plan, B and C were drawn on the line itself.
  const back = layoutSvg(postLayout([run([[0, 0], [20, 0]]), run([[20, 0], [40, 0]]), run([[40, 0], [60, 0]])], SCALE));
  const lineY = Number(/points="[\d.]+,([\d.]+) /.exec(back)[1]);
  const drawn = [...back.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>([A-Z]+)</g)].map((m) => ({ x: +m[1], y: +m[2] - 5, letter: m[3] }));
  assert.deepEqual(drawn.map((d) => d.letter), ["A", "B", "C", "D"]);
  for (const d of drawn.slice(1, 3)) assert.ok(Math.abs(d.y - lineY) >= 15, d.letter + " is off the line");
  assert.ok(drawn[0].x < 28 && drawn[3].x > 672, "the ends stay beyond the ends");
  // A corner in the very middle of the plan is still moved off its lines.
  const cross = layoutSvg(postLayout([run([[0, 0], [20, 20], [40, 0]], { spacing: 4 })], SCALE));
  const peak = /<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>B</.exec(cross), p = { x: +peak[1], y: +peak[2] - 5 };
  const line = /points="([^"]+)"/.exec(cross)[1].split(" ").map((s) => s.split(",").map(Number));
  const off = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a[0] - t * dx, p.y - a[1] - t * dy);
  };
  assert.ok(Math.min(off(line[0], line[1]), off(line[1], line[2])) >= 15, "B is clear of both of its sides");
  // Nothing to say: no heading over an empty space.
  assert.ok(!paper({ layout: postLayout([], SCALE), names: {} }).includes(en.paperPosts));
  assert.ok(!paper(undefined).includes(en.paperPosts));
});

test("the page hands the paper this job's own live sides, at the scale the job is priced at", () => {
  const src = readFileSync("website/dashboard.html", "utf8");
  const grab = (name) => { const s = src.indexOf("function " + name + "("); return src.slice(s, src.indexOf("\n}", s) + 2); };
  const rows = [
    { sync_id: "b", job_sync_id: "J", sort_order: 2, points_encoded: "400:0,400:320", gates_encoded: "", closed_loop: false, post_spacing_ft: 8, fence_type: "WOOD", label: "" },
    { sync_id: "a", job_sync_id: "J", sort_order: 1, points_encoded: "0:0,400:0", gates_encoded: "160:0:4", closed_loop: false, post_spacing_ft: 8, fence_type: "WOOD", label: "Back" },
    { sync_id: "gone", job_sync_id: "J", deleted_at: "x", points_encoded: "0:0,400:0", post_spacing_ft: 8, fence_type: "WOOD" },
    { sync_id: "other", job_sync_id: "K", points_encoded: "0:0,400:0", post_spacing_ft: 8, fence_type: "WOOD" },
    { sync_id: "old", job_sync_id: "J", is_teardown: true, points_encoded: "0:0,400:0", post_spacing_ft: 8, fence_type: "WOOD" },
  ];
  const order = /const paperRunOrder = [\s\S]*?;\n/.exec(src);
  assert.ok(order, "one order for the table and the marks");
  const posts = new Function("runs", "postLayout", "decodeRunPoints", "tr",
    `${order[0]}\n${grab("decodeRunGates")}\n${grab("jobDrawingScale")}\n${grab("paperPosts")}\nreturn paperPosts;`)(rows, postLayout, decodeRunPoints, (k) => k);
  const got = posts({ sync_id: "J" });
  assert.deepEqual(got.layout.runs.map((r) => r.id), ["a", "b"]);
  // Review 30 Dec: two sides with the same sort_order (one deleted, one added)
  // take the phone's tie-break, sync id, or the letters differ from the phone's.
  const tied = [{ ...rows[0], sync_id: "9z", sort_order: 2 }, { ...rows[1], sync_id: "3c", sort_order: 2 }, { ...rows[1], sync_id: "1a", sort_order: 5 }];
  const tie = new Function("runs", "postLayout", "decodeRunPoints", "tr",
    `${order[0]}\n${grab("decodeRunGates")}\n${grab("jobDrawingScale")}\n${grab("paperPosts")}\nreturn paperPosts;`)(tied, postLayout, decodeRunPoints, (k) => k);
  assert.deepEqual(tie({ sync_id: "J" }).layout.runs.map((r) => r.id), ["3c", "9z", "1a"]);
  assert.match(grab("paperSides"), /\.sort\(paperRunOrder\)/, "the table above the marks lists the sides the same way");
  assert.deepEqual(at(got.layout.runs[0].sides[0]), [0, 6, 10, 18, 20]);
  assert.deepEqual([got.names.a, got.names.b], ["Back", "opUntitledRun"]);
  // A photo nobody has measured has no feet to mark.
  assert.deepEqual(posts({ sync_id: "J", survey_storage_path: "p" }).layout.runs, []);
  assert.match(grab("printJobPaper"), /posts: paperPosts\(j\)/);
});
