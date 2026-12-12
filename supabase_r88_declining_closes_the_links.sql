-- ============================================================
-- FenceFlow -- R88: marking a job Declined closes its payment links,
--                   whoever does it and from whichever device
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
-- Needs: supabase_r85_cancelling_anywhere_closes_the_links.sql already run.
--
-- NOT APPLIED. Written 12 December 2026.
-- DEPLOY create-payment-link FIRST. The older one answers 409 for a Declined
-- job; nothing breaks and nothing closes.
--
-- The office page asks for this itself. A phone marks a job Declined with a
-- plain write to jobs, so the database asks, as it does for a cancellation.
-- The request, its secret and its failure handling are all r85's.
--
-- A trigger of its own, so running r85 again does not take this away.
-- Not on a cancelled job: a link open there may be for the part that was kept.
--
-- TO UNDO:
--   drop trigger if exists jobs_close_links_when_declined on public.jobs;
-- ============================================================

begin;

do $$
begin
    if to_regprocedure('public.close_links_when_job_is_over()') is null then
        raise exception 'r88: run supabase_r85_cancelling_anywhere_closes_the_links.sql first';
    end if;
end $$;

drop trigger if exists jobs_close_links_when_declined on public.jobs;
create trigger jobs_close_links_when_declined
    after update of status on public.jobs
    for each row
    when (old.status is distinct from 'DECLINED' and new.status = 'DECLINED'
          and new.cancelled_at is null)
    execute function public.close_links_when_job_is_over();

commit;

select 'the trigger is on jobs' as check,
       (exists (select 1 from pg_trigger
                 where tgrelid = 'public.jobs'::regclass and tgname = 'jobs_close_links_when_declined'))::text as result;
