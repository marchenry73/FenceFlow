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
-- THE WAYS ROUND IT, CLOSED THE SAME NIGHT (review, 27 December)
--   With APPROVE_TIME (a foreman or manager) the rule above alone was three
--   REST PATCHes from useless, because guard_time_entry_approval() asks only
--   for APPROVE_TIME and has no own-shift test on the base table
--   (supabase_p3_approve_time_entry.sql says so in its header):
--     a. un-approve your own shift, move its clock, approve it again yourself;
--     b. move your approved shift onto a colleague, move its clock as "somebody
--        else's", move it back.
--   So a second trigger, guard_own_shift_sign_off(), refuses on UPDATE, for a
--   signed-in caller who is not the company's OWNER:
--     * setting approved_at on a shift that is yours (stored worker) or that
--       the same statement makes yours (new worker): the rule
--       approve_time_entry() already keeps, now on the base table too;
--     * changing the worker of an approved, finished shift from or to yourself.
--   Un-approving your own shift is still allowed: it takes the pay away until
--   somebody else signs it off again.
--
-- THE OWNER IS LEFT ALONE, in both triggers. The owner pays the wages; an
--   owner who does field work signs off and corrects their own day today
--   (the phone's first upload carries the decision), and in a company with one
--   login "ask another manager" has nobody behind it. That is why both
--   functions are SECURITY DEFINER: they read the caller's role from profiles.
--   auth.uid() is the caller's either way.
--
-- NOT CLOSED, written down: an INSERT. A holder of APPROVE_TIME can still
--   soft-delete their own approved shift and insert a longer one that arrives
--   already approved (the phone's first upload of a shift carries its decision,
--   so refusing that insert needs the phone looked at first).
--
-- The office's sheet reads the HINT (own_approved_shift, own_shift_sign_off,
-- own_approved_shift_worker) to say these in the reader's language.
--
-- TO UNDO:
--   drop trigger if exists time_entry_own_approved_clock_stays on public.time_entries;
--   drop function if exists public.guard_own_approved_shift_clock();
--   drop trigger if exists time_entry_own_shift_sign_off on public.time_entries;
--   drop function if exists public.guard_own_shift_sign_off();
-- ============================================================

begin;

create or replace function public.guard_own_approved_shift_clock()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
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
    if exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'OWNER') then
        return new;
    end if;
    if coalesce(public.is_my_shift(old.employee_sync_id::text), false) then
        raise exception
            'This is your own shift and it is already approved, so its hours stay as they were paid. Ask another manager to correct it.'
            using errcode = '42501', hint = 'own_approved_shift';
    end if;
    return new;
end;
$fn$;

comment on function public.guard_own_approved_shift_clock() is
  'R132: the person a shift belongs to cannot move the start, finish or break of it once it is approved and finished (REST or correct_time_entry alike). Somebody else with APPROVE_TIME still can; so can the company''s owner.';

drop trigger if exists time_entry_own_approved_clock_stays on public.time_entries;
create trigger time_entry_own_approved_clock_stays
    before update on public.time_entries
    for each row execute function public.guard_own_approved_shift_clock();

-- The ways round it (see the header): signing off your own shift with a plain
-- UPDATE, and moving an approved shift from or to your own name.
create or replace function public.guard_own_shift_sign_off()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare
    signing boolean;
    moving  boolean;
begin
    if auth.uid() is null then
        return new;
    end if;
    signing := new.approved_at is not null
           and new.approved_at is distinct from old.approved_at;
    moving  := old.approved_at is not null and old.ended_at is not null
           and new.employee_sync_id is distinct from old.employee_sync_id;
    if not signing and not moving then
        return new;
    end if;
    if exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'OWNER') then
        return new;
    end if;
    if not (coalesce(public.is_my_shift(old.employee_sync_id::text), false)
         or coalesce(public.is_my_shift(new.employee_sync_id::text), false)) then
        return new;
    end if;
    if signing then
        raise exception
            'A shift cannot be signed off by the person being paid for it. Ask another manager to approve it.'
            using errcode = '42501', hint = 'own_shift_sign_off';
    end if;
    raise exception
        'An approved shift cannot be moved from or to your own name by you. Ask another manager to correct it.'
        using errcode = '42501', hint = 'own_approved_shift_worker';
end;
$fn$;

comment on function public.guard_own_shift_sign_off() is
  'R132: nobody but the owner sets approved_at on their own shift with a plain UPDATE (approve_time_entry already refuses), or moves an approved, finished shift from or to their own name.';

drop trigger if exists time_entry_own_shift_sign_off on public.time_entries;
create trigger time_entry_own_shift_sign_off
    before update on public.time_entries
    for each row execute function public.guard_own_shift_sign_off();

commit;

notify pgrst, 'reload schema';

select 'your own approved shift keeps its hours' as done;
