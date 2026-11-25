#!/usr/bin/env node
/**
 * Run every test that needs nothing but this repo, and fail if any of them fail.
 *
 * ## Why this exists
 *
 * There are 333 files in tests/. CI ran **19** of them: the Pages workflow names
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
 * ## The classification, and why it is conservative
 *
 * A test is treated as LIVE -- and skipped here -- if it so much as mentions a
 * way out of the process. That is deliberately over-eager: misclassifying an
 * offline test as live only loses coverage this suite never had, while
 * misclassifying a live test as offline puts a credential-dependent failure in
 * front of every push, which is how a gate gets switched off for good.
 *
 * Every skip is PRINTED with the pattern that caused it. A silent exclusion
 * list is how a suite quietly shrinks back to 19 files.
 *
 *   node scripts/run-offline-tests.mjs
 *   node scripts/run-offline-tests.mjs --list     (classify, run nothing)
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LIST_ONLY = process.argv.includes('--list');
const PER_TEST_MS = Number(process.env.OFFLINE_TEST_TIMEOUT_MS || 120_000);

/** Ways a test can leave this process. Each is a reason to skip, with a name
 *  so the report says WHY rather than just excluding the file. */
const LIVE_MARKERS = [
  ['supabase CLI', /_supabase-cli\.mjs|supabase@\d|db\s+query/],
  ['http', /\bfetch\s*\(|https?:\/\/(?!localhost|127\.0\.0\.1)/],
  ['supabase client', /createClient\s*\(|@supabase\/supabase-js/],
  ['service key', /SERVICE_ROLE|SUPABASE_KEY|SUPABASE_URL|ANON_KEY/],
  ['gh / network CLI', /\bgh\s+api\b|curl\s/],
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

for (const f of offline) {
  const started = Date.now();
  let state = 'pass';
  try {
    execFileSync(process.execPath, [join('tests', f)],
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

console.log(`\npass=${pass} fail=${fail} timeout=${timeout} of ${offline.length}`);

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

process.exit(Math.min(255, fail + timeout));
