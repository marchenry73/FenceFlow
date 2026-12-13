-- r93: changing the drawing asks for a new approval on a job with no saved scale too
-- APPLIED to production 2026-12-12. Written 12 December 2026. Additive: no table or column changes.
--
-- BEFORE: a job drawn on the plain grid and never given a scale is priced at 20
-- units a foot (DrawingScale.kt, pricing/load.ts), but the approval check measured
-- it with no scale at all: 0 feet before, 0 feet after. Making the fence longer
-- after the customer approved raised nothing. Half of the live jobs have no scale.
--
-- AFTER: the check measures at the scale the price uses. A survey photo nobody has
-- calibrated still has no length.
--
-- Both functions are supabase_r8_restore_proof_whole_job.sql's, with that one
-- expression changed. Approvals that stand today are not touched. A drawing already
-- waiting for a new approval can no longer be matched by putting it back, so the
-- customer approves again. Safe to run twice.
-- TO UNDO: run those two functions from r8 again, then drop drawing_scale.

begin;

create or replace function public.drawing_scale(j public.jobs)
returns double precision
language sql
immutable
set search_path to 'public'
as $$
  select case when j.calibration_pixels_per_foot > 0 then j.calibration_pixels_per_foot
              when coalesce(j.survey_storage_path, '') = '' then 20 end::double precision;
$$;

create or replace function public.reapp_on_run_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    j public.jobs%rowtype;
    ppf double precision;
    before_fp text := '';
    after_fp text := '';
    before_snap text := '';
    after_snap text := '';
    kind text;
    r public.fence_runs;
    restoring public.quote_reapprovals;
begin
    r := case when tg_op = 'DELETE' then old else new end;

    select * into j from public.jobs
        where sync_id = r.job_sync_id and company_id = r.company_id;

    -- An unapproved job with an unresolved withdrawal against it is the case
    -- this branch used to swallow: the approval has ALREADY been taken away, so
    -- quote_approved_at is null, and putting the drawing back would have looked
    -- like nothing worth checking. That is exactly when a restore matters.
    if not found then
        return case when tg_op = 'DELETE' then old else new end;
    end if;
    ppf := public.drawing_scale(j);

    if tg_op = 'INSERT' then
        kind := 'INSERT';
        after_fp := public.reapp_row_takeoff(new, ppf);
        after_snap := public.reapp_run_snapshot(new);
    elsif tg_op = 'DELETE' then
        kind := 'DELETE';
        before_fp := public.reapp_row_takeoff(old, ppf);
        before_snap := public.reapp_run_snapshot(old);
    else
        -- A soft delete is a delete. An undelete puts footage back, which is
        -- just as material.
        before_fp := case when old.deleted_at is not null then ''
                          else public.reapp_row_takeoff(old, ppf) end;
        after_fp  := case when new.deleted_at is not null then ''
                          else public.reapp_row_takeoff(new, ppf) end;
        before_snap := case when old.deleted_at is not null then ''
                            else public.reapp_run_snapshot(old) end;
        after_snap  := case when new.deleted_at is not null then ''
                            else public.reapp_run_snapshot(new) end;
        kind := case
            when old.deleted_at is null and new.deleted_at is not null then 'DELETE'
            when old.deleted_at is not null and new.deleted_at is null then 'INSERT'
            else 'UPDATE' end;
    end if;

    -- A restore is judged BEFORE the "nothing approved" shortcut, because a
    -- restore happens precisely when the approval is already gone.
    if j.quote_approved_at is null and coalesce(after_fp, '') <> '' then
        restoring := public.reapp_restores_approved_state(j.id, r.sync_id, after_fp);
        if restoring.id is not null then
            perform public.reapp_restore_approval(j.id, r.sync_id, restoring);
            return case when tg_op = 'DELETE' then old else new end;
        end if;
    end if;

    -- Unapproved job: nothing to protect. This is the branch that leaves
    -- ordinary quoting completely untouched.
    if j.quote_approved_at is null then
        return case when tg_op = 'DELETE' then old else new end;
    end if;

    -- An empty run arriving or leaving changes no number on the estimate.
    if coalesce(before_fp, '') = '' and public.reapp_is_empty(coalesce(after_fp, 'x')) then
        return case when tg_op = 'DELETE' then old else new end;
    end if;
    if coalesce(after_fp, '') = '' and public.reapp_is_empty(coalesce(before_fp, 'x')) then
        return case when tg_op = 'DELETE' then old else new end;
    end if;
    -- The whole point: same takeoff, same fence, approval stands.
    if before_fp = after_fp then
        return case when tg_op = 'DELETE' then old else new end;
    end if;

    -- The whole job as it stood a moment ago: this run's BEFORE takeoff, plus
    -- every other live run exactly as it is, since this write touched only one.
    perform public.reapp_withdraw_approval(
        j.id, r.sync_id, coalesce(r.label, ''), kind, before_fp, after_fp,
        before_snap, after_snap,
        coalesce(public.reapp_job_takeoff(
            j.sync_id, j.company_id, ppf, r.sync_id, before_fp), ''));

    return case when tg_op = 'DELETE' then old else new end;
end;
$fn$;

create or replace function public.reapp_restore_approval(
    jid uuid, run_sync uuid, q public.quote_reapprovals)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    j public.jobs%rowtype;
    who uuid := auth.uid();
    who_email text;
    job_now text;
begin
    select * into j from public.jobs where id = jid;
    if not found then return false; end if;

    -- The price has to be back too. An approval is a price and a length.
    if q.prior_contract_total is null
       or j.contract_total is null
       or abs(j.contract_total::numeric - q.prior_contract_total::numeric) > 0.005 then
        return false;
    end if;

    -- And the WHOLE job has to be back, not just this fence line.
    --
    -- The per-run test below cannot see a run added or removed while the job was
    -- already unapproved, because no withdrawal row is written then -- so run A
    -- could be restored onto a job whose run B had quietly gone, and the
    -- approval would return naming a job the customer never saw. This compares
    -- every live run's takeoff against the shape recorded while the approval
    -- stood.
    --
    -- Empty means the withdrawal predates the column. There is nothing to
    -- compare and no way to reconstruct it, so those rows keep the older, weaker
    -- proof rather than becoming unrestorable -- and the file header says so.
    if coalesce(q.job_takeoff_before, '') <> '' then
        job_now := public.reapp_job_takeoff(
            j.sync_id, j.company_id, public.drawing_scale(j));
        if coalesce(job_now, '') is distinct from q.job_takeoff_before then
            return false;
        end if;
    end if;

    select email into who_email from auth.users where id = who;

    -- Is any OTHER fence line on this job still altered? Asked BEFORE anything
    -- is marked settled: resolved_at and resolved_name mean "the customer
    -- approved again", and stamping them on a run whose job is still not the
    -- approved job would put a name against an approval that never happened,
    -- in the history the office reads.
    if exists (select 1 from public.quote_reapprovals
                where job_id = jid and resolved_at is null
                  and run_sync_id is distinct from run_sync) then
        return false;
    end if;

    update public.quote_reapprovals
       set resolved_at = now(),
           resolved_name = coalesce(q.prior_approved_name, '')
     where job_id = jid
       and run_sync_id is not distinct from run_sync
       and resolved_at is null;

    -- Same escape hatch reapp_withdraw_approval uses, for the same reason:
    -- 11_hold_reapproval_columns pins these columns against every ordinary
    -- caller, and this is not an ordinary caller.
    perform set_config('app.reapproval_clear', '1', true);
    update public.jobs set
        quote_approved_at                  = q.prior_approved_at,
        quote_approved_name                = coalesce(q.prior_approved_name, ''),
        quote_approved_without_phone_check = coalesce(q.prior_without_phone_check, false),
        reapproval_required_at             = null,
        reapproval_reason                  = ''
      where id = jid;
    perform set_config('app.reapproval_clear', '0', true);

    -- On the record, in the same two places a withdrawal is recorded, so a
    -- restored approval is never something that just happened quietly.
    insert into public.audit_log (
        company_id, actor, actor_email, table_name, record_id, action,
        field, old_value, new_value, label)
    values (
        j.company_id, who, who_email, 'jobs', j.sync_id::text, 'update',
        'quote_approved_at', null, q.prior_approved_at::text,
        coalesce(j.customer_name, ''));

    insert into public.field_changes (
        company_id, sync_id, job_sync_id, summary, detail, changed_by, changed_by_role)
    values (
        j.company_id, gen_random_uuid()::text, j.sync_id,
        'Back to the approved drawing',
        format('The drawing was put back to what %s approved, at the same price, so the approval stands.',
               coalesce(nullif(q.prior_approved_name, ''), 'the customer')),
        coalesce(who_email, 'system'), '');

    return true;
exception when others then
    perform set_config('app.reapproval_clear', '0', true);
    raise;
end;
$fn$;

commit;

select 'a job with no saved scale is measured too' as done;
