-- ============================================================
-- FenceFlow -- R89: what a cancelled job does, and bringing one back
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
-- Needs: r71 and r84 already applied.
--
-- NOT APPLIED. Written 12 December 2026. Asked for by the owner: "to be able to
-- uncancel the job too". Until it has run, the button in the office and on the
-- phone answers that the job could not be brought back, and changes nothing.
--
-- WHAT THIS ADDS
--   uncancel_job(jsync): one transaction that clears the cancellation, closes
--   the customer's request so a later cancellation does not count from the old
--   day, and writes the audit log line that says who did it and what the
--   cancellation was. Cancelling again takes a fresh figure (r71).
--
--   The booked day is cleared with it: that day was given away, so the job comes
--   back asking for a new one. The audit line keeps the old date.
--
--   His choices, 12 December 2026, for what cancelling does:
--   jobs.cancellation_code   why, from a short list, so Reports can count it.
--   jobs.cancel_todos        which of the office's follow-up items are ticked off.
--   my_visible_job_sync_ids  a cancelled job leaves the crew's list. Their
--                            shifts still upload and still count.
--   jobs_crew                says so to a foreman, who sees every job and no money.
--   job-change-push          also fires when a job is cancelled or brought back,
--                            so notify-job-change can tell the crew on it.
--
-- WHAT IT LEAVES ALONE
--   The status, the approval, the signature, the price and every payment. A
--   refund already recorded stays recorded, so what is owed goes up by it.
--   Payment links closed by the cancellation stay closed: send a new one.
--
-- TO UNDO: drop function if exists public.uncancel_job(uuid); re-run
--   supabase_crew_job_scope.sql for my_visible_job_sync_ids. The two columns and
--   the wider view and trigger can stay: nothing older reads them.
-- ============================================================

begin;

alter table public.jobs
  add column if not exists cancellation_code text,
  add column if not exists cancel_todos jsonb not null default '{}'::jsonb;

alter table public.jobs drop constraint if exists jobs_cancellation_code_known;
alter table public.jobs add constraint jobs_cancellation_code_known check (cancellation_code in (
  'PRICE', 'CANT_AFFORD', 'CHOSE_OTHER', 'CHANGED_MIND', 'HOA_PERMIT', 'TIMING', 'MOVING',
  'WE_CANNOT', 'DUPLICATE', 'OTHER', 'CUSTOMER_ONLINE'));

-- As it stood live on 12 December 2026, plus the two cancelled_at tests.
create or replace function public.my_visible_job_sync_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
    select j.sync_id from public.jobs j
     where j.company_id = public.current_company_id()
       and j.cancelled_at is null
       and j.assigned_employee_sync_id in (select s::text from public.my_employee_sync_ids() s)
    union
    select a.job_sync_id from public.job_assignments a
     where a.company_id = public.current_company_id()
       and a.ended_at is null
       and a.employee_sync_id in (select public.my_employee_sync_ids())
       and not exists (select 1 from public.jobs c
                        where c.company_id = a.company_id and c.sync_id = a.job_sync_id
                          and c.cancelled_at is not null)
$$;

-- Appended to the live view, whatever it carries today. is_cancelled is what
-- lets a phone tell "not cancelled" from "this view cannot say".
do $$
declare was text; now_is text;
begin
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs_crew' and column_name = 'is_cancelled') then
        return;
    end if;
    was := pg_get_viewdef('public.jobs_crew'::regclass, true);
    now_is := regexp_replace(was, '\n\s+FROM jobs\n',
        E',\n    cancelled_at,\n    cancellation_reason,\n    cancelled_at IS NOT NULL AS is_cancelled\n   FROM jobs\n');
    if now_is = was then raise exception 'r89: jobs_crew is not the shape this file expects; nothing changed'; end if;
    execute 'create or replace view public.jobs_crew with (security_barrier = true) as ' || now_is;
end $$;

-- The trigger's own definition holds its secret, so it is read from the
-- database and changed there, never written down here.
do $$
declare was text; now_is text;
begin
    select pg_get_triggerdef(oid) into was from pg_trigger
     where tgrelid = 'public.jobs'::regclass and tgname = 'job-change-push' and not tgisinternal;
    if was is null then raise exception 'r89: job-change-push is missing'; end if;
    if was ~ 'UPDATE OF [a-z_, ]*cancelled_at' then return; end if;
    now_is := regexp_replace(was, 'UPDATE OF ([a-z_, ]+) ON public\.jobs', 'UPDATE OF \1, cancelled_at ON public.jobs');
    if now_is = was then raise exception 'r89: job-change-push is not the shape this file expects; nothing changed'; end if;
    execute 'drop trigger "job-change-push" on public.jobs';
    execute now_is;
end $$;

create or replace function public.uncancel_job(jsync uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    j public.jobs%rowtype;
    co uuid := public.current_company_id();
    who uuid := auth.uid();
begin
    -- Not `<> true`: an unanswered permission is a refusal.
    if who is null or co is null
       or public.company_is_suspended() is not false
       or public.has_permission('EDIT_JOBS') is not true
       or public.has_permission('SEE_MONEY') is not true then
        raise exception 'You do not have permission to bring this job back.' using errcode = '42501';
    end if;

    select * into j from public.jobs
     where company_id = co and sync_id = jsync and deleted_at is null
     for update;
    if not found then
        raise exception 'That job is not in this company.' using errcode = 'P0002';
    end if;
    -- A second press, or the phone and the office at once. Already done.
    if j.cancelled_at is null then
        return false;
    end if;

    update public.jobs
       set cancelled_at = null, cancelled_by = null,
           cancellation_reason = null, cancellation_retained = null,
           cancellation_code = null, cancel_todos = '{}'::jsonb, scheduled_date = null
     where id = j.id;

    update public.job_cancel_requests
       set resolved_at = now(), resolved_by = who
     where company_id = co and job_sync_id = jsync and resolved_at is null;

    insert into public.audit_log (
        company_id, actor, actor_email, table_name, record_id, action,
        field, old_value, new_value, label)
    values (
        co, who, (select email from auth.users where id = who), 'jobs', j.sync_id::text, 'update',
        'cancelled_at',
        concat_ws(' | ', j.cancelled_at::text, nullif(btrim(coalesce(j.cancellation_reason, '')), ''),
                  'kept ' || j.cancellation_retained::text,
                  'was booked for ' || j.scheduled_date::text),
        null, coalesce(j.customer_name, ''));
    return true;
end $$;

revoke all on function public.uncancel_job(uuid) from public, anon, authenticated;
grant execute on function public.uncancel_job(uuid) to authenticated;

comment on function public.uncancel_job(uuid) is
  'Brings a cancelled job back. EDIT_JOBS and SEE_MONEY, own company only. Moves no money and changes no status, approval or price.';

do $$
begin
    if has_function_privilege('anon', 'public.uncancel_job(uuid)', 'execute') then
        raise exception 'r89: uncancel_job is open to signed-out callers';
    end if;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs_crew'
                  and column_name in ('contract_total', 'accepted_total', 'amount_paid', 'cancellation_retained')) then
        raise exception 'r89: the crew view carries money';
    end if;
end $$;

commit;

select 'uncancel_job installed' as done;
