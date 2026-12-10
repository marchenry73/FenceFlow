// a299: a test file whose code catches a TypeError/ReferenceError and only
// logs it (console.error) must FAIL, not pass.
//
// a24 (pass 51) and a15 (pass 52) were green for weeks over a missing stub,
// because the page/function code under test ended in
// `catch (e) { console.error(...) }`. Both were found by grepping a full-suite
// log by hand. scripts/sandbox/swallowed-errors.mjs turns that sweep into a
// rule: register.mjs (every sandboxed run, CI stage 2) and run-offline-tests'
// stage 1 preload it, and it fails the file unless the file declares the line
// with `// swallowed-error-expected: <regex>`.
//
// The probes below run in a temporary `tests/` folder, never the real one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SWALLOWED, declaredExpected, strayLines } from '../scripts/sandbox/swallowed-errors.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = pathToFileURL(join(ROOT, 'scripts', 'sandbox', 'swallowed-errors.mjs')).href;

const tmp = mkdtempSync(join(tmpdir(), 'a299-'));
const probeDir = join(tmp, 'tests');
mkdirSync(probeDir);
test.after(() => rmSync(tmp, { recursive: true, force: true }));

/** Writes `body` as a probe file and runs it under the guard alone. */
function runProbe(name, body, dir = probeDir) {
  const f = join(dir, name);
  writeFileSync(f, body, 'utf8');
  // The guard on its own (not register.mjs), so this test means the same
  // thing in a sandboxed run and in run-offline-tests' stage 1.
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.SWALLOWED_ERRORS_GUARD;
  return spawnSync(process.execPath, ['--import', GUARD, f], { encoding: 'utf8', env, timeout: 30_000 });
}

const SWALLOW = (msg) =>
  `import test from 'node:test';\n` +
  `test('green on its face', () => {\n` +
  `  try { ${msg} } catch (e) { console.error('save failed', e); }\n` +
  `});\n`;

test('a caught TypeError that is only logged fails the file', () => {
  const r = runProbe('typeerror.test.mjs', SWALLOW('undefined.insert();'));
  assert.notEqual(r.status, 0, 'the file must fail, though its one test passed');
  assert.match(r.stderr, /swallowed-errors: 1 console\.error line/);
  assert.match(r.stderr, /Cannot read properties of undefined/, 'the message names the swallowed error');
  assert.match(r.stderr, /swallowed-error-expected: <regex>/, 'and says how to declare a planted one');
});

test('a ReferenceError from a missing stub fails the file (the a24 shape)', () => {
  const r = runProbe('refererror.test.mjs', SWALLOW('renderCompanyLogo();'));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /renderCompanyLogo is not defined/);
});

test('a fake client missing a method fails the file (the a15 shape)', () => {
  const r = runProbe('notafunction.test.mjs',
    `import test from 'node:test';\n` +
    `test('approve', () => {\n` +
    `  const admin = { from: () => ({ select() {} }) };\n` +
    `  try { admin.from('x').insert({}); } catch (e) { console.error('could not record', e?.message); }\n` +
    `});\n`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /insert is not a function/);
});

test('a declared planted failure passes, and only the declared line is let through', () => {
  const ok = runProbe('declared.test.mjs',
    `// swallowed-error-expected: could not record:.*insert is not a function\n` +
    `import test from 'node:test';\n` +
    `test('planted', () => { console.error('could not record: admin.insert is not a function'); });\n`);
  assert.equal(ok.status, 0, ok.stderr);

  const other = runProbe('declared-other.test.mjs',
    `// swallowed-error-expected: could not record:.*insert is not a function\n` +
    `import test from 'node:test';\n` +
    `test('planted', () => {\n` +
    `  console.error('could not record: admin.insert is not a function');\n` +
    `  console.error('render failed: ReferenceError: fmtFeet is not defined');\n` +
    `});\n`);
  assert.notEqual(other.status, 0, 'an undeclared swallowed error still fails beside a declared one');
  assert.match(other.stderr, /swallowed-errors: 1 console\.error line/);
  assert.match(other.stderr, /fmtFeet is not defined/);
});

test('ordinary failure logs pass: a refused read is not a programming error', () => {
  const r = runProbe('ordinary.test.mjs',
    `import test from 'node:test';\n` +
    `test('db said no', () => {\n` +
    `  console.error('loadSettings failed:', new Error('permission denied for table companies'));\n` +
    `  console.error('quote-view: sender not configured');\n` +
    `});\n`);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /swallowed-errors:/);
});

test('a file that already fails keeps its own exit code', () => {
  const r = runProbe('already-red.test.mjs',
    `import test from 'node:test';\n` +
    `test('red', () => { console.error(new TypeError('x is not a function')); throw new Error('own failure'); });\n`);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /swallowed-errors:/);
});

test('only test files are guarded: a script a test spawns is left alone', () => {
  const scripts = join(tmp, 'scripts');
  mkdirSync(scripts, { recursive: true });
  const r = runProbe('tool.mjs', `console.error(new TypeError('expected by its caller')); \n`, scripts);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /swallowed-errors:/);
});

test('a declaration that is not a valid pattern fails the file, rather than declaring nothing', () => {
  const r = runProbe('bad-decl.test.mjs',
    `// swallowed-error-expected: (unclosed\n` +
    `import test from 'node:test';\n` +
    `test('quiet', () => {});\n`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /bad swallowed-error-expected pattern "\(unclosed"/);
});

test('the pattern helpers read declarations and pick strays', () => {
  const src = '// swallowed-error-expected: planted .* is not defined  \nconst x = 1;\n' +
              '  /* swallowed-error-expected: ^boom TypeError */\n' +
              ' * swallowed-error-expected: in a block comment\n' +
              "const s = 'see swallowed-error-expected: not a declaration';\n" +
              '// prose that mentions // swallowed-error-expected: also not one\n';
  const exp = declaredExpected(src);
  assert.deepEqual(exp.map(String), ['/planted .* is not defined/', '/^boom TypeError/', '/in a block comment/'],
    'only comments that open with the marker; trailing spaces and */ are not part of the pattern');
  assert.ok(exp[0].test('planted foo is not defined'));
  const lines = ['planted foo is not defined', 'real bar is not defined', 'network down'];
  assert.deepEqual(strayLines(lines, exp.slice(0, 1)), ['real bar is not defined']);
  assert.ok(SWALLOWED.some((re) => re.test("Cannot read properties of null (reading 'id')")));
  assert.ok(!SWALLOWED.some((re) => re.test('permission denied for table jobs')));
});

test('both runners load the guard', () => {
  const register = readFileSync(join(ROOT, 'scripts', 'sandbox', 'register.mjs'), 'utf8');
  assert.match(register, /^import '\.\/swallowed-errors\.mjs';/m, 'register.mjs (sandboxed runs, CI stage 2)');
  const runner = readFileSync(join(ROOT, 'scripts', 'run-offline-tests.mjs'), 'utf8');
  assert.match(runner, /SWALLOW_GUARD = pathToFileURL\(join\(ROOT, 'scripts', 'sandbox', 'swallowed-errors\.mjs'\)\)/);
  assert.match(runner, /execFileSync\(process\.execPath, \['--import', SWALLOW_GUARD, join\('tests', f\)\]/,
    'run-offline-tests stage 1');
});
