-- r140 -- A RECEIPT NOBODY GOT IS ASKED FOR AGAIN.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live.
-- DEPLOY payment-receipt, stripe-webhook AND square-webhook FIRST. Without the
-- first the old function answers 401 and nothing is sent. The live
-- square-webhook moves paid_at to today when an old payment is refunded, which
-- would read here as a new payment with no receipt.
-- ON THE COPY: put the copy's own address in the url below before running it,
-- or its clock keeps calling the live project.
--
-- What was wrong (LIVE): stripe-webhook and square-webhook ask payment-receipt
-- once. If that one request is lost, or the mail provider refuses it, the
-- customer who paid never gets a receipt and nothing asks again.
--
-- The change: every fifteen minutes the database looks for a cleared payment
-- with no receipt, 10 minutes to 3 hours old, that has somebody to send to, and
-- asks payment-receipt for it. Nothing found, nothing called. The function
-- decides everything as before and claims each receipt (r34), so a payment gets
-- one email however often it is asked. An unanswered send keeps its claim and
-- is not asked for here. Older payments are never touched: nobody is sent a
-- receipt for last month.
--
-- From here on a row that reads "paid" is enough to have a receipt sent, so no
-- signed-in caller may write one. The rules on the table let an owner or a
-- manager insert and change rows over REST; no screen does (the website reads
-- them, the phone listens), and the server functions use the service role.
--
-- Same shape as r85: a secret made here from random bytes, kept in Vault,
-- never printed, checked by the database. Needs pg_cron (r97) and pg_net.
-- Safe to run twice.
--
-- TO UNDO:
--   select cron.unschedule('ask-missed-receipts');
--   drop function if exists private.ask_missed_receipts();
--   drop function if exists public.receipt_clock_door_ok(text);
--   delete from vault.secrets where name = 'receipt_clock_secret';
--   grant insert, update on public.job_payments to authenticated;

create extension if not exists pg_cron;

begin;
set local lock_timeout = '5s';

revoke insert, update, delete on public.job_payments from public, anon, authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- The function's door. No secret on record is NOT "let everyone in".
create or replace function public.receipt_clock_door_ok(p_secret text)
returns boolean language plpgsql stable security definer set search_path to '' as $f$
declare stored text;
begin
    if p_secret is null or length(p_secret) <> 64 then return false; end if;
    select decrypted_secret into stored from vault.decrypted_secrets
     where name = 'receipt_clock_secret';
    if stored is null then return false; end if;
    return extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256')
         = extensions.digest(convert_to(stored, 'UTF8'), 'sha256');
end $f$;
revoke all     on function public.receipt_clock_door_ok(text) from public, anon, authenticated;
grant  execute on function public.receipt_clock_door_ok(text) to service_role;

do $r140$
begin
    if not exists (select 1 from vault.secrets where name = 'receipt_clock_secret') then
        perform vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'receipt_clock_secret',
            'Shared secret between private.ask_missed_receipts and the payment-receipt edge '
            'function (supabase_r140). Never expose. Rotate by deleting it and re-running that '
            'file. Leaking it lets somebody ask for the one receipt of a payment that cleared.');
    end if;
end $r140$;

create or replace function private.ask_missed_receipts()
returns integer language plpgsql security definer set search_path to '' as $f$
declare s text; p record; n integer := 0;
begin
    for p in
        select jp.id
          from public.job_payments jp
          join public.companies c on c.id = jp.company_id
          join public.jobs j on j.company_id = jp.company_id
                            and j.sync_id::text = jp.job_sync_id::text
         where jp.status = 'paid'
           and jp.receipt_sent_at is null
           and jp.paid_at between now() - interval '3 hours' and now() - interval '10 minutes'
           and j.deleted_at is null
           and jp.amount_cents > 0
           -- What payment-receipt answers "skipped" to every time: left out, so
           -- twenty of them cannot stand in front of a real one for three hours.
           and j.is_test_fixture is not true
           and c.suspended is not true
           and c.is_sandbox is not true
           -- Whom payment-receipt would write to: the customer, or for a test
           -- payment the company itself. Nobody there, nothing to ask.
           and position('@' in coalesce(case when jp.livemode then j.email else c.email end, '')) > 0
         order by jp.paid_at
         limit 20
    loop
        if s is null then
            select decrypted_secret into s from vault.decrypted_secrets
             where name = 'receipt_clock_secret';
            if s is null then
                raise warning 'missed receipts not asked for: Vault secret receipt_clock_secret is missing';
                return 0;
            end if;
        end if;
        perform net.http_post(
            url := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/payment-receipt',
            body := jsonb_build_object('payment_id', p.id),
            headers := jsonb_build_object('Content-Type', 'application/json',
                                          'x-fenceflow-receipt-clock', s),
            timeout_milliseconds := 60000);
        n := n + 1;
    end loop;
    return n;
end $f$;
revoke all on function private.ask_missed_receipts() from public, anon, authenticated;

select cron.schedule('ask-missed-receipts', '3-59/15 * * * *',
    'select private.ask_missed_receipts()');

commit;

-- What landed. Every row must say true, but the last, which is a count. No row
-- prints a secret and none sends anything.
select 'the door refuses a wrong secret of the right length' as check,
       (public.receipt_clock_door_ok(repeat('0', 64)) is false)::text as result
union all
select 'CONTROL: the door accepts the real one',
       (public.receipt_clock_door_ok((select decrypted_secret from vault.decrypted_secrets
                                       where name = 'receipt_clock_secret')) is true)::text
union all
select 'no signed-in or anonymous caller can use either function',
       (not exists (select 1 from (values ('anon'), ('authenticated')) r(who),
                                  (values ('public.receipt_clock_door_ok(text)'),
                                          ('private.ask_missed_receipts()')) f(fn)
                     where has_function_privilege(r.who, f.fn, 'execute')))::text
union all
select 'no signed-in or anonymous caller can write a payment row, and the server still can',
       (not exists (select 1 from (values ('anon'), ('authenticated')) r(who), (values ('insert'), ('update'), ('delete')) p(priv)
                     where has_table_privilege(r.who, 'public.job_payments', p.priv))
        and has_table_privilege('service_role', 'public.job_payments', 'insert')
        and has_table_privilege('service_role', 'public.job_payments', 'update')
        and has_table_privilege('authenticated', 'public.job_payments', 'select'))::text
union all
select 'the clock is set once',
       ((select count(*) from cron.job where jobname = 'ask-missed-receipts') = 1)::text
union all
-- Without it the clock fails every 15 minutes with nothing shown anywhere.
select 'the database can send requests (pg_net is installed)',
       (exists (select 1 from pg_extension where extname = 'pg_net'))::text
union all
select 'COUNT: receipts it would ask for right now',
       (select count(*)::text from public.job_payments jp
         where jp.status = 'paid' and jp.receipt_sent_at is null
           and jp.paid_at between now() - interval '3 hours' and now() - interval '10 minutes');
