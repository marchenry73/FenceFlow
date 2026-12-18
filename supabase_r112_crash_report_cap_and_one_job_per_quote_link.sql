-- ============================================================
-- FenceFlow -- a ceiling on crash reports, and one job per quote link
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- APPLIED live 2026-12-15. Written 2026-12-15 on the night branch. Tested 2026-12-15 on a throwaway copy of the live
-- structure with made-up people (scripts/test-job-files-sql.mjs and a wider trial).
--
-- 1. CRASH REPORTS. Any signed-in login may add rows to app_errors without
--    end. One person could fill the database, or bury a real crash. Now 60 an
--    hour each. The extra ones are DROPPED, NOT REFUSED: the phone sends its
--    whole queue in one go and empties it only when that works, so a refusal
--    would make it send the same queue again at every start, for good.
--    The server's own reports (nobody signed in) have no ceiling.
--
-- 2. QUOTE LINKS. jobs.quote_token is what opens a customer's quote, and
--    nothing stopped two jobs from having the same one. The quote page and the
--    payment link both ask for exactly one job, so with two the customer's
--    link stops working. If there are doubles already, this file says so and
--    changes nothing: which job keeps the link is for a person to decide.
--
-- ROLLBACK:
--   drop trigger if exists "01_cap_app_errors" on public.app_errors;
--   drop function if exists public.cap_app_errors();
--   drop index if exists public.jobs_quote_token_one_job;
--   drop index if exists public.app_errors_by_person;
-- ============================================================

begin;
set local lock_timeout = '5s';

create index if not exists app_errors_by_person on public.app_errors (reported_by, at desc);

create or replace function public.cap_app_errors() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if auth.uid() is null then
        return new;
    end if;
    -- Counted by these two, so neither may be the sender's own word.
    new.reported_by := auth.uid();
    new.at := now();
    if (select count(*) from public.app_errors e
         where e.reported_by = auth.uid() and e.at > now() - interval '1 hour') >= 60 then
        return null;
    end if;
    return new;
end $$;
revoke all on function public.cap_app_errors() from public, anon, authenticated;

-- 01: after 00_stamp_app_error_owner, where that one is in place.
create or replace trigger "01_cap_app_errors"
    before insert on public.app_errors
    for each row execute function public.cap_app_errors();

do $doubles$
declare n int;
begin
    select count(*) into n from (
        select 1 from public.jobs where quote_token is not null
         group by quote_token having count(*) > 1) d;
    if n > 0 then
        raise exception 'r112: % quote links are shared by more than one job; nothing changed', n;
    end if;
end $doubles$;
create unique index if not exists jobs_quote_token_one_job on public.jobs (quote_token);

commit;

select 'crash reports have a ceiling' as check,
       exists (select 1 from pg_trigger where tgname = '01_cap_app_errors'
                  and tgrelid = 'public.app_errors'::regclass) as ok
union all select 'one job per quote link',
       exists (select 1 from pg_index where indexrelid = to_regclass('public.jobs_quote_token_one_job') and indisunique);
