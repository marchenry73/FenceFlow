/**
 * THE OFFICE DID NOT KNOW RECORD_MONEY EXISTED.
 *
 * On 20 Nov 2026 "may see money" was split from "may declare money received".
 * It landed in Kotlin (Permissions.kt grants and reads it, JobDetailScreen asks
 * it) and in SQL (has_permission('RECORD_MONEY'), with hold_money_columns()
 * REVERTING payment_status / amount_paid / tip_amount rather than refusing the
 * save). It never reached the website: `grep -rn RECORD_MONEY website/` gave
 * ZERO hits, and dashboard.html's ACCOUNTANT row listed six permissions
 * without it.
 *
 * Because the server reverts instead of refusing, the save returns 200. So a
 * manager set "Paid in full" in the office, Save succeeded, no error appeared,
 * and the figure was UNPAID on the next read. Nobody is told anything. That is
 * the worst version of this project's recurring shape: not an empty answer read
 * as good news, but a WRITE read as having happened.
 *
 * ## Why the guard that was supposed to catch this could not
 *
 * Permissions.kt says, in a comment:
 *
 *     tests/a180-record-money-permission.test.mjs holds the two role tables to
 *     each other so they cannot drift apart.
 *
 * a180 reads Permissions.kt, the SQL, JobDetailScreen.kt and SessionManager.kt.
 * It never opens dashboard.html. There are THREE role tables, not two, and the
 * third was outside the guard -- so it drifted, and the comment promising
 * otherwise is why nobody looked.
 *
 * This test holds the OFFICE table to the Kotlin one, and checks that the
 * office also stops sending the column it may not write.
 *
 *   node tests/a219-the-office-honours-record-money.test.mjs
 */
import { readFileSync } from 'node:fs';

const OFFICE = readFileSync('website/dashboard.html', 'utf8');
const KOTLIN = readFileSync('app/src/main/java/com/fenceestimator/app/cloud/Permissions.kt', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Comments blanked, newlines kept, so prose quoting a permission name cannot
 *  satisfy an assertion about live code. */
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');

const office = strip(OFFICE);
const kotlin = strip(KOTLIN);

// ------------------------------------------------ the three tables agree ----

ok('the permission exists in Kotlin at all',
   /RECORD_MONEY/.test(kotlin), 'RECORD_MONEY is gone from Permissions.kt');

/** The permission names Kotlin grants to one role. */
function kotlinRole(role) {
  const m = kotlin.match(new RegExp(`UserRole\\.${role}\\s*->\\s*setOf\\(([\\s\\S]*?)\\)\\s*\\n`, 'm'));
  if (!m) return null;
  return new Set([...m[1].matchAll(/Permission\.(\w+)/g)].map(x => x[1]));
}

/** The permission names the office grants to one role. */
function officeRole(role) {
  const m = office.match(new RegExp(`${role}:\\s*\\[([\\s\\S]*?)\\]`, 'm'));
  if (!m) return null;
  return new Set([...m[1].matchAll(/'([A-Z_]+)'/g)].map(x => x[1]));
}

for (const role of ['ACCOUNTANT', 'MANAGER', 'SALES', 'FOREMAN', 'CREW']) {
  const k = kotlinRole(role), o = officeRole(role);
  ok(`${role}: both tables are readable`, !!k && !!o,
     `kotlin=${k ? [...k].length : 'not found'} office=${o ? [...o].length : 'not found'}`);
  if (!k || !o) continue;

  // RECORD_MONEY specifically, in both directions -- Kotlin is authoritative.
  const kHas = k.has('RECORD_MONEY'), oHas = o.has('RECORD_MONEY');
  ok(`${role}: the office agrees with Kotlin about RECORD_MONEY`, kHas === oHas,
     `Kotlin ${kHas ? 'grants' : 'withholds'} it, the office ${oHas ? 'grants' : 'withholds'} it`);
}

// The deliberate decision, stated in Permissions.kt: accountant yes, manager
// and sales no. Pinned so a careless "make them match" sweep cannot widen it.
ok('ACCOUNTANT holds it and MANAGER does not (the decision, not just parity)',
   officeRole('ACCOUNTANT')?.has('RECORD_MONEY') === true
   && officeRole('MANAGER')?.has('RECORD_MONEY') === false
   && officeRole('SALES')?.has('RECORD_MONEY') === false);

// ------------------------------------- the office must not send what it may
//                                       not write ---------------------------

ok('the office asks for the permission somewhere',
   /hasPerm\(\s*'RECORD_MONEY'\s*\)/.test(office),
   'nothing in dashboard.html asks hasPerm(RECORD_MONEY), so nothing can act on it');

ok('the payment-status control is locked for anyone without it',
   /payStatusLocked/.test(office),
   'no lock on #j_payment_status: the control is live for a manager whose write ' +
   'the server will silently revert');

// The established house pattern: "A locked control is not sent." The select
// loop must honour `disabled`, or the patch carries the column anyway and the
// save still looks like it worked.
const selLoop = office.split(/\r?\n/).find(l => /J_SEL\.forEach/.test(l) && /patch\[k\]/.test(l)) || '';
ok('the J_SEL patch loop exists', !!selLoop.trim(), 'J_SEL patch loop not found');
ok('a disabled select is not sent in the patch',
   /disabled/.test(selLoop),
   `${selLoop.trim()}\n       ` +
   'A locked control that is still sent is not locked: hold_money_columns() ' +
   'reverts the value and returns 200, so the office reports a save that did ' +
   'not happen.');

// ------------------------------------------------------------- teeth -------
//
// Each assertion above would read green on empty input or a non-matching
// pattern, so prove the detectors fire on the shipped-broken forms.

const BAIT_TABLE = "  ACCOUNTANT: ['SEE_MONEY','SEE_PAY','REQUEST_PAYMENT','RECORD_REFUNDS','SEE_CUSTOMER_CONTACT','SEE_REPORTS'],";
ok('the table scan would catch a missing RECORD_MONEY',
   !new Set([...BAIT_TABLE.matchAll(/'([A-Z_]+)'/g)].map(x => x[1])).has('RECORD_MONEY'));

const BAIT_LOOP = "  J_SEL.forEach(k=>{const el=$('j_'+k); if(el) patch[k]=el.value;});";
ok('the loop scan would catch a patch that ignores disabled',
   !/disabled/.test(BAIT_LOOP));

const FIXED_LOOP = "  J_SEL.forEach(k=>{const el=$('j_'+k); if(el && !el.disabled) patch[k]=el.value;});";
ok('the fixed loop satisfies the check', /disabled/.test(FIXED_LOOP));

// And a comment naming the permission must not stand in for live code.
const COMMENTED = "  // RECORD_MONEY is checked elsewhere\n  ACCOUNTANT: ['SEE_MONEY'],";
ok('a comment naming the permission does not satisfy the table check',
   !new Set([...strip(COMMENTED).matchAll(/'([A-Z_]+)'/g)].map(x => x[1])).has('RECORD_MONEY'));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
