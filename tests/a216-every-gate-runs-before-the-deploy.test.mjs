/**
 * A GATE THAT RUNS AFTER THE DEPLOY IS NOT A GATE.
 *
 * .github/workflows/pages.yml is a long list of checks followed by a publish.
 * The file's own header states that ordering as the design: the gates stand in
 * front of the deploy so a broken page never reaches the live site.
 *
 * On 24 Nov 2026 two of them did not. "Gate - the plan stays on the screen"
 * (a96) and "Gate - every mail folder is reachable" (a97) sat BELOW
 * `actions/deploy-pages@v5`. Confirmed in the live run's step order, not just
 * read off the file: steps 27, 28, 29 of run 45320703201 are deploy-pages,
 * a96, a97.
 *
 * So if either had gone red, the site was already published. The owner would
 * have got a red X on a workflow whose broken page was live -- the worst of
 * both, because a red build normally means "nothing shipped" and here it meant
 * the opposite. Both guard things he reported himself: a plan he could not see,
 * and five mail folders that all showed the Inbox.
 *
 * This asks the general question rather than pinning those two names, because
 * the fault was positional and the next step added at the bottom of the file
 * would inherit it.
 *
 *   node tests/a216-every-gate-runs-before-the-deploy.test.mjs
 */
import { readFileSync } from 'node:fs';

const FILE = '.github/workflows/pages.yml';
const src = readFileSync(FILE, 'utf8');
const lines = src.split(/\r?\n/);

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** A line's index, or -1. Comments are not steps, so `- uses:` must be a step
 *  key at the start of a list item rather than a mention inside prose. */
const findStep = (re) => lines.findIndex(l => re.test(l) && !/^\s*#/.test(l));

const configure = findStep(/^\s*-\s*uses:\s*actions\/configure-pages@/);
const upload = findStep(/^\s*-\s*uses:\s*actions\/upload-pages-artifact@/);
const deploy = findStep(/uses:\s*actions\/deploy-pages@/);

ok('the workflow still configures, uploads and deploys',
   configure > 0 && upload > 0 && deploy > 0,
   `configure=${configure} upload=${upload} deploy=${deploy}`);
ok('the publish steps are in the expected order',
   configure < upload && upload < deploy,
   `configure=${configure} upload=${upload} deploy=${deploy}`);

/**
 * Every step that RUNS A TEST, with the line it starts on.
 *
 * Keyed off the `run:` line that invokes something under tests/, not off the
 * step's name, because a step named "Gate - ..." is a convention and the
 * convention is not what makes it a check. This catches a test step whoever
 * adds it forgets to call a gate.
 */
const gateSteps = [];
for (let i = 0; i < lines.length; i++) {
  if (/^\s*#/.test(lines[i])) continue;
  if (!/^\s*run:\s*.*\btests\//.test(lines[i])) continue;
  // Walk back to the `- name:` that owns this run line, for a usable label.
  let label = `line ${i + 1}`;
  for (let k = i; k >= Math.max(0, i - 8); k--) {
    const m = lines[k].match(/^\s*-\s*name:\s*(.+)$/);
    if (m) { label = m[1].trim(); break; }
  }
  gateSteps.push({ line: i + 1, label, cmd: lines[i].trim() });
}

ok('found the gate steps at all', gateSteps.length >= 15,
   `found ${gateSteps.length}`);

const late = gateSteps.filter(g => g.line > deploy + 1);
ok('no gate runs after the deploy', late.length === 0,
   late.map(g => `${FILE}:${g.line}  ${g.label}\n         ${g.cmd}`).join('\n       '));

// A gate between configure-pages and deploy-pages is nearly as bad: the
// artifact is already built from the tree the gate is judging.
const midway = gateSteps.filter(g => g.line > configure && g.line < deploy);
ok('no gate runs after the artifact is configured', midway.length === 0,
   midway.map(g => `${FILE}:${g.line}  ${g.label}`).join('\n       '));

// ------------------------------------------------- the check must have teeth
//
// All of the above would read green if `deploy` were simply the last line in
// the file, or if the gate scan matched nothing. Prove both detectors fire.

// The first version of this teeth-check asserted that the deploy was NOT the
// last step -- "so that `after the deploy` is a reachable position". That is an
// assertion which passes only while the bug exists: the moment a96 and a97
// moved up, the deploy became the final step and the check went red on correct
// code. A test that fails when the code is right is worse than no test. The
// right invariant is the opposite one, and the BAIT below is what proves the
// scan has teeth.
ok('publishing is the last thing the job does',
   deploy >= Math.max(...gateSteps.map(g => g.line - 1), configure, upload),
   `deploy=${deploy}, last gate=${Math.max(...gateSteps.map(g => g.line))}`);

const BAIT = [
  '      - uses: actions/configure-pages@v5',
  '      - id: deployment',
  "        uses: actions/deploy-pages@v5",
  '      - name: Gate - something important',
  '        run: node --test tests/a99-something.test.mjs',
];
const baitDeploy = BAIT.findIndex(l => /uses:\s*actions\/deploy-pages@/.test(l));
const baitGates = BAIT
  .map((l, i) => ({ l, i }))
  .filter(({ l }) => /^\s*run:\s*.*\btests\//.test(l));
ok('the scan would catch a gate placed after the deploy',
   baitGates.length === 1 && baitGates[0].i > baitDeploy);

console.log(`\n  ${pass} passed, ${fail} failed  (${gateSteps.length} gate steps seen)\n`);
process.exit(fail ? 1 : 0);
