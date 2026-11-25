/**
 * THREE TRIGGERS MUST NOT OPEN FOR ANYONE WITHOUT A USER.
 *
 * `auth.uid() is null` reads as "the backend", and one of these functions says
 * so in a comment: "Service-role writes carry no user; they are the backend's
 * own." anon carries no user either. Measured on this database:
 *
 *     caller                        auth.uid() is null
 *     direct postgres (migrations)  true
 *     service_role (the backend)    true
 *     anon (a browser, no login)    true
 *
 * So the hatch is open to anonymous callers in protect_billing_columns (the
 * billing columns on `companies`), protect_platform_admin_flag (the flag that
 * grants platform admin) and hold_line_item_takeoff_identity.
 *
 * LATENT, not live: anon holds no INSERT or UPDATE on companies or profiles and
 * both tables' UPDATE policies need current_company_id(), which is NULL for
 * anon. That is "safe because of a grant that is currently absent", and in this
 * project Supabase grants anon on new objects by default -- which has already
 * taken a feature down once.
 *
 * THE OBVIOUS FIX IS WRONG. Swapping in `is_service_role()` would break every
 * migration touching these tables: a direct connection carries no JWT, so
 * is_service_role() is false and the trigger would raise. The predicate has to
 * admit the backend's service_role JWT AND a no-JWT direct connection, while
 * refusing anon. supabase_r78_trusted_backend_not_null_uid.sql adds
 * public.is_trusted_backend() for exactly that and rewrites the three in place.
 *
 * RED UNTIL r78 IS APPLIED, deliberately. A live test, so CI skips it.
 *
 *   node tests/a231-no-uid-null-escape-hatch.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLI_CMD, CLI_PREFIX } from './_supabase-cli.mjs';

const PROJECT = 'newcrgafcptspmapacrx';
const WATCHED = ['protect_billing_columns', 'protect_platform_admin_flag',
  'hold_line_item_takeoff_identity'];

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

function runSql(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'a231-hatch-'));
  const file = join(dir, 'q.sql');
  writeFileSync(file, sql, 'utf8');
  const r = spawnSync(CLI_CMD, [...CLI_PREFIX, 'db', 'query',
    '--linked', '--project-ref', PROJECT, '-f', file, '--output', 'json'],
    { encoding: 'utf8', shell: process.platform === 'win32', timeout: 180_000 });
  if (r.status !== 0) {
    throw new Error(`supabase db query failed (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(0, 400)}`);
  }
  const text = String(r.stdout || '');
  const start = text.indexOf('{');
  if (start < 0) throw new Error(`no JSON in the answer: ${text.slice(0, 300)}`);
  return JSON.parse(text.slice(start, text.lastIndexOf('}') + 1)).rows ?? [];
}

/* BOTH SPELLINGS, SPELLED OUT. The first version asked
   `like '%auth.uid() is n%null%'`, meaning to cover "is null" and "is not
   null" at once. It cannot match "is null": after "is n" it still demands
   "null" later in the string, and "is null" has only "ull" left. So it caught
   protect_platform_admin_flag ("is not null") and quietly passed the other two
   -- two green assertions over code that still carries the hatch, which is the
   exact failure this file exists to catch, one level up. */
const SQL = `
select p.proname,
       (pg_get_functiondef(p.oid) like '%auth.uid() is null%'
         or pg_get_functiondef(p.oid) like '%auth.uid() is not null%') as still_tests_uid,
       pg_get_functiondef(p.oid) like '%is_trusted_backend()%' as gates_on_helper
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (${WATCHED.map((w) => `'${w}'`).join(', ')})
order by p.proname;
`;

let rows;
try {
  rows = runSql(SQL);
} catch (e) {
  // Unverified is not safe. A query that could not run is a failure, not a skip.
  console.log(`FAIL could not ask the database\n       ${String(e.message).slice(0, 400)}`);
  console.log('\n  0 passed, 1 failed\n');
  process.exit(1);
}

ok('all three functions still exist', rows.length === WATCHED.length,
   `found ${rows.map((r) => r.proname).join(', ')}`);

for (const r of rows) {
  ok(`${r.proname} no longer decides on auth.uid() being null`,
     r.still_tests_uid === false,
     'anon satisfies that condition exactly as the backend does. Apply ' +
     'supabase_r78_trusted_backend_not_null_uid.sql.');
  // "No longer tests uid" could also mean the predicate was deleted rather
  // than replaced, which would be worse. Both are required.
  ok(`${r.proname} gates on is_trusted_backend()`,
     r.gates_on_helper === true,
     'the hatch is gone but nothing trusted replaced it -- check the body ' +
     'rather than assuming it is fixed');
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
