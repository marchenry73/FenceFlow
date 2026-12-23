-- ============================================================
-- FenceFlow r125 -- Good / Better / Best: only one option can be approved
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 22 Dec 2026 on night-shift-2026-12-22, never run
-- against any database (no local Postgres on the shift PC). Try it on a copy
-- of the live structure first, as r121 to r124 were.
--
-- WHY: the options of one quote are separate jobs sharing jobs.option_group
-- (r123). quote-view refuses an approval once another option is approved, but
-- it decides that from a read made BEFORE its own write, and its write is
-- guarded only on its own row. Two options approved in the same moment (two
-- phones, two tabs, a couple each tapping "their" option) both read "nothing
-- chosen yet" and both land: two approved contracts, two "Quote approved"
-- pushes, two contract emails, two deposits asked for one fence.
--
-- NOW: the rule is kept where the write happens. When quote_approved_at goes
-- from empty to set on a job in an option group, the trigger takes a lock on
-- the GROUP for the rest of the transaction, then looks at the other options.
-- The second approval waits for the first to finish, sees it, and is refused
-- with SQLSTATE FF409 / 'option_chosen'; quote-view answers that as the same
-- 409 option_chosen the page already knows (it reloads and points to the
-- chosen option). Nothing is written to the refused job.
--
-- "Chosen" is quote-view's own optionAgreed(), word for word: approved
-- online, signed in person, or waiting for a new yes after a change
-- (reapproval_required_at), and not DECLINED, not cancelled, not deleted.
--
-- NOT COVERED: an in-person signature on one option (written by a phone's
-- sync, signed_at) landing in the same moment as an online approval of
-- another. A signature captured on site is a fact and is never refused here;
-- the office would see both and has to settle it by hand. The same goes for
-- the office putting back an option that was approved earlier (un-declining,
-- un-cancelling or restoring it from the trash) after another was chosen.
--
-- NEEDS r123 FIRST (supabase_r123_quote_options.sql, live since 21 Dec): the
-- trigger names jobs.option_group and fails to be created without it.
--
-- ORDER OF DEPLOYING with quote-view: either. A quote-view older than this file answers the
-- refusal as "We could not record your approval just now" (500) and writes
-- nothing; the page then shows the chosen option on its next load.
--
-- KIND: one function, one trigger. No column, no index, no data changed. It
-- fires only for a job with an option_group, on the approval write alone, so
-- every job without options (all of them before r123) is untouched.
--
-- TO UNDO:
--   drop trigger if exists jobs_one_option_approved on public.jobs;
--   drop function if exists public.one_option_approved();
-- ============================================================

create or replace function public.one_option_approved()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
    -- One approval at a time per group. Held to the end of the transaction,
    -- so the next approval's look below sees this one already committed (each
    -- statement in a trigger reads fresh under READ COMMITTED).
    perform pg_advisory_xact_lock(
        hashtextextended('quote_option_group:' || new.option_group::text, 0));

    if exists (
        select 1
          from jobs s
         where s.company_id = new.company_id
           and s.option_group = new.option_group
           and s.id <> new.id
           and s.deleted_at is null
           and s.cancelled_at is null
           and s.status is distinct from 'DECLINED'
           and (s.quote_approved_at is not null
                or s.signed_at is not null
                or s.reapproval_required_at is not null)
    ) then
        raise exception 'option_chosen'
            using errcode = 'FF409',
                  detail = 'Another option of this quote is already approved.';
    end if;
    return new;
end;
$function$;

revoke all on function public.one_option_approved() from public, anon, authenticated;

-- Named to run after "00_hold_quote_gate", which puts quote_approved_at back
-- for every caller that is not quote-view: WHEN reads the row as that trigger
-- left it, so a client's own UPDATE never reaches the function.
--
-- Not for an option that was waiting for a new yes (old.reapproval_required_at
-- set; OLD is the stored row, whatever an earlier trigger did to NEW). That
-- option already counted as the chosen one, so its approval coming back adds
-- no second choice: the customer's new yes, or reapp_restore_approval() when
-- the drawing is put back. Refusing there (another option signed in person
-- meanwhile) would fail the fence_runs write that restored the drawing, on
-- every retry of that phone's sync. quote-view's own read still refuses the
-- customer's new yes in that case.
drop trigger if exists jobs_one_option_approved on public.jobs;
create trigger jobs_one_option_approved
    before update on public.jobs
    for each row
    when (old.quote_approved_at is null
          and new.quote_approved_at is not null
          and old.reapproval_required_at is null
          and new.option_group is not null)
    execute function public.one_option_approved();

-- Checks, one row each; every row should read true after the file.
select 'the trigger is on jobs' as check,
       exists (select 1 from pg_trigger
                where tgname = 'jobs_one_option_approved'
                  and tgrelid = 'public.jobs'::regclass and not tgisinternal) as ok
union all
select 'it runs after the gate-column hold',
       'jobs_one_option_approved' > '00_hold_quote_gate'
union all
select 'no signed-in caller can run the function by hand',
       not has_function_privilege('authenticated', 'public.one_option_approved()', 'execute');

-- Groups that ALREADY hold two chosen options (made before this file). The
-- trigger does not touch them; the office has to settle each by hand.
-- Expect no rows.
select company_id, option_group, count(*) as chosen_options
  from public.jobs
 where option_group is not null
   and deleted_at is null and cancelled_at is null
   and status is distinct from 'DECLINED'
   and (quote_approved_at is not null or signed_at is not null or reapproval_required_at is not null)
 group by company_id, option_group
having count(*) > 1;
