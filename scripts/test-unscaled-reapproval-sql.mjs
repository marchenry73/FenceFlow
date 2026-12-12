// Proves r93 in a throwaway in-memory Postgres with made-up jobs. Never touches
// the live project. Same use as scripts/test-cancel-window-sql.mjs.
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
create table jobs(id uuid primary key default gen_random_uuid(), company_id uuid default '00000000-0000-4000-8000-000000000001', sync_id uuid default gen_random_uuid(), customer_name text,
  contract_total numeric default 100, signed_at timestamptz, signature_storage_path text, quote_approved_at timestamptz default now(), quote_approved_name text default 'Pat',
  quote_approved_without_phone_check boolean, reapproval_required_at timestamptz, reapproval_reason text, reapproval_count int, calibration_pixels_per_foot double precision, survey_storage_path text);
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
await pg.exec('create trigger t after insert or update or delete on fence_runs for each row execute function reapp_on_run_change()');

async function stretch(cols = {}) { // 100 ft approved, then drawn to 200, then put back
  const k = Object.keys(cols), id = (await pg.query(`insert into jobs(customer_name, quote_approved_at${k.map(c => ',' + c).join('')}) values ('x', null${k.map(c => ',' + cols[c]).join('')}) returning sync_id s`)).rows[0].s;
  const ok = async () => (await pg.query(`select quote_approved_at is not null a from jobs where sync_id='${id}'`)).rows[0].a;
  const draw = p => pg.exec(`update fence_runs set points_encoded='${p}' where job_sync_id='${id}'`);
  await pg.exec(`insert into fence_runs(job_sync_id, points_encoded) values ('${id}','0:0,2000:0'); update jobs set quote_approved_at=now() where sync_id='${id}'`);
  await draw('0:0,2000:0'); const same = await ok();
  await draw('0:0,4000:0'); const longer = await ok();
  await draw('0:0,2000:0'); return [same, longer, await ok()].join();
}
is('before: a longer fence keeps the approval when no scale is saved', await stretch(), 'true,true,true');
is('before: and loses it when one is', await stretch({ calibration_pixels_per_foot: 20 }), 'true,false,true');
const r93 = read('supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql');
await pg.exec(r93); await pg.exec(r93);
is('after: no saved scale, the longer fence asks again and putting it back restores it', await stretch(), 'true,false,true');
is('after: a saved scale works as it did', await stretch({ calibration_pixels_per_foot: 20 }), 'true,false,true');
is('after: a photo nobody calibrated still has no length', await stretch({ survey_storage_path: "'x'" }), 'true,true,true');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
