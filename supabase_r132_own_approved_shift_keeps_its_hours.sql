-- ============================================================
-- FenceFlow -- R132: your own approved shift keeps the hours it was paid on
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 27 December 2026. Try it on the copy first: the base
-- UPDATE policy of time_entries is not in this repo, so what else reaches an
-- approved shift's clock there was read from the files only.
--
-- THE HOLE
--   guard_time_entry_write_permission() (supabase_sec_time_entries_write_
--   permission.sql) lets "mine" change the clock of its own shift without
--   looking at approved_at. So a crew member could, with one REST PATCH on
--   time_entries, stretch the hours of a shift a foreman had already approved,
--   and it stayed approved: payroll pays what is approved. The office's
--   correction sheet and correct_time_entry() let a foreman or manager do the
--   same to their own approved shift, though approve_time_entry() refuses to
--   let anyone approve their own.
--
-- THE RULE
--   On UPDATE, once a shift is approved (OLD.approved_at set) and finished
--   (OLD.ended_at set), the person it belongs to (is_my_shift of the STORED
--   worker, never the new one) cannot move its start, finish or break, with or
--   without APPROVE_TIME. Somebody else with APPROVE_TIME still can, as before;
--   so can un-approving it first (that is guard_time_entry_approval's call).
--   Notes, the answer to a correction (acknowledge / dispute), the rate and a
--   soft delete are not the clock and are left alone.
--
--   Its own trigger, not an edit of guard_time_entry_write_permission, so the
--   live copy of that function is not replaced by a file that may be older.
--   It reads auth.uid() (through is_my_shift), not current_user, on purpose:
--   correct_time_entry() is SECURITY DEFINER and the write guard returns early
--   for it, but auth.uid() is still the caller there. A server job (service
--   role, no JWT) has no auth.uid() and is not stopped. A running shift (no
--   ended_at) is not stopped, so clocking out is never refused.
--
--   The phone never writes the clock on a stored shift (EntitySync's update
--   pass leaves it out; the first upsert of a shift the cloud does not hold is
--   an INSERT), so no phone version is affected.
--
-- TO UNDO:
--   drop trigger if exists time_entry_own_approved_clock_stays on public.time_entries;
--   drop function if exists public.guard_own_approved_shift_clock();
-- ============================================================

begin;

create or replace function public.guard_own_approved_shift_clock()
returns trigger language plpgsql set search_path to 'public' as $fn$
begin
    if old.approved_at is null or old.ended_at is null then
        return new;
    end if;
    if  new.started_at       is not distinct from old.started_at
    and new.ended_at         is not distinct from old.ended_at
    and new.break_minutes    is not distinct from old.break_minutes
    and new.break_started_at is not distinct from old.break_started_at
    and new.break_ended_at   is not distinct from old.break_ended_at then
        return new;
    end if;
    if auth.uid() is null then
        return new;
    end if;
    if coalesce(public.is_my_shift(old.employee_sync_id::text), false) then
        raise exception
            'This is your own shift and it is already approved, so its hours stay as they were paid. Ask another manager to correct it.'
            using errcode = '42501';
    end if;
    return new;
end;
$fn$;

comment on function public.guard_own_approved_shift_clock() is
  'R132: the person a shift belongs to cannot move the start, finish or break of it once it is approved and finished (REST or correct_time_entry alike). Somebody else with APPROVE_TIME still can.';

drop trigger if exists time_entry_own_approved_clock_stays on public.time_entries;
create trigger time_entry_own_approved_clock_stays
    before update on public.time_entries
    for each row execute function public.guard_own_approved_shift_clock();

commit;

notify pgrst, 'reload schema';

select 'your own approved shift keeps its hours' as done;
