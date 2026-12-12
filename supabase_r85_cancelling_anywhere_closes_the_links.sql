-- ============================================================
-- FenceFlow -- R85: cancelling or deleting a job closes its payment links,
--                   whoever does it and from whichever device
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 12 December 2026.
-- DEPLOY create-payment-link FIRST. Run before it, this only queues requests
-- the old function answers with 401; nothing breaks and nothing closes.
--
-- WHAT WAS WRONG
--   Stripe and Square payment links do not expire. The office page closes them
--   when it cancels or deletes a job. A phone cancels and deletes with a plain
--   write to jobs, so the links it left behind could still be paid in full.
--
-- WHAT THIS DOES
--   When a job BECOMES cancelled or deleted and has a link open, the database
--   asks create-payment-link to close it. The database cannot reach Stripe or
--   Square itself. No app update is needed.
--
-- WHAT IT DOES NOT DO
--   * It is one request, not a retry loop. If Stripe or Square refuses, the
--     link stays listed on the job's sheet in the office, with its button.
--   * It leaves alone any link made after the cancellation: the office may
--     have sent one for the part that was kept.
--   * It does not touch jobs that were already over when it was installed.
--     The last row of the report counts those; see PART 5.
--
-- Same shape as supabase_r9_displaced_device_push.sql: a secret made here from
-- random bytes, kept in Vault, never printed, checked by the database.
--
-- TO UNDO:
--   drop trigger if exists jobs_close_payment_links on public.jobs;
--   drop function if exists public.close_links_when_job_is_over();
--   drop function if exists public.queue_close_open_links(uuid, uuid);
--   drop function if exists public.close_links_door_ok(text);
--   delete from vault.secrets where name = 'close_links_trigger_secret';
-- ============================================================

begin;

-- ------------------------------------------------------------------------
-- PART 1  the function's door. No secret on record is NOT "let everyone in".
-- ------------------------------------------------------------------------
create or replace function public.close_links_door_ok(p_secret text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    stored text;
begin
    if p_secret is null or length(p_secret) <> 64 then
        return false;
    end if;
    select decrypted_secret into stored from vault.decrypted_secrets
     where name = 'close_links_trigger_secret';
    if stored is null then
        return false;
    end if;
    return extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256')
         = extensions.digest(convert_to(stored, 'UTF8'), 'sha256');
end;
$$;
revoke all     on function public.close_links_door_ok(text) from public, anon, authenticated;
grant  execute on function public.close_links_door_ok(text) to service_role;

-- ------------------------------------------------------------------------
-- PART 2  the secret, in Vault
-- ------------------------------------------------------------------------
do $$
begin
    if not exists (select 1 from vault.secrets where name = 'close_links_trigger_secret') then
        perform vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'close_links_trigger_secret',
            'Shared secret between the jobs_close_payment_links trigger and the create-payment-link '
            'edge function (supabase_r85). Never expose. Rotate by deleting it and re-running that '
            'file. Leaking it lets somebody close payment links on jobs that are already cancelled '
            'or deleted, and nothing else.');
    end if;
end $$;

-- ------------------------------------------------------------------------
-- PART 3  ask for one job's links to be closed
-- ------------------------------------------------------------------------
create or replace function public.queue_close_open_links(p_company uuid, p_job_sync uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    secret text;
begin
    -- Most jobs never had a link. Those send nothing.
    if not exists (
        select 1 from public.job_payments jp
         where jp.company_id = p_company
           and jp.job_sync_id::text = p_job_sync::text
           and jp.status = 'pending'
           and coalesce(jp.payment_url, '') <> ''
    ) then
        return;
    end if;

    select decrypted_secret into secret from vault.decrypted_secrets
     where name = 'close_links_trigger_secret';
    if secret is null then
        raise warning 'payment links not closed for job %: Vault secret close_links_trigger_secret is missing', p_job_sync;
        return;
    end if;

    -- pg_net sends after commit, so the function reads the job as cancelled,
    -- and a write that is rolled back sends nothing. The time is the server's
    -- own: a phone's clock can be wrong.
    perform net.http_post(
        url     := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/create-payment-link',
        body    := jsonb_build_object(
                       'closeOpenLinks', true,
                       'companyId',      p_company,
                       'jobSyncId',      p_job_sync,
                       'openedBefore',   now()),
        headers := jsonb_build_object(
                       'Content-Type', 'application/json',
                       'x-fenceflow-close-links', secret),
        -- Each link is two or three calls to the processor, one at a time.
        timeout_milliseconds := 30000);
exception when others then
    -- Cancelling must never fail because the links could not be closed.
    raise warning 'payment links not closed for job %: %', p_job_sync, sqlerrm;
end;
$$;
revoke all on function public.queue_close_open_links(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------
-- PART 4  the trigger. Only on the change itself, so a phone that syncs the
-- whole row again sends nothing. It writes nothing to jobs.
-- ------------------------------------------------------------------------
create or replace function public.close_links_when_job_is_over()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    perform public.queue_close_open_links(new.company_id, new.sync_id);
    return null;
end;
$$;
revoke all on function public.close_links_when_job_is_over() from public, anon, authenticated;

drop trigger if exists jobs_close_payment_links on public.jobs;
create trigger jobs_close_payment_links
    after update of cancelled_at, deleted_at on public.jobs
    for each row
    when ((old.cancelled_at is null and new.cancelled_at is not null)
       or (old.deleted_at   is null and new.deleted_at   is not null))
    execute function public.close_links_when_job_is_over();

commit;

-- ------------------------------------------------------------------------
-- PART 5  what landed. Every row must say true. No row prints a secret.
--
-- The last row is a count, not a pass: jobs that were over before today and
-- still have a link a customer could pay. To close those too, run this once:
--
--   select public.queue_close_open_links(j.company_id, j.sync_id)
--     from public.jobs j
--    where j.cancelled_at is not null or j.deleted_at is not null;
--
-- It also closes any link the office sent since for an amount that was kept.
-- ------------------------------------------------------------------------
select 'the door refuses a wrong secret of the right length' as check,
       (public.close_links_door_ok(repeat('0', 64)) is false)::text as result
union all
select 'CONTROL: the door accepts the real one',
       (public.close_links_door_ok((select decrypted_secret from vault.decrypted_secrets
                                     where name = 'close_links_trigger_secret')) is true)::text
union all
select 'no signed-in or anonymous caller can use any of the three functions',
       (not exists (
           select 1 from (values ('anon'), ('authenticated')) r(who),
                         (values ('public.close_links_door_ok(text)'),
                                 ('public.queue_close_open_links(uuid, uuid)'),
                                 ('public.close_links_when_job_is_over()')) f(fn)
            where has_function_privilege(r.who, f.fn, 'execute')))::text
union all
select 'the trigger is on jobs',
       (exists (select 1 from pg_trigger
                 where tgrelid = 'public.jobs'::regclass and tgname = 'jobs_close_payment_links'))::text
union all
select 'the database can send requests (pg_net is installed)',
       (exists (select 1 from pg_extension where extname = 'pg_net'))::text
union all
select 'COUNT: jobs already over that still have an open link (see PART 5)',
       (select count(distinct j.id)::text
          from public.jobs j
          join public.job_payments jp
            on jp.company_id = j.company_id and jp.job_sync_id::text = j.sync_id::text
         where (j.cancelled_at is not null or j.deleted_at is not null)
           and jp.status = 'pending' and coalesce(jp.payment_url, '') <> '');
