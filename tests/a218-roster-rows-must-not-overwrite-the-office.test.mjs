/**
 * TWO SYNC GUARDS THAT ASK THE WRONG QUESTION.
 *
 * ## 1. pushEmployees is guarded by the job-money scope, not the pay scope
 *
 * The danger is written in pushEmployees' own comment: "Its local copy may have
 * come from the roster, which carries no rates, so pushing it writes zeros over
 * the office's figures." And pullEmployees records the incident -- "A real
 * hourly rate on this database went from 25 to 0 that way."
 *
 * But what decides whether this phone's copy came from the roster is
 * `employeePayScope`, not `scope`. pullEmployees:3780 is literally
 * `val fromRoster = !maySeePay`, with `maySeePay = employeePayScope == ALLOWED`.
 *
 * The push pass called `pushEmployees(repository, companyId, scope)` -- the JOB
 * money scope -- while its sibling on the next line correctly passed
 * `employeePayScope` to pushTimeEntries. So a phone allowed to see job money
 * but NOT employee pay holds roster rows with no rates and was cleared to push
 * them over the office's figures: exactly the 25-to-0 case the guard was
 * written for, let through by the guard.
 *
 * ## 2. The roster pull resets can_clock_in to true
 *
 * In the same assignment block, `phone`, `email`, `notes` and `profileId` are
 * each written `if (rosterRow) existing.X else row.X`, because a roster row
 * does not carry them and overwriting a real value with a default is a loss.
 * `canClockIn` was assigned unconditionally from `row.canClockIn`. A roster row
 * carries no can_clock_in, so it arrives false-y and defaults back to allowed.
 *
 * Effect: the owner switches someone's clock-in off, the next roster pull on
 * any crew phone turns it back on, and he gets hours from someone he had
 * stopped. It is the same shape as the rate overwrite -- a default written over
 * a decision.
 *
 *   node tests/a218-roster-rows-must-not-overwrite-the-office.test.mjs
 */
import { readFileSync } from 'node:fs';

const SRC = 'app/src/main/java/com/fenceestimator/app/cloud/EntitySync.kt';
const src = readFileSync(SRC, 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Kotlin with comments blanked, newlines kept, so a comment that quotes the
 *  old call cannot satisfy or trip any assertion below. */
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');

ok('the file is still the one being guarded',
   /private suspend fun pushEmployees/.test(code) && /private suspend fun pullEmployees/.test(code),
   'pushEmployees / pullEmployees not found -- renamed?');

// ------------------------------------------------- 1. the push's scope ------

const pushCall = code.split(/\r?\n/).find(l => /step\("employees"\)/.test(l)) || '';
ok('the employees push step exists', !!pushCall.trim(), 'no step("employees") line');

ok('pushEmployees is handed the EMPLOYEE PAY scope',
   /pushEmployees\([^)]*employeePayScope/.test(pushCall),
   `${pushCall.trim()}\n       ` +
   'This is the job-money scope. Whether this phone holds roster rows with no ' +
   'rates is decided by employeePayScope (pullEmployees: `val fromRoster = ' +
   '!maySeePay`), so guarding on `scope` lets the 25-to-0 overwrite through ' +
   'the very guard written to stop it.');

// The sibling must stay as it is -- it is the model being copied.
const timeCall = code.split(/\r?\n/).find(l => /step\("time entries"\)/.test(l)) || '';
ok('the time-entries push still uses the pay scope',
   /pushTimeEntries\([^)]*employeePayScope/.test(timeCall), timeCall.trim());

// And the guard inside must still demand ALLOWED, not merely "not denied".
const pushBody = code.slice(code.indexOf('private suspend fun pushEmployees'));
ok('pushEmployees still refuses anything but ALLOWED',
   /!=\s*MoneyScope\.ALLOWED\)\s*return 0/.test(pushBody.slice(0, 900)),
   pushBody.slice(0, 400));

// -------------------------------------------- 2. the roster pull's default --

/* There are TWO canClockIn assignments in pullEmployees and only one is the
   bug, so this anchors on the right one rather than on the first match.

     - the INSERT path (`existing == null` -> `Employee(...)`) writes
       `canClockIn = row.canClockIn` CORRECTLY: there is no local value to
       preserve, so nothing can be overwritten.
     - the UPDATE path (`existing.copy(...)`) is the one that matters, and it
       is where phone/email/notes already guard against a roster row.

   The first version of this test used indexOf('canClockIn = '), landed on the
   insert path, and reported phone/email/notes as unguarded when they are
   guarded six lines above the real site -- three false accusations from one
   careless anchor. */
const assign = (() => {
  // Anchor inside pullEmployees first: `existing.copy(` appears a dozen times
  // across this file (materials, jobs, runs...), and the bare first match is
  // in pullMaterialItems, hundreds of lines away.
  const fn = code.indexOf('private suspend fun pullEmployees');
  if (fn < 0) return '';
  const body = code.slice(fn, fn + 6000);
  const i = body.indexOf('existing.copy(');
  return i < 0 ? '' : body.slice(i, i + 1200);
})();
ok('found the roster UPDATE block (existing.copy)', /canClockIn/.test(assign),
   'existing.copy(...) block not found, or no longer assigns canClockIn');

ok('canClockIn is not overwritten by a roster row',
   /canClockIn = if \(rosterRow\) existing\.canClockIn else row\.canClockIn/.test(assign),
   (code.split(/\r?\n/).find(l => /canClockIn = /.test(l)) || '').trim() +
   '\n       A roster row carries no can_clock_in, so this writes the default ' +
   'back over the owner\'s decision and he gets hours from someone he stopped.');

// The siblings prove the shape is the house pattern, not an invention.
for (const f of ['phone', 'email', 'notes']) {
  ok(`${f} still guards against a roster row (the pattern being followed)`,
     new RegExp(`${f} = if \\(rosterRow\\) existing\\.${f} else row\\.${f}`).test(assign));
}

// isActive must NOT be guarded: someone let go on one phone must be let go
// everywhere. Asserting this stops a careless sweep from "fixing" it too.
ok('isActive is deliberately NOT guarded',
   /isActive = row\.isActive/.test(assign),
   'isActive became roster-guarded: letting someone go would stop propagating');

// ------------------------------------------------------------- teeth -------

const BAIT_PUSH = '            step("employees")      { pushEmployees(repository, companyId, scope) }';
ok('the scan would catch the job-money scope being passed',
   !/pushEmployees\([^)]*employeePayScope/.test(BAIT_PUSH));

const BAIT_CLOCK = '                    canClockIn = row.canClockIn,';
ok('the scan would catch an unguarded canClockIn',
   !/canClockIn = if \(rosterRow\)/.test(BAIT_CLOCK));

const FIXED_CLOCK = '                    canClockIn = if (rosterRow) existing.canClockIn else row.canClockIn,';
ok('the fixed canClockIn shape satisfies the check',
   /canClockIn = if \(rosterRow\) existing\.canClockIn else row\.canClockIn/.test(FIXED_CLOCK));

// A comment quoting the old call must not trip anything -- this file's own
// header does exactly that.
const COMMENTED = '  // was: pushEmployees(repository, companyId, scope)\n' +
                  '  step("employees") { pushEmployees(repository, companyId, employeePayScope) }';
const strippedBait = COMMENTED.replace(/^([ \t]*)\/\/.*$/gm, '$1');
ok('a comment quoting the old call does not trip the scan',
   /pushEmployees\([^)]*employeePayScope/.test(
     strippedBait.split(/\r?\n/).find(l => /pushEmployees/.test(l)) || ''));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
