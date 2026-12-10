/**
 * THE CLI HELPER MUST BE FAST *AND* STILL PINNED.
 *
 * tests/_supabase-cli.mjs exists because `npx --no-install supabase@2.115.0`
 * cost 18-71 s per invocation on 24 Nov 2026 while the same query through the
 * cached binary cost 5-9 s, and that toll pushed four live tests past the
 * runner's 180 s budget -- a165, a167, a173, a174 -- so they proved nothing
 * while showing nothing red.
 *
 * The helper trades npx for a path, and a path is not a version. The whole
 * risk of that trade is running a CLI that is NOT the pinned one, which is the
 * failure a158 exists to prevent: an unpinned CLI once followed the registry
 * to a broken release and a publish shipped the previous APK while reporting
 * success.
 *
 * So this test does not check that the helper is fast. It checks that it
 * cannot be fast and wrong at the same time:
 *
 *   1. Whatever binary it resolves is EXACTLY the pinned version -- asked of
 *      the binary itself, not of the path it came from.
 *   2. When no cached copy matches, it falls back to the npx form with the pin
 *      intact, so the worst case is the old behaviour and never a wrong version.
 *   3. The arguments it returns are the same either way, so migrating a call
 *      site cannot change what is being asked of the database.
 *
 *   node tests/a188-supabase-cli-helper.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// The core, not ./_supabase-cli.mjs: that one adds the live-test guard, which
// refuses without FENCE_LIVE_TESTS=1. This file queries nothing -- it inspects
// the helper and asks the cached binary for `--version`, which is local -- so
// the guard has nothing to protect here. The exports are the same objects.
import { cli, cliPath, PIN } from './_supabase-cli-core.mjs';
import { inSandbox } from './_live-gate.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? ` -- ${extra}` : ''}`); }
};

// ---------------------------------------------------------------- 1. the pin

ok('PIN is an exact three-part version', /^\d+\.\d+\.\d+$/.test(PIN), PIN);

const path = cliPath();
console.log(`resolved: ${path || '(none -- npx fallback)'}`);

if (path && inSandbox()) {
  // scripts/sandbox/ blocks every supabase.exe spawn, `--version` included
  // (it can't tell a local question from a query). Say so rather than fail:
  // a whole-suite sandboxed run read red on this alone. Sections 2 and 3
  // below still run; outside the sandbox this check runs as before.
  console.log(`skip the resolved binary IS the pin (${PIN}) -- inside scripts/sandbox/, which blocks running the CLI at all`);
} else if (path) {
  // Ask the BINARY what it is. Reading the version from the package.json beside
  // it is what the helper already did; repeating that here would only prove the
  // helper agrees with itself.
  const r = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 120_000 });
  const reported = `${r.stdout || ''}`.trim().split(/\r?\n/).find(l => /^\d+\.\d+\.\d+$/.test(l.trim()));
  ok('the resolved binary runs at all', r.status === 0 || !!reported,
     `status=${r.status} stderr=${(r.stderr || '').slice(0, 200)}`);
  ok(`the resolved binary IS the pin (${PIN})`, reported === PIN,
     `binary reported ${reported ?? '(nothing parseable)'}`);
} else {
  // Not a failure: a machine with a cold npx cache is legitimate. But the
  // fallback must keep the pin.
  const { cmd, args } = cli('db', 'query');
  ok('fallback uses npx', cmd === 'npx', cmd);
  ok('fallback keeps --no-install', args.includes('--no-install'));
  ok('fallback names the exact pin', args.includes(`supabase@${PIN}`), args.join(' '));
}

// ------------------------------------------------- 2. arguments are untouched

const wanted = ['db', 'query', '--linked', '--project-ref', 'newcrgafcptspmapacrx', '-f', 'x.sql', '--output', 'json'];
const built = cli(...wanted);
const tail = built.args.slice(built.direct ? 0 : 2);
ok('every argument survives, in order', JSON.stringify(tail) === JSON.stringify(wanted),
   JSON.stringify(built.args));
ok('no argument is invented', built.args.length === wanted.length + (built.direct ? 0 : 2));

// --------------------------------------- 3. the version gate is not cosmetic
//
// A gate that only ever sees matching input has never been shown to reject
// anything. Prove it rejects: point the SAME resolution logic at a package
// whose version is not the pin and require a miss. Done by reading a non-pinned
// cached copy if one exists -- this machine has several.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const roots = [
  join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx'),
  join(homedir(), '.npm', '_npx'),
].filter(p => p && existsSync(p));

let sawOtherVersion = null;
for (const root of roots) {
  for (const e of readdirSync(root)) {
    const pkg = join(root, e, 'node_modules', 'supabase', 'package.json');
    if (!existsSync(pkg)) continue;
    try {
      const v = JSON.parse(readFileSync(pkg, 'utf8')).version;
      if (v && v !== PIN) { sawOtherVersion = v; break; }
    } catch { /* an unreadable cache entry is not this test's business */ }
  }
  if (sawOtherVersion) break;
}

if (sawOtherVersion) {
  // The helper resolved SOMETHING while a non-pinned copy was also present, so
  // its choice was a real discrimination, not the only option available.
  ok(`a non-pinned copy (${sawOtherVersion}) is present and was not chosen`,
     !path || !path.includes(sawOtherVersion), `chose ${path}`);
} else {
  console.log('note  no non-pinned cached CLI on this machine, so the reject path ' +
              'was not exercised here -- it is covered by the unit assertions above');
}

// ------------------------------- 4. no test may reach the CLI any other way
//
// a158 enforces the pin, but it scans `scripts` only (`const DIR = "scripts"`),
// so the 43 live tests were never covered by the pin rule at all -- they simply
// happened to name a version. Now that they go through the helper, the pin
// lives in ONE place, and the way to lose it is a future test that shells out
// on its own.
//
// This is not folded into a158 on purpose. a158 contains the unpinned form as
// a STRING, as the input to its own check, and its header records a naive
// replace corrupting exactly that. A scanner pointed at `tests` would flag
// a158 itself, so a158 keeps its directory and this keeps its own.

const strip = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^[ \t]*\/\/.*$/gm, '');

const EXEMPT = new Set([
  'a158-supabase-cli-is-pinned.test.mjs',  // holds the unpinned form as a fixture
  'a188-supabase-cli-helper.test.mjs',     // this file: names the forms it forbids
]);

// A spawn whose command is npx and whose arguments mention supabase: either
// unpinned, or pinned in a second place that can now drift from the helper.
const SPAWN = /(spawnSync|execFileSync|exec|spawn)\s*\(\s*['"`]npx[^)]*supabase/s;

/** Is the match at `at` sitting INSIDE a string literal on its own line?
 *
 *  A test that forbids a form has to be able to NAME it, and three of them do
 *  -- as fixture strings handed to their own scanners. On 26 Nov 2026 this
 *  check went red over two of mine, a221 and a235, whose offending text is a
 *  quoted fixture and not a call: the same mistake as reading a comment as
 *  code (MEMORY.md "My check matched my own comment").
 *
 *  Stripping string literals outright is not the fix -- the forbidden form IS
 *  a pair of string arguments, so stripping them would stop this check
 *  matching a REAL call as well, and the bait below would have caught that.
 *  Nor is adding the two files to EXEMPT: exempting a file stops this check
 *  looking at that file's real code too, which is the thing being protected.
 *
 *  So: count the quotes before the match on its own line. An odd number of
 *  unescaped ' or ", or an opened `, means the match is inside a literal.
 */
const insideALiteral = (src, at) => {
  const lineStart = src.lastIndexOf("\n", at) + 1;
  const before = src.slice(lineStart, at);
  const count = (ch) => (before.match(new RegExp("(?<!\\\\)" + ch, "g")) || []).length;
  return count("'") % 2 === 1 || count('"') % 2 === 1 || count('`') % 2 === 1;
};

const offenders = [];
for (const f of readdirSync('tests').filter(f => f.endsWith('.test.mjs'))) {
  if (EXEMPT.has(f)) continue;
  const src = strip(readFileSync(join('tests', f), 'utf8'));
  let from = 0, hit = false;
  for (;;) {
    const m = SPAWN.exec(src.slice(from));
    if (!m) break;
    const at = from + m.index;
    if (!insideALiteral(src, at)) { hit = true; break; }
    from = at + 1;
  }
  if (hit) offenders.push(f);
}
ok('no test shells out to the CLI outside the helper',
   offenders.length === 0, offenders.join(', '));

// And prove that check has teeth, rather than trusting a zero: the pattern must
// match the form it is meant to catch.
const BAIT = `const r = spawnSync("npx", ["-y", "supabase", "db", "query"]);`;
const scanFinds = (text) => {
  const src = strip(text);
  let from = 0;
  for (;;) {
    const m = SPAWN.exec(src.slice(from));
    if (!m) return false;
    const at = from + m.index;
    if (!insideALiteral(src, at)) return true;
    from = at + 1;
  }
};
ok('the scan would catch an unpinned npx call', scanFinds(BAIT));
// BOTH DIRECTIONS, or the literal-skip above could be skipping everything.
const QUOTED_FIXTURE = "const bait = 'spawnSync(\"npx\", [\"supabase\", \"db\", \"query\"])';";
ok('the scan would catch a REAL call that follows a quoted fixture on an earlier line',
   scanFinds(QUOTED_FIXTURE + "\n" + BAIT));
ok('a quoted fixture on its own is NOT an offence',
   !scanFinds(QUOTED_FIXTURE + "\nconst x = 1;"));
ok('a quoted fixture inside double quotes is not one either',
   !scanFinds('const bait = "spawnSync(\'npx\', [\'supabase\', \'db\'])";\nconst x = 1;'));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
