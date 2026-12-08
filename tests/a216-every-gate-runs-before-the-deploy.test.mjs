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
import { readFileSync, readdirSync } from 'node:fs';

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

// ------------------------------------------- a named gate that is not there
//
// Ordering was this file's original question. Existence is the other half of
// it: a step is also not a gate if the file it names has been renamed, moved
// or deleted. GitHub would fail that step, which is the right outcome -- but
// it fails it AFTER a push, and the local suite would have said nothing.

const named = gateSteps
  .map(g => ({ ...g, file: (g.cmd.match(/\btests\/(\S+)/) || [])[1] }))
  .filter(g => g.file);
ok('every gate step names a file under tests/', named.length === gateSteps.length,
   `${gateSteps.length} gate steps, ${named.length} with a tests/ path`);

const onDisk = new Set(readdirSync('tests'));
const absent = named.filter(g => !onDisk.has(g.file));
ok('every gate the workflow names exists in tests/', absent.length === 0,
   absent.map(g => `${FILE}:${g.line}  ${g.label}\n         names tests/${g.file}, which is not there`).join('\n       '));

ok('CANARY: that would catch a gate whose file is gone',
   !onDisk.has('a216-bait-no-such-gate.test.mjs'));

// ------------------------------------ and the local runner reads THIS list
//
// scripts/run-website-tests.mjs has to run the gates too, or a clean local run
// means nothing: on 8 Dec 2026 a86-mutate was red in CI while the local suite
// said 375/375, because it discovered only *.test.mjs. It was fixed with three
// filenames typed into the script -- and a255 was added here the same day
// without them. Two lists, one of them already wrong.
//
// So the invariant is not "the runner names these three". It is that the runner
// does not keep a list at all: it reads this file.
const RUNNER = 'scripts/run-website-tests.mjs';
const runner = readFileSync(RUNNER, 'utf8');

/* COMMENTS STRIPPED FIRST, for both questions below.
 *
 * The runner explains this whole business in a block comment that names
 * .github/workflows/pages.yml and all three mutate harnesses. Asked of the raw
 * source, "does it read the workflow?" is answered YES by the sentence saying
 * it should, and "does it keep a typed list?" fails on correct code. The first
 * draft of this check did exactly that and its canary stayed green while the
 * runner read somewhere/else.yml (MEMORY.md, "my check matched my own
 * comment"). Strings are what run; prose is not. */
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
const code = strip(runner);
// A fresh regex per call: a shared /g literal carries lastIndex between calls.
const typedIn = (s) => [...s.matchAll(/['"`][A-Za-z0-9_-]+\.(?:test\.)?mjs['"`]/g)].map(m => m[0]);

ok('the local runner reads its gate list out of this workflow',
   code.includes(FILE),
   `${RUNNER} does not name ${FILE} in its code (a mention in a comment does not count)`);

ok('CANARY: a mention of the workflow in a comment would not count',
   !strip(`// the gates are named in ${FILE}\n`).includes(FILE));

const typed = typedIn(code);
ok('and keeps no typed list of gate filenames of its own', typed.length === 0,
   `found ${typed.join(', ')} in ${RUNNER} outside comments -- a second list to keep in step`);

ok('CANARY: that would catch a typed list coming back',
   typedIn('const GATES = ["a84-mutate.mjs", "a86-mutate.mjs"];').length === 2);
ok('CANARY: and the comment stripper really strips',
   typedIn('/* a list of "a84-mutate.mjs" */').length === 1 &&
   typedIn(strip('/* a list of "a84-mutate.mjs" */ // and "a86-mutate.mjs"')).length === 0);

console.log(`\n  ${pass} passed, ${fail} failed  (${gateSteps.length} gate steps seen)\n`);
process.exit(fail ? 1 : 0);
