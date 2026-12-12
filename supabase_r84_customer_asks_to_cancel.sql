-- ============================================================
-- FenceFlow -- R84: a customer can ask to cancel from their quote page
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
-- Needs: r61 and r71 already applied.
--
-- NOT APPLIED. Written 12 December 2026. The quote page offers nothing and the
-- office behaves as before until it has run, so the order of this file, the
-- quote-view deploy and the website does not matter.
--
-- WHAT THIS ADDS
--   1. job_cancel_requests: one row per request, with when and why. When the
--      phone digits were checked and no digging has started, quote-view then
--      cancels the job itself (cancelled_job below). Otherwise it waits: the
--      office confirms with the Cancel button it already has, or marks the
--      request "keeping the job".
--      Its own table, not columns on jobs: a stamp on jobs moves updated_at,
--      which can beat an edit a phone made offline (r48).
--   2. The three business days are counted to the day the customer ASKED, not
--      the day the office got round to confirming. Without this, somebody who
--      cancelled on day two and was confirmed on day five would be charged.
--      The contract says the notice takes effect when it is received.
--
-- TO UNDO: re-run PART 2 and PART 3 of r71, then
--   drop function if exists public.cancellation_notice_at(uuid, uuid, timestamptz);
--   drop table if exists public.job_cancel_requests;
-- ============================================================

begin;

-- ------------------------------------------------------------------------
-- PART 1  the request
-- ------------------------------------------------------------------------
create table if not exists public.job_cancel_requests (
    id             uuid primary key default gen_random_uuid(),
    company_id     uuid not null references public.companies(id) on delete cascade,
    -- jobs.sync_id. Not a foreign key, like quote_approval_emails: a job is
    -- soft-deleted, and the record of the request must outlive it.
    job_sync_id    uuid not null,
    asked_at       timestamptz not null default now(),
    reason         text check (reason is null or length(reason) <= 500),
    -- False when the job has no phone number to check the last four digits of.
    phone_checked  boolean not null default false,
    -- True when the request cancelled the job at once. False: the office decides.
    cancelled_job  boolean not null default false,
    -- Set when the office and the customer agree the job goes ahead after all.
    resolved_at    timestamptz,
    resolved_by    uuid
);

-- One open request per job: a double tap or a second tab is one request.
create unique index if not exists job_cancel_requests_one_open
    on public.job_cancel_requests (company_id, job_sync_id) where resolved_at is null;

alter table public.job_cancel_requests enable row level security;

-- New tables are granted to anon and authenticated by default. Take it all
-- back, then give the office what it needs: read, and mark as resolved.
revoke all on public.job_cancel_requests from public, anon, authenticated;
grant select, insert, update, delete on public.job_cancel_requests to service_role;
grant select on public.job_cancel_requests to authenticated;
grant update (resolved_at, resolved_by) on public.job_cancel_requests to authenticated;

drop policy if exists job_cancel_requests_read on public.job_cancel_requests;
create policy job_cancel_requests_read on public.job_cancel_requests
    for select to authenticated
    using (
        company_id = (select public.current_company_id())
        and (select public.has_permission('EDIT_JOBS'))
    );

drop policy if exists job_cancel_requests_resolve on public.job_cancel_requests;
create policy job_cancel_requests_resolve on public.job_cancel_requests
    for update to authenticated
    using (
        company_id = (select public.current_company_id())
        and (select public.has_permission('EDIT_JOBS'))
        and resolved_at is null
    )
    with check (
        company_id = (select public.current_company_id())
        and resolved_at is not null
        and resolved_by = (select auth.uid())
    );

-- A company that is switched off sees nothing here, as on every other table.
drop policy if exists job_cancel_requests_not_suspended on public.job_cancel_requests;
create policy job_cancel_requests_not_suspended on public.job_cancel_requests
    as restrictive for all
    using (not public.company_is_suspended())
    with check (not public.company_is_suspended());

comment on table public.job_cancel_requests is
  'A customer asked, from their quote page, to cancel a job. Written only by the quote-view service-role function; the office may only mark one resolved. Carries no money.';

-- ------------------------------------------------------------------------
-- PART 2  the day the cancellation counts from
--
-- A request made before the contract was signed is not a notice to cancel that
-- contract: she asked, was talked round, and signed. Without this, a request
-- nobody marked "keeping the job" would hand back everything on any later
-- cancellation, however late, because it is always before the deadline.
-- ------------------------------------------------------------------------
create or replace function public.cancellation_notice_at(p_company uuid, p_job_sync uuid, p_signed_at timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    (select r.asked_at from public.job_cancel_requests r
      where r.company_id = p_company and r.job_sync_id = p_job_sync
        and r.resolved_at is null
        and r.asked_at >= p_signed_at
      limit 1),
    now());
$$;
revoke all on function public.cancellation_notice_at(uuid, uuid, timestamptz) from public, anon, authenticated;

-- r71's function. The one change: `cool` compares cancellation_notice_at(...)
-- where it compared now().
create or replace function public.job_cancellation_terms(jsync text)
returns table(
    materials_ordered boolean, material_quoted numeric, material_cost numeric,
    feet numeric, inconvenience numeric, retained numeric, paid numeric,
    refund_due numeric, within_cooling_off boolean,
    cooling_off_ends_at timestamp with time zone)
language sql
stable
security definer
set search_path to 'public'
as $$
  with scope as (select money_scope_company_id() as cid),
  j as (
    select jb.*
      from public.jobs jb, scope s
     where jb.company_id = s.cid
       and jb.sync_id = jsync::uuid
       and jb.deleted_at is null
  ),
  zone as (
    select nullif(cs.settings ->> 'cooling_off_timezone', '') as tz
      from public.company_settings cs, scope s
     where cs.company_id = s.cid
  ),
  mat as (
    select coalesce(sum(i.quantity * i.unit_price), 0) as sell,
           coalesce(sum(i.quantity * coalesce(i.supplier_unit_price, i.unit_price)), 0) as cost
      from public.estimate_line_items i, scope s
     where i.company_id = s.cid
       and i.job_sync_id = jsync::uuid
       and i.deleted_at is null
  ),
  money as (
    select coalesce(sum(p.amount), 0) as collected
      from public.payment_records p, scope s
     where p.company_id = s.cid
       and p.job_sync_id = jsync::uuid
       and p.deleted_at is null
  ),
  cool as (
    select j.signed_at is not null
             and public.cancellation_notice_at(j.company_id, j.sync_id, j.signed_at)
                 < public.cooling_off_deadline(j.signed_at, (select tz from zone))
             as inside,
           public.cooling_off_deadline(j.signed_at, (select tz from zone)) as ends
      from j
  ),
  base as (
    select (j.materials_ordered_at is not null
              or upper(coalesce(j.materials_status, 'NOT_ORDERED')) in ('ORDERED', 'RECEIVED')) as ordered,
           coalesce(j.signed_linear_feet, 0)::numeric as ft
      from j
  ),
  frozen as (
    select case when j.cancelled_at is not null then j.cancellation_retained end as amount
      from j
  ),
  r as (
    select coalesce(
             frozen.amount,
             public.cancellation_retained_raw(base.ft, base.ordered, mat.sell::numeric, cool.inside)
           ) as raw
      from base, mat, cool, frozen
  )
  select
    base.ordered as materials_ordered,
    round(mat.sell::numeric, 2) as material_quoted,
    round(mat.cost::numeric, 2) as material_cost,
    base.ft as feet,
    case when cool.inside then 0::numeric else round(base.ft * 1.00, 2) end as inconvenience,
    round(r.raw, 2) as retained,
    round(money.collected::numeric, 2) as paid,
    round(greatest(money.collected::numeric - r.raw, 0), 2) as refund_due,
    coalesce(cool.inside, false) as within_cooling_off,
    cool.ends as cooling_off_ends_at
  from j, mat, money, base, cool, r;
$$;

-- r71's trigger function, with the same one change. Its trigger is untouched.
create or replace function public.freeze_cancellation_retained()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    v_sell numeric;
    v_tz text;
    v_inside boolean;
    v_ordered boolean;
begin
    select coalesce(sum(i.quantity * i.unit_price), 0) into v_sell
      from public.estimate_line_items i
     where i.company_id = new.company_id
       and i.job_sync_id = new.sync_id
       and i.deleted_at is null;

    select nullif(cs.settings ->> 'cooling_off_timezone', '') into v_tz
      from public.company_settings cs
     where cs.company_id = new.company_id;

    v_inside := new.signed_at is not null
                and public.cancellation_notice_at(new.company_id, new.sync_id, new.signed_at)
                    < public.cooling_off_deadline(new.signed_at, v_tz);

    v_ordered := new.materials_ordered_at is not null
                 or upper(coalesce(new.materials_status, 'NOT_ORDERED')) in ('ORDERED', 'RECEIVED');

    new.cancellation_retained := round(
        public.cancellation_retained_raw(
            coalesce(new.signed_linear_feet, 0)::numeric, v_ordered, v_sell, v_inside), 2);
    return new;
end $$;

-- ------------------------------------------------------------------------
-- PART 3  refuse to commit a half-applied file
-- ------------------------------------------------------------------------
do $$
begin
    if has_table_privilege('anon', 'public.job_cancel_requests', 'select')
       or has_table_privilege('authenticated', 'public.job_cancel_requests', 'insert')
       or has_column_privilege('authenticated', 'public.job_cancel_requests', 'asked_at', 'update') then
        raise exception 'r84: job_cancel_requests is open wider than it should be';
    end if;
    if not exists (select 1 from pg_trigger where tgname = 'jobs_freeze_cancellation_retained') then
        raise exception 'r84: apply r71 first -- nothing writes down what a cancellation kept';
    end if;
    if public.cancellation_notice_at(gen_random_uuid(), gen_random_uuid(), now()) <> now() then
        raise exception 'r84: with no request, a cancellation must count from now';
    end if;
end $$;

commit;

select 'job_cancel_requests installed' as done;
