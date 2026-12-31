-- r146 -- A COMPANY THAT NEVER CHOSE A TIME ZONE GETS ITS OFFICE'S, NOT NEW YORK'S.
--
-- WRITTEN 2026-12-30.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live. Any order with the website:
-- before this file the office asks once a page load, is refused, and goes on.
--
-- What was wrong: payment-receipt and quote-approval-email date their letters by
-- follow_up_settings.timezone. A company that never opened Automation has no
-- row, so they use New York: a payment taken in Los Angeles at 9:30 in the
-- evening gets a receipt dated the next day.
--
--   note_company_time_zone(p_timezone)   the office calls it when it finds no
--     row. Makes the row with every switch off (what no row already means) and
--     that time zone. A row that is there is NEVER touched, so it cannot undo a
--     setting, not even one saved a moment earlier from another computer.
--     true = a row was made. Only for who may change these settings.
--
-- Companies that already have a row keep the zone in it: the Automation tab now
-- says so when that is not the clock of the computer in front of you.
--
-- Safe to run twice.
--
-- TO UNDO:
--   drop function if exists public.note_company_time_zone(text);
-- (rows it made may stay: they switch nothing on)

begin;
set local lock_timeout = '5s';

create or replace function public.note_company_time_zone(p_timezone text)
returns boolean language plpgsql security definer set search_path to '' as $f$
declare
    co uuid := public.current_company_id();
begin
    if co is null or not coalesce(public.has_permission('EDIT_CATALOG_AND_SETTINGS'), false) then
        raise exception 'You cannot change follow-up settings.' using errcode = '42501';
    end if;
    -- Asked first: listing the zones reads files, and this is the usual answer.
    if exists (select 1 from public.follow_up_settings where company_id = co) then
        return false;
    end if;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
        return false;
    end if;
    insert into public.follow_up_settings (company_id, timezone, updated_by)
    values (co, p_timezone, auth.uid())
    on conflict (company_id) do nothing;
    return found;
end $f$;

revoke all     on function public.note_company_time_zone(text) from public, anon;
grant  execute on function public.note_company_time_zone(text) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Every row must read true.
select 'nobody signed out can call it' as check,
       not has_function_privilege('anon', 'public.note_company_time_zone(text)', 'execute') as ok
union all
select 'a row made this way sends nothing (every switch is off by default)',
       not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'follow_up_settings'
                      and data_type = 'boolean' and coalesce(column_default, '') <> 'false')
union all
select 'the row needs nothing this file does not give it',
       not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'follow_up_settings'
                      and is_nullable = 'NO' and column_default is null and column_name <> 'company_id');
