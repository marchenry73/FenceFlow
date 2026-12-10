-- THE 3D EARTH VIEW STOPS ITSELF BEFORE GOOGLE WOULD START CHARGING (10 Dec 2026).
--
-- The owner's rule: once 3D use reaches the point of costing money, stop
-- using it. Google offers no switch that does that (a budget only sends
-- email), and the daily quota on 3D tiles cannot be lowered on this account,
-- so the stop lives here.
--
-- fence3d.html asks map3d_start() before it loads anything from Google. Every
-- start the function allows is one row in map3d_starts, whoever opened the
-- page (office, phone app, or someone who found the URL), because Google
-- bills every one of them, signed in or not. Once this Pacific-time month has
-- MAP3D_MONTHLY_CAP starts, it answers no and the page says the 3D view is
-- paused until the 1st. It is set below Google's ~1,000 free a month on
-- purpose: our count of opens is an estimate of Google's count, not a copy.
--
-- Fails closed: if the page cannot reach this function it does not load the
-- map. A paused 3D view costs a few minutes; a missed stop costs money.
--
-- Someone hammering this function can only use up the month's starts and
-- pause the 3D view early. They cannot make Google charge, which is the
-- point. Reports' per-company counts (supabase_map3d_views.sql) are separate.

create table if not exists public.map3d_starts (
    id  bigserial primary key,
    at  timestamptz not null default now()
);

create index if not exists map3d_starts_at on public.map3d_starts (at desc);

alter table public.map3d_starts enable row level security;
revoke all on public.map3d_starts from anon, authenticated;
revoke all on sequence public.map3d_starts_id_seq from anon, authenticated;

create or replace function public.map3d_start()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    MAP3D_MONTHLY_CAP constant int := 800;
    month_start timestamptz :=
        (date_trunc('month', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles';
    used int;
begin
    -- One start at a time, so two opens at the same instant cannot both slip
    -- in at the last place under the cap.
    perform pg_advisory_xact_lock(hashtext('map3d_start'));
    select count(*) into used from map3d_starts where at >= month_start;
    if used >= MAP3D_MONTHLY_CAP then
        return jsonb_build_object('allowed', false, 'used', used, 'cap', MAP3D_MONTHLY_CAP);
    end if;
    insert into map3d_starts default values;
    return jsonb_build_object('allowed', true, 'used', used + 1, 'cap', MAP3D_MONTHLY_CAP);
end;
$$;

revoke all on function public.map3d_start() from public;
grant execute on function public.map3d_start() to anon, authenticated;
