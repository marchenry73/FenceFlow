-- r148 -- TWO PAYMENTS OR REFUNDS IN THE SAME MOMENT ARE BOTH IN THE JOB'S TOTAL.
--
-- STATUS: NOT APPLIED. Written 2027-01-01. Never run on Postgres here (no
-- database on this PC); try it on the copy first, then live.
--
-- WHAT WAS WRONG (LIVE by the repo's SQL; the live body was not seen):
--   recompute_job_totals() adds up the ledger and then writes the sum on the
--   job. Refunds of $500 and $300 booked in the same moment: each adds up
--   before the other one is committed, the second waits for the first on the
--   job's row, and then writes the sum it made before. The ledger holds both
--   and the job says $300 went back, until something else touches its ledger.
--
-- THE CHANGE, one line: the job's row is locked BEFORE the ledger is added up.
-- The second waits there, and its sum, a statement of its own, then sees the
-- first. The same lock the update below it takes anyway, a moment earlier.
-- Same signature, grants and triggers; no row is written by this file.
--
-- COST: "Recalculate totals" now locks each job of the company in turn until it
-- is done, where it locked only the ones it changed. Saves of those jobs wait
-- for it, a moment for a company's whole list. Pressed in the same moment as a
-- phone sends payments for several jobs, Postgres may refuse one of the two
-- (deadlock): nothing is lost, the phone sends again and so can the button.
--
-- If r19 is ever run after this file, run this file again: r19 writes the whole
-- function anew, without the lock.
--
-- Anchored edit of the LIVE body (as r139), not a re-create: r19 may or may not
-- be in it. The anchor must match once or nothing is changed. Running it twice
-- changes nothing.
--
-- TO TRY ON THE COPY, two SQL windows on one job: begin; insert a -500 row in
-- window 1; insert a -300 row in window 2 (it waits); commit 1; commit 2.
-- jobs.refunded_amount must have gone up by 800.
--
-- TO UNDO: run recompute_job_totals again from supabase_r19_function_doors.sql
-- (or from supabase_job_totals_authority_patch.sql where r19 was not applied).

begin;
set local lock_timeout = '5s';

do $r148$
declare
    d      text := pg_get_functiondef('public.recompute_job_totals(uuid,uuid)'::regprocedure);
    anchor text := 'if job_sid is null then return; end if;';
    lock_line text := 'perform 1 from public.jobs where company_id = co and sync_id = job_sid for no key update;';
    n      int;
begin
    if position(lock_line in d) = 0 then
        n := (length(d) - length(replace(d, anchor, ''))) / length(anchor);
        if n <> 1 then
            raise exception 'r148: the line the lock goes after appears % times, not once. Nothing was changed.', n;
        end if;
        execute replace(d, anchor, anchor || E'\n    -- r148: one at a time per job, before the sum is made.\n    ' || lock_line);
    end if;
end
$r148$;

commit;

-- Checks, one row each; every row should read true after the file.
select 'the job is locked before its ledger is added up' as check,
       position('for no key update' in d) > 0 and position('for no key update' in d) < position('from payment_records' in d) as ok
  from (select pg_get_functiondef('public.recompute_job_totals(uuid,uuid)'::regprocedure) as d) x
union all
select 'it still runs as its owner',
       (select prosecdef from pg_proc where oid = 'public.recompute_job_totals(uuid,uuid)'::regprocedure)
union all
select 'a visitor may not call it',
       not has_function_privilege('anon', 'public.recompute_job_totals(uuid,uuid)', 'execute');
