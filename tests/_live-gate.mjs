/**
 * The question tests/_live-only.mjs asks, without its side effect.
 *
 * _live-only.mjs refuses the WHOLE file. That is right for a file that is live
 * from top to bottom. A file that is mostly source checks with one live probe
 * (a166) would lose its offline checks too, so it imports this instead and
 * skips just the live tests:
 *
 *     import { LIVE_SKIP } from './_live-gate.mjs';
 *     test('LIVE: ...', { skip: LIVE_SKIP }, async () => { ... });
 *
 * See _live-only.mjs for why, and for when a live test is allowed through.
 */

export const OPT_IN = 'FENCE_LIVE_TESTS';

/** Set by scripts/run-offline-tests.mjs stage 2, and only there: "run the live
 *  tests inside the sandbox so I can see which ones reach for the world". It
 *  means nothing outside the sandbox (see measuring()). */
export const MEASURE = 'SANDBOX_MEASURE';

/** True only when the repo's sandbox preload is really in force: its marker is
 *  set AND fetch is its throwing stub. The marker alone is just an environment
 *  variable anyone can set. */
export function inSandbox() {
  if (process.env.SANDBOX_ACTIVE !== '1') return false;
  try {
    return typeof globalThis.fetch === 'function' &&
      /NO-NETWORK/.test(Function.prototype.toString.call(globalThis.fetch));
  } catch {
    return false;
  }
}

/** Stage 2's measurement run: inside the real sandbox AND asked to measure.
 *  A plain sandboxed run (`node --test --import ./scripts/sandbox/register.mjs
 *  "tests/*.test.mjs"`) is not one. There a live test can only fail with
 *  NO-NETWORK, and on 10 Dec 2026 ninety such failures made the total read
 *  red, which would have hidden a real failure among them. */
export function measuring() {
  return process.env[MEASURE] === '1' && inSandbox();
}

/** Exactly "1" opts in. "0", "false" and "" do not. */
export function liveAllowed() {
  return process.env[OPT_IN] === '1' || measuring();
}

/** For node:test's `skip` option: false when live calls are allowed, else the
 *  reason, which node:test prints beside the skipped test. */
export const LIVE_SKIP = liveAllowed()
  ? false
  : inSandbox()
    ? 'live (talks to the production project): not run inside the sandbox'
    : `live (talks to the production project): set ${OPT_IN}=1 to run it`;
