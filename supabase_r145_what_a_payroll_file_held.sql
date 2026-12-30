-- r145 -- WHAT A PAYROLL FILE HELD.
--
-- WRITTEN 2026-12-30.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live. Any order with the website:
-- before this file the export works as it did and says nothing about older files.
--
-- What was missing: nothing recorded which shifts and which per-foot pay had
-- been in a payroll file. A shift approved after its week's file was made, or
-- per-foot pay whose job moved to another week, was in no file or in two, and
-- the office could only be told to look. Now the office notes down what each
-- file it makes held, and the next export compares.
--
-- It changes nobody's pay and no file's contents. "In a file" is not "paid":
-- FenceFlow does not know who was paid.
--
--   payroll_filed_items        one row per company, thing and week. Nobody
--                              reads or writes it directly.
--                              item: 'week'                a file covered this week
--                                    's:<shift>:<person>'  a shift paid by the hour
--                                                          (feet: its paid hours)
--                                    'f:<shift>:<person>'  a shift paid by the foot
--                                    'c:<person>:<job>'    this per-foot pay
--                              A second file for a week keeps the rows of the
--                              first; the ones it did not hold are older than
--                              the week's own row, and are told apart by that.
--   payroll_filed()            all of it, for who has SEE_PAY; null for
--                              everybody else. Weeks and shifts of the last
--                              400 days, per-foot pay of any age. l: it was in
--                              the newest file made for its week.
--   note_payroll_file(...)     what the file just made held. SEE_PAY.
--
-- Safe to run twice.
--
-- TO UNDO:
--   drop function if exists public.note_payroll_file(date[], jsonb, jsonb);
--   drop function if exists public.payroll_filed();
--   drop table if exists public.payroll_filed_items;

begin;
set local lock_timeout = '5s';

create table if not exists public.payroll_filed_items (
    company_id  uuid not null references public.companies(id) on delete cascade,
    item        text not null check (length(item) <= 200),
    week        date not null,
    feet        numeric,
    pay         numeric,
    first_at    timestamptz not null default now(),
    last_at     timestamptz not null default now(),
    last_by     uuid,
    primary key (company_id, item, week)
);
comment on table public.payroll_filed_items is
  'What the office''s payroll files held: weeks, shifts and per-foot pay (r145). Read and written only through payroll_filed() and note_payroll_file().';

alter table public.payroll_filed_items enable row level security;
revoke all on public.payroll_filed_items from public, anon, authenticated;
grant all on public.payroll_filed_items to service_role;

create or replace function public.payroll_filed()
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare
    co uuid;
begin
    select company_id into co from public.profiles where id = auth.uid();
    if co is null or public.company_is_suspended() is not false
       or not coalesce(public.has_permission('SEE_PAY'), false) then
        return null;
    end if;
    return (
        select jsonb_build_object(
            'weeks', coalesce(jsonb_agg(i.week)
                filter (where i.item = 'week' and i.week > current_date - 400), '[]'::jsonb),
            'shifts', coalesce(jsonb_agg(jsonb_build_object(
                    'k', substr(i.item, 3), 'w', i.week, 'h', i.item like 's:%', 'f', i.feet, 'l', i.last_at >= f.last_at))
                filter (where (i.item like 's:%' or i.item like 'f:%') and i.week > current_date - 400), '[]'::jsonb),
            'credits', coalesce(jsonb_agg(jsonb_build_object(
                    'k', substr(i.item, 3), 'w', i.week, 'f', i.feet, 'p', i.pay, 'at', i.last_at, 'l', i.last_at >= f.last_at))
                filter (where i.item like 'c:%'), '[]'::jsonb))
          from public.payroll_filed_items i
          -- The week's own row is stamped by every file made for that week.
          join public.payroll_filed_items f
            on f.company_id = i.company_id and f.item = 'week' and f.week = i.week
         where i.company_id = co);
end $f$;

create or replace function public.note_payroll_file(p_weeks date[], p_shifts jsonb, p_credits jsonb)
returns boolean language plpgsql security definer set search_path to '' as $f$
declare
    co uuid;
begin
    select company_id into co from public.profiles where id = auth.uid();
    if co is null or public.company_is_suspended() is not false
       or not coalesce(public.has_permission('SEE_PAY'), false) then
        raise exception 'Payroll files are for people who see pay.' using errcode = '42501';
    end if;
    -- More than any real file holds: 50 people for ten years is 130,000 shifts.
    if coalesce(cardinality(p_weeks), 0) not between 1 and 2000
       or jsonb_typeof(p_shifts) is distinct from 'array' or jsonb_array_length(p_shifts) > 150000
       or jsonb_typeof(p_credits) is distinct from 'array' or jsonb_array_length(p_credits) > 50000 then
        raise exception 'That is not a payroll file.' using errcode = '22023';
    end if;
    -- A shift or pay with no name or no week is refused, not left out: a file
    -- noted down without its shifts would have every one of them called missed.
    if exists (select 1 from jsonb_array_elements(p_shifts) s where s ->> 'k' is null or s ->> 'w' is null)
       or exists (select 1 from jsonb_array_elements(p_credits) c where c ->> 'k' is null or c ->> 'w' is null) then
        raise exception 'That is not a payroll file.' using errcode = '22023';
    end if;
    -- One row per thing and week, sorted: the same row twice in one insert is
    -- refused, and two exports at once take their rows in the same order.
    insert into public.payroll_filed_items as t (company_id, item, week, feet, pay, last_by)
    select distinct on (n.item, n.week) co, n.item, n.week, n.feet, n.pay, auth.uid()
      from (select 'week' as item, w as week, null::numeric as feet, null::numeric as pay
              from unnest(p_weeks) w
            union all
            select case when (s ->> 'h')::boolean then 's:' else 'f:' end || (s ->> 'k'), (s ->> 'w')::date, (s ->> 'f')::numeric, null
              from jsonb_array_elements(p_shifts) s
            union all
            select 'c:' || (c ->> 'k'), (c ->> 'w')::date, (c ->> 'f')::numeric, (c ->> 'p')::numeric
              from jsonb_array_elements(p_credits) c) n
     where n.item is not null and n.week is not null
     order by n.item, n.week
    on conflict (company_id, item, week) do update
       set feet = excluded.feet, pay = excluded.pay, last_at = now(), last_by = excluded.last_by;
    return true;
end $f$;

revoke all     on function public.payroll_filed() from public, anon;
revoke all     on function public.note_payroll_file(date[], jsonb, jsonb) from public, anon;
grant  execute on function public.payroll_filed() to authenticated;
grant  execute on function public.note_payroll_file(date[], jsonb, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Every row must read true.
select 'nobody signed in reads or writes the table itself' as check,
       not has_table_privilege('authenticated', 'public.payroll_filed_items', 'select')
       and not has_table_privilege('authenticated', 'public.payroll_filed_items', 'insert')
       and not has_table_privilege('anon', 'public.payroll_filed_items', 'select') as ok
union all
select 'nobody signed out can ask or note',
       not has_function_privilege('anon', 'public.payroll_filed()', 'execute')
       and not has_function_privilege('anon', 'public.note_payroll_file(date[], jsonb, jsonb)', 'execute');
