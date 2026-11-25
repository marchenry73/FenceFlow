/**
 * THE TAKEOFF MUST COUNT THINGS THAT CAN ACTUALLY BE BUILT.
 *
 * a226 checks the money arithmetic. This checks the layer underneath it, where
 * the material money is actually decided: how many posts, of which kind. Get
 * that wrong and the quote is wrong before any rate is applied -- and the
 * errors ride back to the yard as surplus timber and bags of concrete.
 *
 * The file this drives is unusually well documented, and the documentation is a
 * list of exactly this going wrong in the field:
 *
 *   - "I put a gate on there and it showed 2 end posts and 2 blank ones"
 *     (5 Oct 2026) -- a run drawn by a double-tap has two coincident points,
 *     so two END vertices and zero feet. Four posts and four caps billed for a
 *     gate standing on two.
 *   - a LINE_TO_WALL gate standing on one more post than it billed a cap for.
 *   - one surplus post, cap and bag of concrete for every gate on every job,
 *     from counting the fence line as unbroken and then adding the gate posts
 *     on top.
 *
 * Every one of those is a count that did not add up or a count taken where
 * there was nothing to count. So the properties here are about exactly that,
 * and none of them re-types the formula: POST_CAP is priced off totalPosts and
 * the line concrete off totalPosts - gatePosts, so if the parts do not sum to
 * the whole, the customer is billed for posts that are not in the ground.
 *
 *   node tests/a228-takeoff-counts-must-be-buildable.test.mjs
 */
import { computePostCounts } from '../supabase/functions/_shared/pricing/takeoff.ts';

let pass = 0, fail = 0;
const findings = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Synthetic geometry. FenceGeometryResult is a plain record, so a case can be
 *  stated directly instead of encoded into points and decoded back -- which
 *  would test the decoder rather than the counting. */
const geom = (over = {}) => ({
  totalLinearFeet: 100,
  segments: [],
  vertices: [],
  cornerCount: 0,
  endCount: 2,
  lineVertexCount: 0,
  ...over,
});

/** Only `.mounting` and the array length are read by the counter. */
const gate = (mounting = 'LINE') => ({ mounting });

/** Every count the takeoff reports, as a list, so a new field cannot slip past
 *  the integer and sign checks by not being named here. */
const COUNTS = ['linePosts', 'cornerPosts', 'endPosts', 'gatePosts', 'terminalPosts', 'totalPosts'];

/** The cases, each a plain statement of a shape a real drawing produces. */
const CASES = [
  ['a plain 100ft open run', geom(), [], 100],
  ['a closed loop', geom({ endCount: 0, cornerCount: 4 }), [], 100],
  ['one gate on a fence', geom(), [gate('LINE')], 90],
  ['a gate that latches to a wall', geom(), [gate('LATCHES_TO_WALL')], 90],
  ['a gate that ends the line at a wall', geom(), [gate('LINE_TO_WALL')], 90],
  ['three gates', geom(), [gate('LINE'), gate('LINE'), gate('LINE')], 70],
  ['a corner-heavy run', geom({ cornerCount: 6 }), [], 120],
  ['a very short run', geom(), [], 3],
  ['a long run', geom(), [], 5000],
  // The field bug: points but no length.
  ['a double-tap run: two coincident points, zero feet',
   geom({ totalLinearFeet: 0, endCount: 2 }), [], 0],
  ['a standalone gate with no fence at all',
   geom({ totalLinearFeet: 0, endCount: 2 }), [gate('LINE_TO_WALL')], 0],
];

const SPACING = 8;

// ===================================================================== 1 ===
// The parts must sum to the whole. This is the definition of a total, and it
// is the invariant that, when broken, bills caps and concrete for posts that
// are not in the ground.

for (const [label, g, gates, netFt] of CASES) {
  const p = computePostCounts(g, gates, SPACING, netFt);
  ok(`${label}: totalPosts is its parts`,
     p.totalPosts === p.linePosts + p.cornerPosts + p.endPosts + p.gatePosts,
     `total ${p.totalPosts} vs line ${p.linePosts} + corner ${p.cornerPosts} + ` +
     `end ${p.endPosts} + gate ${p.gatePosts} = ` +
     `${p.linePosts + p.cornerPosts + p.endPosts + p.gatePosts}. POST_CAP is ` +
     `priced off totalPosts, so this bills caps for posts nobody is standing.`);
  ok(`${label}: terminalPosts is its parts`,
     p.terminalPosts === p.cornerPosts + p.endPosts + p.gatePosts,
     `terminal ${p.terminalPosts} vs ${p.cornerPosts + p.endPosts + p.gatePosts}`);
}

// ===================================================================== 2 ===
// You cannot buy half a post, or a negative one.

for (const [label, g, gates, netFt] of CASES) {
  const p = computePostCounts(g, gates, SPACING, netFt);
  for (const f of COUNTS) {
    ok(`${label}: ${f} is a whole non-negative number`,
       Number.isInteger(p[f]) && p[f] >= 0,
       `${f} = ${p[f]}`);
  }
}

// ===================================================================== 3 ===
// No fence line, no end of one, and no corner of one. The 5 Oct field report.

{
  const p = computePostCounts(geom({ totalLinearFeet: 0, endCount: 2, cornerCount: 3 }), [], SPACING, 0);
  ok('a run with no length has no end posts', p.endPosts === 0, `endPosts ${p.endPosts}`);
  ok('and no corner posts', p.cornerPosts === 0, `cornerPosts ${p.cornerPosts}`);
  ok('and no line posts', p.linePosts === 0, `linePosts ${p.linePosts}`);
}

// ===================================================================== 4 ===
// A standalone gate stands on two posts, whatever the mounting says -- the
// rule stated in the code and the reason a standalone LINE_TO_WALL stopped
// billing three caps for two posts.

for (const m of ['LINE', 'WALL', 'LINE_TO_WALL']) {
  const p = computePostCounts(geom({ totalLinearFeet: 0, endCount: 2 }), [gate(m)], SPACING, 0);
  ok(`a standalone ${m} gate stands on two posts`, p.gatePosts === 2,
     `gatePosts ${p.gatePosts} with no fence line`);
}
{
  // And the decided rule WITH a fence line, from the a18 fix.
  const withLine = (m) => computePostCounts(geom(), [gate(m)], SPACING, 90).gatePosts;
  ok('LATCHES_TO_WALL takes one post', withLine('LATCHES_TO_WALL') === 1, `${withLine('LATCHES_TO_WALL')}`);
  ok('LINE_TO_WALL takes three when there is a line to end', withLine('LINE_TO_WALL') === 3, `${withLine('LINE_TO_WALL')}`);
  ok('an ordinary gate takes two', withLine('LINE') === 2, `${withLine('LINE')}`);
}

// ===================================================================== 5 ===
// More fence never needs fewer posts, and closer spacing never needs fewer.
// Monotonicity catches an off-by-one that only bites at one length.

{
  let worst = null;
  for (let ft = 0; ft <= 400; ft += 7) {
    const a = computePostCounts(geom(), [], SPACING, ft).totalPosts;
    const b = computePostCounts(geom(), [], SPACING, ft + 7).totalPosts;
    if (b < a) { worst = `${ft}ft -> ${a} posts, ${ft + 7}ft -> ${b}`; break; }
  }
  ok('more fence never needs fewer posts', worst === null, worst || '');

  let spacingWorst = null;
  for (const [wide, tight] of [[10, 8], [8, 6], [6, 4]]) {
    const a = computePostCounts(geom(), [], wide, 200).totalPosts;
    const b = computePostCounts(geom(), [], tight, 200).totalPosts;
    if (b < a) { spacingWorst = `${wide}ft spacing -> ${a}, ${tight}ft -> ${b}`; break; }
  }
  ok('closer spacing never needs fewer posts', spacingWorst === null, spacingWorst || '');
}

// ===================================================================== 6 ===
// A JOIN SHARES ONE POST. applyJoinAdjustment adds signed deltas to the parts
// and recomputes the total, which keeps the sum consistent -- but it does not
// clamp. A run that already has no line post, joined so that one comes off,
// would go to -1, and POST_CAP is priced off the total.
//
// Reported rather than asserted outright: whether such an adjustment can be
// produced is a question about the join solver, not about this function. If
// the count goes negative here it is worth knowing either way, because every
// other count in this file is clamped at zero deliberately.

/* THE DELTA SHAPE USED HERE IS THE ONE THE SOLVER REALLY EMITS, which is the
   whole point. joins.ts bumps a non-owner member of a joint by
   (0, 0, -1) -- it gives up one END post, because the shared post belongs to
   the owner run. linePostsDelta is only ever +1, never negative, so a
   synthetic negative there would prove nothing about reachability.

   Both engines deliberately do NOT clamp, and EstimateEngine.kt says why:

       Deliberately NOT clamped at zero, because joins.ts applyJoinAdjustment
       is not either and a clamp that fires on one engine and not the other is
       a price disagreement. It cannot fire: a run only reaches a joint when
       RunJoinArithmetic.isLive finds geometry.endCount >= 2, endPosts IS that
       end count, and a run has two ends -- so the most it can give up is the
       two it has.

   The conclusion is right about parity and wrong about reachability, because
   "endPosts IS that end count" is false exactly once: computePostCounts forces
   endPosts to 0 when there is no fence line
   (`endPosts = hasFenceLineForPosts ? geometry.endCount : 0`), and a
   double-tap run has two coincident points -- two END vertices and zero feet.
   That run is documented in this very file as reproduced from the field.
   isLive is `!isTeardown && endCount >= 2` and never looks at length, so such
   a run DOES reach a joint, arrives with endPosts already 0, and gives up an
   end post it does not have. */
for (const [label, joints] of [['one joint', -1], ['two joints', -2]]) {
  const joined = computePostCounts(
    geom({ totalLinearFeet: 0, endCount: 2 }), [], SPACING, 0,
    { linePostsDelta: 0, cornerPostsDelta: 0, endPostsDelta: joints },
  );
  for (const f of COUNTS) {
    ok(`a zero-length run in ${label}: ${f} is not negative`, joined[f] >= 0,
       `${f} = ${joined[f]}. POST_CAP is priced off totalPosts, so this is a ` +
       `NEGATIVE quantity on a customer's quote -- money taken off the price ` +
       `for posts that were never there. The run is the documented double-tap ` +
       `case: two coincident points, two END vertices, zero feet, which isLive ` +
       `admits because it checks endCount and never length.`);
  }
  ok(`a zero-length run in ${label}: the total still matches its parts`,
     joined.totalPosts === joined.linePosts + joined.cornerPosts + joined.endPosts + joined.gatePosts,
     `total ${joined.totalPosts}`);
  ok(`a zero-length run in ${label}: terminalPosts still matches its parts`,
     joined.terminalPosts === joined.cornerPosts + joined.endPosts + joined.gatePosts);
}

// A normal joined run must keep working -- the clamp must not swallow the real
// saving a join is for. 100ft open run, one joint: it gives up one of its two
// end posts, so one post, one cap and one bag of concrete come off.
{
  const alone = computePostCounts(geom(), [], SPACING, 100);
  const joined = computePostCounts(geom(), [], SPACING, 100,
    { linePostsDelta: 0, cornerPostsDelta: 0, endPostsDelta: -1 });
  ok('a normal joined run still gives up exactly one post',
     joined.totalPosts === alone.totalPosts - 1,
     `alone ${alone.totalPosts}, joined ${joined.totalPosts} -- a clamp that ` +
     `fires here would cancel the saving a join exists for`);
  ok('and its end posts drop by one, not to zero',
     joined.endPosts === alone.endPosts - 1,
     `alone ${alone.endPosts}, joined ${joined.endPosts}`);
}

// ===================================================================== 7 ===
// Nothing is NaN, whatever absurd input a screen manages to pass.

for (const [label, g, gates, netFt] of [
  ['zero spacing', geom(), [], 100],
  ['negative feet', geom(), [], -50],
  ['huge feet', geom(), [], 1e7],
]) {
  const spacing = label === 'zero spacing' ? 0 : SPACING;
  let p;
  try { p = computePostCounts(g, gates, spacing, netFt); }
  catch (e) { p = null; findings.push(`computePostCounts threw on ${label}: ${e.message}`); }
  if (p) {
    const bad = COUNTS.filter((f) => !Number.isFinite(p[f]));
    ok(`no NaN or Infinity: ${label}`, bad.length === 0,
       bad.map((f) => `${f}=${p[f]}`).join(', '));
  }
}

if (findings.length) {
  console.log('\nFINDINGS (reported, not asserted -- read before acting)');
  for (const f of findings) console.log(`  - ${f}`);
}
console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
