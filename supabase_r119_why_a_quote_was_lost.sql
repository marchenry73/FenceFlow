-- r119: why a quote was lost, per job.
--
-- APPLIED live 2026-12-17, with the owner's yes. Tested first on
-- a local copy with made-up data. Written on the night shift of 2026-12-16, then not
-- run anywhere. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
-- Needs: nothing. Any order with r117 and r118.
--
-- WHAT WAS MISSING
--   A customer who says no on their quote page can write why (quote_declines,
--   r87). Most say it on the phone or never answer, and the office had nowhere
--   to keep that, so no report could say what loses the work.
--
-- WHAT THIS ADDS
--   jobs.lost_reason   one of the list both the office and the app offer, in
--   English like jobs.referral_source, or blank. It counts only while the job
--   is marked Declined. Free text on purpose: a newer list must not be refused.
--
-- WHO SEES AND CHANGES IT: whoever may edit the job. It is not added to
-- jobs_crew and crew_save_job does not know it, so a crew phone has neither.
--
-- The office page and the app work without this file: the choice is not shown
-- until the column is there.
--
-- KIND: one new column. No existing row changes.
--
-- TO UNDO: nothing has to be. Do not drop it while a phone or an office page
-- that knows it is in use: its saves would be refused.

begin;

alter table public.jobs
  add column if not exists lost_reason text not null default '';

comment on column public.jobs.lost_reason is
  'Why the customer did not take the quote. Counts only while status is DECLINED.';

do $$
begin
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs_crew' and column_name = 'lost_reason') then
        raise exception 'r119: the crew view carries the reason a quote was lost';
    end if;
end $$;

commit;

-- The server keeps its own list of columns; until it reads them again a save
-- that names a new one is refused.
notify pgrst, 'reload schema';

select 'lost_reason added' as done;
