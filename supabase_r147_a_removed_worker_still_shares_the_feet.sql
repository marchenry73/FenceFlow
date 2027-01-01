-- r147: somebody taken off the crew still counts in the jobs they built.
--
-- STATUS: NOT APPLIED. Nothing here has run on any database.
--
-- WHY: per_foot_crew_count() tells a crew phone how many people paid by the
-- foot share a job. It left out anybody taken off the crew since, so two
-- people's job read as one person's, and the one still here saw the pay for
-- both halves. The office's payroll has counted them since a823
-- (website/js/lib/pay.mjs, perFootCredits); this is the same rule.
--
-- ORDER: with or after the phone build that counts them too ("For the phone
-- worker" in NIGHT_SHIFT_OFFICE.md). Before that build a crew phone would say
-- half and the owner's phone the whole.
--
-- KIND: one function replaced, its name, arguments, answer and grants as they
-- were. The text is supabase_per_foot_pay.sql's with the last count widened and
-- jobs.completed_at read. No table, no data.
--
-- TO UNDO: run the function in supabase_per_foot_pay.sql again.

set lock_timeout = '5s';

create or replace function public.per_foot_crew_count(p_job_sync_id uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $$
  with j as (
    select jb.sync_id, jb.company_id, jb.assigned_employee_sync_id, jb.completed_at
      from jobs jb
     where jb.sync_id = p_job_sync_id
       and jb.company_id = public.current_company_id()
       and jb.deleted_at is null
  ),
  worked as (
    select distinct t.employee_sync_id as sid
      from time_entries t
      join j on t.job_sync_id = j.sync_id and t.company_id = j.company_id
     where t.deleted_at is null
       and t.ended_at is not null
       and not (t.rejected_at is not null and t.approved_at is null)
       and coalesce(t.employee_sync_id, '') <> ''
  ),
  crew as (
    select sid from worked
    union
    select j.assigned_employee_sync_id from j
     where not exists (select 1 from worked)
       and coalesce(j.assigned_employee_sync_id, '') <> ''
  ),
  me as (
    select e.sync_id::text as sid
      from employees e
     where e.profile_id = auth.uid()
       and e.company_id = public.current_company_id()
       and e.deleted_at is null
  )
  select case
    when not exists (select 1 from j) then null
    when not (public.has_permission('SEE_PAY')
              or exists (select 1 from me where me.sid in (select sid from crew)))
      then null
    else (select count(*)::int
            from employees e
           where e.company_id = public.current_company_id()
             and e.pay_type = 'PER_FOOT'
             and e.sync_id::text in (select sid from crew)
             -- Taken off the crew since: still theirs when they clocked on it,
             -- or when it was finished before they left.
             and (e.deleted_at is null
                  or exists (select 1 from worked)
                  or exists (select 1 from j where j.completed_at <= e.deleted_at)))
  end;
$$;

revoke execute on function public.per_foot_crew_count(uuid) from public, anon;
grant  execute on function public.per_foot_crew_count(uuid) to authenticated;

-- Checks, one row each; every row should read true after the file.
select 'somebody taken off the crew is counted' as check,
       position('j.completed_at <= e.deleted_at' in pg_get_functiondef('public.per_foot_crew_count(uuid)'::regprocedure)) > 0 as ok
union all
select 'a visitor may not ask',
       not has_function_privilege('anon', 'public.per_foot_crew_count(uuid)', 'execute')
union all
select 'somebody signed in may',
       has_function_privilege('authenticated', 'public.per_foot_crew_count(uuid)', 'execute');
