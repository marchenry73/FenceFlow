-- ============================================================
-- FenceFlow r127 -- a drawing put back really restores the approval
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 24 Dec 2026 on night-shift-2026-12-24, never run
-- against any database (no local Postgres on the shift PC). Try it on a copy
-- of the live structure first, AS A SIGNED-IN USER (see "TO TRY" below):
-- every earlier trial of the restore ran with no request claims, which is
-- exactly the case that never had the fault.
--
-- WHY: when a fence line of an approved quote is changed, the approval is
-- withdrawn (reapp_withdraw_approval). When the line is put back to what the
-- customer approved, at the same price, reapp_restore_approval() is meant to
-- put the approval back. Its UPDATE sets quote_approved_at under the flag
-- app.reapproval_clear, but the first trigger on jobs,
-- "00_hold_quote_gate" (hold_quote_gate_columns), lets that flag do ONE
-- thing: take an approval away. For every signed-in caller (the phone's sync
-- and the office both write fence_runs with the user's own login) it puts a
-- non-null quote_approved_at straight back to the old value, null. No error.
-- The rest of the restore still lands:
--   * reapproval_required_at is cleared, so the office's "needs approving
--     again" alert and the customer's notice both stop;
--   * quote_reapprovals is marked resolved in the customer's name;
--   * audit_log and field_changes say "the approval stands".
-- And the job is left NOT approved: the quote link shows a plain unapproved
-- quote, the customer's card payment answers "quote unavailable", and the
-- records say the opposite. Only a caller with no claims (psql, a trial
-- script) or the service role ever got a real restore.
-- Checked 24 Dec by hash, not by running: the live bodies recorded in
-- supabase/dev/fingerprint-prod.txt (taken 28 Sep 2026) are this repo's text
-- for both functions (tests/a736 compares them). No file since restates the
-- hold; r93 (applied 12 Dec) restates the restore with the same UPDATE.
--
-- NOW: hold_quote_gate_columns() gains one branch, inside the existing
-- app.reapproval_clear branch: the three approval columns may be put BACK
-- when, and only when, the stored row is unapproved AND waiting for a new
-- yes (old.reapproval_required_at set) AND this same UPDATE ends that wait
-- (new.reapproval_required_at null). The flag is set only inside the
-- security-definer reapproval functions, for the length of their one UPDATE;
-- reapproval_required_at itself is pinned for API callers by
-- "11_hold_reapproval_columns". An approved job, or an unapproved job nobody
-- withdrew an approval from, can still not be approved this way. The two
-- phone-check counters stay pinned in the new branch too.
--
-- AND WITH IT (sections 2 and 3), because a restore that really lands opens
-- an older hole that was written up on 28 Sep and never applied
-- (supabase_r10_restore_change_order_latch.sql, STATUS: UNAPPLIED): the
-- approval coming back fires "90_mark_change_orders_accepted", which marks
-- EVERY unmarked change order as already inside the agreed price, also one
-- the customer signed while the approval was withdrawn. That order's money
-- would drop off the bill. Until tonight's fix no signed-in restore landed,
-- so nobody could reach it; with section 1 alone anybody could. So:
--   2. mark_change_orders_accepted(): r10's body, word for word (during a
--      restore, an order signed after the withdrawal stays unmarked and
--      billable; every other approval is unchanged).
--   3. reapp_restore_approval(): r93's body (applied 12 Dec, the newest) with
--      r10's three lines that tell the mark the moment of the withdrawal.
--      r10's own restore is NOT used: it predates r93 and would measure a job
--      with no saved scale the old way again.
-- Do NOT run supabase_r10_restore_change_order_latch.sql after this file.
--
-- The body below also carries r126's branch (the office clears the phone
-- lock), and r126's file carries this one: the two files state the SAME
-- function, so they can be run in either order, and r127 alone is safe
-- (r126's branch does nothing until quote_phone_unlock() exists).
-- If supabase_reapproval_on_drawing_change.sql or
-- supabase_sec_quote_gate_columns.sql is ever run again, run this file again
-- after it.
--
-- BEFORE RUNNING: compare the live body with the repo's, as for r126:
--   select md5(prosrc) from pg_proc where proname = 'hold_quote_gate_columns';
-- f49690e7bc1debe636c9d1ca8deb49de is supabase_reapproval_on_drawing_change.sql
-- section 4 (live on 28 Sep 2026, the day of the fingerprint). Any other value: read the
-- live body first, this file would replace it. The same for the other two:
--   mark_change_orders_accepted  b1338d1b2dd988258aa366b01806028d  (r6's, live 28 Sep)
--   reapp_restore_approval       a0d0a87911f0303a35fd4778176f1c18  (r93's)
-- (tests/a736 works these three values out from the files and fails if this
-- header and the files ever disagree.)
--
-- TO TRY on the copy (three checks, all as role authenticated with
-- request.jwt.claims set to a member of the job's company):
--   1. approve a job, change a run's points (approval goes, reapproval set),
--      put the points back: quote_approved_at is back to the first approval's
--      time and name, reapproval_required_at is null.
--   2. update jobs set quote_approved_at = now() where id = <an unapproved
--      job>: still null afterwards (the hold is as tight as before).
--   3. sign a change order while the approval is withdrawn, then put the
--      points back: the approval returns and that order's in_accepted_total
--      is still false; an order signed before the withdrawal is true.
-- scripts/test-r127-restore-as-signed-in-sql.mjs does 1 and 2 on PGlite
-- (written with this file, NEVER RUN: PGlite is not installed on the shift
-- PC); 3 is the probe in tests/a16-latch-restore-change-order.test.mjs.
--
-- KIND: three function bodies. No column, no constraint, no data, no grant
-- (create or replace keeps each function's grants as they are).
-- ALREADY AFFECTED JOBS are not repaired here: the last query lists them.
-- TO UNDO: where r126 was never run, run section 4 of
-- supabase_reapproval_on_drawing_change.sql again. Where r126 is in, run this
-- file's hold with the six lines of the r127 branch taken out (that is
-- r126's hold as it was written on 22 Dec, commit f7828047). Then
-- mark_change_orders_accepted from supabase_r6_price_stability.sql and
-- reapp_restore_approval from supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql.
-- ============================================================

begin;

-- ---------- 1. the hold lets a restore through ---------------------------
create or replace function public.hold_quote_gate_columns()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
    -- No request claims at all: a trigger, a migration, psql. The service
    -- role is the quote-view function itself.
    if nullif(current_setting('request.jwt.claims', true), '') is null
       or public.is_service_role() then
        return new;
    end if;

    if tg_op = 'UPDATE' then
        if coalesce(current_setting('app.reapproval_clear', true), '') = '1' then
            -- r127: the drawing was put back (reapp_restore_approval). The
            -- approval may return only to a row that is unapproved and
            -- waiting for a new yes, in the UPDATE that ends that wait.
            if old.quote_approved_at is null
               and old.reapproval_required_at is not null
               and new.reapproval_required_at is null
               and new.quote_approved_at is not null then
                new.quote_phone_attempts     := old.quote_phone_attempts;
                new.quote_phone_locked_until := old.quote_phone_locked_until;
                return new;
            end if;
            -- Clear-only. Anything that is not "become unapproved" is pinned.
            new.quote_approved_at :=
                case when new.quote_approved_at is null
                     then null else old.quote_approved_at end;
            new.quote_approved_name :=
                case when coalesce(new.quote_approved_name, '') = ''
                     then '' else old.quote_approved_name end;
            new.quote_approved_without_phone_check :=
                case when new.quote_approved_without_phone_check is not true
                     then false else old.quote_approved_without_phone_check end;
            new.quote_phone_attempts     := old.quote_phone_attempts;
            new.quote_phone_locked_until := old.quote_phone_locked_until;
            return new;
        end if;
        new.quote_approved_at                 := old.quote_approved_at;
        new.quote_approved_name               := old.quote_approved_name;
        new.quote_approved_without_phone_check := old.quote_approved_without_phone_check;
        new.quote_phone_attempts              := old.quote_phone_attempts;
        -- r126: only inside quote_phone_unlock(), the lock may be LIFTED.
        -- Never set, never moved later, and the count above stays pinned.
        if coalesce(current_setting('app.quote_phone_unlock', true), '') = '1'
           and new.quote_phone_locked_until is null then
            return new;
        end if;
        new.quote_phone_locked_until          := old.quote_phone_locked_until;
    else
        new.quote_approved_at                 := null;
        new.quote_approved_name               := '';
        new.quote_approved_without_phone_check := false;
        new.quote_phone_attempts              := 0;
        new.quote_phone_locked_until          := null;
    end if;
    return new;
end;
$function$;

-- ---------- 2. a restore does not cover an order signed since ------------
-- supabase_r10_restore_change_order_latch.sql PART 1, unchanged.
create or replace function public.mark_change_orders_accepted()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
    restore_cutoff timestamptz;
begin
    if (tg_op = 'INSERT' and new.accepted_total is not null)
       or (tg_op = 'UPDATE' and (
               (new.quote_approved_at is not null and new.quote_approved_at is distinct from old.quote_approved_at)
            or (new.signed_at is not null and new.signed_at is distinct from old.signed_at)
            or (new.accepted_total is not null and new.accepted_total is distinct from old.accepted_total))) then

        -- Set by reapp_restore_approval() alone, to the moment
        -- (quote_reapprovals.at) the approval it is putting back was
        -- withdrawn. Absent on every ordinary approval -- a fresh online
        -- approval, a drawn signature, an office correction to
        -- accepted_total -- so current_setting(..., true) reads null and the
        -- extra AND below is a no-op: those paths are unchanged.
        restore_cutoff := nullif(current_setting('app.reapproval_restore_signed_cutoff', true), '')::timestamptz;

        update public.change_orders co
           set in_accepted_total = true
         where co.company_id = new.company_id
           and co.job_sync_id = new.sync_id
           and co.deleted_at is null
           and not co.in_accepted_total
           -- The only change: during a restore, an order signed AFTER the
           -- withdrawal it is undoing never existed, signed, at the price
           -- being put back -- it stays unmarked, and billable. One signed
           -- before the withdrawal (or never signed) was already inside that
           -- price and is marked exactly as it always has been.
           and (restore_cutoff is null or co.signed_at is null or co.signed_at <= restore_cutoff);
    end if;
    return null;
end;
$function$;

-- ---------- 3. the restore says when the approval was withdrawn ----------
-- supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql's body, plus the
-- three set_config lines that name app.reapproval_restore_signed_cutoff.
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

    -- And the WHOLE job has to be back, not just this fence line (r8), at
    -- the scale the price uses (r93).
    if coalesce(q.job_takeoff_before, '') <> '' then
        job_now := public.reapp_job_takeoff(
            j.sync_id, j.company_id, public.drawing_scale(j));
        if coalesce(job_now, '') is distinct from q.job_takeoff_before then
            return false;
        end if;
    end if;

    select email into who_email from auth.users where id = who;

    -- Is any OTHER fence line on this job still altered? Asked BEFORE
    -- anything is marked settled.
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

    -- r10: tell mark_change_orders_accepted() the moment THIS approval was
    -- withdrawn. Local to this transaction, cleared beside the flag below
    -- and in the exception handler.
    perform set_config('app.reapproval_restore_signed_cutoff', q.at::text, true);

    -- The flag hold_quote_gate_columns() (section 1) and
    -- 11_hold_reapproval_columns let this one UPDATE through on.
    perform set_config('app.reapproval_clear', '1', true);
    update public.jobs set
        quote_approved_at                  = q.prior_approved_at,
        quote_approved_name                = coalesce(q.prior_approved_name, ''),
        quote_approved_without_phone_check = coalesce(q.prior_without_phone_check, false),
        reapproval_required_at             = null,
        reapproval_reason                  = ''
      where id = jid;
    perform set_config('app.reapproval_clear', '0', true);
    perform set_config('app.reapproval_restore_signed_cutoff', '', true);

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
    perform set_config('app.reapproval_restore_signed_cutoff', '', true);
    raise;
end;
$fn$;

commit;

-- Checks, one row each; every row should read true after the file.
select 'the hold is still the first trigger on jobs' as check,
       exists (select 1 from pg_trigger
                where tgname = '00_hold_quote_gate'
                  and tgrelid = 'public.jobs'::regclass and not tgisinternal) as ok
union all
select 'the hold knows the restore',
       position('old.reapproval_required_at is not null' in
                (select prosrc from pg_proc
                  where pronamespace = 'public'::regnamespace
                    and proname = 'hold_quote_gate_columns')) > 0;

-- Jobs the fault already reached: a restore was recorded ("Back to the
-- approved drawing") and the job is neither approved nor waiting for a new
-- yes today. READ ONLY; nothing is repaired. For each, the customer's link
-- shows Approve again: ring them, or decide a repair by hand with the owner
-- (the approval's old time and name are in quote_reapprovals.prior_*).
-- A row here can also be a job the customer declined or the office re-quoted
-- since; read each one. Expect few or no rows.
select j.id, j.customer_name, j.status, max(fc.at) as restore_recorded
  from public.jobs j
  join public.field_changes fc
    on fc.company_id = j.company_id and fc.job_sync_id = j.sync_id
   and fc.summary = 'Back to the approved drawing'
 where j.quote_approved_at is null
   and j.reapproval_required_at is null
   and j.deleted_at is null
 group by j.id, j.customer_name, j.status
 order by restore_recorded desc;
