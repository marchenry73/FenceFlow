-- ============================================================
-- FenceFlow -- R133: a saved card stays on the job whose customer saved it
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 28 December 2026, from reading the SQL files and the
-- functions; the live database was not seen. Try it on the copy first.
--
-- THE HOLE
--   r40 added five columns to jobs for "charge the card on file":
--   stripe_customer_id, stripe_payment_method_id, card_consent_at, card_brand,
--   card_last4. No trigger holds them and they are not in job_money_columns(),
--   so any login that may update a job (sales, a manager, the accountant past
--   the money policy) can, with one REST PATCH, copy customer X's two Stripe
--   ids onto job Y and type a consent date. "Charge card on file" on job Y
--   then takes the money from X: create-payment-link reads the ids straight
--   off the job it is asked about and charges off-session. An INSERT can plant
--   them on a new job the same way. The ids are readable by the same logins
--   (row security is per row, not per column; the office simply never loads
--   them).
--
-- WHO WRITES THEM TODAY
--   Only stripe-webhook (keeps_card, the service role), in one statement, when
--   the deposit's payment saved the card. No page, no phone and no SQL
--   function writes them: the office reads consent, brand and last four only
--   (dashboard.html JOB columns), the phone has none of them, the job copy and
--   the import build their rows from named lists without them.
--
-- THE RULE
--   For any caller that is not the backend, the five are held: on UPDATE at
--   their stored values, on INSERT at null. Held, not refused, the way
--   hold_contract_columns() holds: a client that only echoes what it read
--   loses nothing, and one that tries to move them simply does not.
--   The backend is the same two exemptions hold_contract_columns() uses: no
--   request claims at all (a migration, psql, a backup) or is_service_role().
--   There is NO exemption for EDIT_JOBS or for the owner: those are the
--   logins the hole is about, and no screen of theirs writes these columns.
--   It reads the request claims, not current_user, so a SECURITY DEFINER
--   function called by a signed-in user (where current_user is postgres) is
--   held too. SECURITY DEFINER like hold_contract_columns(), because
--   is_service_role() is not granted to anon; the claims read the same either
--   way.
--
-- WRITTEN DOWN, NOT DONE
--   Nobody but the server can now take a card off a job. There is no button
--   for that today; when one is wanted it should be a server function that
--   also detaches the card at Stripe.
--
-- TO UNDO:
--   drop trigger if exists jobs_saved_card_held on public.jobs;
--   drop function if exists public.hold_saved_card_columns();
-- ============================================================

begin;

create or replace function public.hold_saved_card_columns()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare
    claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
    if claims is null or public.is_service_role() then
        return new;
    end if;
    if tg_op = 'INSERT' then
        new.stripe_customer_id       := null;
        new.stripe_payment_method_id := null;
        new.card_consent_at          := null;
        new.card_brand               := null;
        new.card_last4               := null;
        return new;
    end if;
    new.stripe_customer_id       := old.stripe_customer_id;
    new.stripe_payment_method_id := old.stripe_payment_method_id;
    new.card_consent_at          := old.card_consent_at;
    new.card_brand               := old.card_brand;
    new.card_last4               := old.card_last4;
    return new;
end;
$fn$;

comment on function public.hold_saved_card_columns() is
  'R133: the saved-card columns of jobs (r40) are written by the backend only (stripe-webhook). Any other caller has them held: at the stored values on UPDATE, at null on INSERT, so one job''s card cannot be copied onto another and charged.';

drop trigger if exists jobs_saved_card_held on public.jobs;
create trigger jobs_saved_card_held
    before insert or update on public.jobs
    for each row execute function public.hold_saved_card_columns();

commit;

notify pgrst, 'reload schema';

select 'a saved card stays on its own job' as done;
