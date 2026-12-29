-- r139 -- PAID IN FULL IS MEASURED AGAINST THE AGREED PRICE, IN THE TRIGGER TOO.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live.
--
-- What was wrong (LIVE by the repo's SQL; the live body was not seen):
--   hold_money_columns() works out a job's payment_status again whenever a
--   login that may see money but not record it (a manager, a salesperson)
--   saves the job. It ranks what was paid against jobs.contract_total, the
--   live recompute that keeps moving after acceptance, and it only ever moves
--   the status up. So on a job agreed at $9,710 whose contract_total drifted
--   down to $3,000, any ordinary save by a manager turned a $3,000 deposit
--   into "Paid in full": the job left the unpaid lists, and nothing steps it
--   back. a781 closed the same fault in the Stripe and Square webhooks.
--
-- The change, one expression: the figure is job_anchored_total(old) (r7, the
-- SQL copy of billableTotal: the accepted price plus extra work signed since),
-- and contract_total only when no accepted price stands. Same signature, same
-- triggers, no row written. Jobs already promoted by mistake stay as they are;
-- the query at the end lists them.
--
-- Anchored edit of the LIVE body (the r17 way), not a re-create: this function
-- guards every money column on four tables, and a re-create from a repo copy
-- would undo whatever the live body carries that the copy does not. The anchor
-- must match once or nothing is changed. Running it twice changes nothing.
--
-- NEEDS job_anchored_total (supabase_r7_reports_accepted_price.sql). Checked
-- first: without it every save of a job by a manager would fail.
--
-- After, on the copy, signed in as a MANAGER: save a note on an accepted job
-- with a deposit in and contract_total below the deposit. The status stays
-- "Deposit paid". Then supabase_a4_record_money_probe_live.sql must still pass.
-- Undo: the same edit in reverse, or re-apply the body saved first.

begin;

do $r139$
declare
    d      text;
    anchor text := 'v_total\s*:=\s*coalesce\(old\.contract_total, 0\);';
    n      int;
begin
    if to_regprocedure('public.job_anchored_total(public.jobs)') is null then
        raise exception 'r139: job_anchored_total(jobs) is not here (supabase_r7_reports_accepted_price.sql). Nothing was changed.';
    end if;
    -- It answers for a real row, or this stops here and not in a manager's save.
    perform public.job_anchored_total(j) from (select * from public.jobs limit 1) x join public.jobs j on j.id = x.id;

    d := pg_get_functiondef('public.hold_money_columns()'::regprocedure);
    if position('job_anchored_total(old)' in d) = 0 then
        select count(*) into n from regexp_matches(d, anchor, 'g');
        if n <> 1 then
            raise exception 'r139: the total the status is ranked against appears % times, not once. Nothing was changed.', n;
        end if;
        d := regexp_replace(d, anchor, 'v_total := coalesce(public.job_anchored_total(old), old.contract_total, 0);');
        execute d;
    end if;
end
$r139$;

-- Self-check: fails loudly (and the transaction undoes the change) if the
-- body does not carry the new figure or lost what it had.
do $r139_check$
declare
    s text := pg_get_functiondef('public.hold_money_columns()'::regprocedure);
begin
    if position('coalesce(public.job_anchored_total(old), old.contract_total, 0)' in s) = 0 then
        raise exception 'r139 self-check: the status is not ranked against the agreed price';
    end if;
    if position('money_caller_trusted()' in s) = 0
       or position('record_money_trusted()' in s) = 0
       or position('job_money_columns()' in s) = 0
       or position('new.amount_paid := v_paid' in s) = 0
       or position('SECURITY DEFINER' in s) = 0 then
        raise exception 'r139 self-check: hold_money_columns lost something it had';
    end if;
end
$r139_check$;

commit;

-- LOOK ONLY: jobs that read Paid in full with money still owed on the agreed
-- price. Cancelled jobs are left out (they are measured on what was kept).
select j.sync_id, j.customer_name, public.job_anchored_total(j) as agreed,
       j.amount_paid - coalesce(j.refunded_amount, 0) as paid
  from public.jobs j
 where j.payment_status = 'PAID_IN_FULL' and j.deleted_at is null and j.cancelled_at is null
   and public.job_anchored_total(j) > j.amount_paid - coalesce(j.refunded_amount, 0) + 0.005
 order by j.customer_name;
