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

const all = readdirSync(join(ROOT, 'tests'))
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();

const offline = [];
const live = [];

for (const f of all) {
  const src = stripComments(readFileSync(join(ROOT, 'tests', f), 'utf8'));
  const hit = LIVE_MARKERS.find(([, re]) => re.test(src));
  if (hit) live.push({ file: f, why: hit[0] });
  else offline.push(f);
}

console.log(`tests/ ............ ${all.length} file(s)`);
console.log(`  offline ......... ${offline.length}  (run here)`);
console.log(`  needs the world . ${live.length}  (skipped -- run scripts/run-website-tests.mjs for these)`);
console.log('');
for (const l of live) console.log(`  skip  ${l.file.padEnd(58)} ${l.why}`);
console.log('');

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
