-- r129: crew days off.
--
-- NOT APPLIED. Written on the night shift of 2026-12-25, never run anywhere.
-- Run it on a copy first, then live with the owner's yes.
-- Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
--
-- WHAT WAS MISSING
--   Nobody could write down that a crew member is off on a day (a holiday, a
--   doctor's visit, a week away). The schedule's week by crew showed that
--   person as free, and a job could be booked on them with no warning.
--
-- WHAT THIS ADDS
--   crew_days_off: one row per person per day off. A planning note, not a pay
--   record: nothing here touches time_entries or pay.
--     crew_days_off_between(p_from, p_to)          the days off in a range.
--     set_crew_days_off(p_employee, p_from, p_to, p_note)
--                                                  mark every day from..to (at
--                                                  most 60), note kept or
--                                                  replaced. Answers the number
--                                                  of days marked.
--     clear_crew_days_off(p_employee, p_from, p_to) unmark them. Answers the
--                                                  number of days unmarked.
--
-- WHO SEES WHAT: SCHEDULE_AND_ASSIGN (owner, manager, foreman) reads and marks
-- anybody in the company. Anybody else reads and marks only their own days
-- (is_my_shift: the crew record linked to their login). No rate, no money.
-- The table itself is closed: only these three functions reach it.
--
-- The office page works without this file: it then shows no Days off panel
-- and draws the week as before.
--
-- KIND: one new table, three new functions. No existing row or function changes.
--
-- To undo:
--   drop function if exists public.crew_days_off_between(date, date);
--   drop function if exists public.set_crew_days_off(text, date, date, text);
--   drop function if exists public.clear_crew_days_off(text, date, date);
--   drop table if exists public.crew_days_off;

begin;

create table if not exists public.crew_days_off (
    company_id       uuid        not null references public.companies(id) on delete cascade,
    employee_sync_id text        not null,
    day              date        not null,
    note             text        check (note is null or length(note) <= 200),
    set_by           uuid,
    set_at           timestamptz not null default now(),
    primary key (company_id, employee_sync_id, day)
);

create index if not exists crew_days_off_company_day on public.crew_days_off (company_id, day);

alter table public.crew_days_off enable row level security;
revoke all on public.crew_days_off from public, anon, authenticated;
grant all on public.crew_days_off to service_role;

comment on table public.crew_days_off is
  'Days a crew member cannot work (r129). A planning note: nobody is paid from it. Reached only through crew_days_off_between(), set_crew_days_off() and clear_crew_days_off().';

create or replace function public.crew_days_off_between(p_from date, p_to date)
returns table (
    employee_sync_id text,
    day              date,
    note             text
)
language sql
stable
security definer
set search_path to 'public'
as $fn$
    select o.employee_sync_id, o.day, o.note
      from public.crew_days_off o
      join public.employees e
        on e.company_id = o.company_id and e.sync_id::text = o.employee_sync_id and e.deleted_at is null
     where auth.uid() is not null
       and o.company_id = public.current_company_id()
       and public.company_is_suspended() is false
       and p_from is not null and p_to is not null
       and p_to - p_from between 0 and 400
       and o.day between p_from and p_to
       and (coalesce(public.has_permission('SCHEDULE_AND_ASSIGN'), false)
            or coalesce(public.is_my_shift(o.employee_sync_id), false))
     order by o.day, o.employee_sync_id;
$fn$;

create or replace function public.set_crew_days_off(p_employee text, p_from date, p_to date, p_note text default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    co uuid := public.current_company_id();
    clean text := nullif(btrim(coalesce(p_note, '')), '');
    marked int;
begin
    if auth.uid() is null or co is null or public.company_is_suspended() is not false then
        raise exception 'Sign in to mark days off.' using errcode = '42501';
    end if;
    if not (coalesce(public.has_permission('SCHEDULE_AND_ASSIGN'), false)
            or coalesce(public.is_my_shift(p_employee), false)) then
        raise exception 'This login can only mark its own days off.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.employees e
                    where e.company_id = co and e.sync_id::text = p_employee and e.deleted_at is null) then
        raise exception 'That person is not on this company''s crew.' using errcode = '22023';
    end if;
    if p_from is null or p_to is null or p_to < p_from then
        raise exception 'The last day off is before the first.' using errcode = '22023';
    end if;
    if p_to - p_from > 59 then
        raise exception 'Mark at most 60 days at a time.' using errcode = '22023';
    end if;
    -- One day wider than the page's own check (31 back, 369 ahead): current_date
    -- is the server's UTC day, a day ahead of the office's in its evening.
    if p_from < current_date - 32 or p_to > current_date + 370 then
        raise exception 'Days off are marked from a month ago to a year ahead.' using errcode = '22023';
    end if;
    if clean is not null and length(clean) > 200 then
        raise exception 'The note is longer than 200 characters.' using errcode = '22023';
    end if;

    insert into public.crew_days_off (company_id, employee_sync_id, day, note, set_by, set_at)
    select co, p_employee, g::date, clean, auth.uid(), now()
      from generate_series(p_from, p_to, interval '1 day') g
    -- A mark with no note keeps a day's note ("doctor" on Tuesday survives
    -- marking the whole week off); a mark with a note replaces it.
    on conflict (company_id, employee_sync_id, day)
    do update set note = coalesce(excluded.note, crew_days_off.note),
                  set_by = excluded.set_by, set_at = excluded.set_at;
    get diagnostics marked = row_count;
    return marked;
end;
$fn$;

create or replace function public.clear_crew_days_off(p_employee text, p_from date, p_to date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    co uuid := public.current_company_id();
    cleared int;
begin
    if auth.uid() is null or co is null or public.company_is_suspended() is not false then
        raise exception 'Sign in to change days off.' using errcode = '42501';
    end if;
    if not (coalesce(public.has_permission('SCHEDULE_AND_ASSIGN'), false)
            or coalesce(public.is_my_shift(p_employee), false)) then
        raise exception 'This login can only change its own days off.' using errcode = '42501';
    end if;
    if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
        raise exception 'Those days are not right.' using errcode = '22023';
    end if;

    delete from public.crew_days_off o
     where o.company_id = co and o.employee_sync_id = p_employee and o.day between p_from and p_to;
    get diagnostics cleared = row_count;
    return cleared;
end;
$fn$;

comment on function public.crew_days_off_between(date, date) is
  'Days off in a range. SCHEDULE_AND_ASSIGN sees the company, others only their own (r129).';
comment on function public.set_crew_days_off(text, date, date, text) is
  'Mark one person off on every day from..to, at most 60 (r129).';
comment on function public.clear_crew_days_off(text, date, date) is
  'Unmark one person''s days off from..to (r129).';

revoke execute on function public.crew_days_off_between(date, date) from public, anon;
revoke execute on function public.set_crew_days_off(text, date, date, text) from public, anon;
revoke execute on function public.clear_crew_days_off(text, date, date) from public, anon;
grant  execute on function public.crew_days_off_between(date, date) to authenticated;
grant  execute on function public.set_crew_days_off(text, date, date, text) to authenticated;
grant  execute on function public.clear_crew_days_off(text, date, date) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Every row must read true.
select 'nobody reads the table directly' as check,
       not has_table_privilege('authenticated', 'public.crew_days_off', 'select')
       and not has_table_privilege('anon', 'public.crew_days_off', 'select') as ok
union all
select 'a signed-in person can read, mark and clear',
       has_function_privilege('authenticated', 'public.crew_days_off_between(date, date)', 'execute')
       and has_function_privilege('authenticated', 'public.set_crew_days_off(text, date, date, text)', 'execute')
       and has_function_privilege('authenticated', 'public.clear_crew_days_off(text, date, date)', 'execute')
union all
select 'nobody signed out can do any of it',
       not has_function_privilege('anon', 'public.crew_days_off_between(date, date)', 'execute')
       and not has_function_privilege('anon', 'public.set_crew_days_off(text, date, date, text)', 'execute')
       and not has_function_privilege('anon', 'public.clear_crew_days_off(text, date, date)', 'execute');
