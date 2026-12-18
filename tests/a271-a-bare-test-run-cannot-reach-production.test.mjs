/**
 * A BARE `node --test tests/` CANNOT REACH PRODUCTION.
 *
 * On 10 Dec 2026 a night session ran `node --test tests/` under a rule that
 * said never to touch a hosted service. Run inside scripts/sandbox/ on the
 * same day, 36 of the 392 files reached for the network: most log in to the
 * live database through the Supabase CLI, and golden-path creates leads on
 * the live site. The repeated pooler logins tripped ECIRCUITBREAKER and locked the
 * owner out. Nothing about the command warned it would.
 *
 * tests/_live-only.mjs now stops a live test before its first call unless the
 * run opted in (FENCE_LIVE_TESTS=1) or is run-offline-tests' measuring pass
 * inside scripts/sandbox/. Any other sandboxed run reports it as skipped. This file
 * pins that, end to end, by launching node processes that import ONLY the
 * guard or the CLI helper. Neither builds a query, so whatever happens, nothing
 * here can reach the network.
 *
 *   node tests/a271-a-bare-test-run-cannot-reach-production.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = join(ROOT, 'tests', '_live-only.mjs');
const HELPER = join(ROOT, 'tests', '_supabase-cli.mjs');
const SANDBOX = pathToFileURL(join(ROOT, 'scripts', 'sandbox', 'register.mjs')).href;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? ` -- ${extra}` : ''}`); }
};

/** A clean environment: no opt-in, no sandbox marker, no inherited preload.
 *  run-offline-tests.mjs runs this file inside the sandbox (it names the
 *  guard, so it classifies live), and the sandbox puts itself in NODE_OPTIONS;
 *  left there, every child below would be sandboxed and the guard would rightly
 *  let it through, which is not the case under test. */
function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const k of ['FENCE_LIVE_TESTS', 'SANDBOX_ACTIVE', 'SANDBOX_MEASURE', 'NODE_OPTIONS']) {
    if (!(k in extra)) delete env[k];
  }
  // Set when this file itself runs under `node --test`; a child that inherits
  // it refuses to run its own tests ("run() is being called recursively").
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/** Import one module in a fresh node and report how it ended. */
function load(file, env, preload = []) {
  const r = spawnSync(process.execPath,
    [...preload, '--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(file).href)});`],
    { cwd: ROOT, encoding: 'utf8', timeout: 30_000, env });
  return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

/** Import one module, then print PAST-THE-GUARD: shows whether an importing
 *  test file would have carried on after it. */
function loadThen(file, env, preload = []) {
  const r = spawnSync(process.execPath,
    [...preload, '--input-type=module', '-e',
      `await import(${JSON.stringify(pathToFileURL(file).href)}); console.log('PAST-THE-GUARD');`],
    { cwd: ROOT, encoding: 'utf8', timeout: 30_000, env });
  return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

// ------------------------------------------------- 1. the guard, both ways

{
  const r = load(GUARD, cleanEnv());
  ok('with no opt-in, a live test refuses with exit 2 ("could not run")', r.rc === 2,
     `rc=${r.rc} ${r.out.slice(0, 300)}`);
  ok('and says REFUSED, and how to run it on purpose',
     /REFUSED/.test(r.out) && /FENCE_LIVE_TESTS=1/.test(r.out) && /run-offline-tests\.mjs/.test(r.out),
     r.out.slice(0, 400));
}
{
  const r = load(GUARD, cleanEnv({ FENCE_LIVE_TESTS: '1' }));
  ok('with FENCE_LIVE_TESTS=1 it lets the test through', r.rc === 0, `rc=${r.rc} ${r.out.slice(0, 300)}`);
}
{
  // Anything but exactly "1" is not an opt-in: "0" and "false" must not be
  // read as yes by a truthiness check.
  for (const v of ['0', 'false', '']) {
    const r = load(GUARD, cleanEnv({ FENCE_LIVE_TESTS: v }));
    ok(`FENCE_LIVE_TESTS=${JSON.stringify(v)} is not an opt-in`, r.rc === 2, `rc=${r.rc}`);
  }
}
{
  // The sandbox marker is just an environment variable. Set alone, with the
  // real fetch still in place, it must not open the door.
  const r = load(GUARD, cleanEnv({ SANDBOX_ACTIVE: '1' }));
  ok('the sandbox marker alone does not count as being sandboxed', r.rc === 2,
     `rc=${r.rc} ${r.out.slice(0, 300)}`);
}
{
  // Inside the real sandbox AND measuring it must let the test through:
  // run-offline-tests stage 2 runs live tests there on purpose, to MEASURE
  // which need the world. The importer below must run past the guard.
  const r = loadThen(GUARD, cleanEnv({ SANDBOX_MEASURE: '1' }), ['--import', SANDBOX]);
  ok('inside scripts/sandbox/ with SANDBOX_MEASURE=1 the guard lets the test through (stage 2 still measures)',
     r.rc === 0 && /PAST-THE-GUARD/.test(r.out) && !/skipped 1/.test(r.out),
     `rc=${r.rc} ${r.out.slice(0, 300)}`);
}
{
  // Inside the sandbox WITHOUT measuring (a whole-suite run under the
  // sandbox preload) the file is one skipped test and stops there: not a
  // REFUSED failure, not a NO-NETWORK failure, and never a pass.
  const r = loadThen(GUARD, cleanEnv(), ['--import', SANDBOX]);
  // (Run directly, the guard's process.exit cuts off node:test's summary, so
  // only the skip line itself is printed; the --test case below sees the count.)
  ok('inside scripts/sandbox/ without measuring, the guard reports a skipped test and exits 0',
     // "# live (...)" is the spec reporter's skip line, "# SKIP live (...)" the
     // TAP reporter's; which one node:test picks depends on where it runs.
     r.rc === 0 && /# (SKIP )?live \(talks to the production project\): not run inside the sandbox/.test(r.out) &&
       !/REFUSED/.test(r.out),
     `rc=${r.rc} ${r.out.slice(0, 400)}`);
  ok('and the rest of the importing file never runs', !/PAST-THE-GUARD/.test(r.out), r.out.slice(0, 400));
}
{
  // SANDBOX_MEASURE is just an environment variable too: outside the sandbox
  // it opens nothing.
  const r = load(GUARD, cleanEnv({ SANDBOX_MEASURE: '1' }));
  ok('SANDBOX_MEASURE=1 outside the sandbox does not open the door', r.rc === 2 && /REFUSED/.test(r.out),
     `rc=${r.rc} ${r.out.slice(0, 300)}`);
}
{
  // The same skip, end to end under the test runner, the way a whole-suite
  // sandboxed run sees it: the file counts as skipped, the total stays green.
  const r = spawnSync(process.execPath,
    ['--import', SANDBOX, '--test', join('tests', '_live-only.mjs')],
    { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env: cleanEnv() });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  ok('under node --test in the sandbox, a live file reads as skipped, not failed',
     r.status === 0 && /skipped 1/.test(out) && /fail 0/.test(out), `rc=${r.status} ${out.slice(-400)}`);
}

// --------------------------------- 2. every CLI-driven test is covered by it

{
  const r = load(HELPER, cleanEnv());
  ok('importing the CLI helper with no opt-in refuses before any command is built',
     r.rc === 2 && /REFUSED/.test(r.out), `rc=${r.rc} ${r.out.slice(0, 300)}`);

  const src = readFileSync(HELPER, 'utf8');
  const firstImport = /^import\s[^;]*;/m.exec(src);
  ok('the guard is the helper\'s FIRST import', !!firstImport && /_live-only\.mjs/.test(firstImport[0]),
     firstImport ? firstImport[0] : '(no import found)');
}

// ------------------------- 3. every test that goes live imports the guard
//
// The CLI helper covers the database tests. The rest reach the live project
// over HTTP. These were found by MEASUREMENT, not by reading: every
// tests/*.test.mjs was run inside scripts/sandbox/ (fetch and outbound commands
// throw) on 10 Dec 2026, and these failed with NO-NETWORK without going through
// the helper. A new one is caught by run-offline-tests stage 2, which prints
// what it tried to call; add it here and give it the import.

// Whole-line `//` comments go FIRST: a line like `// Run every tests/*.test.mjs`
// otherwise opens a fake block comment at `/*` and swallows real code up to
// the next `*/` (it hid run-website-tests.mjs's opt-in line from this check).
const strip = (s) => s
  .replace(/^[ \t]*\/\/.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const SELF = 'a271-a-bare-test-run-cannot-reach-production.test.mjs';
const GUARDED = /^\s*import\s+(?:[^;]*?\bfrom\s+)?['"]\.\/(?:_live-only|_supabase-cli)\.mjs['"]/m;
const CORE = /^\s*import\s+[^;]*?\bfrom\s+['"]\.\/_supabase-cli-core\.mjs['"]/m;
/** A file's own live switch, read as exactly "1" (A16_LIVE, A25FC_LIVE, ...). */
const OWN_SWITCH = /process\.env\.[A-Z0-9_]*LIVE\s*[!=]==\s*["']1["']/;

const HTTP_LIVE = [
  'security-smoke.test.mjs',                        // fetch: the live site and REST API
  'a220-the-rebuild-path-must-fail-loudly.test.mjs', // spawns apply-migrations.mjs, which reads the live ledger
];
// Mostly offline, with live preflights: those tests are skipped, not the file.
const PARTLY_LIVE = ['a166-admin-functions-answer-the-preflight.test.mjs'];
const files = new Set(readdirSync(join(ROOT, 'tests')));
for (const f of HTTP_LIVE) {
  ok(`${f} still exists (or this list has gone stale)`, files.has(f));
  if (!files.has(f)) continue;
  ok(`${f} imports the live-test guard`, GUARDED.test(strip(readFileSync(join(ROOT, 'tests', f), 'utf8'))));
}

for (const f of PARTLY_LIVE) {
  ok(`${f} still exists (or this list has gone stale)`, files.has(f));
  if (!files.has(f)) continue;
  const src = strip(readFileSync(join(ROOT, 'tests', f), 'utf8'));
  const liveTests = src.match(/test\(\s*[`'"]LIVE[^\n]*/g) || [];
  ok(`${f} has live tests to gate (or this entry is stale)`, liveTests.length > 0);
  ok(`${f}: every LIVE test is skipped without the opt-in`,
     liveTests.every((l) => /\{\s*skip:\s*LIVE_SKIP\s*\}/.test(l)) && /from '\.\/_live-gate\.mjs'/.test(src),
     liveTests.filter((l) => !/skip:\s*LIVE_SKIP/.test(l)).join(' | '));
  // And end to end: a bare run of it skips the live tests. fetch is stubbed to
  // throw (WITHOUT the sandbox marker, so the gate still sees a bare run): if
  // the gate ever broke, this fails here instead of calling production.
  const STUB = 'data:text/javascript,globalThis.fetch=()=>{throw new Error("A271-BLOCKED")}';
  const r = spawnSync(process.execPath, ['--import', STUB, '--test', join('tests', f)],
    { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env: cleanEnv() });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  ok(`${f}: a bare run passes its offline checks and skips the live ones`,
     r.status === 0 && /# (SKIP )?live \(talks to the production project\)/.test(out) &&
       /skipped [1-9]/.test(out) && /fail 0/.test(out) && !/A271-BLOCKED/.test(out),
     `rc=${r.status} ${out.slice(-400)}`);
}

// And every file that queries through the CLI is covered: either it imports
// the guarded helper, or it imports the unguarded core AND reads its own
// `*_LIVE === "1"` switch (the eleven files with big offline halves; the
// sandbox run showed none of them calls the CLI without that switch). A file
// that names the CLI another way is a188's business (it forbids that).
// (This file is skipped: it names the forms in the fixtures below.)
const A188 = 'a188-supabase-cli-helper.test.mjs';
let coreUsers = 0;
for (const f of [...files].filter((f) => f.endsWith('.test.mjs') && f !== SELF).sort()) {
  const src = strip(readFileSync(join(ROOT, 'tests', f), 'utf8'));
  if (CORE.test(src) && f !== A188) {
    coreUsers++;
    ok(`${f} imports the unguarded core, so it gates itself with its own *_LIVE=1 switch`,
       OWN_SWITCH.test(src) && /skip:/.test(src));
  } else if (/\bCLI_CMD\b|\bCLI_PREFIX\b/.test(src)) {
    ok(`${f} uses the CLI helper, so the guard covers it`, GUARDED.test(src));
  }
}
ok('the self-gated core importers were found (or this check reads nothing)', coreUsers >= 5, `${coreUsers}`);
{
  // a188 may import the core because it runs no query: it must not hold the
  // command a query would be built from.
  const src = strip(readFileSync(join(ROOT, 'tests', A188), 'utf8'));
  ok('a188 imports the core but not the spawnable CLI_CMD / CLI_PREFIX',
     CORE.test(src) && !/\bCLI_CMD\b|\bCLI_PREFIX\b/.test(src));
}

// The checks above have teeth.
ok('the import check rejects a file with no guard', !GUARDED.test("import { x } from './_other.mjs';\nawait fetch(u);"));
ok('and accepts the side-effect form', GUARDED.test("import './_live-only.mjs';"));
ok('and the named-import form', GUARDED.test("import { CLI_CMD, CLI_PREFIX } from './_supabase-cli.mjs';"));
ok('and does not mistake the core for the guarded helper',
   !GUARDED.test("import { CLI_CMD, CLI_PREFIX } from './_supabase-cli-core.mjs';"));
ok('the own-switch check rejects a truthiness test',
   !OWN_SWITCH.test('const LIVE = !!process.env.A99_LIVE;') && OWN_SWITCH.test('const LIVE = process.env.A99_LIVE === "1";'));

// ----------------------------------- 4. the runners that mean it, and only they

const runner = (rel) => readFileSync(join(ROOT, 'scripts', rel), 'utf8');
const OPTS_IN = /process\.env\.FENCE_LIVE_TESTS\s*=\s*["']1["']/;
for (const rel of ['run-website-tests.mjs', 'whats-wrong.mjs', 'publish-release.mjs']) {
  ok(`scripts/${rel} (runs live tests on purpose) opts in`, OPTS_IN.test(strip(runner(rel))));
}
// The offline runner must NOT: its stage 2 relies on the sandbox, and an
// opt-in there would let a live test out the moment the sandbox failed to load.
for (const rel of ['run-offline-tests.mjs', 'run-pages-gates.mjs']) {
  ok(`scripts/${rel} (offline) does not opt in`, !/FENCE_LIVE_TESTS/.test(strip(runner(rel))));
}
// Stage 2 must ask to measure, or every declared-live file would come back
// "skipped, rc 0" and be counted as offline-safe from then on.
ok('the offline runner\'s stage 2 runs the sandbox with SANDBOX_MEASURE=1',
   /execFileSync\([^;]*'--import',\s*SANDBOX[^;]*SANDBOX_MEASURE:\s*'1'/.test(strip(runner('run-offline-tests.mjs'))));
ok('the offline runner classifies a file that imports the guard as live',
   /\['declared live',\s*\/_live-only\\\.mjs\/\]/.test(runner('run-offline-tests.mjs')));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
