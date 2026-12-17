-- r117: who is on the clock right now, on any phone.
--
-- APPLIED live 2026-12-17, with the owner's yes. Tested first on
-- a local copy with made-up data. Written on the night shift of 2026-12-16, then not
-- run anywhere. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
--
-- WHAT WAS WRONG
--   A shift goes to the cloud when it ends. While it runs, only the phone that
--   started it knows. So a foreman's phone and somebody's own phone could both
--   have the same person on the clock, and the office could not see who is
--   working.
--
-- WHAT THIS ADDS
--   open_clocks: one row per running clock per phone. A notice board, not a pay
--   record: time_entries stays the only thing anybody is paid from, and nothing
--   here writes to it.
--     report_open_clocks(p_device, p_clocks)  a phone says which clocks it has
--       running, all of them, every time. What it no longer names is removed.
--     who_is_on_the_clock(p_device)           the running clocks, without those
--       of the phone that asks.
--
-- WHO SEES WHAT: APPROVE_TIME sees the whole company. Anybody else sees only
-- their own. The phone's id is never given back. No rate and no money anywhere.
-- The table itself is closed: only these two functions reach it.
--
-- A CLOCK DISAPPEARS when its phone reports without it, when the finished shift
-- reaches time_entries (so a phone that died after sending cannot leave a ghost),
-- or after three days without a word from its phone.
--
-- The app and the office page work without this file: the phone then knows only
-- its own clocks, as today, and the office shows nothing new.
--
-- KIND: one new table, two new functions. No existing row or function changes.
--
-- To undo:
--   drop function if exists public.report_open_clocks(text, jsonb);
--   drop function if exists public.who_is_on_the_clock(text);
--   drop table if exists public.open_clocks;

begin;

create table if not exists public.open_clocks (
    company_id       uuid        not null references public.companies(id) on delete cascade,
    device_id        text        not null,
    shift_sync_id    text        not null,
    employee_sync_id text        not null,
    job_sync_id      text        not null,
    started_at       timestamptz not null,
    reported_by      uuid,
    seen_at          timestamptz not null default now(),
    primary key (company_id, device_id, shift_sync_id)
);

alter table public.open_clocks enable row level security;
revoke all on public.open_clocks from public, anon, authenticated;
grant all on public.open_clocks to service_role;

comment on table public.open_clocks is
  'Clocks running on phones right now (r117). A notice board: nobody is paid from it. Reached only through report_open_clocks() and who_is_on_the_clock().';

create or replace function public.report_open_clocks(p_device text, p_clocks jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    co uuid := public.current_company_id();
    kept int;
begin
    if auth.uid() is null or co is null or public.company_is_suspended() is not false then
        raise exception 'Sign in to share who is on the clock.' using errcode = '42501';
    end if;
    if p_device is null or length(p_device) not between 8 and 100 then
        raise exception 'This phone did not say which phone it is.' using errcode = '22023';
    end if;
    if p_clocks is null or jsonb_typeof(p_clocks) <> 'array' or jsonb_array_length(p_clocks) > 100 then
        raise exception 'The list of clocks is not right.' using errcode = '22023';
    end if;

    -- Two reports from one phone, one after the other.
    perform pg_advisory_xact_lock(hashtext('open_clocks:' || p_device));

    -- The whole list every time, so a report that got lost is put right by the
    -- next one. Also what this login left under another company on this phone.
    delete from public.open_clocks o
     where (o.device_id = p_device and (o.company_id = co or o.reported_by = auth.uid()))
        -- The same clock under an older id of this phone (app put back from a backup).
        or (o.company_id = co and o.shift_sync_id in
              (select x ->> 'shift_sync_id' from jsonb_array_elements(p_clocks) x));

    insert into public.open_clocks
        (company_id, device_id, shift_sync_id, employee_sync_id, job_sync_id, started_at, reported_by)
    select distinct on (c.shift_sync_id)
           co, p_device, c.shift_sync_id, c.employee_sync_id, c.job_sync_id, c.started_at, auth.uid()
      from jsonb_to_recordset(p_clocks)
           as c(shift_sync_id text, employee_sync_id text, job_sync_id text, started_at timestamptz)
     where coalesce(c.shift_sync_id, '') <> ''
       and length(c.shift_sync_id) <= 100
       and c.started_at <= now() + interval '10 minutes'
       -- Only people and jobs of this company; anything else is left out.
       and exists (select 1 from public.employees e
                    where e.company_id = co and e.sync_id::text = c.employee_sync_id)
       and exists (select 1 from public.jobs j
                    where j.company_id = co and j.sync_id::text = c.job_sync_id)
     order by c.shift_sync_id;
    get diagnostics kept = row_count;
    return kept;
end;
$fn$;

create or replace function public.who_is_on_the_clock(p_device text default null)
returns table (
    shift_sync_id    text,
    employee_sync_id text,
    employee_name    text,
    job_sync_id      text,
    job_name         text,
    started_at       timestamptz,
    seen_at          timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $fn$
    select o.shift_sync_id, o.employee_sync_id, e.name::text, o.job_sync_id,
           j.customer_name::text, o.started_at, o.seen_at
      from public.open_clocks o
      join public.employees e
        on e.company_id = o.company_id and e.sync_id::text = o.employee_sync_id and e.deleted_at is null
      join public.jobs j
        on j.company_id = o.company_id and j.sync_id::text = o.job_sync_id and j.deleted_at is null
     where auth.uid() is not null
       and o.company_id = public.current_company_id()
       and public.company_is_suspended() is false
       and (p_device is null or o.device_id <> p_device)
       and o.seen_at > now() - interval '3 days'
       and (coalesce(public.has_permission('APPROVE_TIME'), false)
            or coalesce(public.is_my_shift(o.employee_sync_id), false))
       and not exists (select 1 from public.time_entries t
                        where t.company_id = o.company_id and t.sync_id::text = o.shift_sync_id)
     order by o.started_at;
$fn$;

comment on function public.report_open_clocks(text, jsonb) is
  'A phone''s whole list of running clocks; replaces what that phone said before (r117).';
comment on function public.who_is_on_the_clock(text) is
  'Clocks running now, without those of the phone that asks. APPROVE_TIME sees the company, others only their own (r117).';

revoke execute on function public.report_open_clocks(text, jsonb) from public, anon;
revoke execute on function public.who_is_on_the_clock(text) from public, anon;
grant  execute on function public.report_open_clocks(text, jsonb) to authenticated;
grant  execute on function public.who_is_on_the_clock(text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Every row must read true.
select 'nobody reads the table directly' as check,
       not has_table_privilege('authenticated', 'public.open_clocks', 'select')
       and not has_table_privilege('anon', 'public.open_clocks', 'select') as ok
union all
select 'a phone can report', has_function_privilege('authenticated', 'public.report_open_clocks(text, jsonb)', 'execute')
union all
select 'a signed-in person can ask', has_function_privilege('authenticated', 'public.who_is_on_the_clock(text)', 'execute')
union all
select 'nobody signed out can do either',
       not has_function_privilege('anon', 'public.report_open_clocks(text, jsonb)', 'execute')
       and not has_function_privilege('anon', 'public.who_is_on_the_clock(text)', 'execute');
