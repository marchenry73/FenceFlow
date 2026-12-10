#!/usr/bin/env node
/**
 * Run every test that needs nothing but this repo, and fail if any of them fail.
 *
 * ## Why this exists
 *
 * There are 348 files in tests/. CI ran **19** of them: the Pages workflow names
 * a handful, and the publish gate runs only check-parity plus the Kotlin suite.
 * So 314 tests existed, mostly passed, and protected nothing -- nobody was ever
 * stopped by one. A suite that does not run is documentation.
 *
 * `scripts/run-website-tests.mjs` runs ALL of them, including the ~70 that query
 * the live database through the Supabase CLI. That is the right tool for a
 * deliberate full pass, and the wrong tool for CI: it needs credentials, it
 * takes over an hour, and its live half fails for reasons that have nothing to
 * do with the commit being tested -- a rate limit, a slow pooler, a network
 * wobble. A gate that goes red for reasons unrelated to the change is a gate
 * people learn to ignore.
 *
 * So this runs the OFFLINE half, which needs no secrets and no network, and is
 * therefore honest about what it is testing: the code in the commit.
 *
 * ## Two stages, because reading a file is a guess
 *
 * STAGE 1 classifies by text and runs what looks offline. A test is treated as
 * LIVE if it so much as mentions a way out of the process. That is
 * deliberately over-eager, and the reasoning was that over-eagerness is the
 * cheap direction: losing coverage the suite never had, versus putting a
 * credential-dependent failure in front of every push.
 *
 * It was not cheap. On 25 Nov 2026 the guess was measured against 111 skipped
 * files and was wrong 74 times. Among the 74:
 *
 *   * `a221-the-offline-suite-is-honest` -- the test written to stop exactly
 *     this. It quotes the classifier's own regex, the classifier matched its
 *     own pattern inside it, and so the watchdog was excluded from the suite
 *     it watches. (It was still RUN: tests.yml names it as a step of its own.
 *     Its checks all test this classifier's SHAPE and none its RESULTS, which
 *     is why it could not have found one of the 74.)
 *   * `notify-job-change` -- unparseable since commit cfabfb4, which inserted
 *     an import INSIDE another import's brace list. A test file that cannot be
 *     parsed, in a suite printing 238 of 238.
 *   * `a25-test-fixture-containment` -- red since 09ef631, the commit that
 *     stopped the admin console reporting 0 companies when it cannot read the
 *     table. The test pinned the old spelling of the figure.
 *
 * STAGE 2 therefore MEASURES it. Every skipped test is run inside
 * `scripts/sandbox/`, where fetch and the outbound commands throw. Three
 * outcomes, and no exemption list to drift:
 *
 *   rc 0                 -> it reached nothing. Counted, and gated from now on.
 *   NO-NETWORK, rc != 0  -> it genuinely needs the world. Skipped, by name,
 *                           with what it tried to call.
 *   anything else        -> broken. RED.
 *
 * Every skip is PRINTED with the call that caused it. A silent exclusion list
 * is how a suite quietly shrinks back to 19 files.
 *
 *   node scripts/run-offline-tests.mjs
 *   node scripts/run-offline-tests.mjs --list     (classify, run nothing)
 */

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LIST_ONLY = process.argv.includes('--list');
const PER_TEST_MS = Number(process.env.OFFLINE_TEST_TIMEOUT_MS || 120_000);

/** Ways a test can leave this process. Each is a reason to skip, with a name
 *  so the report says WHY rather than just excluding the file. */
const LIVE_MARKERS = [
  // apply-migrations.mjs is named here because it IS a CLI driver: it shells
  // to `supabase db query` for every statement. a220 drives it as a
  // subprocess and contains the word "supabase" nowhere, so it classified
  // offline and failed its first CI run with
  //     npx canceled due to missing packages and no YES option
  // A test that reaches the CLI through a subprocess reaches the CLI.
  ['supabase CLI', /_supabase-cli(-core)?\.mjs|supabase@\d|db\s+query|apply-migrations\.mjs/],
  ['http', /\bfetch\s*\(|https?:\/\/(?!localhost|127\.0\.0\.1)/],
  ['supabase client', /createClient\s*\(|@supabase\/supabase-js/],
  ['service key', /SERVICE_ROLE|SUPABASE_KEY|SUPABASE_URL|ANON_KEY/],
  ['gh / network CLI', /\bgh\s+api\b|curl\s/],
  // The file says so itself. tests/_live-only.mjs refuses (exit 2) outside the
  // sandbox without FENCE_LIVE_TESTS=1, so a file that imports it would FAIL
  // in stage 1 even if nothing else here spotted it. Stage 2 runs it sandboxed.
  ['declared live', /_live-only\.mjs/],
];

/** Comments blanked, newlines kept: a comment EXPLAINING that a test is offline
 *  must not make it look live, and several files here discuss the CLI at length
 *  in their headers without ever calling it. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^([ \t]*)\/\/.*$/gm, '$1');
}

/** THE ONE WAY OUT, and it is narrow on purpose.
 *
 *  A test that merely QUOTES a URL -- in a fixture, in a bait string, in a
 *  list of hosts it refuses -- trips the `http` marker and is silently
 *  excluded. That happened to a233, a deploy gate about third-party script
 *  URLs: it was classified `http`, skipped, and the suite still printed a
 *  clean 236 of 236. A check that never runs reports nothing, and nothing
 *  reads as fine.
 *
 *  So a file may say, on one line:
 *
 *      // OFFLINE-BY-DECLARATION: <why this reaches no network>
 *
 *  It overrides the two markers that describe the SHAPE of a call -- `http`
 *  and `supabase client`. It cannot override `supabase CLI`, `service key` or
 *  `gh / network CLI`, which describe CREDENTIALS. The difference matters: a
 *  wrong declaration on a shape marker fails loudly on a machine with no
 *  network, which is recoverable; a wrong one on a credential marker produces
 *  a failure nobody else can reproduce, or reaches live data.
 *
 *  Every declaration is printed below, so this stays something you can audit
 *  rather than a quiet exemption. */
const DECLARED = /^[ \t]*\/\/[ \t]*OFFLINE-BY-DECLARATION:[ \t]*(.+)$/m;
const WAIVABLE = new Set(['http', 'supabase client']);

/** THE OPPOSITE DECLARATION, and it needs no waiver because it only ever
 *  REMOVES a file from the offline set.
 *
 *  Every marker above describes something visible in the test's own text.
 *  a45-pdf-real-files has none of them: it imports a helper whose PDF_DIR
 *  defaults to `C:/Users/march/Downloads`, reads real supplier PDFs from
 *  there, and treats a missing file as a FAILURE rather than a skip -- on
 *  purpose, so a dropped fixture cannot pass quietly. On this machine that
 *  is right. On the first machine that was not this one it printed
 *
 *      Error: the real supplier PDF is not on this machine
 *
 *  and took the whole run down with it.
 *
 *  Reading the imported helper was tried and thrown away: a27-pricelist-lib
 *  is shared, so one machine-dependent constant in it dragged five perfectly
 *  offline files out of the suite, four of them deploy gates. A property of
 *  the helper is not a property of everything that imports it. So the file
 *  that needs the machine says so itself, on one line:
 *
 *      // NEEDS-THIS-MACHINE: <what it needs, and where that lives>
 *
 *  It is printed in the report like every other skip, with its reason. */
const NEEDS_MACHINE = /^[ \t]*\/\/[ \t]*NEEDS-THIS-MACHINE:[ \t]*(.+)$/m;

const all = readdirSync(join(ROOT, 'tests'))
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();

const offline = [];
const live = [];
const declared = [];

for (const f of all) {
  const raw = readFileSync(join(ROOT, 'tests', f), 'utf8');
  const src = stripComments(raw);
  const decl = DECLARED.exec(raw);

  // A declaration beats a guess. This one is read from the RAW text, because
  // it is a comment -- and it is checked first so no marker can disagree.
  const machine = NEEDS_MACHINE.exec(raw);
  if (machine) {
    live.push({ file: f, why: `this machine: ${machine[1].trim()}` });
    continue;
  }

  let hit = LIVE_MARKERS.find(([, re]) => re.test(src));
  if (hit && decl && WAIVABLE.has(hit[0])) {
    // Ask again ignoring the waivable markers. A credential marker anywhere
    // in the file still wins, declaration or not.
    hit = LIVE_MARKERS.filter(([name]) => !WAIVABLE.has(name)).find(([, re]) => re.test(src));
    if (!hit) declared.push({ file: f, why: decl[1].trim() });
  }
  if (hit) live.push({ file: f, why: hit[0] });
  else offline.push(f);
}

console.log(`tests/ ............ ${all.length} file(s)`);
console.log(`  offline ......... ${offline.length}  (run here)`);
console.log(`  needs the world . ${live.length}  (skipped -- run scripts/run-website-tests.mjs for these)`);
console.log('');
for (const l of live) console.log(`  skip  ${l.file.padEnd(58)} ${l.why}`);
console.log('');
if (declared.length) {
  console.log(`  ${declared.length} file(s) quote a URL and declare themselves offline:`);
  for (const d of declared) console.log(`  decl  ${d.file.padEnd(58)} ${d.why}`);
  console.log('');
}

if (!offline.length) {
  // A run that tests nothing must not look like a run that passed.
  console.error('No offline tests found. That is a broken classifier, not an empty suite.');
  process.exit(2);
}

if (LIST_ONLY) process.exit(0);

let pass = 0, fail = 0, timeout = 0;
const failures = [];
const timings = [];

// Stage 1 runs without the sandbox, so it loads the swallowed-error guard on
// its own (stage 2 gets it through register.mjs). A file whose code caught a
// TypeError/ReferenceError and only logged it fails here instead of passing.
const SWALLOW_GUARD = pathToFileURL(join(ROOT, 'scripts', 'sandbox', 'swallowed-errors.mjs')).href;

for (const f of offline) {
  const started = Date.now();
  let state = 'pass';
  try {
    execFileSync(process.execPath, ['--import', SWALLOW_GUARD, join('tests', f)],
      { cwd: ROOT, stdio: 'pipe', timeout: PER_TEST_MS });
    pass++;
  } catch (e) {
    if (e.killed || e.signal) { state = 'TIMEOUT'; timeout++; }
    else { state = 'FAIL'; fail++; }
    failures.push({
      file: f,
      state,
      output: `${e.stdout || ''}${e.stderr || ''}`.slice(-4000),
    });
  }
  const ms = Date.now() - started;
  timings.push({ file: f, ms, state });
  if (state !== 'pass' || ms > 10_000) {
    console.log(`${state.padEnd(8)} ${String(ms).padStart(7)}ms  ${f}`);
  }
}

console.log(`\nstage 1: pass=${pass} fail=${fail} timeout=${timeout} of ${offline.length}`);

/* ======================================================================
   STAGE 2 -- MEASURE, DO NOT GUESS, WHETHER A TEST NEEDS THE WORLD.

   The classifier above reads text, and text is a guess. It was wrong 73
   times out of 109: those tests pass with no network at all and were
   skipped anyway. Among them:

     * `a221-the-offline-suite-is-honest` -- the test written to stop this
       exact thing. It quotes the classifier's own regex, so the classifier
       matched its own pattern inside it and excluded the watchdog from the
       gate it guards.
     * `notify-job-change` -- unparseable since commit cfabfb4, which
       inserted an import INSIDE another import's brace list. A test file
       that cannot be parsed, in a suite that printed 238 of 238.
     * `a25-test-fixture-containment` -- failing since 09ef631, the commit
       that fixed the admin console reporting 0 companies when it cannot
       read the table. The test pinned the old spelling of the figure.

   So every skipped test is now RUN, inside `scripts/sandbox/`, where the
   ways out of the process throw. Three outcomes, and no exemption list to
   rot:

     rc 0                -> it reached nothing. Counted, and gated from here on.
     NO-NETWORK, rc != 0 -> it genuinely needs the world. Skipped, named.
     anything else       -> broken. RED.

   A list of "tests allowed to fail here" was the first design and was
   dropped: a hardcoded list drifts behind the thing it describes, and this
   rule needs none.
   ====================================================================== */

const SANDBOX = pathToFileURL(join(ROOT, 'scripts', 'sandbox', 'register.mjs')).href;
const sandboxed = [];
const needsWorld = [];
const needsMachine = [];
let s2pass = 0, s2fail = 0;

/* THE ONE THING STAGE 2 CANNOT MEASURE.
 *
 * Its three outcomes all turn on the network: reached nothing, reached out,
 * or broke. A file that needs a fixture living outside the repo breaks for a
 * fourth reason, and stage 2 is right to call that red -- it did, on the
 * first CI run after a45-pdf-real-files was declared:
 *
 *     FAIL  a45-pdf-real-files.test.mjs  (rc=1, and it never reached for
 *                                         the network)
 *     Error: the real supplier PDF is not on this machine
 *
 * Stage 1 had skipped it and stage 2 handed it straight back. A sandbox can
 * withhold the network; it cannot conjure a supplier's PDF. So the
 * declaration is honoured here too -- not as an exemption list, which this
 * stage deliberately refuses, but as the same per-file statement stage 1
 * reads, printed below with its reason like every other skip. */
const MACHINE_REASON = /^this machine: /;

if (!existsSync(join(ROOT, 'scripts', 'sandbox', 'register.mjs'))) {
  console.error('\nscripts/sandbox/register.mjs is missing. Stage 2 cannot run, and a ' +
                'suite that silently drops a stage is the bug this stage exists to find.');
  process.exit(3);
}

console.log(`\nstage 2: running the ${live.length} skipped test(s) where the network throws`);
for (const l of live) {
  if (MACHINE_REASON.test(l.why)) {
    needsMachine.push(l);
    timings.push({ file: l.file, ms: 0, state: 'machine' });
    continue;
  }
  const started = Date.now();
  let rc = 0, out = '';
  try {
    // SANDBOX_MEASURE=1: let declared-live tests through so they show what
    // they reach for. Without it, tests/_live-only.mjs reports them as
    // skipped (rc 0), which would read here as "reached nothing". It means
    // nothing outside the sandbox (tests/_live-gate.mjs measuring()).
    out = execFileSync(process.execPath, ['--import', SANDBOX, join('tests', l.file)],
      { cwd: ROOT, stdio: 'pipe', timeout: PER_TEST_MS, encoding: 'utf8',
        env: { ...process.env, SANDBOX_MEASURE: '1' } });
  } catch (e) {
    rc = e.killed || e.signal ? 'timeout' : (e.status ?? -1);
    out = `${e.stdout || ''}${e.stderr || ''}`;
  }
  const ms = Date.now() - started;
  const reached = /NO-NETWORK:(.*)/.exec(out);

  if (String(rc) === '97') {
    // The sandbox's own positive control failed. Every verdict in this stage
    // would be worthless, so say so and stop rather than report them.
    console.error(`\nThe sandbox refused to vouch for its run (${l.file}).`);
    console.error(out.slice(-2000));
    process.exit(4);
  }
  if (rc === 0) {
    s2pass++;
    sandboxed.push({ file: l.file, ms });
    timings.push({ file: l.file, ms, state: 'sandbox' });
    if (ms > 10_000) console.log(`sandbox  ${String(ms).padStart(7)}ms  ${l.file}`);
  } else if (reached) {
    needsWorld.push({ file: l.file, why: reached[1].trim().slice(0, 90) });
    timings.push({ file: l.file, ms, state: 'live' });
  } else {
    s2fail++;
    failures.push({ file: l.file, state: 'FAIL (sandbox)', output: out.slice(-4000) });
    timings.push({ file: l.file, ms, state: 'FAIL' });
    console.log(`FAIL     ${String(ms).padStart(7)}ms  ${l.file}  (rc=${rc}, and it never reached for the network)`);
  }
}

console.log('');
for (const n of needsWorld) console.log(`  world ${n.file.padEnd(58)} ${n.why}`);
// Named, every run. A file that opts out of both stages has to be visible,
// or the opt-out becomes the quiet exemption list this stage refuses to keep.
for (const n of needsMachine) console.log(`  machine ${n.file.padEnd(56)} ${n.why.replace(MACHINE_REASON, '')}`);
console.log(`\nstage 2: ${s2pass} ran offline after all, ${needsWorld.length} genuinely need the world, ` +
            `${needsMachine.length} need a fixture off this machine, ${s2fail} broken`);

// Everything that actually RAN, failures included: a denominator that
// counts only the passes made "312 of 312" read as clean while two tests
// were failing in the lines above it.
const ranTotal = offline.length + s2pass + s2fail;
console.log(`\npass=${pass + s2pass} fail=${fail + s2fail} timeout=${timeout} of ${ranTotal} run ` +
            `(${offline.length} direct + ${s2pass} sandboxed; ${needsWorld.length} of ${all.length} need the world, ` +
            `${needsMachine.length} need a fixture off this machine)`);

// The failing output, last, so it is what a CI log ends with.
for (const f of failures) {
  console.log(`\n===== ${f.state}: ${f.file} =====`);
  console.log(f.output.trim() || '(no output)');
}

const report = join(tmpdir(), 'offline-test-report.txt');
writeFileSync(report,
  timings.sort((a, b) => b.ms - a.ms).map((t) => `${String(t.ms).padStart(7)}ms  ${t.state.padEnd(8)} ${t.file}`).join('\n'),
  'utf8');
console.log(`\nfull timings: ${report}`);

process.exit(Math.min(255, fail + s2fail + timeout));
