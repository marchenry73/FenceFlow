-- r138 -- THE FREE MONTH COUNTS DOWN.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live.
--
-- What was wrong (LIVE by the repo's SQL; the live body was not seen):
--   A company that signs itself up is created with subscription_status
--   'pending' (the column default) and trial_ends_at = now() + 30 days (r75,
--   r94). my_service_status() counts trial_days_left only for 'trialing', so
--   for every self-signed-up company it is NULL. The office banner "Your free
--   month ends in N days", the phone's banner and the office's "your free
--   month has ended" line on the blocked screen (monthEnded) all wait for a
--   number that never comes: the month ends on day 30 with no warning, and
--   the first sign is the app refusing to open.
--
-- The change, one arm of one column, same signature and return type (so the
-- grants are untouched):
--   trial_days_left  also for a 'pending' company with no subscription and a
--                    trial_ends_at: days left rounded up, never below 0 (0 =
--                    the month has ended, which is what the office's blocked
--                    screen asks for). The 'trialing' arm is left exactly as
--                    it was (a subscriber's countdown to the first charge).
--
-- Anchored edit of the LIVE body (the r17 way), not a re-create: r17 may or
-- may not be live, and a re-create from a repo copy would undo whatever the
-- live body carries that the copy does not. The anchor must match once or
-- nothing is changed. Running it twice changes nothing (the r138 mark).
--
-- Before running: on the copy, `select pg_get_functiondef('public.my_service_status()'::regprocedure);`
-- and check the 'trialing' arm reads as below. After: as a pending company's
-- owner, `select trial_days_left from my_service_status();` gives the days.
-- Undo: re-run this file's anchor in reverse, or re-apply the body saved first.

begin;

do $r138$
declare
    d      text;
    anchor text;
    n      int;
begin
    d := pg_get_functiondef('public.my_service_status()'::regprocedure);
    if position('r138_free_month' in d) = 0 then
        anchor := $re$(when c\.subscription_status = 'trialing'\s+and c\.trial_ends_at is not null and c\.trial_ends_at > now\(\)\s+then ceil\(extract\(epoch from c\.trial_ends_at - now\(\)\) / 86400\.0\)::int)$re$;
        select count(*) into n from regexp_matches(d, anchor, 'g');
        if n <> 1 then
            raise exception 'r138: the trialing arm of trial_days_left appears % times, not once. Nothing was changed.', n;
        end if;
        d := regexp_replace(d, anchor, $rep$\1
            /* r138_free_month: a self-signed-up company's free month */
            when c.subscription_status = 'pending' and c.stripe_subscription_id is null
                 and c.trial_ends_at is not null
            then greatest(0, ceil(extract(epoch from c.trial_ends_at - now()) / 86400.0)::int)$rep$);
        execute d;
    end if;
end
$r138$;

-- Self-check: fails loudly (and the transaction undoes the change) if the
-- body does not carry the new arm or lost what it had.
do $r138_check$
declare
    s text := pg_get_functiondef('public.my_service_status()'::regprocedure);
begin
    if position('r138_free_month' in s) = 0
       or position('c.subscription_status = ''pending'' and c.stripe_subscription_id is null' in s) = 0 then
        raise exception 'r138 self-check: my_service_status does not carry the free-month arm';
    end if;
    if position('c.subscription_status = ''trialing''' in s) = 0
       or position('company_allowed(c.id)' in s) = 0
       or position('c.stripe_subscription_id is not null' in s) = 0
       or position('auth.uid()' in s) = 0 then
        raise exception 'r138 self-check: my_service_status lost something it had';
    end if;
end
$r138_check$;

commit;

notify pgrst, 'reload schema';
