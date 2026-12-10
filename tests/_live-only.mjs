/**
 * A LIVE TEST RUNS ONLY WHEN SOMEONE MEANT IT TO.
 *
 * Import this FIRST in any test that talks to the live FenceFlow project (the
 * Supabase CLI, the live functions, the live site):
 *
 *     import './_live-only.mjs';
 *
 * tests/_supabase-cli.mjs already imports it, so every test that queries the
 * database through the CLI helper is covered without saying so. A file that is
 * mostly offline with one live probe should skip just that probe instead, with
 * LIVE_SKIP from _live-gate.mjs (a166 does).
 *
 * ## Why
 *
 * `node --test tests/` looks like "run the tests". It used to mean "run the
 * tests AND log in to the production database dozens of times, create leads
 * on the live site, and send real requests to the live functions". On 10 Dec
 * 2026 a night session did exactly that, twice, under a rule that said never to
 * touch a hosted service. The repeated pooler logins tripped Supabase's
 * ECIRCUITBREAKER and locked the owner out for a while. Nothing about the
 * command warned it would happen.
 *
 * scripts/run-offline-tests.mjs was already safe (CI uses it), but it is only
 * safe for people who know to use it. This makes the obvious command safe too:
 * without an explicit opt-in, a live test stops here, before its first query,
 * and says why.
 *
 * ## When a live test is allowed through
 *
 *   FENCE_LIVE_TESTS=1     the deliberate opt-in. scripts/run-website-tests.mjs,
 *                          scripts/whats-wrong.mjs and the live gates in
 *                          scripts/publish-release.mjs set it for the tests they
 *                          launch, so their behaviour is unchanged.
 *
 *   inside scripts/sandbox/  where fetch and every outbound command throw.
 *                          run-offline-tests.mjs (stage 2) runs live tests there
 *                          ON PURPOSE, to measure which ones really need the
 *                          world; refusing them would hide that measurement. The
 *                          sandbox is trusted only when it is actually in force:
 *                          its marker is set AND fetch is its throwing stub. The
 *                          marker alone is just an environment variable.
 *
 * ## How it refuses
 *
 * Exit code 2, which is this repo's shared "could not run at all" code
 * (scripts/whats-wrong.mjs reads it that way). Not 0: a live check that did not
 * run must never read as a live check that passed. The message names the file
 * and the exact way to run it on purpose.
 */

import { liveAllowed } from './_live-gate.mjs';

if (!liveAllowed()) {
  const file = (process.argv[1] || 'this test').replace(/^.*[\\/]/, '');
  console.error(
    `\nREFUSED ${file}: this test talks to the LIVE FenceFlow project, so it does not run by accident.\n` +
    `  Offline, safe, what CI runs:  node scripts/run-offline-tests.mjs\n` +
    `  Run this one on purpose:      FENCE_LIVE_TESTS=1 node tests/${file}\n` +
    `                                (PowerShell: $env:FENCE_LIVE_TESTS=1; node tests/${file})\n` +
    `  Run everything, live too:     node scripts/run-website-tests.mjs\n`);
  process.exit(2);
}
