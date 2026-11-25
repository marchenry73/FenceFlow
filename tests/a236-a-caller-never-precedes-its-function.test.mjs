// A FUNCTION THE DATABASE DOES NOT HAVE IS NOT A STRICTER GATE. IT IS AN OUTAGE.
//
// Found on 25 Nov 2026 while checking a launch-list row that turned out to be
// true: access to company mail is all-or-nothing today. The read policy is
//
//     mail_accounts_read ... using (company_id = current_company_id()
//                                   and can_use_company_mail())
//
// with no per-account clause, so every MANAGER who passes that gate can open
// and send from any of the company's mailboxes, `billing@` included. The
// refinement for it, public.can_use_mailbox(uuid), is written -- in
// supabase_m2_mail_drafts_and_mailbox_access.sql -- and called by nothing.
//
// THE OBVIOUS FIX IS THE DANGEROUS ONE. Adding the call first looks like
// tightening a gate and is in fact a company-wide mail outage, because of how
// the mail path fails closed. supabase/functions/_shared/mail/caller.ts:177
// reads:
//
//     const { data: allowed, error } = await userClient.rpc("can_use_company_mail");
//     if (error) throw new MailError("server_error");
//     if (allowed !== true) throw new MailError("mail_forbidden");
//
// which is the right shape -- an empty answer read as good news is the bug
// class that opened gates here before -- and it means a call to a function
// PostgREST cannot find refuses every caller. So a deploy that adds the caller
// before the migration is applied takes company mail down for everybody, and
// it does it in the name of security, which is the hardest kind of change to
// get anybody to revert quickly.
//
// supabase_m2 is also NOT in supabase/dev/apply-order.txt, so a rebuild from
// the order file would not create the function either. The ordering is
// therefore: place it in the order file, apply it, confirm it exists, and only
// then ship a caller.
//
// This test is the ordering, written down so it cannot be got wrong by
// accident. It asserts nothing about whether the gap SHOULD be closed -- that
// is the owner's call, and SECURITY_AUDIT.md's addendum A13 states it.
//
//   node tests/a236-a-caller-never-precedes-its-function.test.mjs
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? '\n       ' + extra : ''}`); }
};

const MIGRATION = 'supabase_m2_mail_drafts_and_mailbox_access.sql';
const ORDER = join('supabase', 'dev', 'apply-order.txt');

// ---------------------------------------------------------------- the inputs

ok('the migration that defines can_use_mailbox is still here',
   existsSync(MIGRATION),
   `${MIGRATION} is gone. If it was renamed, rename it here too; if the ` +
   `per-mailbox idea was abandoned, delete this test and say so in ` +
   `SECURITY_AUDIT.md A13.`);

const migration = existsSync(MIGRATION) ? readFileSync(MIGRATION, 'utf8') : '';
ok('and it is the file that defines the function',
   /create\s+or\s+replace\s+function\s+public\.can_use_mailbox\s*\(/i.test(migration),
   'can_use_mailbox is no longer defined in that file');

ok('apply-order.txt is where it was',
   existsSync(ORDER),
   `${ORDER} not found; this test cannot tell placed from unplaced.`);
const order = existsSync(ORDER) ? readFileSync(ORDER, 'utf8') : '';
ok('and it still lists files',
   order.split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#')).length > 50,
   'the order file is empty or all comments, so "not listed" would be trivially true');

// ------------------------------------------------- who calls the function

// Source that would run against the live database. Deliberately NOT the whole
// repo: this file names the function constantly, SECURITY_AUDIT.md discusses
// it, and the migration itself defines it. A document is not a caller.
const ROOTS = ['supabase/functions', 'website', 'app/src/main', 'scripts'];
const CODE = /\.(ts|js|mjs|kt|html)$/;

function sources(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    let isDir = false;
    try { isDir = statSync(p).isDirectory(); } catch { isDir = false; }
    if (isDir) sources(p, out);
    else if (CODE.test(p)) out.push(p);
  }
  return out;
}

const files = ROOTS.flatMap(r => sources(r));
ok('found the source tree to scan',
   files.length > 100,
   `only ${files.length} files under ${ROOTS.join(', ')} -- a scan of nothing ` +
   `reports no callers, which is the same green as a scan that passed`);

// A call, not a mention: `can_use_mailbox` followed by a paren or quoted as an
// rpc name. Comments are stripped first -- a note explaining the hazard must
// not read as the hazard. (My own check matched my own comment once before.)
const stripped = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
  .replace(/<!--[\s\S]*?-->/g, '');

const CALL = /can_use_mailbox\s*(\(|["'`]\s*\))|rpc\s*\(\s*["'`]can_use_mailbox["'`]/;
const callers = files.filter(p => CALL.test(stripped(readFileSync(p, 'utf8'))));

const placed = order.split(/\r?\n/).some(l => l.trim() === MIGRATION);

ok('no caller ships ahead of the migration being placed',
   callers.length === 0 || placed,
   `${callers.length} file(s) call can_use_mailbox while ${MIGRATION} is NOT in ` +
   `${ORDER}:\n       ${callers.join('\n       ')}\n       ` +
   `PostgREST answers an unknown function with an error, and ` +
   `_shared/mail/caller.ts refuses on error -- so shipping this takes company ` +
   `mail down for every user. Place and apply the migration first, confirm the ` +
   `function exists in the live database, then deploy the caller.`);

if (callers.length === 0 && !placed) {
  console.log('note the state this is guarding, so a green run is not read as ' +
    '"the gap is closed":');
  console.log('     can_use_mailbox has NO callers and the migration is NOT placed.');
  console.log('     Company mail is all-or-nothing today -- see SECURITY_AUDIT.md A13.');
}

// -------------------------------------------------------------------- teeth
//
// Every assertion above is satisfied by a scan that finds nothing. Prove the
// detector fires on a real call and ignores a real mention.

ok('CANARY -- the detector sees a direct call',
   CALL.test(stripped('const { data } = await db.rpc("can_use_mailbox", { p_account: id });')));
ok('CANARY -- and a plain SQL call',
   CALL.test(stripped('select public.can_use_mailbox($1)')));
ok('CANARY -- and it ignores a line comment that names it',
   !CALL.test(stripped('// can_use_mailbox(accountId) would go here')));
ok('CANARY -- and a block comment that names it',
   !CALL.test(stripped('/* can_use_mailbox(x) is deliberately not called yet */')));
ok('CANARY -- and an HTML comment that names it',
   !CALL.test(stripped('<!-- can_use_mailbox(x) is not wired -->')));
ok('CANARY -- a bare mention with no parens is not a call',
   !CALL.test(stripped('const name = "can_use_mailbox";')));
ok('CANARY -- the placement check can tell placed from unplaced',
   ['a.sql', MIGRATION].some(l => l.trim() === MIGRATION) &&
   !['a.sql', 'b.sql'].some(l => l.trim() === MIGRATION));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
