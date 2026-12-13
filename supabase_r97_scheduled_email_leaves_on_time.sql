-- r97: SCHEDULED EMAIL LEAVES WITHIN FIVE MINUTES OF ITS TIME.
--
-- GitHub starts the five-minute sweep only 2 or 3 times a day
-- (docs/TIMED_JOBS.md). This is a clock inside the database instead.
--
-- It looks every five minutes and calls mail-send ONLY when something is due,
-- so a quiet day costs no function calls. mail-send claims each email before
-- sending it, so this and the GitHub clock can both run.
--
-- OFF UNTIL THE OWNER SAVES THE SECRET: with nothing in Vault under
-- mail_scheduled_trigger_secret it does nothing. The value must be the same as
-- the function secret MAIL_SCHEDULED_TRIGGER_SECRET. No value belongs here.
--
-- Additive, and safe to run twice. Undo:
--   select cron.unschedule('send-scheduled-mail');
--   select cron.unschedule('tidy-clock-history');

create extension if not exists pg_cron;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.send_scheduled_mail_if_due()
returns text language plpgsql security definer set search_path to '' as $f$
declare s text;
begin
    if not exists (select 1 from public.mail_drafts
                    where send_at <= now()
                      and (send_state is null or send_state = 'sending')) then
        return 'nothing due';
    end if;
    select decrypted_secret into s from vault.decrypted_secrets
     where name = 'mail_scheduled_trigger_secret';
    if coalesce(s, '') = '' then return 'no secret'; end if;
    perform net.http_post(
        url := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/mail-send',
        body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-fenceflow-trigger', s),
        timeout_milliseconds := 150000);
    return 'called';
end $f$;
revoke all on function private.send_scheduled_mail_if_due() from public, anon, authenticated;

select cron.schedule('send-scheduled-mail', '*/5 * * * *',
    'select private.send_scheduled_mail_if_due()');
-- pg_cron writes a line for every run and never removes one.
select cron.schedule('tidy-clock-history', '40 8 * * *',
    $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
