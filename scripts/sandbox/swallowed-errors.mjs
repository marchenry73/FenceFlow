// Preload (`--import`) that fails a test FILE whose run logged a swallowed
// programming error through console.error.
//
// Why: page and edge-function code ends its failure paths in
// `catch (e) { console.error(...) }`. A test that drives that code with a
// stub missing one piece (`renderCompanyLogo is not defined`, a fake client
// with no `.insert`) never sees the throw: the catch eats it, one log line is
// printed, and the asserts that ran before it pass. a24 (pass 51) and a15
// (pass 52) were green that way for weeks, and both were found only by
// grepping a full-suite log by hand. This makes the next one fail its file.
//
// What counts: a console.error line naming a TypeError or ReferenceError, or
// saying "is not a function" / "is not defined" / "Cannot read properties of
// undefined|null". Those are bugs in the code or its stubs, never a planned
// outcome like "the database said no".
//
// Planted failures: a test that provokes one of these ON PURPOSE declares it
// in its own source, one line per expected message, as a regular expression:
//
//   // swallowed-error-expected: quote-view: could not record .* is not a function
//
// Only lines matching a declared pattern are let through, so the opt-out is
// as narrow as the planted failure and sits next to it.
//
// Scope: only the process running a tests/*.test.mjs file. Scripts a test
// spawns, and `node --test`'s own runner process, are left alone. Lines a test
// captures itself (tests/_console-errors.mjs swaps console.error out) never
// reach this hook; that test is already checking them.

import { readFileSync } from 'node:fs';
import { format } from 'node:util';

const file = process.argv[1] || '';
const IS_TEST_FILE = /[\\/]tests[\\/][^\\/]+\.test\.mjs$/.test(file);

export const SWALLOWED = [
  /\b(TypeError|ReferenceError)\b/,
  /\bis not a function\b/,
  /\bis not defined\b/,
  /\bCannot read propert(y|ies) of (undefined|null)\b/,
];

/**
 * The `swallowed-error-expected:` patterns declared in a test's source. Only
 * a comment that OPENS with the marker counts (`// …`, `/* … *\/`, ` * …`),
 * so prose or a string that mentions it is not read as a declaration.
 * Throws on a pattern that isn't a valid RegExp: a typo must not quietly
 * become "nothing declared".
 */
export function declaredExpected(src) {
  const out = [];
  const DECL = /^[ \t]*(?:\/\/|\/\*+|\*)[ \t]*swallowed-error-expected:[ \t]*(.+?)[ \t]*(?:\*\/)?[ \t]*$/gm;
  for (const m of src.matchAll(DECL)) {
    try { out.push(new RegExp(m[1])); }
    catch (e) { throw new Error(`bad swallowed-error-expected pattern ${JSON.stringify(m[1])}: ${e.message}`); }
  }
  return out;
}

/** The lines in `lines` that look swallowed and aren't declared. */
export function strayLines(lines, expected) {
  return lines.filter((l) => SWALLOWED.some((re) => re.test(l)) && !expected.some((re) => re.test(l)));
}

if (IS_TEST_FILE && process.env.SWALLOWED_ERRORS_GUARD !== 'off') {
  let expected = [];
  let badDecl = '';
  let src = '';
  try { src = readFileSync(file, 'utf8'); } catch { /* unreadable: no opt-outs */ }
  try { expected = declaredExpected(src); } catch (e) { badDecl = e.message; }

  const seen = [];
  const orig = console.error;
  console.error = function (...args) {
    const line = format(...args);
    if (SWALLOWED.some((re) => re.test(line))) seen.push(line);
    return orig.apply(this, args);
  };

  process.on('exit', (code) => {
    if (badDecl) {
      process.stderr.write(`\nswallowed-errors: ${badDecl}\n`);
      if (!code) process.exitCode = 1;
      return;
    }
    const strays = strayLines(seen, expected);
    if (!strays.length) return;
    const shown = strays.slice(0, 5).map((l) => '  ' + l.split('\n').slice(0, 4).join('\n    ')).join('\n');
    process.stderr.write(
      `\nswallowed-errors: ${strays.length} console.error line(s) in this file name a programming error ` +
      `that was caught and logged instead of failing the test:\n${shown}\n` +
      `A stub or fake is probably missing something. If the test causes this on purpose, ` +
      `declare it in the file:  // swallowed-error-expected: <regex>\n`);
    if (!code) process.exitCode = 1;
  });
}
