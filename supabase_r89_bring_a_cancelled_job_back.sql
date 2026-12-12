-- ============================================================
-- FenceFlow -- R88: a cancelled job can be brought back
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
-- WHAT IT LEAVES ALONE
--   The status, the approval, the signature, the price and every payment. A
--   refund already recorded stays recorded, so what is owed goes up by it.
--   Payment links closed by the cancellation stay closed: send a new one.
--
-- TO UNDO: drop function if exists public.uncancel_job(uuid);
-- ============================================================

begin;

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
           cancellation_reason = null, cancellation_retained = null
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
                  'kept ' || j.cancellation_retained::text),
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
end $$;

commit;

select 'uncancel_job installed' as done;
