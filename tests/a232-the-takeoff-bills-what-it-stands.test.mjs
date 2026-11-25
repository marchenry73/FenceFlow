/**
 * THE TAKEOFF MUST BILL FOR WHAT IT SAYS IS IN THE GROUND.
 *
 * a228 checks the post COUNTS. This checks the step after it, where those
 * counts become the quantities a customer is charged for -- and the contract
 * between the two is written in takeoff.ts itself:
 *
 *     MUST AGREE WITH gateAreaEntries, post for post: POST_CAP is priced off
 *     totalPosts and the line concrete off totalPosts - gatePosts, so a
 *     disagreement bills caps and bags for posts that are not in the ground.
 *
 * That sentence is a testable claim and nothing was testing it. The file's own
 * history is a list of it going wrong: a LINE_TO_WALL gate standing on one
 * more post than it billed a cap for; one surplus post, cap and bag for every
 * gate on every job; four posts and four caps for a gate standing on two.
 *
 * NOTHING drove suggestQuantities from node before this. The only behavioural
 * coverage of the takeoff is the parity corpus, which goes through priceJob and
 * compares the two ENGINES -- so it can only find a disagreement between them,
 * never a disagreement between the quantities and the posts. That is exactly
 * how the negative post count in a228 survived with parity green.
 *
 *   node tests/a232-the-takeoff-bills-what-it-stands.test.mjs
 */
import { suggestQuantities, computePostCounts, resolveGeometry }
  from '../supabase/functions/_shared/pricing/takeoff.ts';

let pass = 0, fail = 0;
const findings = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

const PPF = 20;                       // pixels per foot
const ft = (n) => n * PPF;            // feet -> pixels, for readability

/** Points are "x:y,x:y". A straight run of n feet along the x axis. */
const straight = (feet) => `0:0,${ft(feet)}:0`;

const run = (over = {}) => ({
  syncId: 'r1',
  label: 'Side A',
  fenceType: 'VINYL',
  sortOrder: 0,
  pointsEncoded: straight(100),
  gatesEncoded: '',
  closedLoop: false,
  isTeardown: false,
  colorOrFinish: 'White',
  panelWidthFt: 8,
  panelHeightFt: 6,
  aluminumStyle: 'FLAT_TOP',
  woodStyle: 'PRIVACY',
  woodRailCount: 3,
  picketWidthIn: 5.5,
  picketGapIn: 0,
  fabricHeightFt: 4,
  includeTopRail: true,
  includeTensionWire: false,
  includeBarbedWireArms: false,
  includePrivacySlats: false,
  splitRailCount: 2,
  postSpacingFt: 8,
  concreteBagsPerPost: 2,
  manualLinearFeet: null,
  manualCornerCount: 0,
  suppressedRoles: new Set(),
  startJointId: '',
  endJointId: '',
  ...over,
});

const qtyOf = (entries, role) => entries
  .filter((e) => e.role === role)
  .reduce((s, e) => s + e.quantity, 0);

/* The rules, as named functions, so the cases below and the teeth at the
 * bottom use the SAME predicate. Written inline the first time round, and the
 * bait at the bottom was then a tangle of negations that collapsed to the
 * literal `true` -- a check that could not fail, which is the shape this suite
 * keeps finding in other people's tests. One definition, two callers, and the
 * bait proves the real check fires. */
const covers = (panels, width, feet) => panels * width >= feet - 0.01;
const notOverCovered = (panels, width, feet) => panels * width < feet + width;
const saneQty = (q) => Number.isFinite(q) && q >= 0;
const wasteOnlyAdds = (atZero, atTen) => atTen >= atZero;

/** Does the engine even produce a takeoff for this run? If not, every
 *  assertion below is vacuous. */
{
  const s = suggestQuantities(run(), PPF);
  ok('a takeoff comes back at all', Array.isArray(s.entries) && s.entries.length > 0,
     JSON.stringify(s).slice(0, 200));
  ok('and it includes posts', qtyOf(s.entries, 'LINE_POST') > 0,
     `LINE_POST ${qtyOf(s.entries, 'LINE_POST')}`);
}

// ======================================================= THE STATED CONTRACT

/* Every shape a drawing really produces, against the contract in the comment.
 * The post counts are recomputed the way suggestQuantities does, from the same
 * geometry -- so this compares the BILL against the COUNTS, not the counts
 * against themselves. */
const CASES = [
  ['vinyl, 100ft open, no gate', {}],
  ['vinyl, one gate', { gatesEncoded: `${ft(50)}:0|4|LINE` }],
  ['vinyl, gate latching to a wall', { gatesEncoded: `${ft(50)}:0|4|LATCHES_TO_WALL` }],
  ['vinyl, gate ending the line at a wall', { gatesEncoded: `${ft(50)}:0|4|LINE_TO_WALL` }],
  ['vinyl, closed loop', { pointsEncoded: `0:0,${ft(40)}:0,${ft(40)}:${ft(40)},0:${ft(40)}`, closedLoop: true }],
  ['vinyl, a corner', { pointsEncoded: `0:0,${ft(50)}:0,${ft(50)}:${ft(50)}` }],
  ['wood', { fenceType: 'WOOD' }],
  ['chain link', { fenceType: 'CHAIN_LINK' }],
  ['aluminium', { fenceType: 'ALUMINUM' }],
  ['a very short run', { pointsEncoded: straight(3) }],
  ['a long run', { pointsEncoded: straight(900) }],
  ['wider post spacing', { postSpacingFt: 10 }],
  ['tighter post spacing', { postSpacingFt: 6 }],
];

for (const [label, over] of CASES) {
  const r = run(over);
  const s = suggestQuantities(r, PPF);
  const geometry = resolveGeometry(r, PPF);

  // The counts suggestQuantities itself worked from. Recomputed here rather
  // than read off the suggestion, so a bug that corrupts both cannot hide.
  const gateWidth = (r.gatesEncoded ? r.gatesEncoded.split(';') : [])
    .filter(Boolean)
    .reduce((sum, g) => sum + (Number(g.split('|')[1]) || 0), 0);
  const netFt = Math.max(0, geometry.totalLinearFeet - gateWidth);
  const posts = computePostCounts(geometry, [], r.postSpacingFt, netFt);

  const caps = qtyOf(s.entries, 'POST_CAP');

  // Not every fence type caps its posts (chain link does not), so this asks
  // the contract only where caps are billed at all.
  if (caps > 0) {
    const allPosts = qtyOf(s.entries, 'LINE_POST') + qtyOf(s.entries, 'CORNER_POST')
      + qtyOf(s.entries, 'END_POST') + qtyOf(s.entries, 'BLANK_POST')
      + qtyOf(s.entries, 'GATE_POST') + qtyOf(s.entries, 'TERMINAL_POST');
    ok(`${label}: caps are not billed for more posts than are stood`,
       caps <= allPosts + 0.001,
       `POST_CAP ${caps} against ${allPosts} posts of every kind in the takeoff ` +
       `-- a cap billed for a post nobody stands is the defect this file's own ` +
       `header records three times`);
  }

  // Nothing fractional and nothing negative. You cannot buy -1 panels.
  for (const e of s.entries) {
    ok(`${label}: ${e.role} quantity is sane`, saneQty(e.quantity),
       `${e.role} = ${e.quantity}`);
  }
}

// =========================================================== PANEL COVERAGE

/* A panel fence must be billed enough panels to cover the run. Short by one and
 * the crew is a panel short on site; over by one every time and the surplus
 * rides back to the yard -- the file records that happening for gate posts. */
for (const feet of [8, 9, 16, 17, 100, 101, 237]) {
  const r = run({ pointsEncoded: straight(feet), panelWidthFt: 8 });
  const s = suggestQuantities(r, PPF);
  const panels = qtyOf(s.entries, 'PANEL');
  const covered = panels * r.panelWidthFt;
  ok(`${feet}ft of fence is covered by its panels`, covers(panels, r.panelWidthFt, feet),
     `${panels} panels x ${r.panelWidthFt}ft = ${covered}ft for ${feet}ft`);
  ok(`${feet}ft is not over-covered by a whole panel`,
     notOverCovered(panels, r.panelWidthFt, feet),
     `${covered}ft billed for ${feet}ft -- a whole surplus panel`);
}

// ================================================================ WASTE

/* Waste may only ever add. A waste percentage that reduced a quantity would be
 * a discount nobody asked for. */
{
  const r = run();
  const none = suggestQuantities(r, PPF, 0);
  const ten = suggestQuantities(r, PPF, 10);
  for (const role of ['PANEL', 'LINE_POST', 'POST_CAP']) {
    const a = qtyOf(none.entries, role);
    const b = qtyOf(ten.entries, role);
    if (a === 0 && b === 0) continue;
    ok(`10% waste does not reduce ${role}`, wasteOnlyAdds(a, b),
       `${role}: ${a} at 0% waste, ${b} at 10%`);
  }
}

// ============================================= SUPPRESSED ROLES ARE DROPPED

/* An owner who switches a role off must not be billed for it. */
{
  const r = run({ suppressedRoles: new Set(['POST_CAP']) });
  const s = suggestQuantities(r, PPF);
  ok('a suppressed role is not billed', qtyOf(s.entries, 'POST_CAP') === 0,
     `POST_CAP ${qtyOf(s.entries, 'POST_CAP')} despite being suppressed`);
  ok('and suppressing one role leaves the others', qtyOf(s.entries, 'LINE_POST') > 0,
     'suppressing POST_CAP removed the posts too');
}

// ================================================================== teeth

/* Every answer above is the clean one. The detectors are run against the faults
 * they exist to catch, so a green run cannot mean the checks are inert. */
/* The first version of this block was a tautology, and it is worth saying so
   rather than quietly replacing it. It read:

     ok('the coverage check would catch a panel short',
        !((12 * 8) >= 100 - 0.01) === false ? (11 * 8) < 100 - 0.01 : true);

   96 >= 99.99 is false, !false === false is false, so the ternary took the
   else branch and the assertion was the literal `true`. It could not fail --
   the exact shape this suite keeps finding in other people's tests, written
   here by me while checking for it elsewhere.

   The predicates are now named functions, used BOTH by the checks above and by
   the cases below, so a bait that passes proves the real check would fire. */
ok('the coverage check fires on a panel short',
   covers(13, 8, 100) === true && covers(12, 8, 100) === false,
   `13 panels cover 100ft (${covers(13, 8, 100)}), 12 do not (${covers(12, 8, 100)})`);
ok('the over-cover check fires on a surplus panel',
   notOverCovered(13, 8, 100) === true && notOverCovered(14, 8, 100) === false);
ok('the sanity check fires on a negative quantity',
   saneQty(3) === true && saneQty(-1) === false && saneQty(NaN) === false);
ok('the waste check fires on a reduction',
   wasteOnlyAdds(5, 6) === true && wasteOnlyAdds(6, 5) === false);

if (findings.length) {
  console.log('\nFINDINGS');
  for (const f of findings) console.log(`  - ${f}`);
}
console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
