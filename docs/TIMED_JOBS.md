# The timed jobs run far less often than they are asked to

Measured 6 to 13 December 2026, from GitHub's run list and Supabase's own log.

| Job | Asked for | Really runs |
|---|---|---|
| Send scheduled email (`mail-scheduled.yml`) | every 5 minutes | every 8 to 16 hours |
| Fetch mail (`mail-sync.yml`) | every 5 minutes | 2 or 3 times a day |
| Follow-up emails (`follow-ups.yml`) | every hour | about twice a day |
| Attention checks (`attention-sweep.yml`) | every hour | about twice a day |

Every run that starts succeeds. GitHub simply does not start most of them: it
promises nothing about timed runs. Asking more often does not help, and keeping
one run alive all day to act as a clock is not what GitHub allows Actions for.

What it costs: an email set for 8:00 can leave that evening or in the night. The
screens say so since 13 December ("It can leave several hours after that, never
before"). Put the old wording back once the clock below is running.

## Scheduled email: the clock is in place (r97, 13 December 2026)

`supabase_r97_scheduled_email_leaves_on_time.sql` is applied. Every five minutes
the database looks, and calls `mail-send` only when an email is due. It does
nothing until the owner saves the same new value in three places:

1. Supabase > Edge Functions > Secrets: `MAIL_SCHEDULED_TRIGGER_SECRET`
2. Supabase > Vault: `mail_scheduled_trigger_secret`
3. GitHub > repository secrets: `MAIL_SCHEDULED_TRIGGER_SECRET`

Once a real email has left on time, put the old "Send later" wording back.

## The other three jobs (NOT APPLIED, the owner decides)

`pg_cron` is available on this project and not switched on. It costs nothing
extra, and about 20,000 function calls a month (the free allowance is 500,000;
check the plan's page first). `pg_net`, which makes the calls, is already on.

1. OWNER, in the Supabase dashboard. For each of the four jobs make a new long
   random value and save it in two places: Edge Functions > Secrets, under the
   name below, and Vault, under the same name. Put the same value in GitHub's
   repository secrets if the GitHub clock should stay as a spare. Never paste a
   value into a chat.
   `MAIL_SCHEDULED_TRIGGER_SECRET`, `MAIL_SYNC_TRIGGER_SECRET`,
   `FOLLOWUPS_TRIGGER_SECRET`, `ATTENTION_SWEEP_TRIGGER_SECRET`
2. Switch on `pg_cron` (Database > Extensions).
3. Run the statements below, rehearsed first. A job whose secret is missing from
   Vault does nothing.

```sql
create or replace function private.run_timed_job(fn text, secret_name text, body jsonb default '{}')
returns void language plpgsql security definer set search_path to '' as $f$
declare s text;
begin
    select decrypted_secret into s from vault.decrypted_secrets where name = secret_name;
    if s is null then return; end if;
    perform net.http_post(
        url := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/' || fn,
        body := body,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-fenceflow-trigger', s),
        timeout_milliseconds := 60000);
end $f$;
revoke all on function private.run_timed_job(text, text, jsonb) from public, anon, authenticated;

select cron.schedule('send-scheduled-mail', '*/5 * * * *', $$select private.run_timed_job('mail-send', 'MAIL_SCHEDULED_TRIGGER_SECRET')$$);
select cron.schedule('fetch-mail',          '2-59/5 * * * *', $$select private.run_timed_job('mail-sync', 'MAIL_SYNC_TRIGGER_SECRET', '{"action":"sync"}')$$);
select cron.schedule('follow-ups',          '7 * * * *', $$select private.run_timed_job('send-follow-ups', 'FOLLOWUPS_TRIGGER_SECRET')$$);
select cron.schedule('attention',           '17 * * * *', $$select private.run_timed_job('attention-sweep', 'ATTENTION_SWEEP_TRIGGER_SECRET')$$);
select cron.schedule('close-stale-links',   '27 * * * *', $$select private.run_timed_job('create-payment-link', 'ATTENTION_SWEEP_TRIGGER_SECRET', '{"closeStaleLinks":true}')$$);
```

Both clocks may run together: each scheduled email and follow-up is claimed
before it is sent, so it goes once. Check first: that the schema `private` exists
(else pick another that the API does not expose), that each function lets a call
through without a sign-in token, and what the follow-ups would send once they
really run every hour.

To undo: `select cron.unschedule('send-scheduled-mail');` and so on.
