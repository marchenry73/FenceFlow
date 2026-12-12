-- ============================================================
-- FenceFlow -- R87: a customer can say no to a quote from their quote page
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 12 December 2026. The quote page offers nothing and the
-- office behaves as before until it has run, so the order of this file, the
-- quote-view deploy and the website does not matter.
--
-- WHAT THIS ADDS
--   quote_declines: when the customer said no, and why. One row per job: saying
--   no again replaces it. The job itself goes to DECLINED, written by quote-view.
--   The row is kept when they change their mind and approve; it only counts
--   while the job is still marked Declined.
--   Its own table, not columns on jobs, like job_cancel_requests (r84).
--
-- TO UNDO: drop table if exists public.quote_declines;
-- ============================================================

begin;

create table if not exists public.quote_declines (
    id             uuid primary key default gen_random_uuid(),
    company_id     uuid not null references public.companies(id) on delete cascade,
    -- jobs.sync_id. Not a foreign key: a job is soft-deleted.
    job_sync_id    uuid not null,
    declined_at    timestamptz not null default now(),
    reason         text check (reason is null or length(reason) <= 500),
    -- False when the job has no phone number to check the last four digits of.
    phone_checked  boolean not null default false,
    -- quote-view upserts on this pair.
    unique (company_id, job_sync_id)
);

alter table public.quote_declines enable row level security;

-- New tables are granted to anon and authenticated by default. Take it all
-- back; the office only reads.
revoke all on public.quote_declines from public, anon, authenticated;
grant select, insert, update, delete on public.quote_declines to service_role;
grant select on public.quote_declines to authenticated;

drop policy if exists quote_declines_read on public.quote_declines;
create policy quote_declines_read on public.quote_declines
    for select to authenticated
    using (
        company_id = (select public.current_company_id())
        and (select public.has_permission('EDIT_JOBS'))
    );

-- A company that is switched off sees nothing here, as on every other table.
drop policy if exists quote_declines_not_suspended on public.quote_declines;
create policy quote_declines_not_suspended on public.quote_declines
    as restrictive for all
    using (not public.company_is_suspended())
    with check (not public.company_is_suspended());

comment on table public.quote_declines is
  'A customer said no to a quote from their quote page. Written only by the quote-view service-role function. Carries no money.';

do $$
begin
    if has_table_privilege('anon', 'public.quote_declines', 'select')
       or has_table_privilege('authenticated', 'public.quote_declines', 'insert')
       or has_table_privilege('authenticated', 'public.quote_declines', 'update') then
        raise exception 'r87: quote_declines is open wider than it should be';
    end if;
end $$;

commit;

select 'quote_declines installed' as done;
