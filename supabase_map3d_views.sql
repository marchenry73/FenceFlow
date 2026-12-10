-- How often the 3D Earth view is opened, so the owner can see it against
-- Google's free allowance without opening Google Cloud (10 Dec 2026).
--
-- Google bills the 3D imagery (Map Tiles API, Photorealistic 3D Tiles) in its
-- Enterprise group: about 1,000 free uses a month, then charged. Google's own
-- count is the one that bills; this is the office's own tally of opens, shown
-- in Reports, so a busy month is visible before the invoice is.
--
-- One row per open that actually started Google's map: fence3d.html tells
-- whoever opened it (the office page, or the phone app's WebView) once the
-- map is up, and the opener records it here. An open that showed "not
-- configured" or failed to load cost nothing and is not counted.
--
-- Months are Pacific time because Google's daily quotas and monthly billing
-- reset at midnight Pacific; a count on any other clock would disagree with
-- the Google Cloud console at the edges of the month.

create table if not exists public.map3d_views (
    id          bigserial primary key,
    company_id  uuid not null,
    at          timestamptz not null default now(),
    viewer      uuid,
    source      text not null default 'web' check (source in ('web', 'app'))
);

create index if not exists map3d_views_company_at on public.map3d_views (company_id, at desc);

alter table public.map3d_views enable row level security;

-- Nobody reads or writes the rows directly. One function records an open for
-- the caller's own company; another returns counts, never rows.
revoke all on public.map3d_views from anon, authenticated;
revoke all on sequence public.map3d_views_id_seq from anon, authenticated;

create or replace function public.record_map3d_view(p_source text default 'web')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    the_company uuid := public.current_company_id();
    who uuid := auth.uid();
begin
    if who is null or the_company is null then
        return;                                   -- not signed in to a company: nothing to count against
    end if;
    -- A reload or a double tap within a few seconds is one look, not two. It
    -- also stops a stuck loop from filling the table.
    if exists (
        select 1 from map3d_views
        where company_id = the_company and viewer = who and at > now() - interval '10 seconds'
    ) then
        return;
    end if;
    insert into map3d_views (company_id, viewer, source)
    values (the_company, who, case when p_source = 'app' then 'app' else 'web' end);
end;
$$;

create or replace function public.map3d_view_counts()
returns table (today bigint, this_month bigint, last_month bigint)
language sql
stable
security definer
set search_path = public
as $$
    with bounds as (
        select
            (date_trunc('day',   now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles' as day_start,
            (date_trunc('month', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles' as month_start,
            (date_trunc('month', now() at time zone 'America/Los_Angeles') - interval '1 month') at time zone 'America/Los_Angeles' as last_start
    )
    select
        count(*) filter (where v.at >= b.day_start),
        count(*) filter (where v.at >= b.month_start),
        count(*) filter (where v.at >= b.last_start and v.at < b.month_start)
    from bounds b
    left join map3d_views v
        on v.company_id = public.current_company_id()
       and v.at >= b.last_start
    where public.current_company_id() is not null;
$$;

revoke all on function public.record_map3d_view(text) from public, anon;
revoke all on function public.map3d_view_counts() from public, anon;
grant execute on function public.record_map3d_view(text) to authenticated;
grant execute on function public.map3d_view_counts() to authenticated;
