// Tries r127 in a throwaway in-memory Postgres with made-up jobs. Never touches
// the live project. Same use as scripts/test-unscaled-reapproval-sql.mjs:
//   node scripts/test-r127-restore-as-signed-in-sql.mjs <folder holding node_modules/@electric-sql/pglite>
//
// WRITTEN 24 Dec 2026 AND NEVER RUN (PGlite is not on the shift PC). What it
// adds to the older trials: the three BEFORE triggers on jobs, and a caller
// WITH request claims, which is the only caller the fault ever reached.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dist = path.resolve(process.argv[2] ?? '.', 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(dist, 'index.js')));
const pg = await PGlite.create();
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fn = (sql, name) => { const a = sql.indexOf(`create or replace function public.${name}(`); if (a < 0) throw new Error(name);
  const tag = sql.slice(a).match(/\bas (\$\w*\$)/)[1]; return sql.slice(a, sql.indexOf(tag, sql.indexOf(tag, a) + tag.length) + tag.length) + ';'; };
let pass = 0, fail = 0;
const is = (n, got, want) => { const ok = String(got) === String(want); ok ? pass++ : fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${ok ? '' : ` -- got ${got}, want ${want}`}`); };
await pg.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid, email text);
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function public.is_service_role() returns boolean language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role', '') = 'service_role' $$;
create table jobs(id uuid primary key default gen_random_uuid(), company_id uuid default '00000000-0000-4000-8000-000000000001', sync_id uuid default gen_random_uuid(), customer_name text,
  contract_total numeric default 100, signed_at timestamptz, signature_storage_path text, quote_approved_at timestamptz, quote_approved_name text default '',
  quote_approved_without_phone_check boolean default false, quote_phone_attempts int default 0, quote_phone_locked_until timestamptz,
  reapproval_required_at timestamptz, reapproval_reason text default '', reapproval_count int default 0, calibration_pixels_per_foot double precision default 20, survey_storage_path text);
create table fence_runs(company_id uuid default '00000000-0000-4000-8000-000000000001', sync_id uuid default gen_random_uuid(), job_sync_id uuid, label text, points_encoded text, gates_encoded text default '',
  closed_loop boolean default false, manual_linear_feet double precision, manual_corner_count int, is_teardown boolean default false, deleted_at timestamptz,
  start_joint text default '', end_joint text default '', fence_type text default '', panel_height_ft double precision, fabric_height_ft double precision, sort_order int default 0);
create table quote_reapprovals(id uuid primary key default gen_random_uuid(), company_id uuid, job_id uuid, job_sync_id uuid, at timestamptz default clock_timestamp(), run_sync_id uuid, run_label text, change_kind text,
  takeoff_before text, takeoff_after text, reason text, actor uuid, actor_email text, prior_approved_at timestamptz, prior_approved_name text, prior_without_phone_check boolean, prior_contract_total numeric,
  prior_signed_at timestamptz, prior_signature_path text, run_snapshot_before text, run_snapshot_after text, job_takeoff_before text, resolved_at timestamptz, resolved_name text);
create table audit_log(company_id uuid, actor uuid, actor_email text, table_name text, record_id text, action text, field text, old_value text, new_value text, label text);
create table field_changes(company_id uuid, sync_id text, job_sync_id uuid, summary text, detail text, changed_by text, changed_by_role text);
create function reapp_run_snapshot(r fence_runs) returns text language sql as $$ select r.points_encoded $$;`);
const draw = read('supabase_reapproval_on_drawing_change.sql'), join = read('supabase_a56_join_reapproval_fingerprint.sql'), r8 = read('supabase_r8_restore_proof_whole_job.sql');
await pg.exec(fn(draw, 'reapp_run_takeoff') + fn(draw, 'reapp_is_empty') + fn(join, 'reapp_row_takeoff'));
const either = n => fn([r8, read('supabase_r8_drawing_versions.sql')].find(s => s.includes(`create or replace function public.${n}(`)), n);
for (const n of ['reapp_job_takeoff', 'reapp_withdraw_approval', 'reapp_restores_approved_state', 'reapp_restore_approval', 'reapp_on_run_change']) await pg.exec(either(n));
await pg.exec(fn(draw, 'hold_quote_gate_columns') + fn(draw, 'reapp_resolve_on_approval') + fn(draw, 'hold_reapproval_columns'));
await pg.exec(`create trigger t after insert or update or delete on fence_runs for each row execute function reapp_on_run_change();
create trigger "00_hold_quote_gate" before insert or update on jobs for each row execute function hold_quote_gate_columns();
create trigger "10_reapproval_resolve" before update on jobs for each row execute function reapp_resolve_on_approval();
create trigger "11_hold_reapproval_columns" before insert or update on jobs for each row execute function hold_reapproval_columns();`);

const as = role => pg.exec(`select set_config('request.jwt.claims', '${role ? JSON.stringify({ role }) : ''}', false)`);
/** 100 ft approved by the customer (quote-view, service role), drawn to 200 and put back by a signed-in user. */
async function stretch() {
  await as('authenticated');
  const id = (await pg.query(`insert into jobs(customer_name) values ('x') returning sync_id s`)).rows[0].s;
  const state = async () => { const r = (await pg.query(`select quote_approved_at is not null a, reapproval_required_at is not null w, quote_approved_name n, quote_phone_attempts t from jobs where sync_id='${id}'`)).rows[0];
    return `${r.a ? 'approved' : 'not approved'}${r.w ? ', waiting' : ''}${r.a ? ' by ' + r.n : ''}, ${r.t} tries`; };
  const line = p => pg.exec(`update fence_runs set points_encoded='${p}' where job_sync_id='${id}'`);
  await pg.exec(`insert into fence_runs(job_sync_id, points_encoded) values ('${id}','0:0,2000:0')`);
  await as('service_role');
  await pg.exec(`update jobs set quote_approved_at=now(), quote_approved_name='Pat', quote_phone_attempts=3 where sync_id='${id}'`);
  await as('authenticated');
  const first = await state();
  await line('0:0,4000:0'); const longer = await state();
  await line('0:0,2000:0'); const back = await state();
  // A signed-in caller's own write can still not approve anything.
  await pg.exec(`update jobs set quote_approved_at=now(), quote_approved_name='Mallory', quote_phone_attempts=0 where sync_id='${id}'`);
  return [first, longer, back, await state()];
}
let s = await stretch();
is('before: approved', s[0], 'approved by Pat, 3 tries');
is('before: a longer line withdraws it', s[1], 'not approved, waiting, 3 tries');
is('before: THE FAULT, put back by a signed-in user: not approved and nobody waiting', s[2], 'not approved, 3 tries');
const r127 = read('supabase_r127_a_drawing_put_back_restores_the_approval.sql');
await pg.exec(fn(r127, 'hold_quote_gate_columns')); await pg.exec(fn(r127, 'hold_quote_gate_columns'));
s = await stretch();
is('after: approved', s[0], 'approved by Pat, 3 tries');
is('after: a longer line still withdraws it', s[1], 'not approved, waiting, 3 tries');
is('after: put back by a signed-in user restores the approval', s[2], 'approved by Pat, 3 tries');
is('after: a signed-in write of its own changes none of it', s[3], 'approved by Pat, 3 tries');
await as('');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
