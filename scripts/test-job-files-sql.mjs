// Tries supabase_r111 (whose job files crew can open) and supabase_r112 (crash report ceiling, one job per
// quote link) in a throwaway in-memory Postgres with made-up people. Never touches the live project.
//   npm i --prefix <any temp folder> @electric-sql/pglite --ignore-scripts
//   node scripts/test-job-files-sql.mjs <that temp folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = path.resolve(process.argv[2] ?? '.', 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(dist, 'index.js')));
const pg = await PGlite.create();
const sql = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CO = U(1), CO2 = U(2), OWNER = 10, CAL = 11, OTHER = 20, MINE = U(501), NOT_MINE = U(502), ENQUIRY = U(700);

await pg.exec(`
create role anon; create role authenticated; create schema auth; create schema storage;
grant usage on schema auth, storage, public to authenticated, anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function storage.foldername(n text) returns text[] language sql immutable as
  $$ select (string_to_array(n, '/'))[1:cardinality(string_to_array(n, '/')) - 1] $$;
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(bucket_id text, name text, owner uuid, owner_id text, metadata jsonb, primary key (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
create table profiles(id uuid primary key, company_id uuid, role text); grant select on profiles to authenticated;
create table jobs(company_id uuid, sync_id uuid, crew uuid, quote_token uuid default gen_random_uuid());
create table change_orders(id int);
create table app_errors(id bigserial, at timestamptz not null default now(), reported_by uuid, message text);
grant insert on app_errors to authenticated; grant usage on sequence app_errors_id_seq to authenticated;
create function sees_all_jobs() returns boolean language sql stable security definer as
  $$ select coalesce((select role <> 'CREW' from public.profiles where id = auth.uid()), false) $$;
create function my_visible_job_sync_ids() returns setof uuid language sql stable security definer as
  $$ select sync_id from public.jobs where crew = auth.uid() $$;
insert into profiles values ('${U(OWNER)}','${CO}','OWNER'),('${U(CAL)}','${CO}','CREW'),('${U(OTHER)}','${CO2}','OWNER');
insert into jobs(company_id, sync_id, crew) values ('${CO}','${MINE}','${U(CAL)}'),('${CO}','${NOT_MINE}',null);
`);
await pg.exec(sql('supabase_storage_patch.sql'));
for (const job of [MINE, NOT_MINE]) {
  await pg.query(`insert into storage.objects values ('job-files',$1,$2,$3,'{"size":1}')`,
    [`${CO}/${job}/signature/a.png`, U(OWNER), U(OWNER)]);
}
await pg.query(`insert into storage.objects values ('job-files',$1,$2,$3,'{"size":1}')`, [`${CO}/not-an-id/photo/x.jpg`, U(OWNER), U(OWNER)]);

let pass = 0, fail = 0;
const ok = (name, cond, got) => { cond ? pass++ : (fail++, console.log('FAIL', name, got ?? '')); };
const as = async (who, q, p = []) => {
  await pg.query(`select set_config('t.uid', $1, false)`, [U(who)]);
  await pg.exec('set role authenticated');
  try { return { rows: (await pg.query(q, p)).rows }; } catch (e) { return { err: e.code, m: e.message }; }
  finally { await pg.exec('reset role'); }
};
const seen = async who => (await as(who, `select name from storage.objects where bucket_id = 'job-files'`)).rows.map(r => r.name);
// What Storage does: write, and read the row back. Phones ask for an overwrite.
const upload = (who, name) => as(who, `insert into storage.objects values ('job-files',$1,$2,$3,'{"size":1}')
  on conflict (bucket_id, name) do update set metadata = excluded.metadata returning *`, [name, U(who), U(who)]);

ok('before: crew read a signature of a job not theirs (the fault)', (await seen(CAL)).some(n => n.includes(NOT_MINE)));
// Twice: both files must be safe to run again.
for (const f of ['supabase_r111_crew_open_only_their_jobs_files.sql', 'supabase_r112_crash_report_cap_and_one_job_per_quote_link.sql']) {
  for (let i = 0; i < 2; i++) ok(`${f} says true`, (await pg.exec(sql(f))).at(-1).rows.every(r => r.ok));
}
let s = await seen(CAL);
ok('crew see their own job', s.some(n => n.includes(MINE)), s);
ok('crew see nothing else', s.length === 1, s);
ok('the owner sees all three', (await seen(OWNER)).length === 3);
ok('another company sees none', (await seen(OTHER)).length === 0);
for (const [what, id] of [['a job they were taken off', NOT_MINE], ['an enquiry, which is no job', ENQUIRY]]) {
  const name = `${CO}/${id}/photo/cal.jpg`;
  ok(`crew upload to ${what}`, (await upload(CAL, name)).rows?.length === 1);
  ok(`...and again after a lost answer`, (await upload(CAL, name)).rows?.length === 1);
  ok(`...and can open it`, (await seen(CAL)).includes(name));
}
ok('crew cannot write over the office file of a job not theirs', !!(await upload(CAL, `${CO}/${NOT_MINE}/signature/a.png`)).err);

for (let i = 0; i < 70; i++) await as(CAL, `insert into app_errors(at, message) values ('2020-01-01', 'x')`);
const count = async () => Number((await pg.query('select count(*) n from app_errors')).rows[0].n);
ok('60 reports an hour, and an old date does not get round it', (await count()) === 60, await count());
ok('a queue over the ceiling is taken, not refused', !(await as(CAL, `insert into app_errors(message) values ('a'),('b')`)).err);
await as(OWNER, `insert into app_errors(message) select 'q' from generate_series(1, 100)`);
ok('one big insert is held to it too', (await count()) === 120, await count());

const token = (await pg.query('select quote_token t from jobs limit 1')).rows[0].t;
let refused = false;
try { await pg.query('update jobs set quote_token = $1', [token]); } catch (e) { refused = e.code === '23505'; }
ok('two jobs cannot share a quote link', refused);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
