-- r144 -- WHAT IT COSTS TO KEEP THE BUSINESS OPEN, ONE NUMBER A MONTH.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live. Any order with the website:
-- before this file the report shows nothing about running costs.
--
-- What was missing: the report's profit is what the jobs made before rent,
-- insurance, trucks and office pay, so a month can read as a good one and lose
-- money. The owner types what those come to in a month; the report takes the
-- share of its dates off the profit of the jobs installed in them.
--
--   company_running_costs            one row per company. Nobody reads or
--                                    writes it directly.
--   my_running_costs()               {monthly, may_edit} for who has SEE_MONEY,
--                                    null for everybody else.
--   set_my_running_costs(p_monthly)  an owner or manager with SEE_MONEY.
--                                    0 or null takes the number away.
--
-- Safe to run twice.
--
-- TO UNDO:
--   drop function if exists public.set_my_running_costs(numeric);
--   drop function if exists public.my_running_costs();
--   drop table if exists public.company_running_costs;

begin;
set local lock_timeout = '5s';

create table if not exists public.company_running_costs (
    company_id  uuid primary key references public.companies(id) on delete cascade,
    monthly     numeric(12, 2) not null check (monthly > 0 and monthly <= 10000000),
    set_by      uuid,
    set_at      timestamptz not null default now()
);
comment on table public.company_running_costs is
  'What the company spends a month whatever it builds (r144). Read and written only through my_running_costs() and set_my_running_costs().';

alter table public.company_running_costs enable row level security;
revoke all on public.company_running_costs from public, anon, authenticated;
grant all on public.company_running_costs to service_role;

create or replace function public.my_running_costs()
returns jsonb language sql stable security definer set search_path to '' as $f$
    select case when coalesce(public.has_permission('SEE_MONEY'), false)
                 and public.company_is_suspended() is false
           then jsonb_build_object('monthly', coalesce(c.monthly, 0),
                                   'may_edit', p.role::text in ('OWNER', 'MANAGER')) end
      from public.profiles p
      left join public.company_running_costs c on c.company_id = p.company_id
     where p.id = auth.uid() and p.company_id is not null
$f$;

create or replace function public.set_my_running_costs(p_monthly numeric)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
    co uuid; r text;
begin
    select company_id, role::text into co, r from public.profiles where id = auth.uid();
    if co is null or r not in ('OWNER', 'MANAGER') or public.company_is_suspended() is not false
       or not coalesce(public.has_permission('SEE_MONEY'), false) then
        raise exception 'Running costs are for the owner and managers who see money.' using errcode = '42501';
    end if;
    if p_monthly < 0 or p_monthly > 10000000 then
        raise exception 'That is not a monthly amount.' using errcode = '22023';
    end if;
    -- Rounded first: a tenth of a cent is nothing, and the table refuses 0.
    if coalesce(round(p_monthly, 2), 0) = 0 then
        delete from public.company_running_costs where company_id = co;
    else
        insert into public.company_running_costs as c (company_id, monthly, set_by)
        values (co, round(p_monthly, 2), auth.uid())
        on conflict (company_id) do update
           set monthly = excluded.monthly, set_by = excluded.set_by, set_at = now();
    end if;
    return public.my_running_costs();
end $f$;

revoke all     on function public.my_running_costs() from public, anon;
revoke all     on function public.set_my_running_costs(numeric) from public, anon;
grant  execute on function public.my_running_costs() to authenticated;
grant  execute on function public.set_my_running_costs(numeric) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Every row must read true.
select 'nobody signed in reads or writes the table itself' as check,
       not has_table_privilege('authenticated', 'public.company_running_costs', 'select')
       and not has_table_privilege('authenticated', 'public.company_running_costs', 'insert')
       and not has_table_privilege('anon', 'public.company_running_costs', 'select') as ok
union all
select 'nobody signed out can ask or set',
       not has_function_privilege('anon', 'public.my_running_costs()', 'execute')
       and not has_function_privilege('anon', 'public.set_my_running_costs(numeric)', 'execute');
