-- r99: letting somebody go
--
-- release_seat already ends a login: the person's company goes blank, so every
-- row-level rule stops matching, and join_company refuses them until the owner
-- lifts it. What was missing:
--   * they were never told. The app read "no company yet" and offered to make one.
--   * their phone stayed on the list for notifications, their grant to company
--     email stayed, and so did any extra permissions. Being let back in later
--     would have brought those extras back with them.
--   * nothing recorded the leaving itself: last day, why, what was handed back.
--
-- Additive. release_seat keeps its name, its checks and its answer.
-- TO UNDO: run release_seat from supabase_removed_crew_patch.sql again, then
--   drop function public.my_removal_notice();
--   drop table public.employee_departures;   -- loses the leaving records

-- 1. The record of somebody leaving. One per person per company; leaving twice
--    writes over the first. Pay people only: a reason for leaving is not for
--    the rest of the crew.
create table if not exists public.employee_departures (
    company_id       uuid not null references public.companies(id) on delete cascade,
    employee_sync_id uuid not null,
    -- The login that was ended with it, so "put back on the crew" knows whom to let in.
    profile_id       uuid,
    last_day         date,
    reason           text not null default 'other'
                     check (reason in ('quit', 'let_go', 'laid_off', 'season_over', 'other')),
    note             text not null default '' check (length(note) <= 4000),
    -- Which steps are done. The steps themselves are the apps' to name.
    done             text[] not null default '{}' check (cardinality(done) <= 40),
    recorded_by      uuid default auth.uid(),
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    primary key (company_id, employee_sync_id)
);

alter table public.employee_departures enable row level security;
revoke all on public.employee_departures from anon, authenticated;
grant select, insert, update on public.employee_departures to authenticated;

drop policy if exists employee_departures_read on public.employee_departures;
create policy employee_departures_read on public.employee_departures
    for select to authenticated
    using (company_id = public.current_company_id() and public.has_permission('SEE_PAY'));

drop policy if exists employee_departures_add on public.employee_departures;
create policy employee_departures_add on public.employee_departures
    for insert to authenticated
    with check (company_id = public.current_company_id()
        and public.has_permission('SEE_PAY')
        and public.has_permission('EDIT_CATALOG_AND_SETTINGS')
        and exists (select 1 from public.employees e
                     where e.company_id = employee_departures.company_id
                       and e.sync_id = employee_departures.employee_sync_id));

drop policy if exists employee_departures_change on public.employee_departures;
create policy employee_departures_change on public.employee_departures
    for update to authenticated
    using (company_id = public.current_company_id()
        and public.has_permission('SEE_PAY')
        and public.has_permission('EDIT_CATALOG_AND_SETTINGS'))
    with check (company_id = public.current_company_id()
        and public.has_permission('SEE_PAY')
        and public.has_permission('EDIT_CATALOG_AND_SETTINGS'));

drop policy if exists employee_departures_not_suspended on public.employee_departures;
create policy employee_departures_not_suspended on public.employee_departures
    as restrictive for all to authenticated
    using (not public.company_is_suspended())
    with check (not public.company_is_suspended());

-- 2. Ending a login also ends what hung off it.
create or replace function public.release_seat(member_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    caller_company uuid;
begin
    select company_id into caller_company from profiles where id = auth.uid();
    if caller_company is null then
        raise exception 'You are not part of a business.';
    end if;
    if not exists (select 1 from profiles
                    where id = auth.uid() and company_id = caller_company and role = 'OWNER') then
        raise exception 'Only the owner can remove someone from the business.';
    end if;
    if member_id = auth.uid() then
        raise exception 'You cannot remove yourself from your own business.';
    end if;
    if not exists (select 1 from profiles where id = member_id and company_id = caller_company) then
        raise exception 'That person is not in your business.';
    end if;

    -- No more notifications about this company, and no company email. Neither is
    -- a record of work; both come back by signing in, or being granted, again.
    delete from device_tokens where user_id = member_id and company_id = caller_company;
    delete from mail_access where profile_id = member_id and company_id = caller_company;

    update profiles
       set company_id = null,
           requested_role = '',
           -- Extra permissions were given to somebody who worked here.
           permission_overrides = '',
           removed_from_company_id = caller_company,
           removed_at = now()
     where id = member_id;
end;
$function$;

-- 3. What a person who was removed may know: which company, when, and how to
--    reach it. Their own row only, nothing at all to anybody else, and nothing
--    once they belong somewhere again.
create or replace function public.my_removal_notice()
returns table(company_name text, phone text, email text, removed_at timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $function$
    select coalesce(nullif(btrim(s.settings ->> 'business_name'), ''), c.name, ''),
           coalesce(nullif(btrim(s.settings ->> 'phone'), ''), c.phone, ''),
           coalesce(nullif(btrim(s.settings ->> 'email'), ''), c.email, ''),
           p.removed_at
      from profiles p
      join companies c on c.id = p.removed_from_company_id
      left join company_settings s on s.company_id = c.id
     where p.id = auth.uid()
       and p.company_id is null
       and c.deleted_at is null;
$function$;

revoke all on function public.my_removal_notice() from public, anon;
grant execute on function public.my_removal_notice() to authenticated;
