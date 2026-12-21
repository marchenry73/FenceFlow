-- ============================================================
-- FenceFlow r123 -- Good / Better / Best: options on one quote
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 21 Dec 2026 on night-shift-2026-12-20, never run
-- against any database (no local Postgres on the shift PC). quote-view reads
-- these columns in their own select and steps down to "no options" when they
-- are missing, so the function may be deployed before or after this file.
--
-- WHAT (plan item A4): a contractor offers two or three versions of the same
-- job (4 ft chain link / 6 ft vinyl / 6 ft vinyl with a lattice top) and the
-- homeowner picks one from the quote page.
--
-- HOW: an option is a REAL job. The office copies the job ("Copy this job"),
-- changes the fence and prices it as usual; the copies share option_group and
-- each has a short option_label. So every figure the customer sees is that
-- job's own priced total, the same one its approval records -- no second
-- price formula, nothing priced on the fly for an anonymous visitor.
-- quote-view lists the group's priced, standing options as links between
-- their quote pages; once one is approved the others refuse an approval
-- (option_chosen). Nothing is written to the other jobs.
--
-- KIND: additive. Two nullable columns, one CHECK, one partial index. Phones
-- ignore columns they do not know (JobSync reads by name). Nothing dropped.
--
-- TO UNDO: drop the index and the constraint; the columns may stay (null
-- everywhere means "no options", which is how every job reads today).
-- ============================================================

alter table public.jobs
    add column if not exists option_group uuid,
    add column if not exists option_label text;

alter table public.jobs drop constraint if exists jobs_option_label_short;
alter table public.jobs add constraint jobs_option_label_short check (
    option_label is null or char_length(option_label) <= 40
) not valid;
alter table public.jobs validate constraint jobs_option_label_short;

create index if not exists jobs_option_group_idx
    on public.jobs (company_id, option_group)
    where option_group is not null;

notify pgrst, 'reload schema';

-- Checks, one row each; every row should read true after the file.
select 'option_group and option_label are on jobs' as check,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'jobs'
           and column_name in ('option_group', 'option_label')) = 2 as ok
union all
select 'the label is held to 40 characters',
       exists (select 1 from pg_constraint where conname = 'jobs_option_label_short')
union all
select 'the group index is there',
       exists (select 1 from pg_indexes where indexname = 'jobs_option_group_idx');
