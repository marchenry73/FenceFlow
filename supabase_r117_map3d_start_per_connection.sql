-- ============================================================
-- FenceFlow -- one connection can no longer use up everybody's 3D month.
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- THE GAP (security review, 16 Dec 2026). map3d_start() is callable by anyone
-- with the publishable key, which is public in config.js. It had one shared
-- monthly stop (800) and no per-caller limit, so a short loop from one
-- machine could take all 800 starts and pause the 3D view for every office,
-- every phone and every customer quote until the 1st. It could never make
-- Google charge (supabase_map3d_cap.sql says so and that still holds); it
-- could switch the feature off for paying customers.
--
-- WHY NOT "SIGNED IN ONLY". fence3d.html, jobs3d.html and quote3d.html hold no
-- session by design, and quote3d.html is opened by customers who never sign
-- in. So the caller is told apart the same way record_sign_in_failure() does
-- it: auth_events_request_source(), a keyed hash of the network address
-- PostgREST passes in request.headers. No address is ever stored.
--
-- THE RULE.
--   1. The monthly stop is unchanged: 800 a Pacific month, checked first.
--   2. New: one connection gets at most MAP3D_PER_SOURCE_DAILY starts in any
--      24 hours. An office opening the 3D view all day stays well under it;
--      a loop is cut off after a few dozen.
--   3. When no address can be read (no headers, or the HMAC key is missing),
--      the start is NOT refused for that reason. Today's behaviour, never a
--      new outage. Check after running: new map3d_starts rows should carry a
--      source_key (see the PROOF at the bottom).
--
-- WHAT IS LEFT. Many machines at once can still empty the month, only more
-- slowly. Closing that needs a quote token or a session on the 3D pages,
-- which is a bigger change to three pages and the phone app.
-- ============================================================

alter table public.map3d_starts add column if not exists source_key text;

create index if not exists map3d_starts_source_at
    on public.map3d_starts (source_key, at desc)
    where source_key is not null;

create or replace function public.map3d_start()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    MAP3D_MONTHLY_CAP      constant int := 800;
    MAP3D_PER_SOURCE_DAILY constant int := 40;
    month_start timestamptz :=
        (date_trunc('month', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles';
    used int;
    mine int;
    src  text;
begin
    -- One start at a time, so two opens at the same instant cannot both slip
    -- in at the last place under either limit.
    perform pg_advisory_xact_lock(hashtext('map3d_start'));

    select count(*) into used from map3d_starts where at >= month_start;
    if used >= MAP3D_MONTHLY_CAP then
        return jsonb_build_object('allowed', false, 'reason', 'cap', 'used', used, 'cap', MAP3D_MONTHLY_CAP);
    end if;

    -- Unknown source -> no per-source limit (rule 3), never an error.
    begin
        src := public.auth_events_request_source();
    exception when others then
        src := null;
    end;

    if src is not null then
        select count(*) into mine
          from map3d_starts
         where source_key = src
           and at > now() - interval '24 hours';
        if mine >= MAP3D_PER_SOURCE_DAILY then
            return jsonb_build_object('allowed', false, 'reason', 'busy', 'used', used, 'cap', MAP3D_MONTHLY_CAP);
        end if;
    end if;

    insert into map3d_starts (source_key) values (src);
    return jsonb_build_object('allowed', true, 'used', used + 1, 'cap', MAP3D_MONTHLY_CAP);
end;
$$;

revoke all on function public.map3d_start() from public;
grant execute on function public.map3d_start() to anon, authenticated;

-- PROOF
select 'the table is still closed to every client' as check,
       case when has_table_privilege('anon', 'public.map3d_starts', 'select')
              or has_table_privilege('authenticated', 'public.map3d_starts', 'select')
            then 'FAIL' else 'PASS' end as result
union all
select 'the pages can still ask',
       case when has_function_privilege('anon', 'public.map3d_start()', 'execute') then 'PASS' else 'FAIL' end
union all
-- Run this one again after a few 3D opens: it should say PASS. If it says
-- WATCH, PostgREST is not passing the address and rule 2 is not biting.
select 'recent starts carry a source key',
       case when not exists (select 1 from public.map3d_starts where at > now() - interval '1 day') then 'NO STARTS YET'
            when exists (select 1 from public.map3d_starts where at > now() - interval '1 day' and source_key is not null) then 'PASS'
            else 'WATCH' end;
