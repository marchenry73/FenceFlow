-- r92: approving a quote online starts the three business days to cancel
-- APPLIED to production 2026-12-12. Written 12 December 2026 on the owner's decision of the same day
-- (NIGHT_SHIFT.md, 'Owner decisions' item 8). Additive: no table or column changes.
--
-- BEFORE: a job approved on the quote page, with no signed contract, had no
-- cancellation window (both functions read signed_at only), so materials already
-- ordered were charged on day one. And its $1 a foot came to $0, because only
-- signing writes signed_linear_feet.
--
-- AFTER
--   * The days count from the signature when there is one, else from the online
--     approval. A signature made after the approval starts a fresh, later window,
--     so no customer loses days they had.
--   * A changed drawing takes the approval away until she approves again. Her days
--     go on counting from the approval she gave, kept in quote_reapprovals.
--   * With no signature, the feet are those of the drawing that was approved. A
--     changed drawing withdraws the approval (quote_reapprovals), so while
--     quote_approved_at stands the drawing on the job IS the approved one.
--   * A signed job is worked out exactly as before.
--
-- Jobs already cancelled keep the figure written down when they were cancelled.
-- Needs r71, r84 and supabase_reapproval_on_drawing_change.sql. Safe to run twice.
-- TO UNDO: run PART 2 of r84 again, then drop agreed_feet, online_approval_at and
-- agreement_started_at.

begin;

create or replace function public.agreement_started_at(p_signed_at timestamptz, p_approved_at timestamptz)
returns timestamptz
language sql
immutable
set search_path to 'public'
as $$ select coalesce(p_signed_at, p_approved_at); $$;

-- When she approved online: the approval that stands, else the one a drawing
-- change took away and that she has not given again.
create or replace function public.online_approval_at(j public.jobs)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(j.quote_approved_at, (
    select max(q.prior_approved_at) from public.quote_reapprovals q
     where q.company_id = j.company_id and q.job_sync_id = j.sync_id and q.resolved_at is null));
$$;
revoke all on function public.online_approval_at(public.jobs) from public, anon, authenticated;

-- The feet of new fence the customer agreed to. Same scale rule as the price:
-- the saved scale, else 20 units a foot on a plain grid, and nothing at all on
-- a survey photo nobody has calibrated (DrawingScale.kt, pricing/load.ts).
create or replace function public.agreed_feet(j public.jobs)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when j.signed_at is not null or j.quote_approved_at is null
      then coalesce(j.signed_linear_feet, 0)::numeric
    else coalesce((
      select sum(coalesce(substring(
               public.reapp_row_takeoff(r, coalesce(j.calibration_pixels_per_foot,
                 case when j.survey_storage_path is null then 20 else 0 end))
               from '^b=([0-9.]+)')::numeric, 0))
        from public.fence_runs r
       where r.company_id = j.company_id
         and r.job_sync_id = j.sync_id
         and r.deleted_at is null), 0)
  end;
$$;
-- It reads fence_runs past row security, so only the two functions below call it.
revoke all on function public.agreed_feet(public.jobs) from public, anon, authenticated;

-- r84's function with two changes: what the days count from, and the feet.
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
    select a.started is not null
             and public.cancellation_notice_at(j.company_id, j.sync_id, a.started)
                 < public.cooling_off_deadline(a.started, (select tz from zone))
             as inside,
           public.cooling_off_deadline(a.started, (select tz from zone)) as ends
      from j, lateral (select public.agreement_started_at(j.signed_at, public.online_approval_at(j)) as started) a
  ),
  base as (
    select (j.materials_ordered_at is not null
              or upper(coalesce(j.materials_status, 'NOT_ORDERED')) in ('ORDERED', 'RECEIVED')) as ordered,
           public.agreed_feet(j) as ft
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

-- r84's trigger function with the same two changes.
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
    v_started timestamptz := public.agreement_started_at(new.signed_at, public.online_approval_at(new));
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

    v_inside := v_started is not null
                and public.cancellation_notice_at(new.company_id, new.sync_id, v_started)
                    < public.cooling_off_deadline(v_started, v_tz);

    v_ordered := new.materials_ordered_at is not null
                 or upper(coalesce(new.materials_status, 'NOT_ORDERED')) in ('ORDERED', 'RECEIVED');

    new.cancellation_retained := round(
        public.cancellation_retained_raw(
            public.agreed_feet(new), v_ordered, v_sell, v_inside), 2);
    return new;
end $$;

-- The trigger is r71's, untouched.
do $$
begin
    if has_function_privilege('authenticated', 'public.agreed_feet(public.jobs)', 'execute')
       or has_function_privilege('anon', 'public.job_cancellation_terms(text)', 'execute') then
        raise exception 'r92: a function is open wider than it should be';
    end if;
    if public.agreement_started_at(now(), now() - interval '9 days') <> now() then
        raise exception 'r92: a signature must count before an online approval';
    end if;
end $$;

commit;

select 'online approval starts the right to cancel' as done;
