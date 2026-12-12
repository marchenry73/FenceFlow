// Proves who can read, send and be told in crew chat (supabase_r90_crew_chat.sql, then r91),
// in a throwaway in-memory Postgres with made-up people. Never touches the live project.
//   npm i --prefix <any temp folder> @electric-sql/pglite --ignore-scripts
//   node scripts/test-crew-chat-sql.mjs <that temp folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dist = path.resolve(process.argv[2] ?? '.', 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(dist, 'index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(dist, 'contrib/pgcrypto.js')));
const pg = await PGlite.create({ extensions: { pgcrypto } });
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
await pg.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema vault; create schema net; create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true),'')::uuid $$;
create table vault.secrets(name text, description text, s text);
create view vault.decrypted_secrets as select name, s as decrypted_secret from vault.secrets;
create function vault.create_secret(a text,b text,c text) returns void language sql as $$ insert into vault.secrets values (b,c,a) $$;
create table net.calls(url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls values(url,body,headers); select 1::bigint $$;
create publication supabase_realtime;
create table companies(id uuid primary key, suspended boolean default false);
create table profiles(id uuid primary key, company_id uuid, full_name text default '', role text, permission_overrides text default '', created_at timestamptz default now() - interval '1 day');
create table employees(company_id uuid, sync_id uuid, profile_id uuid, is_active boolean default true, deleted_at timestamptz, name text default '');
create table jobs(company_id uuid, sync_id uuid, customer_name text, assigned_employee_sync_id text, deleted_at timestamptz, cancelled_at timestamptz);
create table job_assignments(company_id uuid, job_sync_id uuid, employee_sync_id uuid, ended_at timestamptz);
create function current_company_id() returns uuid language sql stable security definer as $$ select company_id from profiles where id = auth.uid() $$;
create function company_is_suspended() returns boolean language sql stable security definer as $$ select coalesce((select c.suspended from companies c where c.id = current_company_id()), false) $$;
create function has_permission(perm text) returns boolean language sql stable security definer as $$
 select case when position('-'||perm in (select permission_overrides from profiles where id=auth.uid()))>0 then false
  when position('+'||perm in (select permission_overrides from profiles where id=auth.uid()))>0 then true
  else case (select role from profiles where id=auth.uid()) when 'OWNER' then true
   when 'MANAGER' then true when 'SALES' then perm in ('SEE_MONEY','EDIT_JOBS') when 'ACCOUNTANT' then perm in ('SEE_MONEY')
   when 'FOREMAN' then perm in ('SCHEDULE_AND_ASSIGN') else false end end $$;
create function my_employee_sync_ids() returns setof uuid language sql stable security definer as $$
 select e.sync_id from public.employees e where e.company_id = public.current_company_id() and e.profile_id = auth.uid() and e.deleted_at is null and e.is_active and e.sync_id is not null $$;
create function sees_all_jobs() returns boolean language sql stable security definer as $$
 select coalesce(has_permission('SEE_MONEY'),false) or coalesce(has_permission('EDIT_JOBS'),false) or coalesce(has_permission('SCHEDULE_AND_ASSIGN'),false) $$;
create function my_visible_job_sync_ids() returns setof uuid language sql stable security definer as $$
    select j.sync_id from public.jobs j
     where j.company_id = public.current_company_id() and j.cancelled_at is null
       and j.assigned_employee_sync_id in (select s::text from public.my_employee_sync_ids() s)
    union
    select a.job_sync_id from public.job_assignments a
     where a.company_id = public.current_company_id() and a.ended_at is null
       and a.employee_sync_id in (select public.my_employee_sync_ids())
       and not exists (select 1 from public.jobs c where c.company_id = a.company_id and c.sync_id = a.job_sync_id and c.cancelled_at is not null) $$;
create function can_see_job(p uuid) returns boolean language sql stable security definer as $$ select sees_all_jobs() or coalesce(p in (select my_visible_job_sync_ids()), false) $$;
insert into companies values ('${U(1)}'),('${U(2)}');
insert into profiles(id,company_id,full_name,role) values
 ('${U(10)}','${U(1)}','Olive Owner','OWNER'),('${U(11)}','${U(1)}','Cal Crew','CREW'),('${U(12)}','${U(1)}','Dee Crew','CREW'),
 ('${U(13)}','${U(1)}','Off Crew','CREW'),('${U(14)}','${U(1)}','New Crew','CREW'),('${U(20)}','${U(2)}','Other Owner','OWNER');
insert into employees values ('${U(1)}','${U(111)}','${U(11)}',true),('${U(1)}','${U(112)}','${U(12)}',true),('${U(1)}','${U(113)}','${U(13)}',false);
insert into jobs values ('${U(1)}','${U(501)}','Smith','${U(111)}'),('${U(1)}','${U(502)}','Jones',null),('${U(2)}','${U(601)}','Foreign',null);
insert into job_assignments values ('${U(1)}','${U(501)}','${U(112)}');
`);
// r90 twice, then r91 twice: both must be safe to run again, and everything
// r90 promised must still hold with r91 on top.
for (const f of ['r90_crew_chat','r90_crew_chat','r91_chat_people','r91_chat_people']) {
  const r = await pg.exec(fs.readFileSync(new URL(`../supabase_${f}.sql`, import.meta.url),'utf8'));
  const c = r.at(-1).rows; if(!c.every(x=>x.ok)) throw Error(JSON.stringify(c));
}
let pass=0, fail=0; const ok=(n,c,x)=>{ c?pass++:(fail++,console.log('FAIL',n,x??'')); };
const as = async (u, q, p=[]) => { await pg.query(`select set_config('t.uid',$1,false)`,[u?U(u):'']); await pg.exec(`set role ${u?'authenticated':'anon'}`);
  try { return { rows:(await pg.query(q,p)).rows }; } catch(e){ return { err:e.code, m:e.message }; } finally { await pg.exec('reset role'); } };
let n=9000; const send=(u,job,body,id)=>as(u,'select send_crew_message($1,$2,$3) r',[id??U(n++),job?U(job):null,body]);
const list=async u=>(await as(u,'select * from crew_chat_list()')).rows; const read=async u=>(await as(u,'select * from crew_messages order by sent_at')).rows??'denied';
const id=U(8000);
let r=await send(11,501,'  gate code 4417 \n',id); ok('crew sends on own job', r.rows?.[0].r.body==='gate code 4417',r); ok('server writes the name', r.rows?.[0].r.sender_name==='Cal Crew');
r=await send(11,501,'gate code 4417',id); ok('resend is one message', r.rows && (await read(11)).length===1,r);
ok('someone else reusing the id is refused',(await send(10,501,'x',id)).err==='42501');
ok('crew refused on a job not theirs',(await send(11,502,'x')).err==='42501');
ok('owner refused on another company job',(await send(10,601,'x')).err==='42501');
ok('owner refused on a made-up job',(await send(10,999,'x')).err==='42501');
ok('empty refused',(await send(11,501,'  \n')).err==='22023'); ok('too long refused',(await send(11,501,'a'.repeat(2001))).err==='22023');
ok('owner sends team',!!(await send(10,null,'Shop at 7')).rows); ok('owner sends on Jones',!!(await send(10,502,'secret')).rows);
ok('other crew on job reads it',(await read(12)).length===2,await read(12)); ok('crew never sees Jones',!(await read(11)).some(m=>m.body==='secret'));
ok('owner sees all 3',(await read(10)).length===3); ok('other company sees none',(await read(20)).length===0);
ok('switched-off crew sees none',(await read(13)).length===0); ok('switched-off crew cannot send',(await send(13,null,'x')).err==='42501');
ok('unlinked login gets team only',(await read(14)).length===1);
ok('visitor refused table',(await as(null,'select * from crew_messages')).err==='42501'); ok('visitor refused list',(await as(null,'select * from crew_chat_list()')).err==='42501');
for (const q of [`insert into crew_messages(id,company_id,body) values('${U(1)}','${U(1)}','x')`,`update crew_messages set body='x'`,`delete from crew_messages`,`select * from crew_chat_reads`,`select crew_message_push_ok('x')`]) ok('refused: '+q,(await as(10,q)).err==='42501');
let l=await list(11); ok('list: team first then Smith',l.length===2&&l[0].job_sync_id===null&&l[1].job_name==='Smith',l); ok('own message not unread',Number(l[1].unread)===0); ok('team unread 1',Number(l[0].unread)===1);
l=await list(12); ok('Dee has 1 unread on Smith',Number(l[1].unread)===1);
const at=(await pg.query(`select sent_at::text a from crew_messages where id='${id}'`)).rows[0].a;
ok('mark read works',!(await as(12,'select mark_crew_chat_read($1,$2)',[U(501),at])).err); ok('then 0 unread',Number((await list(12))[1].unread)===0);
ok('cannot mark a chat not yours',(await as(12,'select mark_crew_chat_read($1,now())',[U(502)])).err==='42501');
await send(11,501,'another'); ok('new one counts again',Number((await list(12))[1].unread)===1);
await as(12,'select mark_crew_chat_read($1,$2)',[U(501),'2020-01-01']); ok('old mark never goes backwards',Number((await list(12))[1].unread)===1);
const people=async(u,c)=>(await as(u,'select name from crew_chat_people($1)',[c])).rows?.map(x=>x.name).join();
const start=async(u,...p)=>await as(u,'select start_crew_chat($1) g',[p.map(U)]);
const tag=(u,c,body,...t)=>as(u,'select send_crew_message($1,$2,$3,$4) r',[U(n++),c,body,t.map(U)]);
await pg.exec('begin');
// --- r91: private chats and tags (undone below, so r90's checks see only their own rows)
ok('team people: all but me and anyone switched off',await people(11,null)==='Dee Crew,New Crew,Olive Owner',await people(11,null));
ok('job people: office and the crew on it',await people(11,U(501))==='Dee Crew,Olive Owner',await people(11,U(501)));
ok('people of a job not mine: nobody',await people(11,U(502))===''); ok('people of another company: nobody',await people(20,U(501))==='');
let g=await start(11,12); const G=g.rows?.[0].g; ok('start a private chat',!!G,g);
ok('same people, same chat, whoever starts it',(await start(12,11)).rows[0].g===G&&(await start(12,11,11,12)).rows[0].g===G);
ok('one more person, another chat',(await start(11,12,10)).rows[0].g!==G);
ok('listed for who started it, named after the other',(await list(11)).some(c=>c.job_sync_id===G&&c.is_group&&c.job_name==='Dee Crew')); ok('not listed for the other until something is said',!(await list(12)).some(c=>c.job_sync_id===G));
r=await as(11,'select send_crew_message(p_id=>$1,p_job_sync_id=>$2,p_body=>$3) r',[U(n++),G,'between us']); ok('a phone from before r91 can still send, here too',!!r.rows,r);
ok('both read it',(await read(11)).some(m=>m.body==='between us')&&(await read(12)).some(m=>m.body==='between us'));
ok('the owner does not',!(await read(10)).some(m=>m.body==='between us')&&!(await list(10)).some(c=>c.job_sync_id===G)&&await people(10,G)==='');
await pg.query(`insert into jobs values ($1,$2,'Fake',null)`,[U(1),G]); ok('a job made with the same id opens nothing',!(await read(10)).some(m=>m.body==='between us')&&!(await list(10)).some(c=>c.last_body==='between us'));
l=(await list(12)).find(c=>c.job_sync_id===G); ok('Dee sees it unread, from Cal',l?.unread==1&&l.job_name==='Cal Crew'&&l.tagged===false,l);
r=await tag(11,G,'@Dee Crew now',12,10,13); ok('only people in the chat stay tagged',r.rows?.[0].r.tagged.join()===U(12),r); ok('the tag shows',(await list(12)).find(c=>c.job_sync_id===G).tagged===true); ok('not to who wrote it',(await list(11)).find(c=>c.job_sync_id===G).tagged===false);
await as(12,'select mark_crew_chat_read($1,now())',[G]); ok('reading clears the tag',(await list(12)).find(c=>c.job_sync_id===G).tagged===false);
await pg.exec(`update employees set is_active=false where profile_id='${U(12)}'`); ok('switched off: private chat goes too',!(await read(12)).some(m=>m.job_sync_id===G)&&!(await list(12)).length);
await pg.exec(`update employees set is_active=true where profile_id='${U(12)}'`);
await pg.exec('reset role');
for (const role of ['OWNER','MANAGER','SALES','ACCOUNTANT','FOREMAN','CREW']) for (const o of ['','-SEE_MONEY','-SEE_MONEY,-EDIT_JOBS,-SCHEDULE_AND_ASSIGN','+EDIT_JOBS']) {
  await pg.query(`update profiles set role=$1, permission_overrides=$2 where id=$3`,[role,o,U(14)]); await pg.query(`select set_config('t.uid',$1,false)`,[U(14)]);
  const x=(await pg.query(`select sees_all_jobs() a, person_sees_all_jobs($1) b`,[U(14)])).rows[0];
  ok('the rule about others matches the rule about me: '+role+' '+o,x.a===x.b,x); }
await pg.exec('rollback');
const G2=(await start(11,12)).rows[0].g;
ok('outsider cannot write in it',(await tag(10,G2,'x')).err==='42501'); ok('another company cannot',(await tag(20,G2,'x')).err==='42501');
ok('cannot start with a stranger',(await start(11,20)).err==='42501'); ok('nor somebody switched off',(await start(11,13)).err==='42501'); ok('nor alone',(await start(11,11)).err==='22023');
ok('switched-off login cannot start one',(await start(13,11)).err==='42501'); ok('visitor cannot',(await as(null,`select start_crew_chat('{}')`)).err==='42501');
ok('members table is closed',(await as(11,'select * from crew_group_members')).err==='42501'); ok('helper about others is closed',(await as(11,'select person_sees_all_jobs($1)',[U(10)])).err==='42501');
await pg.exec('delete from crew_groups');
const calls=(await pg.query('select * from net.calls')).rows; ok('one alert per message',calls.length===4,calls.length); ok('alert carries only the id',calls.every(c=>Object.keys(c.body).join()==='message_id'));
await pg.exec(`update job_assignments set ended_at=now()`); ok('taken off the job: chat goes',!(await read(12)).some(m=>m.job_sync_id)&&(await list(12)).length===1);
await pg.exec(`update jobs set cancelled_at=now() where sync_id='${U(501)}'`); ok('cancelled: crew lose it',!(await read(11)).some(m=>m.job_sync_id)); ok('cancelled: office keeps it',(await read(10)).length===4);
await pg.exec(`update companies set suspended=true where id='${U(1)}'`); ok('suspended reads none',(await read(10)).length===0&&(await list(10)).length===0); ok('suspended cannot send',(await send(10,null,'x')).err==='42501');
await pg.exec(`update companies set suspended=false`); let last; for(let i=0;i<61;i++) last=await send(10,null,'m'+i); ok('flood stopped',last.err==='54000',last);
await pg.exec(`delete from vault.secrets`); ok('no secret: message still saved',!!(await send(11,null,'still')).rows);
await pg.exec(`delete from profiles where id='${U(11)}'`); ok('account removed, words stay',(await pg.query(`select sender_name from crew_messages where id='${id}'`)).rows[0].sender_name==='Cal Crew');
console.log({pass,fail});
process.exit(fail ? 1 : 0);
