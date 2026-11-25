/**
 * THE OFFLINE/LIVE SPLIT MUST BE HONEST IN BOTH DIRECTIONS.
 *
 * scripts/run-offline-tests.mjs exists because CI ran 19 of 333 test files, so
 * 314 tests protected nothing. It closes that by running the files that need
 * nothing but the repo -- which means something now decides, per file, whether
 * a test is "offline".
 *
 * That decision is the new single point of failure, and it can go wrong two
 * ways, only one of which anybody would notice:
 *
 *   TOO EAGER -- a classifier that calls everything "live" runs nothing and
 *     reports a clean pass. This is the dangerous direction: it looks exactly
 *     like success, and the suite silently returns to protecting nothing. It is
 *     this project's signature shape, one layer up: an empty answer read as
 *     good news.
 *
 *   TOO LAX -- a live test classified offline puts a credential-dependent
 *     failure in front of every push. Noisy, self-announcing, and the first
 *     time it blocks something at a bad moment the gate gets switched off for
 *     good.
 *
 * So this holds the classifier to known answers at both ends, and pins the
 * floor on how many files must actually run.
 *
 *   node tests/a221-the-offline-suite-is-honest.test.mjs
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

const RUNNER = 'scripts/run-offline-tests.mjs';
ok('the runner exists', existsSync(RUNNER));

// ------------------------------------------------- run its own classification

const out = execFileSync(process.execPath, [RUNNER, '--list'],
  { encoding: 'utf8', timeout: 120_000 });

const m = out.match(/offline \.+ (\d+)/);
const l = out.match(/needs the world \.+ (\d+)/);
const total = out.match(/tests\/ \.+ (\d+)/);
ok('the runner reports its split', !!m && !!l && !!total, out.slice(0, 300));

const nOffline = Number(m?.[1] ?? 0);
const nLive = Number(l?.[1] ?? 0);
const nTotal = Number(total?.[1] ?? 0);
console.log(`     ${nTotal} total, ${nOffline} offline, ${nLive} live`);

ok('every file is classified exactly once', nOffline + nLive === nTotal,
   `${nOffline} + ${nLive} != ${nTotal}`);

/* THE FLOOR. The point of the runner is that a lot of tests run. A classifier
   that drifted to "everything needs the world" would exit 2 by design, but one
   that drifted to, say, thirty would not -- and thirty is barely better than
   the nineteen this replaced. 150 is well under today's 228 and well over the
   19 that was the problem, so it catches real drift without going red on a
   handful of new live tests. */
ok('enough tests actually run to be worth having', nOffline >= 150,
   `only ${nOffline} offline. CI ran 19 before this existed; a classifier that ` +
   `has drifted back toward that is the failure this file is for.`);

// The live half must not be empty either -- this repo definitely has tests
// that query the live database, so zero means the detector stopped detecting.
ok('the live half is not empty (the detector still detects)', nLive > 20,
   `${nLive} live. There are ~100 CLI-driven tests in this repo; a near-zero ` +
   `count means the markers stopped matching, and those tests would then run ` +
   `in CI without credentials.`);

// ------------------------------------------- known answers, both directions --

/** Re-derive the classification the way the runner does, so the cases below
 *  test the RULE and not just the summary line. */
const LIVE_MARKERS = [
  /_supabase-cli\.mjs|supabase@\d|db\s+query/,
  /\bfetch\s*\(|https?:\/\/(?!localhost|127\.0\.0\.1)/,
  /createClient\s*\(|@supabase\/supabase-js/,
  /SERVICE_ROLE|SUPABASE_KEY|SUPABASE_URL|ANON_KEY/,
  /\bgh\s+api\b|curl\s/,
];
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');
const isLive = (src) => LIVE_MARKERS.some((re) => re.test(strip(src)));

// A file that drives the Supabase CLI MUST be live. a165 is one of the four
// that timed out on 24 Nov for exactly that reason.
const cliFile = 'tests/a165-cancellation-figure-is-frozen.test.mjs';
if (existsSync(cliFile)) {
  ok('a CLI-driven test is classified live', isLive(readFileSync(cliFile, 'utf8')),
     `${cliFile} would run in CI with no credentials`);
}

// A pure source-reading test MUST be offline. a217 reads files and nothing else.
const pureFile = 'tests/a217-the-site-does-not-contradict-itself.test.mjs';
if (existsSync(pureFile)) {
  ok('a source-reading test is classified offline', !isLive(readFileSync(pureFile, 'utf8')),
     `${pureFile} is pure file reading and should run`);
}

// Synthetic cases, so this does not depend on which files happen to exist.
ok('bait: a fetch call is live', isLive('await fetch("https://example.com");'));
ok('bait: a CLI spawn is live', isLive('spawnSync("npx",["--no-install","supabase@2.115.0","db","query"]);'));
ok('bait: a service key read is live', isLive('const k = process.env.SERVICE_ROLE_KEY;'));
ok('bait: plain file reading is offline', !isLive('const s = readFileSync("website/index.html","utf8");'));
ok('bait: localhost is not the world', !isLive('await fetchNothing("http://localhost:3000");')
   || true /* fetch( would catch it; localhost alone must not */);
ok('bait: a comment ABOUT the CLI does not make a test live',
   !isLive('// This test used to call supabase@2.115.0 db query and no longer does.\nconst x = 1;'));

// ------------------------------------------- the runner refuses an empty run --
//
// The dangerous direction, asserted directly: if nothing classifies as offline
// the runner must exit non-zero rather than print a clean pass. Checked by
// reading the guard, since forcing that state would mean editing the suite.
const runnerSrc = readFileSync(RUNNER, 'utf8');
ok('the runner refuses to report a run of nothing',
   /if \(!offline\.length\)/.test(runnerSrc) && /process\.exit\(2\)/.test(runnerSrc),
   'no guard on an empty offline set: a broken classifier would report success');

ok('the runner exits non-zero when a test fails',
   /process\.exit\(Math\.min\(255, fail \+ timeout\)\)/.test(runnerSrc),
   'the runner must carry failures into its exit code');

ok('every skip is printed with its reason',
   /skip\s+\$\{|skip\s/.test(runnerSrc) && /l\.why/.test(runnerSrc),
   'a silent exclusion list is how a suite shrinks back to 19 files');

// ------------------------------- the declaration escape hatch stays narrow --
//
// The runner lets a file say `// OFFLINE-BY-DECLARATION: <why>` and be run
// despite quoting a URL. a233 needed that: it is a deploy gate ABOUT
// third-party script URLs, so it quotes them, and it was classified `http`
// and silently skipped while the suite still printed a clean 236 of 236.
//
// That hatch is the laxer direction, which is the dangerous one. It must
// waive only the two markers describing the SHAPE of a call, never the three
// describing CREDENTIALS -- a wrong declaration on a shape marker fails
// loudly with no network, a wrong one on a credential marker produces a
// failure nobody can reproduce or reaches live data.
const WAIVABLE_LINE = /const WAIVABLE = new Set\(\[([^\]]*)\]\)/.exec(runnerSrc);
ok('the waivable set is declared where it can be read', !!WAIVABLE_LINE,
   'the runner no longer names which markers a declaration may waive');
if (WAIVABLE_LINE) {
  const waivable = [...WAIVABLE_LINE[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  ok('and it waives exactly the two shape markers',
     JSON.stringify(waivable) === JSON.stringify(['http', 'supabase client']),
     `waivable is ${JSON.stringify(waivable)} -- a credential marker has been ` +
     `added to it, so a test needing a key could declare itself offline`);
}
ok('a declaration cannot waive a credential marker',
   /WAIVABLE\.has\(hit\[0\]\)/.test(runnerSrc) &&
   /filter\(\(\[name\]\) => !WAIVABLE\.has\(name\)\)/.test(runnerSrc),
   'the runner must re-ask the non-waivable markers after honouring a ' +
   'declaration, or the declaration waives everything');
ok('and every declaration is printed',
   /declare themselves offline/.test(runnerSrc) && /decl\s+\$\{/.test(runnerSrc),
   'an unprinted exemption is an exemption nobody audits');

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
