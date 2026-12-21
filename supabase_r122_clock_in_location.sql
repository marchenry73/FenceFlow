-- ============================================================
-- FenceFlow r122 -- location at clock in and clock out
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 21 Dec 2026 on night-shift-2026-12-20, never run
-- against any database (no local Postgres on the shift PC). The phone build
-- that goes with it keeps EntitySync.CLOCK_LOCATION_COLUMNS_LIVE = false, so
-- nothing sends these columns and no phone asks for a location until this
-- file is applied AND that constant is flipped, in the same change.
--
-- WHAT (owner, 20 Dec): the office knows each Clock In / Clock Out happened at
-- the job, without tracking anybody all day. One fix per punch, taken by the
-- phone in the foreground; nothing between punches.
--
-- KIND: additive. Ten nullable columns on time_entries, two CHECKs, one
-- write-once trigger, the crew view recreated with the same columns in the
-- same positions plus new ones at the end, crew_settings() gains two keys, and
-- a guard on the two new settings keys. Nothing dropped, no data changed.
--
-- PRIVACY: a place is personal data. The table's own SELECT rule already hides
-- a colleague's shift from anyone without SEE_PAY (time_entries_pay_needs_see_pay).
-- The crew view shows every shift in the company, so there the place is given
-- only for the reader's own shift or to APPROVE_TIME (a foreman signing hours
-- off); everyone else reads null.
--
-- TO UNDO: drop the trigger time_entry_location_is_write_once and the trigger
-- company_settings_clock_location_guard; run supabase_r98 again for
-- crew_settings(); the columns may stay (nothing else reads them).
-- ============================================================

-- 1. The columns. Null = not asked (the company does not record it, or an
--    older app). *_fix: 'ok' (a place is in the columns beside it),
--    'refused' / 'unavailable' (asked, none had, the punch saved anyway).
alter table public.time_entries
    add column if not exists clock_in_lat          double precision,
    add column if not exists clock_in_lng          double precision,
    add column if not exists clock_in_accuracy_m   double precision,
    add column if not exists clock_in_distance_ft  integer,
    add column if not exists clock_in_fix          text,
    add column if not exists clock_out_lat         double precision,
    add column if not exists clock_out_lng         double precision,
    add column if not exists clock_out_accuracy_m  double precision,
    add column if not exists clock_out_distance_ft integer,
    add column if not exists clock_out_fix         text;

alter table public.time_entries drop constraint if exists time_entries_clock_in_place_ok;
alter table public.time_entries add constraint time_entries_clock_in_place_ok check (
    (clock_in_fix is null and clock_in_lat is null and clock_in_lng is null)
    or (clock_in_fix in ('refused', 'unavailable') and clock_in_lat is null and clock_in_lng is null)
    or (clock_in_fix = 'ok'
        and clock_in_lat between -90 and 90 and clock_in_lng between -180 and 180)
) not valid;
alter table public.time_entries validate constraint time_entries_clock_in_place_ok;

alter table public.time_entries drop constraint if exists time_entries_clock_out_place_ok;
alter table public.time_entries add constraint time_entries_clock_out_place_ok check (
    (clock_out_fix is null and clock_out_lat is null and clock_out_lng is null)
    or (clock_out_fix in ('refused', 'unavailable') and clock_out_lat is null and clock_out_lng is null)
    or (clock_out_fix = 'ok'
        and clock_out_lat between -90 and 90 and clock_out_lng between -180 and 180)
) not valid;
alter table public.time_entries validate constraint time_entries_clock_out_place_ok;

alter table public.time_entries drop constraint if exists time_entries_clock_place_numbers_ok;
alter table public.time_entries add constraint time_entries_clock_place_numbers_ok check (
    coalesce(clock_in_accuracy_m, 0) >= 0 and coalesce(clock_out_accuracy_m, 0) >= 0
    and coalesce(clock_in_distance_ft, 0) >= 0 and coalesce(clock_out_distance_ft, 0) >= 0
) not valid;
alter table public.time_entries validate constraint time_entries_clock_place_numbers_ok;

-- 2. Write-once. The phone sends the place only on the shift's insert
--    (insert-only, ignoreDuplicates); nobody, office included, may move it
--    afterwards from the app or the website. Server-side callers (the SQL
--    editor, service role) are not stopped. Not security definer, for the
--    reason guard_time_entry_write_permission() gives.
create or replace function public.guard_time_entry_location()
returns trigger language plpgsql set search_path to 'public' as $fn$
begin
    if current_user not in ('authenticated', 'anon') then
        return new;
    end if;
    -- Write ONCE: a place may be filled in when it is still empty (the clock-out place arrives on a
    -- shift the phone already sent at clock in), but once there it never changes or goes away.
    if    (old.clock_in_lat          is not null and new.clock_in_lat          is distinct from old.clock_in_lat)
       or (old.clock_in_lng          is not null and new.clock_in_lng          is distinct from old.clock_in_lng)
       or (old.clock_in_accuracy_m   is not null and new.clock_in_accuracy_m   is distinct from old.clock_in_accuracy_m)
       or (old.clock_in_distance_ft  is not null and new.clock_in_distance_ft  is distinct from old.clock_in_distance_ft)
       or (old.clock_in_fix          is not null and new.clock_in_fix          is distinct from old.clock_in_fix)
       or (old.clock_out_lat         is not null and new.clock_out_lat         is distinct from old.clock_out_lat)
       or (old.clock_out_lng         is not null and new.clock_out_lng         is distinct from old.clock_out_lng)
       or (old.clock_out_accuracy_m  is not null and new.clock_out_accuracy_m  is distinct from old.clock_out_accuracy_m)
       or (old.clock_out_distance_ft is not null and new.clock_out_distance_ft is distinct from old.clock_out_distance_ft)
       or (old.clock_out_fix         is not null and new.clock_out_fix         is distinct from old.clock_out_fix) then
        raise exception
            'Where a clock in or out happened is recorded once, by the phone that punched, and cannot be changed.'
            using errcode = '42501';
    end if;
    return new;
end;
$fn$;

drop trigger if exists time_entry_location_is_write_once on public.time_entries;
create trigger time_entry_location_is_write_once
    before update on public.time_entries
    for each row execute function public.guard_time_entry_location();

-- 3. The crew view: every column it had, in the same positions (the 23 of
--    supabase_sec_time_entries_pay.sql, then the three dispute columns of
--    supabase_crew_view_dispute_columns.sql, which may not be live yet: adding
--    them here is that file's own change), then the ten new ones, each shown
--    only for the reader's own shift or to APPROVE_TIME.
create or replace view public.time_entries_crew
with (security_barrier = true) as
 SELECT id,
    company_id,
    sync_id,
    job_sync_id,
    employee_id,
    started_at,
    ended_at,
    notes,
    updated_at,
    approved_at,
    approved_by,
    rejected_at,
    review_note,
    deleted_at,
    deleted_by,
    employee_sync_id,
    original_started_at,
    original_ended_at,
    corrected_at,
    correction_reason,
    break_minutes,
    break_started_at,
    break_ended_at,
    correction_seen_at,
    correction_disputed_at,
    dispute_note,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_in_lat end          as clock_in_lat,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_in_lng end          as clock_in_lng,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_in_accuracy_m end   as clock_in_accuracy_m,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_in_distance_ft end  as clock_in_distance_ft,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_in_fix end          as clock_in_fix,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_out_lat end         as clock_out_lat,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_out_lng end         as clock_out_lng,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_out_accuracy_m end  as clock_out_accuracy_m,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_out_distance_ft end as clock_out_distance_ft,
    case when public.is_my_shift(employee_sync_id) or public.has_permission('APPROVE_TIME') then clock_out_fix end         as clock_out_fix
   FROM time_entries
  WHERE company_id = current_company_id() AND NOT company_is_suspended()
    -- THE ROW SCOPE OF supabase_crew_job_scope.sql PART 5 (LIVE since 6 Nov
    -- 2026), written out as that file appends it. Without it this view handed
    -- every crew phone every colleague's shift again, and that file's own
    -- repair would not have put it back: it looks for the word is_my_shift,
    -- which the ten CASEs above already contain. (Review, 21 Dec 2026.)
    -- BEFORE RUNNING: compare with pg_get_viewdef('public.time_entries_crew')
    -- on the live database; the WHERE here must hold everything that one does.
    AND ((SELECT public.sees_all_jobs())
      OR (SELECT coalesce(public.has_permission('APPROVE_TIME'), false))
      OR public.is_my_shift(employee_sync_id));

grant select on public.time_entries_crew to authenticated;

-- 4. Crew phones must hear the switch (they may not read company_settings).
--    r98's list, unchanged, plus the two keys.
create or replace function public.crew_settings()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
    select coalesce(
        (select jsonb_object_agg(k, s.settings -> k)
           from company_settings s,
                unnest(array[
                    'business_name', 'owner_name', 'phone', 'email', 'license_number',
                    'post_spacing', 'concrete_bags', 'panel_width', 'panel_height',
                    'waste', 'tools_list', 'order_template', 'hoa_template',
                    'review_template', 'default_build_template',
                    'crew_show_phone', 'crew_show_notes', 'crew_show_walkthrough',
                    'clock_location_enabled', 'clock_location_radius_ft'
                ]) k
          where s.company_id = public.current_company_id()
            and s.settings ? k),
        '{}'::jsonb)
    where public.current_company_id() is not null;
$function$;

-- 5. Only the OWNER and the MANAGER turn it on or off or move the radius
--    (owner, 20 Dec 21:15). Both doors to company_settings already ask for
--    those two roles (the RLS write policies and save_company_settings); this
--    holds for the two keys even if a later change widens the settings doors,
--    and it checks the values. Tested by role, not by current_user:
--    save_company_settings is security definer, so current_user there is the
--    function's owner while auth.uid() is still the caller.
create or replace function public.guard_clock_location_settings()
returns trigger language plpgsql set search_path to 'public' as $fn$
declare
    was jsonb := '{}'::jsonb;
    now_on jsonb := new.settings -> 'clock_location_enabled';
    now_r  jsonb := new.settings -> 'clock_location_radius_ft';
begin
    -- OLD is read only where there is one: save_company_settings is an
    -- INSERT ... ON CONFLICT, so the INSERT firing runs on every save.
    if tg_op = 'UPDATE' then was := coalesce(old.settings, '{}'::jsonb); end if;
    if now_on is not null and jsonb_typeof(now_on) <> 'boolean' then
        raise exception 'clock_location_enabled must be true or false' using errcode = '22023';
    end if;
    if now_r is not null and (jsonb_typeof(now_r) <> 'number'
            or (now_r)::text::numeric < 100 or (now_r)::text::numeric > 5280) then
        raise exception 'clock_location_radius_ft must be a number of feet from 100 to 5280' using errcode = '22023';
    end if;
    if (now_on is distinct from was -> 'clock_location_enabled'
        or now_r is distinct from was -> 'clock_location_radius_ft')
       and auth.uid() is not null
       and coalesce(public.current_user_role()::text, '') not in ('OWNER', 'MANAGER') then
        raise exception 'Only the owner or a manager can change location at clock in.'
            using errcode = '42501';
    end if;
    return new;
end;
$fn$;

drop trigger if exists company_settings_clock_location_guard on public.company_settings;
create trigger company_settings_clock_location_guard
    before insert or update of settings on public.company_settings
    for each row execute function public.guard_clock_location_settings();

notify pgrst, 'reload schema';

-- 6. Checks, one row each; every row should read true after the file.
with cols as (
    select column_name, ordinal_position
      from information_schema.columns
     where table_schema = 'public' and table_name = 'time_entries_crew'
)
select 'the ten place columns are on time_entries' as check,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'time_entries'
           and column_name like 'clock\_%' escape '\') = 10 as ok
union all
select 'the crew view carries them', (select count(*) from cols where column_name like 'clock\_%' escape '\') = 10
union all
select 'the crew view kept its first 23 positions',
       (select column_name from cols where ordinal_position = 1) = 'id'
   and (select column_name from cols where ordinal_position = 23) = 'break_ended_at'
union all
select 'crew still read only their own shifts (the row scope is in the view)',
       position('sees_all_jobs' in pg_get_viewdef('public.time_entries_crew'::regclass, true)) > 0
union all
select 'no money column reached the crew view',
       not exists (select 1 from cols where column_name in ('hourly_rate', 'pay_type', 'per_foot_rate'))
union all
select 'the write-once trigger is there',
       exists (select 1 from pg_trigger where tgname = 'time_entry_location_is_write_once')
union all
select 'the settings guard is there',
       exists (select 1 from pg_trigger where tgname = 'company_settings_clock_location_guard')
union all
select 'CANARY: anon has no SELECT on the crew view',
       not has_table_privilege('anon', 'public.time_entries_crew', 'SELECT');
