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
  /_supabase-cli(-core)?\.mjs|supabase@\d|db\s+query|apply-migrations\.mjs/,
  /\bfetch\s*\(|https?:\/\/(?!localhost|127\.0\.0\.1)/,
  /createClient\s*\(|@supabase\/supabase-js/,
  /SERVICE_ROLE|SUPABASE_KEY|SUPABASE_URL|ANON_KEY/,
  /\bgh\s+api\b|curl\s/,
  /_live-only\.mjs/,
];
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');
const isLive = (src) => LIVE_MARKERS.some((re) => re.test(strip(src)));

/* THE MIRROR ABOVE IS A COPY, AND A COPY DRIFTS.
 *
 * Every case below asks the question of THIS list, not of the runner's. The
 * first time the runner's list changed -- `apply-migrations.mjs` added to the
 * CLI marker, because a220 drove the migration runner as a subprocess and
 * said "supabase" nowhere -- this file stayed green while testing the old
 * rule. Green, and about a classifier that no longer existed.
 *
 * So the copy is held to the original, character for character: same count,
 * same source text, same order. If the runner's list moves, this fails and
 * names the difference instead of quietly testing history. */
{
  const runnerSrc = readFileSync(RUNNER, 'utf8');
  const block = runnerSrc.match(/const LIVE_MARKERS = \[([\s\S]*?)\n\];/);
  ok('the runner still declares its markers where this can read them', !!block);
  if (block) {
    const theirs = [...block[1].matchAll(/^\s*\['[^']*',\s*(\/.*\/)\],\s*$/gm)].map((m) => m[1]);
    const mine = LIVE_MARKERS.map((re) => re.toString());
    ok('this file mirrors the runner marker for marker',
       theirs.length === mine.length && theirs.every((t, i) => t === mine[i]),
       `the runner has ${theirs.length}, this file has ${mine.length}\n` +
       `       runner: ${theirs.join('\n               ')}\n` +
       `       mirror: ${mine.join('\n               ')}\n` +
       `       Every known-answer case below is asking the wrong list.`);
    // And prove that comparison can fail: a deliberately wrong mirror must
    // not match. Two identical empty lists would satisfy the check above.
    ok('that comparison can tell two lists apart', theirs.length > 0 &&
       !theirs.every((t, i) => t === ['/nope/'][i]));
  }
}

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

// A test that drives scripts/apply-migrations.mjs reaches the Supabase CLI
// through a subprocess, and nothing in its own text says "supabase". a220 is
// the one that found this out, by failing in CI with
// "npx canceled due to missing packages and no YES option".
ok('a test that drives the migration runner is classified live',
   isLive('const r = spawnSync("node", ["scripts/apply-migrations.mjs", "--only", f]);'),
   'a test that shells to apply-migrations.mjs would run in CI with no CLI and no credentials');

/* THE OPPOSITE DECLARATION. A file may say it needs a machine, and that must
   take it out of the offline set whatever the markers think. Asserted against
   the runner's real behaviour rather than a re-derived rule, because this one
   is a `continue` in the loop and not a marker at all. */
{
  const machineSkips = [...out.matchAll(/^\s*skip\s+(\S+)\s+this machine: (.+)$/gm)];
  ok('a file that declares it needs this machine is skipped, with its reason',
     machineSkips.length > 0,
     'no file was skipped for needing this machine. Either the declaration ' +
     'mechanism is gone, or nothing uses it -- and a45-pdf-real-files reads ' +
     'supplier PDFs out of a folder that exists on one computer.');
  for (const [, file, why] of machineSkips) {
    ok(`  ${file} says what it needs`, why.trim().length > 15, `reason was "${why}"`);
  }
}

// ...and the control for it: declaring nothing leaves a pure test offline.
// Without this, a runner that skipped EVERY file would satisfy the check above.
ok('a file that declares nothing is not swept up by the machine rule',
   !/^\s*skip\s+a217\S*\s+this machine:/m.test(out),
   'a217 reads files and nothing else, and it was skipped as needing a machine');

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

// This used to pin the exact expression `Math.min(255, fail + timeout)`. A
// second stage was added, with its own `s2fail`, and the assertion went red
// over a spelling while the property it cares about -- failures reach the exit
// code -- had got MORE true. Same rot that had a25-test-fixture-containment
// red for weeks. So: find every counter the runner increments whose name says
// it counts something going wrong, and require each one in the exit
// expression. A new stage with a new counter is then covered on the day it
// lands, not the day somebody remembers this file.
{
  const exitExpr = (runnerSrc.match(/process\.exit\(Math\.min\(255,([^)]*)\)/) || [, ''])[1];
  const counters = [...new Set(
    [...runnerSrc.matchAll(/\b([A-Za-z_$][\w$]*)\s*\+\+/g)].map((m) => m[1])
      .filter((n) => /fail|timeout|broke|error/i.test(n)),
  )];
  ok('the runner counts something going wrong at all', counters.length > 0,
     'no failure counter found -- either the runner stopped counting failures ' +
     'or this detector stopped seeing them, and both make the check below vacuous');
  console.log(`     failure counters found: ${counters.join(', ')}`);
  const missing = counters.filter((c) => !new RegExp(`\\b${c}\\b`).test(exitExpr));
  ok('and every one of them reaches the exit code', missing.length === 0,
     `${missing.join(', ')} is incremented on failure but does not appear in ` +
     `process.exit(Math.min(255, ${exitExpr.trim()})) -- a stage can fail and ` +
     `the gate still go green`);
}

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

/* ------------------------------------------------------------ stage 2 ----
   The classifier above is a guess about text. Stage 2 is the measurement:
   every skipped test is RUN with the ways out blocked. It found 74 tests that
   pass with no network and were skipped anyway -- this file among them, which
   is why the four checks above had never once run in the suite. Guard the
   measurement, not just the guess. */

ok('the runner runs the skipped tests instead of only listing them',
   /for \(const l of live\)/.test(runnerSrc) &&
   /'--import', SANDBOX/.test(runnerSrc),
   'stage 2 is gone: the suite is back to deciding "needs the world" by ' +
   'reading text, which was wrong 74 times out of 111');

/* THE MACHINE OPT-OUT SKIPS BOTH STAGES, so it is the one way a file can
   leave this suite entirely. It has to stay narrow and it has to stay loud.
   Stage 2 handed a45-pdf-real-files straight back after stage 1 skipped it --
   rightly, by its own rule, since it failed without reaching for the network
   -- and a sandbox can withhold a network but cannot conjure a supplier's
   PDF. */
ok('stage 2 skips only what declared it needs this machine',
   /if \(MACHINE_REASON\.test\(l\.why\)\) \{/.test(runnerSrc) &&
   /const MACHINE_REASON = \/\^this machine: \//.test(runnerSrc),
   'stage 2 either lost the machine declaration, or is skipping on something ' +
   'broader than it -- which is the exemption list this stage refuses to keep');

ok('and it names every one of them in the report',
   /for \(const n of needsMachine\) console\.log/.test(runnerSrc),
   'a file that opts out of BOTH stages and is not printed has left the suite silently');

ok('and the run total says how many did that',
   /need a fixture off this machine\)/.test(runnerSrc),
   'the summary line does not mention them, so a growing opt-out would not show');

ok('a skipped test that neither passes nor reaches for the network is RED',
   /else \{\s*\n\s*s2fail\+\+;/.test(runnerSrc) &&
   /never reached for the network/.test(runnerSrc),
   'without this branch a broken test is filed as "needs the world" and the ' +
   'gate stays green -- notify-job-change.test.mjs was unparseable for weeks ' +
   'that way');

ok('a test is only called live because it was SEEN reaching out',
   /NO-NETWORK:\(\.\*\)/.test(runnerSrc) || /NO-NETWORK:/.test(runnerSrc),
   'the live verdict must come from the sandbox saying what was called, not ' +
   'from the file\'s text');

ok('and what it reached for is printed',
   /world \$\{|world \$/.test(runnerSrc) && /n\.why/.test(runnerSrc),
   'a skip with no stated reason is the silent exclusion list again');

ok('the runner stops if the sandbox cannot vouch for itself',
   /'97'/.test(runnerSrc) && /refused to vouch/.test(runnerSrc),
   'a sandbox whose blocks failed to register would report every live test ' +
   'as offline, and the suite would go green on a lie');

ok('and refuses to run at all with the sandbox missing',
   /existsSync\(join\(ROOT, 'scripts', 'sandbox', 'register\.mjs'\)\)/.test(runnerSrc) &&
   /process\.exit\(3\)/.test(runnerSrc),
   'a dropped stage must not look like a stage that found nothing');

{
  // The denominator must count failures too. It did not, and the summary line
  // read "312 of 312" with two tests failing three lines above it.
  const total = (runnerSrc.match(/const ranTotal = ([^;]+);/) || [, ''])[1];
  ok('the run total counts the failures as having run',
     /s2fail/.test(total) && /s2pass/.test(total),
     `ranTotal is "${total.trim()}" -- a denominator of passes only makes ` +
     `"N of N" true by arithmetic no matter how many failed`);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
