// Shared guard for tests that run real page or function code whose failure
// paths end in `catch (e) { console.error(...) }`.
//
// Such code can't fail a test by throwing, because the catch swallows it.
// A missing stub (`renderCompanyLogo is not defined`, a fake client with no
// `.insert`) then turns into one log line, and the asserts that ran before it
// still pass. a24 (pass 51) and a15 (pass 52) were both green that way.
//
// Use:
//   const { result, errors } = await captureConsoleErrors(() => handler(req));
//   assertOnlyExpectedErrors(errors, [/trigger secret is not set/], "approve");
//
// Tests in one file run one after another (node:test's default), so swapping
// console.error for the length of one call is safe.

import assert from "node:assert/strict";

/** Runs fn with console.error captured. Resolves to { result, errors }. */
export async function captureConsoleErrors(fn) {
  const errors = [];
  const orig = console.error;
  console.error = (...args) => { errors.push(args.map((a) => (a instanceof Error ? a.stack ?? String(a) : String(a))).join(" ")); };
  try {
    const result = await fn();
    return { result, errors };
  } finally {
    console.error = orig;
  }
}

// Node prints its own process warnings ("(node:1234) ExperimentalWarning: …",
// "(node:1234) [DEP0205] DeprecationWarning: …") through console.error, a
// tick after whatever triggered them, so they can land inside any capture.
// They are about the runtime, not the code under test.
const NODE_WARNING = /^\(node:\d+\) (\[[A-Z0-9]+\] )?\w*Warning: /;

/**
 * Fails unless every captured line matches one of `allowed` (RegExps).
 * Pass [] to require silence. The message lists the strays in full, so the
 * failure names the swallowed error instead of just counting it.
 */
export function assertOnlyExpectedErrors(errors, allowed = [], label = "") {
  const strays = errors.filter((line) => !NODE_WARNING.test(line) && !allowed.some((re) => re.test(line)));
  assert.deepEqual(
    strays, [],
    `${label ? label + ": " : ""}unexpected console.error (a swallowed failure?):\n  ${strays.join("\n  ")}`,
  );
}
