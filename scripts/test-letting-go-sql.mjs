// Proves what ending a login does (supabase_r99_letting_somebody_go.sql), in a
// throwaway in-memory Postgres with made-up people. Never touches the live project.
//   npm i --prefix <any temp folder> @electric-sql/pglite --ignore-scripts
//   node scripts/test-letting-go-sql.mjs <that temp folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(path.resolve(process.argv[2] ?? '.', 'node_modules/@electric-sql/pglite/dist/index.js')));
const pg = await PGlite.create();
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
await pg.exec(`
create role anon; create role authenticated; create schema auth;
grant usage on schema auth, public to anon, authenticated;
create type user_role as enum ('OWNER','MANAGER','SALES','CREW');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true),'')::uuid $$;
create table companies(id uuid primary key, name text, phone text, email text, deleted_at timestamptz, suspended boolean default false);
create table company_settings(company_id uuid primary key, settings jsonb);
create table profiles(id uuid primary key, company_id uuid, full_name text default '', role user_role, requested_role text default '',
  permission_overrides text not null default '', removed_from_company_id uuid, removed_at timestamptz);
create table employees(company_id uuid, sync_id uuid, profile_id uuid, is_active boolean default true);
create table device_tokens(token text primary key, user_id uuid, company_id uuid);
create table mail_access(company_id uuid, profile_id uuid, allowed boolean);
alter table employees enable row level security;
create function current_company_id() returns uuid language sql stable security definer as $$ select company_id from profiles where id = auth.uid() $$;
create policy e on employees for select using (company_id = current_company_id());
grant select on employees to authenticated;
create function company_is_suspended() returns boolean language sql stable security definer as $$ select coalesce((select suspended from companies where id = current_company_id()), false) $$;
create function has_permission(perm text) returns boolean language sql stable security definer as $$
  select role in ('OWNER','MANAGER') from profiles where id = auth.uid() $$;
insert into companies(id,name,phone,email) values ('${U(1)}','Acme Fence','111','a@acme.test'),('${U(2)}','Other','222','');
insert into company_settings values ('${U(1)}','{"business_name":"Acme Fence LLC","phone":" 333 ","labor_rate":45}');
insert into profiles(id,company_id,full_name,role,permission_overrides) values
 ('${U(10)}','${U(1)}','Olive','OWNER',''),('${U(11)}','${U(1)}','Mo','MANAGER',''),('${U(12)}','${U(1)}','Cal','CREW','+SEE_MONEY'),
 ('${U(13)}','${U(1)}','Dee','CREW',''),('${U(20)}','${U(2)}','Otto','OWNER',''),('${U(30)}',null,'New','CREW','');
insert into employees values ('${U(1)}','${U(112)}','${U(12)}',true),('${U(2)}','${U(220)}',null,true);
insert into device_tokens values ('cal-here','${U(12)}','${U(1)}'),('cal-there','${U(12)}','${U(2)}'),('dee','${U(13)}','${U(1)}');
insert into mail_access values ('${U(1)}','${U(12)}',true),('${U(1)}','${U(13)}',true);
`);
const sql = fs.readFileSync(new URL('../supabase_r99_letting_somebody_go.sql', import.meta.url), 'utf8');
await pg.exec(sql); await pg.exec(sql);   // safe to run twice

let pass = 0, fail = 0;
const ok = (name, good, got) => { if (good) pass++; else { fail++; console.log('FAIL', name, got ?? ''); } };
const as = async (u, q, p = []) => {
  await pg.query(`select set_config('t.uid',$1,false)`, [u ? U(u) : '']); await pg.exec(`set role ${u ? 'authenticated' : 'anon'}`);
  try { const r = await pg.query(q, p); return { rows: r.rows, n: r.affectedRows }; } catch (e) { return { err: e.message }; } finally { await pg.exec('reset role'); }
};
const admin = async q => (await pg.query(q)).rows;
const row = [U(1), U(112), U(12)];
const add = `insert into employee_departures(company_id,employee_sync_id,profile_id,reason,note) values ($1,$2,$3,'let_go','late a lot')`;

ok('a manager cannot end a login', /Only the owner/.test((await as(11, 'select release_seat($1)', [U(12)])).err));
ok('nor another company', /not in your business/.test((await as(20, 'select release_seat($1)', [U(12)])).err));
ok('nor can an owner end their own', /yourself/.test((await as(10, 'select release_seat($1)', [U(10)])).err));
ok('nothing changed by any of those', (await admin(`select 1 from profiles where company_id='${U(1)}'`)).length === 4);
ok('still working here: no notice', (await as(12, 'select * from my_removal_notice()')).rows.length === 0);

ok('the owner ends it', !(await as(10, 'select release_seat($1)', [U(12)])).err);
const [cal] = await admin(`select * from profiles where id='${U(12)}'`);
ok('no company, remembered, extras gone', cal.company_id === null && cal.removed_from_company_id === U(1) && cal.permission_overrides === '' && cal.removed_at, cal);
ok('their phone is off this company’s list only', (await admin('select token from device_tokens order by 1')).map(r => r.token).join() === 'cal-there,dee');
ok('their email grant is gone, nobody else’s', (await admin('select profile_id from mail_access')).map(r => r.profile_id).join() === U(13));
ok('they read nothing of the company', (await as(12, 'select * from employees')).rows.length === 0);

const note = (await as(12, 'select * from my_removal_notice()')).rows;
ok('they are told who and how to reach them', note.length === 1 && note[0].company_name === 'Acme Fence LLC' && note[0].phone === '333' && note[0].email === 'a@acme.test', note);
ok('and nothing more than that', Object.keys(note[0]).sort().join() === 'company_name,email,phone,removed_at');
ok('somebody who never joined gets no notice', (await as(30, 'select * from my_removal_notice()')).rows.length === 0);
ok('signed out cannot ask', !!(await as(0, 'select * from my_removal_notice()')).err);

ok('a manager records it', !(await as(11, add, row)).err);
ok('crew cannot read the reason', (await as(13, 'select * from employee_departures')).rows.length === 0);
ok('nor write one', !!(await as(13, add, row)).err);
ok('the person who left cannot read it', (await as(12, 'select * from employee_departures')).rows.length === 0);
ok('nor another company', (await as(20, 'select * from employee_departures')).rows.length === 0);
ok('another company cannot write into this one', !!(await as(20, add, [U(1), U(112), null])).err);
ok('nor about somebody who is not theirs', !!(await as(20, add, [U(2), U(112), null])).err);
ok('the checklist can be finished later', (await as(10, `update employee_departures set done='{hours,final_pay}'`)).n === 1);
ok('a made-up reason is refused', !!(await as(10, `update employee_departures set reason='because'`)).err);
ok('nobody deletes a record', !!(await as(10, 'delete from employee_departures')).err);
ok('signed out reads nothing', !!(await as(0, 'select * from employee_departures')).err);
await pg.exec(`update companies set suspended=true where id='${U(1)}'`);
ok('a suspended company is shut out', (await as(10, 'select * from employee_departures')).rows.length === 0);
await pg.exec(`update profiles set company_id='${U(2)}' where id='${U(12)}'`);
ok('working somewhere else: no notice', (await as(12, 'select * from my_removal_notice()')).rows.length === 0);
console.log(`pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
