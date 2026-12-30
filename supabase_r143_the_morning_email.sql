-- r143 -- THE MORNING EMAIL (an owner's or manager's own, off until they switch it on).
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live.
-- DEPLOY the morning-email function FIRST, then this, then the website. Before
-- this file the office does not show the switch.
-- ON THE COPY: put the copy's own address in the url below before running it,
-- or its clock keeps calling the live project.
--
-- What it adds:
--   * morning_emails: one row per person who switched it on. Row there = on.
--     Their hour, their time zone, their language, and the last day it went.
--   * my_morning_email() / set_my_morning_email(...): the office's switch. A
--     person sets only their own, and only an OWNER or a MANAGER who sees
--     every job (sees_all_jobs): the letter names them all.
--   * claim_morning_emails(n): the function's. Takes the people whose hour has
--     come where they are, and marks the day in the same statement, so nobody
--     gets two. Three hours after the hour it is too late for that day: a
--     clock that was down does not write "good morning" at night.
--   * a clock (pg_cron, as r97) that looks every ten minutes and calls the
--     function only when somebody is due.
--
-- The secret is made here, kept in Vault, never printed (as r85 and r140).
-- Safe to run twice.
--
-- TO UNDO:
--   select cron.unschedule('morning-email');
--   drop function if exists private.send_morning_emails_if_due();
--   drop function if exists public.claim_morning_emails(integer);
--   drop function if exists public.set_my_morning_email(boolean, integer, text, text);
--   drop function if exists public.my_morning_email();
--   drop function if exists public.morning_email_door_ok(text);
--   drop function if exists private.morning_email_due(public.morning_emails);
--   drop table if exists public.morning_emails;
--   delete from vault.secrets where name = 'morning_email_secret';

create extension if not exists pg_cron;

begin;
set local lock_timeout = '5s';

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.morning_emails (
    profile_id  uuid primary key references public.profiles(id) on delete cascade,
    company_id  uuid not null references public.companies(id) on delete cascade,
    send_hour   smallint not null default 6 check (send_hour between 4 and 11),
    timezone    text not null,
    lang        text not null default 'en' check (lang in ('en', 'es', 'fr')),
    -- The person's own calendar day it last went (or was found empty).
    last_day    date,
    created_at  timestamptz not null default now()
);
comment on table public.morning_emails is
  'One row per person who switched the morning email on (r143). Written by set_my_morning_email and claim_morning_emails only.';

-- RLS on and no policy: signed-in people go through the two functions below.
alter table public.morning_emails enable row level security;
revoke all on public.morning_emails from public, anon, authenticated;
grant select, update on public.morning_emails to service_role;

create or replace function public.my_morning_email()
returns jsonb language sql stable security definer set search_path to '' as $f$
    select case
        when p.role::text not in ('OWNER', 'MANAGER') then null
        -- The letter names every job: not for a manager kept to their own jobs.
        when not coalesce(public.sees_all_jobs(), false) then null
        else jsonb_build_object('on', m.profile_id is not null, 'hour', coalesce(m.send_hour, 6))
        end
      from public.profiles p
      left join public.morning_emails m on m.profile_id = p.id and m.company_id = p.company_id
     where p.id = auth.uid() and p.company_id is not null
$f$;
revoke all     on function public.my_morning_email() from public, anon;
grant  execute on function public.my_morning_email() to authenticated;

create or replace function public.set_my_morning_email(p_on boolean, p_hour integer, p_timezone text, p_lang text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
    co uuid; r text; here timestamp;
begin
    -- Off is for anybody: somebody who was a manager can still stop theirs.
    if p_on is not true then
        delete from public.morning_emails where profile_id = auth.uid();
        return public.my_morning_email();
    end if;
    select company_id, role::text into co, r from public.profiles where id = auth.uid();
    if co is null or r not in ('OWNER', 'MANAGER') or not coalesce(public.sees_all_jobs(), false) then
        raise exception 'The morning email is for the owner and managers.' using errcode = '42501';
    end if;
    if p_hour is null or p_hour not between 4 and 11 then
        raise exception 'Pick an hour between 4 and 11.' using errcode = '22023';
    end if;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
        raise exception 'This browser''s time zone is not known.' using errcode = '22023';
    end if;
    here := now() at time zone p_timezone;
    -- Switched on after today's hour: the first one is tomorrow's. An hour
    -- moved on a day it already went does not send a second.
    insert into public.morning_emails as m (profile_id, company_id, send_hour, timezone, lang, last_day)
    values (auth.uid(), co, p_hour, p_timezone,
            case when p_lang in ('es', 'fr') then p_lang else 'en' end,
            case when extract(hour from here) >= p_hour then here::date end)
    on conflict (profile_id) do update
       set company_id = excluded.company_id, send_hour = excluded.send_hour,
           timezone = excluded.timezone, lang = excluded.lang,
           last_day = greatest(m.last_day, excluded.last_day);
    return public.my_morning_email();
end $f$;
revoke all     on function public.set_my_morning_email(boolean, integer, text, text) from public, anon;
grant  execute on function public.set_my_morning_email(boolean, integer, text, text) to authenticated;

-- Due: their hour has come today, not three hours ago, and no letter has gone
-- for today or later. "Later": a switch saved from a browser in a zone behind
-- the last one keeps the day the letter went there (greatest() above), which is
-- tomorrow here; "is distinct from" sent a second letter that morning.
-- And only somebody still the owner or a manager of that company: anybody else
-- is skipped by the function, and was claimed (and the function called) every
-- day for nothing. The row stays, so a manager made one again gets it again.
create or replace function private.morning_email_due(m public.morning_emails)
returns boolean language sql stable set search_path to '' as $f$
    select extract(hour from (now() at time zone m.timezone)) between m.send_hour and m.send_hour + 2
       and (m.last_day is null or m.last_day < (now() at time zone m.timezone)::date)
       and exists (select 1 from public.profiles p
                    where p.id = m.profile_id and p.company_id = m.company_id
                      and p.role::text in ('OWNER', 'MANAGER'))
$f$;
revoke all on function private.morning_email_due(public.morning_emails) from public, anon, authenticated;

create or replace function public.claim_morning_emails(p_limit integer)
returns table (profile_id uuid, company_id uuid, timezone text, lang text, day date, was date)
language sql security definer set search_path to '' as $f$
    with due as (
        select m.profile_id as pid, m.last_day as before
          from public.morning_emails m
         where private.morning_email_due(m)
         order by m.last_day nulls first, m.profile_id
         limit greatest(1, least(coalesce(p_limit, 1), 50))
         for update skip locked
    )
    update public.morning_emails m
       set last_day = (now() at time zone m.timezone)::date
      from due
     where m.profile_id = due.pid
    returning m.profile_id, m.company_id, m.timezone, m.lang, m.last_day, due.before
$f$;
revoke all     on function public.claim_morning_emails(integer) from public, anon, authenticated;
grant  execute on function public.claim_morning_emails(integer) to service_role;

create or replace function public.morning_email_door_ok(p_secret text)
returns boolean language plpgsql stable security definer set search_path to '' as $f$
declare stored text;
begin
    if p_secret is null or length(p_secret) <> 64 then return false; end if;
    select decrypted_secret into stored from vault.decrypted_secrets where name = 'morning_email_secret';
    if stored is null then return false; end if;
    return extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256')
         = extensions.digest(convert_to(stored, 'UTF8'), 'sha256');
end $f$;
revoke all     on function public.morning_email_door_ok(text) from public, anon, authenticated;
grant  execute on function public.morning_email_door_ok(text) to service_role;

do $r143$
begin
    if not exists (select 1 from vault.secrets where name = 'morning_email_secret') then
        perform vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'morning_email_secret',
            'Shared secret between private.send_morning_emails_if_due and the morning-email edge '
            'function (supabase_r143). Never expose. Rotate by deleting it and re-running that file. '
            'Leaking it lets somebody send today''s morning emails that are due anyway, once.');
    end if;
end $r143$;

create or replace function private.send_morning_emails_if_due()
returns text language plpgsql security definer set search_path to '' as $f$
declare s text;
begin
    if not exists (select 1 from public.morning_emails m where private.morning_email_due(m)) then
        return 'nobody due';
    end if;
    select decrypted_secret into s from vault.decrypted_secrets where name = 'morning_email_secret';
    if s is null then return 'no secret'; end if;
    perform net.http_post(
        url := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/morning-email',
        body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-fenceflow-morning', s),
        timeout_milliseconds := 150000);
    return 'called';
end $f$;
revoke all on function private.send_morning_emails_if_due() from public, anon, authenticated;

select cron.schedule('morning-email', '*/10 * * * *', 'select private.send_morning_emails_if_due()');

commit;

notify pgrst, 'reload schema';

-- What landed. Every row must say true. No row prints a secret or sends anything.
select 'signed-in people cannot read or write the table itself' as check,
       (not exists (select 1 from information_schema.role_table_grants
                     where table_schema = 'public' and table_name = 'morning_emails'
                       and grantee in ('anon', 'authenticated', 'PUBLIC')))::text as result
union all
select 'they cannot claim, or ask the door',
       (not has_function_privilege('authenticated', 'public.claim_morning_emails(integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.morning_email_door_ok(text)', 'execute')
        and not has_function_privilege('anon', 'public.set_my_morning_email(boolean, integer, text, text)', 'execute'))::text
union all
select 'the door refuses a wrong secret of the right length',
       (public.morning_email_door_ok(repeat('0', 64)) is false)::text
union all
select 'the clock is set once',
       ((select count(*) from cron.job where jobname = 'morning-email') = 1)::text
union all
-- Without it the clock fails every 10 minutes with nothing shown anywhere.
select 'the database can send requests (pg_net is installed)',
       (exists (select 1 from pg_extension where extname = 'pg_net'))::text;
