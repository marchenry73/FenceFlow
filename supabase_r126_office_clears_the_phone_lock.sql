-- ============================================================
-- FenceFlow r126 -- the office can clear a quote link's phone lock
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 22 Dec 2026 on night-shift-2026-12-22, never run
-- against any database (no local Postgres on the shift PC). Needs r124
-- (supabase_r124_quote_phone_lock_grows.sql) first; re-states its
-- quote_phone_try() with one more answer.
--
-- WHY: approving from a quote link asks for the last four digits of the
-- phone on the job. Since r124 every fifth wrong answer locks the link for
-- longer, up to a day. Anyone holding the link (a forwarded email) can keep
-- the real customer out a day at a time, and the office could do nothing:
-- hold_quote_gate_columns() pins the two counter columns for every signed-in
-- caller, and no screen called anything that clears them.
--
-- NOW:
--   1. quote_phone_unlock(jid): the owner or a manager of the job's own
--      company lifts the lock (quote_phone_locked_until -> null) after ringing
--      the customer. The miss count is KEPT, so a clear is never the guesser's
--      reset: four more wrong answers lock it for a day again (r124's ramp
--      stays at its top). A right answer still sets the count to 0
--      (quote_phone_clear, quote-view only). Written to audit_log.
--      Answers 'CLEARED', 'NOT_LOCKED' or 'NOT_FOUND'; raises 42501 for any
--      other role or another company's job. jid null answers 'NOT_FOUND' with
--      no read at all: the office page calls it so to learn this file is in.
--   2. hold_quote_gate_columns(): one branch added, reached only inside
--      quote_phone_unlock(), which lets quote_phone_locked_until become null
--      and nothing else. Every other behaviour is the text of
--      supabase_reapproval_on_drawing_change.sql section 4, unchanged, plus
--      (24 Dec) r127's branch: a drawing put back restores the approval. The
--      body here and in supabase_r127_a_drawing_put_back_restores_the_approval.sql
--      is the SAME text (tests/a736), so the two files run in either order.
--   3. quote_phone_try(): r124's body, plus 'LOCKED_DAY' on each try that
--      starts a 24-hour lockout (the 25th wrong answer and every fifth after
--      it), so the office is told, with the way out, also when the link is
--      locked again after a clear. A quote-view older than this
--      file reads 'LOCKED_DAY' as wrong digits (still refused), so deploy
--      quote-view first if you can; either order is safe.
--
-- KIND: functions and one trigger body. No column, no constraint, no data.
-- TO UNDO: run section 4 of supabase_reapproval_on_drawing_change.sql and
-- supabase_r124_quote_phone_lock_grows.sql again, then
--   drop function if exists public.quote_phone_unlock(uuid);
-- ============================================================

-- One transaction (review, 24 Dec): the hold's trigger is dropped and made
-- again below, and run statement by statement that left a moment with no
-- hold on the approval columns at all.
begin;

-- ---------- 1. the hold, with the office's clear-only branch ------------
create or replace function public.hold_quote_gate_columns()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
    -- No request claims at all: a trigger, a migration, psql. The service
    -- role is the quote-view function itself.
    if nullif(current_setting('request.jwt.claims', true), '') is null
       or public.is_service_role() then
        return new;
    end if;

    if tg_op = 'UPDATE' then
        if coalesce(current_setting('app.reapproval_clear', true), '') = '1' then
            -- r127: the drawing was put back (reapp_restore_approval). The
            -- approval may return only to a row that is unapproved and
            -- waiting for a new yes, in the UPDATE that ends that wait.
            if old.quote_approved_at is null
               and old.reapproval_required_at is not null
               and new.reapproval_required_at is null
               and new.quote_approved_at is not null then
                new.quote_phone_attempts     := old.quote_phone_attempts;
                new.quote_phone_locked_until := old.quote_phone_locked_until;
                return new;
            end if;
            -- Clear-only. Anything that is not "become unapproved" is pinned.
            new.quote_approved_at :=
                case when new.quote_approved_at is null
                     then null else old.quote_approved_at end;
            new.quote_approved_name :=
                case when coalesce(new.quote_approved_name, '') = ''
                     then '' else old.quote_approved_name end;
            new.quote_approved_without_phone_check :=
                case when new.quote_approved_without_phone_check is not true
                     then false else old.quote_approved_without_phone_check end;
            new.quote_phone_attempts     := old.quote_phone_attempts;
            new.quote_phone_locked_until := old.quote_phone_locked_until;
            return new;
        end if;
        new.quote_approved_at                 := old.quote_approved_at;
        new.quote_approved_name               := old.quote_approved_name;
        new.quote_approved_without_phone_check := old.quote_approved_without_phone_check;
        new.quote_phone_attempts              := old.quote_phone_attempts;
        -- r126: only inside quote_phone_unlock(), the lock may be LIFTED.
        -- Never set, never moved later, and the count above stays pinned.
        if coalesce(current_setting('app.quote_phone_unlock', true), '') = '1'
           and new.quote_phone_locked_until is null then
            return new;
        end if;
        new.quote_phone_locked_until          := old.quote_phone_locked_until;
    else
        new.quote_approved_at                 := null;
        new.quote_approved_name               := '';
        new.quote_approved_without_phone_check := false;
        new.quote_phone_attempts              := 0;
        new.quote_phone_locked_until          := null;
    end if;
    return new;
end;
$function$;

drop trigger if exists "00_hold_quote_gate" on public.jobs;
create trigger "00_hold_quote_gate"
    before insert or update on public.jobs
    for each row execute function public.hold_quote_gate_columns();

-- ---------- 2. the office's button ---------------------------------------
create or replace function public.quote_phone_unlock(jid uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    j public.jobs%rowtype;
    who uuid := auth.uid();
    who_email text;
    still_locked timestamptz;
begin
    if jid is null then return 'NOT_FOUND'; end if;
    if who is null then
        raise exception 'Sign in to clear the lock.' using errcode = '42501';
    end if;

    select * into j from public.jobs where id = jid for update;
    -- Another company's job reads exactly like no job at all.
    if not found or j.company_id is distinct from public.current_company_id()
       or j.deleted_at is not null then
        return 'NOT_FOUND';
    end if;
    -- The roles that may edit the job in the office (canEdit).
    if coalesce(public.current_user_role()::text, '') not in ('OWNER', 'MANAGER') then
        raise exception 'Only the owner or a manager can clear the lock.' using errcode = '42501';
    end if;
    if j.quote_phone_locked_until is null or j.quote_phone_locked_until <= now() then
        return 'NOT_LOCKED';
    end if;

    select email into who_email from auth.users where id = who;
    insert into public.audit_log (
        company_id, actor, actor_email, table_name, record_id, action,
        field, old_value, new_value, label)
    values (
        j.company_id, who, who_email, 'jobs', j.sync_id::text, 'update',
        'quote_phone_locked_until', j.quote_phone_locked_until::text, null,
        coalesce(j.customer_name, ''));

    perform set_config('app.quote_phone_unlock', '1', true);
    update public.jobs set quote_phone_locked_until = null where id = jid;
    perform set_config('app.quote_phone_unlock', '0', true);
    -- Never say CLEARED on trust: an older hold_quote_gate_columns() (one of
    -- the files that state it run again after this one) pins the lock without
    -- an error. Raising also takes the audit row above back.
    select quote_phone_locked_until into still_locked from public.jobs where id = jid;
    if still_locked is not null then
        raise exception 'The lock was not cleared: run supabase_r126 again.' using errcode = 'P0001';
    end if;
    return 'CLEARED';
exception when others then
    perform set_config('app.quote_phone_unlock', '0', true);
    raise;
end;
$function$;

revoke all on function public.quote_phone_unlock(uuid) from public, anon;
grant execute on function public.quote_phone_unlock(uuid) to authenticated;

-- ---------- 3. a second push at the first day-long lockout ---------------
create or replace function public.quote_phone_try(jid uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    per_lockout constant int := 5;
    before_tries int;
    was_locked boolean;
    tries int;
    lockout int;
begin
    if jid is null then return 'NOT_FOUND'; end if;

    -- FOR UPDATE takes the row lock first, so concurrent guesses queue up and
    -- each one reads the count the one before it left (as the old single
    -- UPDATE did). Holding the row also tells "this try started the lockout"
    -- apart from "this try arrived inside it", which the alert needs.
    select coalesce(j.quote_phone_attempts, 0),
           (j.quote_phone_locked_until is not null and j.quote_phone_locked_until > now())
      into before_tries, was_locked
      from jobs j
     where j.id = jid
       for update;
    if not found then return 'NOT_FOUND'; end if;
    -- Inside a lockout nothing is counted.
    if was_locked then return 'LOCKED'; end if;

    tries := before_tries + 1;
    if tries % per_lockout <> 0 then
        update jobs set quote_phone_attempts = tries where id = jid;
        return 'OK';
    end if;

    -- The fifth, tenth, ... try starts lockout number tries / 5 and is itself
    -- refused rather than being the last one that counted.
    -- 15 min x 4^(lockout-1): 15 min, 1 h, 4 h, 16 h, then 24 h for good.
    lockout := tries / per_lockout;
    update jobs
       set quote_phone_attempts = tries,
           quote_phone_locked_until = now() + least(
               interval '15 minutes' * power(4, least(lockout - 1, 4))::int,
               interval '24 hours')
     where id = jid;
    if lockout = 2 then return 'LOCKED_ALERT'; end if;
    -- Every lockout of a whole day (lockout 5 on: 15 min x 4^4 is over 24 h).
    -- Each one, not only the first: after the office clears a lock the count
    -- is kept, so five more requests lock the link for a day again, and the
    -- office has to hear of that too. At most one a day unless it clears.
    if lockout >= 5 then return 'LOCKED_DAY'; end if;
    return 'LOCKED';
end;
$function$;

-- Only the quote-view edge function (service role) may call it, as before.
revoke all on function public.quote_phone_try(uuid) from public, anon, authenticated;

commit;

-- The office page learns this file is in by calling quote_phone_unlock(null);
-- a stale API schema cache would answer "no such function" and hide the button.
notify pgrst, 'reload schema';
