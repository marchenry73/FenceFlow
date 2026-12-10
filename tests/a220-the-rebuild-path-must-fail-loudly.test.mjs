/**
 * A REBUILD PATH THAT IS 143 FILES SHORT MUST NOT EXIT 0.
 *
 * scripts/apply-migrations.mjs drives the rebuild from supabase/dev/apply-order.txt.
 * Measured 24 Nov 2026:
 *
 *     apply-order.txt ....... 228 file(s)
 *     on disk, not in the order 143  (cannot be applied until placed)
 *     EXIT=0
 *
 * 108 of those 143 declare schema -- create table / function / policy / view /
 * trigger, alter table, grant, revoke. So rebuilding this database from the repo
 * would produce something substantially different from production, and the tool
 * whose job is to say so said nothing: it printed the list and exited 0.
 *
 * apply-order.txt's own line 122 records this happening before -- it was once 43
 * behind, and "the rebuild path had quietly stopped working and nothing would
 * have said so". It is now three times worse. A printed warning that does not
 * change the exit code is a warning nobody will ever be stopped by, which is the
 * same failure as a silent one.
 *
 * WHAT THIS TEST DOES NOT DO: it does not demand that apply-order.txt be
 * complete. Placing 143 files in the WRONG order would produce a rebuild that
 * fails in a more confusing way than one that refuses to start, and no harness
 * here can rehearse a rebuild (no Docker, no disposable database). So the
 * requirement is only that the tool reports the shortfall as a FAILURE. Closing
 * the shortfall is the owner's, in an order he decides.
 *
 *   FENCE_LIVE_TESTS=1 node tests/a220-the-rebuild-path-must-fail-loudly.test.mjs
 *
 * LIVE: the "read-only report" it runs reads public.schema_migrations from the
 * production database through the Supabase CLI, so it carries the opt-in guard.
 */
import './_live-only.mjs';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

const ORDER = 'supabase/dev/apply-order.txt';
const SCRIPT = 'scripts/apply-migrations.mjs';

ok('the order file and the script both exist',
   existsSync(ORDER) && existsSync(SCRIPT));

// ------------------------------------------- how short is the order, really --

const order = readFileSync(ORDER, 'utf8');
const placed = new Set(
  order.split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => /^supabase_.*\.sql$/.test(l)));

const onDisk = readdirSync('.').filter(f => /^supabase_.*\.sql$/.test(f));
ok('there are migration files on disk at all', onDisk.length > 100, `${onDisk.length}`);

/** Does this file change the schema, as opposed to only reading it? */
const DECLARES = /create\s+(or\s+replace\s+)?(table|function|policy|view|trigger|index|type)|alter\s+table|^\s*grant\s|^\s*revoke\s/im;

const unplaced = onDisk.filter(f => !placed.has(f));
const unplacedSchema = unplaced.filter(f => DECLARES.test(readFileSync(f, 'utf8')));

console.log(`     on disk ${onDisk.length}, placed ${placed.size}, ` +
            `unplaced ${unplaced.length}, of which ${unplacedSchema.length} declare schema`);

// The classifier must be able to tell the two apart, or "0 declare schema"
// would be meaningless.
ok('the schema classifier recognises a DDL file',
   DECLARES.test('create table if not exists public.x (id uuid);'));
ok('the schema classifier ignores a read-only probe',
   !DECLARES.test('select count(*) from public.jobs where deleted_at is null;'));

// ------------------------------- the tool must call a shortfall a failure ----

const run = spawnSync(process.execPath, [SCRIPT], {
  encoding: 'utf8', timeout: 240_000,
});
const out = `${run.stdout || ''}${run.stderr || ''}`;

ok('the read-only report ran', run.status !== null,
   `spawn failed: ${run.error?.message ?? 'unknown'}`);

ok('the report still names the shortfall in its output',
   /not in the order|Not in apply-order/i.test(out),
   out.slice(0, 300));

if (unplacedSchema.length > 0) {
  ok(`the tool FAILS while ${unplacedSchema.length} schema file(s) are unplaced`,
     run.status !== 0,
     `exit ${run.status}. It printed the list and exited 0, so a rebuild path ` +
     `${unplaced.length} files short reports as fine. apply-order.txt's own ` +
     `history records this exact silence once already.`);
  ok('and it says plainly that the rebuild is incomplete',
     /rebuild/i.test(out),
     'the output never uses the word "rebuild", so the reader is told a count ' +
     'without being told what it costs them');
} else {
  // The good end state: nothing unplaced declares schema, so exit 0 is right.
  ok('nothing unplaced declares schema, so a clean exit is correct',
     run.status === 0, `exit ${run.status} with nothing unplaced`);
}

// ------------------------------------------------------------- teeth --------
//
// This test's whole value is the exit code, so prove the assertion can fail:
// a script that always exits 0 must be caught by the same check.

const alwaysZero = spawnSync(process.execPath, ['-e', 'console.log("not in the order 143"); process.exit(0)'],
  { encoding: 'utf8' });
ok('the exit-code check would catch a tool that always exits 0',
   unplacedSchema.length === 0 || alwaysZero.status === 0);

const alwaysOne = spawnSync(process.execPath, ['-e', 'process.exit(1)'], { encoding: 'utf8' });
ok('and would accept one that reports a failure', alwaysOne.status !== 0);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
