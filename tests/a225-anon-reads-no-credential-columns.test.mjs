/**
 * anon MUST NOT READ THE companies COLUMNS authenticated IS DENIED.
 *
 * Careful column-grant work keeps a signed-in owner away from the Stripe
 * identifiers and the leads token. It was never applied to `anon`, which still
 * holds the blanket table-level SELECT. Measured live on 24 Nov 2026, every
 * column where the two roles disagree:
 *
 *     admin_notes, leads_token, stripe_account_id, stripe_customer_id,
 *     stripe_subscription_id   -- anon yes, authenticated no
 *
 * Five, not the three a first pass reported. `leads_token` is the one that
 * stings: it is a bearer credential, and whoever holds it can post leads into
 * that company's pipeline.
 *
 * CONTAINED, NOT CLOSED. An anon read of companies returns 0 of 13 rows today,
 * because `companies_read` is `id = current_company_id()` (NULL for anon) and
 * the platform-admin policy is false for anon. So the only thing between an
 * unauthenticated caller and a bearer credential is one RLS policy. This
 * project has already lost a column grant once; the recorded lesson was that
 * grants drift silently, and a grant is the layer that does not depend on a
 * policy staying exactly as it is.
 *
 * THE RULE THIS ASKS is deliberately relative -- "anon must not read what
 * authenticated is denied" -- rather than a list of five names. A hardcoded
 * list goes stale the moment a sixth sensitive column is added, and this file
 * would then pass while the new column leaked. The schema states the intent;
 * this checks that anon was included in it.
 *
 * RED UNTIL supabase_r77_anon_column_grants.sql IS APPLIED, deliberately. It is
 * a live test, so scripts/run-offline-tests.mjs skips it and it cannot block a
 * deploy; it surfaces on a deliberate full pass.
 *
 *   node tests/a225-anon-reads-no-credential-columns.test.mjs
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
  const dir = mkdtempSync(join(tmpdir(), 'a225-grants-'));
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

const SQL = `
select
  count(*) filter (
    where has_column_privilege('anon','public.companies',a.attname,'SELECT')
      and not has_column_privilege('authenticated','public.companies',a.attname,'SELECT')
  ) as leaking,
  string_agg(a.attname, ', ' order by a.attname) filter (
    where has_column_privilege('anon','public.companies',a.attname,'SELECT')
      and not has_column_privilege('authenticated','public.companies',a.attname,'SELECT')
  ) as leaking_names,
  count(*) filter (where has_column_privilege('anon','public.companies',a.attname,'SELECT'))         as anon_readable,
  count(*) filter (where has_column_privilege('service_role','public.companies',a.attname,'SELECT')) as service_readable,
  count(*) as columns_total
from pg_attribute a
where a.attrelid = 'public.companies'::regclass and a.attnum > 0 and not a.attisdropped;
`;

let rows;
try {
  rows = runSql(SQL);
} catch (e) {
  // A query that could not run proved nothing. Reported as a FAILURE, not a
  // skip: unverified and safe are not the same thing, and a skip reads as the
  // second.
  console.log(`FAIL could not ask the database\n       ${String(e.message).slice(0, 400)}`);
  console.log('\n  0 passed, 1 failed\n');
  process.exit(1);
}

const r0 = rows[0] ?? {};
const leaking = Number(r0.leaking ?? -1);
const anonReadable = Number(r0.anon_readable ?? 0);
const serviceReadable = Number(r0.service_readable ?? 0);
const columns = Number(r0.columns_total ?? 0);

console.log(`     companies has ${columns} columns; anon reads ${anonReadable}, ` +
            `service_role reads ${serviceReadable}, leaking to anon ${leaking}` +
            (r0.leaking_names ? ` (${r0.leaking_names})` : ''));

// ------------------------------------------------- the probe must have teeth
//
// A zero for `leaking` could mean the grants are right, or that
// has_column_privilege answers false to everything here -- a mistyped table, a
// role that does not exist. Two controls, in both directions.
ok('the probe found the table', columns > 10, `${columns} columns`);
ok('the probe can see a grant (service_role reads companies)',
   serviceReadable > 0,
   `service_role reads 0 of ${columns} columns, which cannot be right -- the ` +
   `probe is broken, so the leak count means nothing`);
ok('the probe can see a grant for anon too (the table grant stays)',
   anonReadable > 0,
   `anon reads 0 of ${columns} columns. Either the probe is broken, or more ` +
   `than the five columns were revoked and an anon read now 401s instead of ` +
   `returning no rows -- which r77 deliberately avoids.`);

// --------------------------------------------------------------- the rule --

ok('anon reads nothing authenticated is denied', leaking === 0,
   `anon reads ${leaking} column(s) authenticated cannot: ${r0.leaking_names}. ` +
   `leads_token is a bearer credential. Nothing leaks today only because one ` +
   `RLS policy holds. Apply supabase_r77_anon_column_grants.sql.`);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
