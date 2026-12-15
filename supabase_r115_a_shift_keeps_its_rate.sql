-- r115: a shift keeps the pay rate it was worked at.
--
-- APPLIED live 2026-12-15. Written on the night shift of 2026-12-14 and tested on 2026-12-15
-- on a throwaway copy of the live structure. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
--
-- WHAT WAS WRONG
--   stamp_time_entry_rate() takes the rate from the crew record on EVERY write
--   to a shift, not only the first. After a raise, signing off or correcting an
--   old shift paid it at the new rate. A shift worked at 17 became 30.
--
-- WHAT CHANGES
--   1. An update leaves the rate alone, unless
--        * the shift has no rate yet (0): it takes the crew record's, as before,
--          so "set their rate, then sign off" still works;
--        * the shift is moved to somebody else: it takes that person's.
--      The rate a phone or the page sends is still ignored.
--   2. A rate typed wrong used to be put right by touching the shift again.
--      set_shift_rate() is the way to do that now, for chosen shifts.
--
-- WHO MAY USE set_shift_rate(): SEE_PAY, APPROVE_TIME and
-- EDIT_CATALOG_AND_SETTINGS together (owner, manager). Those three could
-- already do it: change the crew record, then touch the shift. It runs with the
-- caller's own rights, so row level security still decides which shifts exist
-- for them. The audit trail writes down the old and the new rate.
--
-- NOT CHANGED: a shift's FIRST rate is the crew record's on the day it reaches
-- the server. A phone that was offline through a raise still gets the new one.
-- Shifts already re-priced by the old rule stay as they are; nothing here can
-- tell which those are. Correct them from the shift's window in the office.
--
-- AFTER APPLYING: tests/a4-labour.test.mjs (live only) has one check that
-- reports the OLD behaviour, "its assignment comes before any tg_op check". It
-- goes red then, and has to be turned round to expect this one.
--
-- KIND: FUNCTION-REPLACING in place (the way r114 does it) plus one new
-- function. No row is written.
--
-- To undo: run supabase_r59_money_door_unknown.sql again, then
--   drop function if exists public.set_shift_rate(text[], numeric);
-- Anybody who re-runs r59 for another reason has to run this file after it.

begin;

do $keep$
declare
    d text;
    anchor text := 'if real_rate is not null then';
    n int;
begin
    d := pg_get_functiondef('public.stamp_time_entry_rate()'::regprocedure);
    if position('fenceflow.set_shift_rate' in d) > 0 then
        raise notice 'stamp_time_entry_rate already has r115; left alone';
        return;
    end if;
    n := (length(d) - length(replace(d, anchor, ''))) / length(anchor);
    if n <> 1 then
        raise exception 'stamp_time_entry_rate: "%" appears % times, not 1. Not touched.', anchor, n;
    end if;
    d := replace(d, anchor, anchor || $add$
        -- r115: what a shift was worked at stays with it. Two separate IFs:
        -- there is no OLD row to read on an insert.
        if tg_op = 'UPDATE' then
            -- set_shift_rate() only. No client can set this.
            if coalesce(current_setting('fenceflow.set_shift_rate', true), '') = 'on' then
                return new;
            end if;
            if new.employee_sync_id is not distinct from old.employee_sync_id
               and coalesce(old.hourly_rate, 0) > 0 then
                new.hourly_rate := old.hourly_rate;
                return new;
            end if;
        end if;
$add$);
    execute d;
end $keep$;

create or replace function public.set_shift_rate(shift_sync_ids text[], new_rate numeric)
returns integer
language plpgsql
security invoker
set search_path to 'public'
as $fn$
declare
    touched int;
begin
    if auth.uid() is null
       or not coalesce(public.has_permission('SEE_PAY'), false)
       or not coalesce(public.has_permission('APPROVE_TIME'), false)
       or not coalesce(public.has_permission('EDIT_CATALOG_AND_SETTINGS'), false) then
        raise exception 'Changing what a shift is paid at is for an owner or a manager who may see pay and sign off hours.'
            using errcode = '42501';
    end if;
    -- Zero means "no rate yet" to the trigger above, which would fill it again.
    if new_rate is null or new_rate <= 0 then
        raise exception 'The rate has to be more than zero.' using errcode = '23514';
    end if;

    -- For this transaction only, and off again straight away.
    perform set_config('fenceflow.set_shift_rate', 'on', true);
    update public.time_entries t
       set hourly_rate = new_rate
     where t.sync_id::text = any (shift_sync_ids)
       and t.company_id = public.current_company_id()
       and t.deleted_at is null;
    get diagnostics touched = row_count;
    perform set_config('fenceflow.set_shift_rate', 'off', true);
    return touched;
end;
$fn$;

comment on function public.set_shift_rate(text[], numeric) is
  'Puts a rate on chosen shifts of the caller''s own company and returns how many. The office''s door for a rate that was typed wrong; a shift otherwise keeps the rate it was worked at (r115). An empty list changes nothing, which is how the page asks whether this exists.';

revoke execute on function public.set_shift_rate(text[], numeric) from public, anon;
grant  execute on function public.set_shift_rate(text[], numeric) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Every row must read true.
select 'a shift keeps its rate' as check,
       position('fenceflow.set_shift_rate' in pg_get_functiondef('public.stamp_time_entry_rate()'::regprocedure)) > 0 as ok
union all
select 'the office can correct one',
       has_function_privilege('authenticated', 'public.set_shift_rate(text[], numeric)', 'execute')
union all
select 'nobody signed out can',
       not has_function_privilege('anon', 'public.set_shift_rate(text[], numeric)', 'execute');
