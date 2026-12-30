/* Where the posts go, for the office's work order: for each straight side, the
   marks to make along a tape laid from one end, and the sections that come out
   short. The twin of the phone's estimate/PostLayout.kt; tests/a813 holds this
   file to the figures PostLayoutTest.kt pins, so change both or neither.

   It reads only: nothing here changes a price or an order. Two things the
   phone shows are left out: its "or evenly" line, because which fences may be
   spaced evenly is the owner's to say, and the takeoff's own post count, which
   this page does not work out. */
import { effectiveClosedLoop } from './pay.mjs';

const SAME_SPOT_FT = 0.5, MIN_PIECE_FT = 0.5, MIN_SPACING_FT = 1, MAX_BAYS = 500;
/** Half an inch. */
const SAME_MARK_FT = 1 / 24;
/** The engine's COUNT_TOLERANCE_FT and CORNER_ANGLE_THRESHOLD_DEGREES. */
const COUNT_SLACK_FT = 0.001, CORNER_DEG = 15;

/** A, B ... Z, AA, AB ... */
export function letterFor(i) {
  return (i >= 26 ? letterFor(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
}

/** 47' 6 1/2", to the half inch: as fine as a tape is marked by hand. */
export function tapeWords(feet) {
  const halves = Math.round((Number(feet) || 0) * 24);
  const ft = Math.floor(halves / 24), inches = Math.floor((halves % 24) / 2), half = halves % 2;
  if (!inches && !half) return `${ft}'`;
  return `${ft}' ${inches}${half ? ' 1/2' : ''}"`;
}

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

function closestOn(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  if (len2 <= 0) return a;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/** The leg a gate stands on (the nearest; a tie keeps the earlier) and where. */
function gatePlace(gate, pts, legs) {
  let best = null;
  for (let i = 0; i < legs; i++) {
    const on = closestOn(gate, pts[i], pts[(i + 1) % pts.length]), d = dist(on, gate);
    if (!best || d < best.d) best = { leg: i, on, d };
  }
  return best;
}

/** Whether the line bends at point i by a corner post's worth. */
function isCorner(pts, i) {
  const n = pts.length, p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
  let turn = Math.atan2(q.y - c.y, q.x - c.x) - Math.atan2(c.y - p.y, c.x - p.x);
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  return Math.abs(turn * 180 / Math.PI) >= CORNER_DEG;
}

/** The straight sides, each its legs in walking order. A curve of small bends is one side. */
function stretches(pts, loop, legs) {
  let start = 0;
  // A loop is walked from a corner, or its first side comes out in two pieces.
  if (loop) start = Math.max(0, pts.findIndex((_, i) => isCorner(pts, i)));
  const out = [];
  let held = [];
  for (let step = 0; step < legs; step++) {
    const i = (start + step) % legs, to = (i + 1) % pts.length;
    held.push(i);
    if (step === legs - 1 || (!loop && to === pts.length - 1) || isCorner(pts, to)) {
      out.push({ legs: held, from: held[0], to });
      held = [];
    }
  }
  return out;
}

function sideMarks(feet, openings, spacing) {
  const marks = [{ feet: 0, atGate: false }], shorts = [];
  const mark = (at, atGate) => {
    const last = marks[marks.length - 1];
    // Two on the same spot are one post: a gate against a corner, or two gates side by side.
    if (Math.abs(at - last.feet) < SAME_MARK_FT) last.atGate = last.atGate || atGate;
    else marks.push({ feet: at, atGate });
  };
  const fence = (from, to) => {
    const len = to - from;
    const bays = Math.ceil((len > COUNT_SLACK_FT ? len - COUNT_SLACK_FT : len) / spacing);
    for (let k = 1; k < bays; k++) mark(from + k * spacing, false);
    const last = len - (bays - 1) * spacing;
    if (last > SAME_MARK_FT && spacing - last > SAME_MARK_FT) shorts.push(last);
  };
  let cursor = 0;
  for (const [opens, closes] of openings) {
    if (opens > cursor) fence(cursor, opens);
    // Two gates drawn over each other: the second starts where the first ends.
    mark(Math.max(cursor, opens), true);
    cursor = Math.max(cursor, closes);
    mark(cursor, true);
  }
  if (cursor < feet) fence(cursor, feet);
  mark(feet, false);
  return { marks, shorts };
}

/**
 * runs: [{id, points:[{x,y}], closed, gates:[{x,y,widthFt,mounting}], spacing,
 * type, teardown, typedFeet}], scale: canvas units a foot, or null.
 *
 * {runs:[{id, sides:[{from, to, feet, marks:[{feet, atGate}], shorts:[ft]}],
 * posts, gateOnWall, points, closed, openings}], letters:[{x, y, letter}]}
 *
 * Left out, because there is nothing honest to say: a drawing with no scale,
 * typed footage (its drawing is only a sketch), the old fence coming out, and
 * a side with no fence type yet.
 */
export function postLayout(runs, scale) {
  const letters = [], out = [];
  if (!(Number.isFinite(scale) && scale > 0)) return { runs: out, letters };
  // One letter per spot, so two joined sides name their shared post alike.
  const letterAt = p => {
    const known = letters.find(l => dist(l, p) <= SAME_SPOT_FT * scale);
    if (known) return known.letter;
    letters.push({ x: p.x, y: p.y, letter: letterFor(letters.length) });
    return letters[letters.length - 1].letter;
  };
  for (const run of runs || []) {
    const pts = run.points || [], spacing = Number(run.spacing);
    if (run.teardown || Number(run.typedFeet) > 0 || !run.type || run.type === 'UNIVERSAL') continue;
    if (!Number.isFinite(spacing) || spacing < MIN_SPACING_FT) continue;
    if (pts.length < 2 || !pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
    const loop = effectiveClosedLoop(pts, run.closed), legs = loop ? pts.length : pts.length - 1;
    const legFt = i => dist(pts[i], pts[(i + 1) % pts.length]) / scale;
    let total = 0;
    for (let i = 0; i < legs; i++) total += legFt(i);
    if (!Number.isFinite(total) || total / spacing > MAX_BAYS) continue;

    const gates = (run.gates || []).filter(g => g.widthFt > 0 && Number.isFinite(g.widthFt) && Number.isFinite(g.x) && Number.isFinite(g.y))
      .map(g => ({ ...g, ...gatePlace(g, pts, legs) }));
    const sides = [];
    for (const s of stretches(pts, loop, legs)) {
      const feet = s.legs.reduce((sum, i) => sum + legFt(i), 0);
      if (feet < MIN_PIECE_FT) continue;
      const openings = gates.filter(g => s.legs.includes(g.leg)).map(g => {
        const before = s.legs.slice(0, s.legs.indexOf(g.leg)).reduce((sum, i) => sum + legFt(i), 0);
        const dropped = before + dist(pts[g.leg], g.on) / scale - g.widthFt / 2;
        // Kept whole inside its side, and hard against the end when only a
        // sliver is left there: a finger on a screen, not a piece to build.
        const furthest = Math.max(0, feet - g.widthFt);
        const from = dropped < MIN_PIECE_FT ? 0 : furthest - dropped < MIN_PIECE_FT ? furthest : dropped;
        return [from, Math.min(feet, from + g.widthFt)];
      }).sort((a, b) => a[0] - b[0]);
      sides.push({ from: letterAt(pts[s.from]), to: letterAt(pts[s.to]), feet, ...sideMarks(feet, openings, spacing) });
    }
    if (!sides.length) continue;
    // Neighbouring sides share the corner between them, and the wall a gate latches to buys no post.
    const posts = sides.reduce((n, s) => n + s.marks.length - 1, 0) + (loop ? 0 : 1)
      - gates.filter(g => g.mounting === 'LATCHES_TO_WALL').length;
    out.push({ id: run.id, sides, posts,
      gateOnWall: gates.some(g => g.mounting === 'WALL' || g.mounting === 'LATCHES_TO_WALL'),
      points: pts, closed: loop, openings: gates.map(g => ({ x: g.on.x, y: g.on.y })) });
  }
  return { runs: out, letters };
}

/** The plan the letters are read off, as SVG for white paper: the line, a ring at each gate, the letters. */
export function layoutSvg(layout, width = 700, height = 300) {
  const all = layout.runs.flatMap(r => r.points);
  if (!all.length) return '';
  const PAD = 28;
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(Math.max(...xs) - x0, 1), h = Math.max(Math.max(...ys) - y0, 1);
  const k = Math.min((width - 2 * PAD) / w, (height - 2 * PAD) / h);
  // As tall as the drawing needs: one straight side is a strip, not a third of the page.
  const tall = Math.ceil(h * k + 2 * PAD), left = (width - w * k) / 2;
  const at = p => ({ x: left + (p.x - x0) * k, y: PAD + (p.y - y0) * k });
  const n = v => (Math.round(v * 10) / 10).toString();
  const lines = layout.runs.map(r => `<${r.closed ? 'polygon' : 'polyline'} points="${
    r.points.map(p => { const q = at(p); return `${n(q.x)},${n(q.y)}`; }).join(' ')}" fill="none" stroke="#1E2A3D" stroke-width="2.5" stroke-linejoin="round"/>`);
  const rings = layout.runs.flatMap(r => r.openings).map(p => {
    const q = at(p);
    return `<circle cx="${n(q.x)}" cy="${n(q.y)}" r="6" fill="#fff" stroke="#1E2A3D" stroke-width="2"/>`;
  });
  const mid = { x: width / 2, y: tall / 2 };
  const segs = layout.runs.flatMap(r => {
    const q = r.points.map(at);
    return q.slice(r.closed ? 0 : 1).map((b, i) => [r.closed ? q[(i + q.length - 1) % q.length] : q[i], b]);
  });
  const toSeg = (p, [a, b]) => {
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  const names = layout.letters.map(l => {
    // Set 16 off its corner, on the side with the most room from every line.
    // Away from the middle alone put the letters of a straight back line, or
    // of a corner in the middle of the plan, on the line itself.
    const q = at(l);
    let best = null;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, p = { x: q.x + Math.cos(a) * 16, y: q.y + Math.sin(a) * 16 };
      const room = Math.min(...segs.map(s => toSeg(p, s)));
      const out = (p.x - q.x) * (q.x - mid.x) + (p.y - q.y) * (q.y - mid.y);
      if (!best || room > best.room + 0.01 || (Math.abs(room - best.room) <= 0.01 && out > best.out)) best = { p, room, out };
    }
    return `<text x="${n(best.p.x)}" y="${n(best.p.y + 5)}" text-anchor="middle" font-size="15" font-weight="700" fill="#111">${l.letter}</text>`;
  });
  return `<svg viewBox="0 0 ${width} ${tall}" width="100%" aria-hidden="true">${lines.join('')}${rings.join('')}${names.join('')}</svg>`;
}
