/**
 * anon AND authenticated MUST NOT HOLD TRUNCATE.
 *
 * TRUNCATE is not filtered by row-level security. Measured live on 24 Nov 2026:
 *
 *     anon          TRUNCATE on 48 of 69 public tables
 *     authenticated TRUNCATE on 49 of 69
 *
 * Among them jobs, customers, payment_records, job_payments,
 * estimate_line_items, time_entries, employees -- and audit_log, so the record
 * of the event would go with the event.
 *
 * It is the only unguarded destructive privilege in this schema. Ordinary
 * DELETE is safe by contrast: there is exactly one delete policy in all of
 * public, so every other table refuses DELETE to every non-service caller even
 * though the grant is there. The soft-delete design holds. TRUNCATE ignores it.
 *
 * WHY THIS TEST EXISTS RATHER THAN JUST THE MIGRATION. No caller can reach
 * TRUNCATE today -- PostgREST has no such verb, anon/authenticated are not
 * login roles, and the one SECURITY INVOKER function doing dynamic SQL checks
 * its table name against an allow-list before interpolating. That is a
 * statement about today's code, not about the grant. The grant is what this
 * watches, because the next SECURITY INVOKER helper that builds SQL from an
 * argument is the only thing standing between the two.
 *
 * THIS TEST IS RED UNTIL supabase_r76_revoke_truncate.sql IS APPLIED. That is
 * deliberate and it is not noise: it is an open hole, and a red live check is
 * what an open hole should look like. It is classified as a live test, so it
 * does not run in CI (scripts/run-offline-tests.mjs skips it) and cannot block
 * a deploy -- it surfaces on a deliberate full pass.
 *
 *   node tests/a223-truncate-is-not-granted.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLI_CMD, CLI_PREFIX } from './_supabase-cli.mjs';

const PROJECT = 'newcrgafcptspmapacrx';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

function runSql(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'a223-truncate-'));
  const file = join(dir, 'q.sql');
  writeFileSync(file, sql, 'utf8');
  const r = spawnSync(CLI_CMD, [...CLI_PREFIX, 'db', 'query',
    '--linked', '--project-ref', PROJECT, '-f', file, '--output', 'json'],
    { encoding: 'utf8', shell: process.platform === 'win32', timeout: 180_000 });
  // The RAW status before trusting a parse: an error response that still
  // contains JSON would otherwise read as data.
  if (r.status !== 0) {
    throw new Error(`supabase db query failed (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(0, 400)}`);
  }
  const text = String(r.stdout || '');
  const start = text.indexOf('{');
  if (start < 0) throw new Error(`no JSON in the answer: ${text.slice(0, 300)}`);
  const parsed = JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
  return parsed.rows ?? [];
}

const SQL = `
select
  count(*) filter (where has_table_privilege('anon', c.oid, 'TRUNCATE'))          as anon_truncate,
  count(*) filter (where has_table_privilege('authenticated', c.oid, 'TRUNCATE')) as auth_truncate,
  count(*) filter (where has_table_privilege('service_role', c.oid, 'TRUNCATE'))  as service_truncate,
  count(*)                                                                        as public_tables
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r';
`;

let rows;
try {
  rows = runSql(SQL);
} catch (e) {
  // A query that could not run has proved nothing. Say so as a FAILURE rather
  // than skipping, because "unverified" and "safe" are not the same thing and
  // a skip reads as the second.
  console.log(`FAIL could not ask the database\n       ${String(e.message).slice(0, 400)}`);
  console.log('\n  0 passed, 1 failed\n');
  process.exit(1);
}

ok('the query returned a row', rows.length === 1, JSON.stringify(rows).slice(0, 200));
const r0 = rows[0] ?? {};
const anon = Number(r0.anon_truncate ?? -1);
const auth = Number(r0.auth_truncate ?? -1);
const service = Number(r0.service_truncate ?? -1);
const tables = Number(r0.public_tables ?? 0);

console.log(`     ${tables} public tables; TRUNCATE held by anon ${anon}, authenticated ${auth}, service_role ${service}`);

// ------------------------------------------------- the probe must have teeth
//
// Two zeros could mean the revoke worked, or that this probe answers false to
// everything -- a relkind filter matching nothing, a schema typo. service_role
// is expected to KEEP TRUNCATE, so it is the positive control.
ok('the probe found the public schema at all', tables > 50, `${tables} tables`);
ok('the probe can still detect a grant (service_role keeps TRUNCATE)',
   service > 0,
   `service_role shows TRUNCATE on 0 of ${tables} tables. Either this probe ` +
   `cannot see a grant -- in which case the counts below mean nothing -- or ` +
   `service_role lost a privilege it is meant to keep.`);

// --------------------------------------------------------------- the rule --

ok('anon does not hold TRUNCATE', anon === 0,
   `anon holds TRUNCATE on ${anon} of ${tables} tables. RLS does not filter ` +
   `TRUNCATE, so any route that reaches it empties the table outright -- ` +
   `audit_log included. Apply supabase_r76_revoke_truncate.sql.`);

ok('authenticated does not hold TRUNCATE', auth === 0,
   `authenticated holds TRUNCATE on ${auth} of ${tables} tables. Apply ` +
   `supabase_r76_revoke_truncate.sql.`);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
