/**
 * THE SANDBOX THAT DECIDES WHICH TESTS ARE "LIVE" MUST ACTUALLY BLOCK.
 *
 * `scripts/run-offline-tests.mjs` used to decide, by reading each file's text,
 * whether a test needs the network. It is conservative on purpose, and the
 * cost of that was 67 tests that pass with no network at all and were skipped
 * anyway -- including `a221-the-offline-suite-is-honest`, the test written to
 * stop precisely this. a221 quotes the classifier's own regex, the classifier
 * matched its own pattern inside it, and the watchdog ended up behind the gate
 * it guards. The suite printed 238 of 238 and looked fine.
 *
 * So the question "does this test need the world?" is now MEASURED: the test
 * is run inside `scripts/sandbox/`, where every way out throws. If it passes
 * there, it reached nothing.
 *
 * That makes the sandbox load-bearing. A sandbox that quietly stopped blocking
 * would mark every live test "offline", put credential-dependent failures in
 * front of every push, and -- worse -- run live-database tests in CI. This
 * file is the check on the checker.
 *
 * WHY THE BLOCK IS A LOADER AND NOT A MONKEYPATCH
 * -----------------------------------------------
 * `import { spawnSync } from 'node:child_process'` binds to the builtin's
 * named export, snapshotted when its ESM facade is created. Reassigning
 * `cp.spawnSync` afterwards leaves that binding pointing at the real one. The
 * first version of this sandbox did exactly that and reported four live
 * database tests as "offline" -- it had already run two of them against the
 * live database before the hole was found. The assertions below pin the loader
 * approach, not the behaviour of one patched property.
 *
 *   node tests/a235-the-sandbox-cannot-be-talked-out-of-it.test.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SANDBOX = join(ROOT, 'scripts', 'sandbox', 'register.mjs');
const SB_URL = pathToFileURL(SANDBOX).href;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Run a throwaway script inside the sandbox and report what happened. */
function inSandbox(source) {
  const dir = mkdtempSync(join(tmpdir(), 'a235-'));
  const f = join(dir, 'probe.mjs');
  writeFileSync(f, source, 'utf8');
  try {
    const out = execFileSync(process.execPath, ['--import', SB_URL, f],
      { cwd: ROOT, stdio: 'pipe', encoding: 'utf8', timeout: 60_000 });
    return { rc: 0, out };
  } catch (e) {
    return { rc: e.status ?? -1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

/* ------------------------------------------------- it blocks the ways out */

{
  const r = inSandbox('await fetch("https://example.com");');
  ok('fetch is blocked', /NO-NETWORK/.test(r.out) && r.rc !== 0,
     `rc=${r.rc} out=${r.out.slice(0, 300)}`);
}

{
  // THE ONE THAT MATTERS: a NAMED import, which a monkeypatch cannot reach.
  const r = inSandbox(
    'import { spawnSync } from "node:child_process";\n' +
    'spawnSync("C:/anywhere/supabase.exe", ["db", "query", "select 1"]);\n');
  ok('a NAMED import of spawnSync is blocked too', /NO-NETWORK/.test(r.out),
     'this is the hole that ran two live-database tests before it was found. ' +
     `rc=${r.rc} out=${r.out.slice(0, 300)}`);
}

{
  const r = inSandbox(
    'import cp from "node:child_process";\n' +
    'cp.execFileSync("curl", ["https://example.com"]);\n');
  ok('curl is blocked', /NO-NETWORK/.test(r.out), r.out.slice(0, 300));
}

{
  // The real shape: npx fetching and running the pinned CLI.
  const r = inSandbox(
    'import { spawnSync } from "node:child_process";\n' +
    'spawnSync("npx", ["--no-install", "supabase@2.115.0", "db", "query"]);\n');
  ok('npx is blocked', /NO-NETWORK/.test(r.out), r.out.slice(0, 300));
}

{
  // Hidden one level down: cmd /c npx ...
  const r = inSandbox(
    'import { spawnSync } from "node:child_process";\n' +
    'spawnSync("cmd", ["/c", "npx", "supabase", "db", "query"]);\n');
  ok('an outbound command hidden in the arguments is blocked', /NO-NETWORK/.test(r.out),
     r.out.slice(0, 300));
}

/* ------------------------------------------- and it is not too wide */

{
  // If the sandbox blocked every child process it would mark offline tests
  // "live" -- the error it exists to find. Several offline tests spawn node.
  const r = inSandbox(
    'import { execFileSync } from "node:child_process";\n' +
    'const o = execFileSync(process.execPath, ["-e", "console.log(42)"], {encoding:"utf8"});\n' +
    'if (!/42/.test(o)) { console.error("no output"); process.exit(3); }\n' +
    'console.log("CHILD OK");\n');
  ok('a plain node child still runs', r.rc === 0 && /CHILD OK/.test(r.out),
     `rc=${r.rc} out=${r.out.slice(0, 300)}`);
}

{
  const r = inSandbox(
    'import { readFileSync } from "node:fs";\n' +
    // There is no package.json at the root of this repo -- it is an Android
    // project -- and the first version of this probe read one anyway and
    // reported the sandbox as blocking file reads. Read something that exists.
    'const s = readFileSync("scripts/sandbox/register.mjs", "utf8");\n' +
    'if (!s.length) process.exit(3);\n' +
    'console.log("READ OK");\n');
  ok('reading the repo still works', r.rc === 0 && /READ OK/.test(r.out),
     `a sandbox that blocked file reads would fail every test. rc=${r.rc}`);
}

{
  const r = inSandbox('console.log("localhost is fine"); globalThis.X = 1;');
  ok('an ordinary script runs clean', r.rc === 0, `rc=${r.rc} out=${r.out.slice(0, 200)}`);
}

/* ------------------------------------ the sandbox's own self-test is armed */

{
  const src = readFileSync(SANDBOX, 'utf8');
  ok('the sandbox refuses to vouch for a run where its blocks did not take',
     /process\.exit\(97\)/.test(src) && /ok !== 3/.test(src),
     'without this, a sandbox whose loader failed to register would report ' +
     'every live test as offline and the suite would go green on a lie');
  ok('and it checks it is not too wide', /tooWide/.test(src),
     'the "not too wide" half is what keeps an offline test from being ' +
     'misread as live');
  ok('the width probe spawns nothing',
     /__sandbox_width_probe__/.test(src) && !/execFileSync\(process\.execPath/.test(src),
     'an earlier version proved "not too wide" by spawning `node -e 0`, whose ' +
     'own preload ran this same control, which spawned another node. It forked ' +
     'without bound and had to be killed.');
  ok('children inherit the sandbox', /NODE_OPTIONS/.test(src),
     'otherwise a test spawns node and that child reaches the network freely');
  ok('and the inherited copy does not re-run the control',
     /SANDBOX_ACTIVE/.test(src),
     'the guard that stops the fork above');
}

{
  const loader = readFileSync(join(ROOT, 'scripts', 'sandbox', 'loader.mjs'), 'utf8');
  ok('the block is a resolve hook, not a property assignment',
     /export async function resolve/.test(loader) && /child_process/.test(loader),
     'a monkeypatch of the builtin object does not reach a named import');
  const shim = readFileSync(join(ROOT, 'scripts', 'sandbox', 'shim-child-process.mjs'), 'utf8');
  ok('the shim reaches the real builtin without going through the hook',
     /getBuiltinModule/.test(shim),
     'importing node:child_process from inside the shim would resolve to the ' +
     'shim itself');
  for (const fn of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
    ok(`the shim guards ${fn}`, new RegExp(`export const ${fn} = guard\\(`).test(shim),
       `an unguarded ${fn} is a way out that nothing stops`);
  }
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
