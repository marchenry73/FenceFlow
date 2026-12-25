-- ============================================================
-- FenceFlow -- R130: the language a customer reads her quote page in
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 25 December 2026. Until it has run, quote-view's write
-- and send-follow-ups' read find no table and both carry on as before (English
-- letters before an approval), so the order of this file and the two function
-- deploys does not matter.
--
-- WHAT THIS ADDS
--   quote_view_langs: one row per job, the last language (en / es / fr) the
--   quote page was opened in, written by quote-view on each open. The automatic
--   follow-ups read it when the customer has not approved yet (after an
--   approval, the contract email's language, quote_approval_emails.lang, wins).
--   Its own table, not a column on jobs: the phones push whole job rows.
--   Carries no money, no name, no contact detail.
--
-- TO UNDO: drop table if exists public.quote_view_langs;
-- ============================================================

begin;

create table if not exists public.quote_view_langs (
    company_id   uuid not null references public.companies(id) on delete cascade,
    -- jobs.sync_id. Not a foreign key: a job is soft-deleted.
    job_sync_id  uuid not null,
    lang         text not null check (lang in ('en', 'es', 'fr')),
    seen_at      timestamptz not null default now(),
    -- quote-view upserts on this pair.
    primary key (company_id, job_sync_id)
);

alter table public.quote_view_langs enable row level security;

-- New tables are granted to anon and authenticated by default. Take it all
-- back: only the two service-role functions use it, and no policy is made.
revoke all on public.quote_view_langs from public, anon, authenticated;
grant select, insert, update, delete on public.quote_view_langs to service_role;

comment on table public.quote_view_langs is
  'The language a customer last read her quote page in. Written by quote-view, read by send-follow-ups (service role only). No money, no names.';

do $$
begin
    if has_table_privilege('anon', 'public.quote_view_langs', 'select')
       or has_table_privilege('authenticated', 'public.quote_view_langs', 'select')
       or has_table_privilege('authenticated', 'public.quote_view_langs', 'insert') then
        raise exception 'r130: quote_view_langs is open wider than it should be';
    end if;
end $$;

commit;
