-- ============================================================
-- FenceFlow r124 -- the quote link's phone check locks for longer each time
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 21 Dec 2026 on night-shift-2026-12-20, never run
-- against any database (no local Postgres on the shift PC). Replaces
-- quote_phone_try() from supabase_sec_quote_phone_attempts.sql; same
-- argument, same answers for the same cases, plus one new answer below.
--
-- WHY: approving (or declining, cancelling, signing a change order) from a
-- quote link asks for the last four digits of the phone on the job. Four
-- wrong guesses locked the link for 15 minutes, and then the count started
-- again from nothing -- for ever. Four guesses every 15 minutes is all ten
-- thousand codes in about 27 days, inside a quote's 30. Nothing told the
-- office that someone was guessing.
--
-- NOW: quote_phone_attempts is no longer reset by a lockout; it keeps
-- counting until a right answer (quote_phone_clear) or a re-approval (the
-- existing triggers) sets it back to 0. Every fifth try is refused and locks
-- the link, each lockout longer than the one before:
--     1st lockout 15 min, 2nd 1 hour, 3rd 4 hours, 4th 16 hours, then 24 hours.
-- About 120 guesses in 30 days instead of all 10,000. A customer who
-- mistypes four times waits 15 minutes, as before.
--
-- The try that starts the SECOND lockout (8 wrong answers since the last
-- right one) answers 'LOCKED_ALERT' instead of 'LOCKED', exactly once: the
-- row lock makes that try the only one that moves the row into it. quote-view
-- answers it as a lockout and tells the company's phones. A quote-view older
-- than this file treats 'LOCKED_ALERT' as "wrong digits" (anything not 'OK'
-- is refused), so the order of deploying the two does not matter.
--
-- KIND: function body only. No column, no constraint, no data changed.
-- TO UNDO: run supabase_sec_quote_phone_attempts.sql again. Counts above 4
-- left on rows then read as "locked on the next try", which clears itself.
-- ============================================================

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
    return 'LOCKED';
end;
$function$;

-- Only the quote-view edge function (service role) may call it, as before.
revoke all on function public.quote_phone_try(uuid) from public, anon, authenticated;
