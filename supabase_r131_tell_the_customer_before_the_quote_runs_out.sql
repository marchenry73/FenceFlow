-- ============================================================
-- FenceFlow -- R131: tell the customer a few days before her quote runs out
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
-- Needs: r83 (quotes run out after 30 days) and r128 (NOT APPLIED when this
-- was written) already applied. This file restates r128's function.
--
-- NOT APPLIED. Written 25 December 2026 on the night shift; never run on any
-- database (no Postgres on that PC). Run it on a copy first.
--
-- Nothing changes until it has run AND a company ticks "Quote price runs out
-- soon" in Automation. The order of this file, the send-follow-ups deploy and
-- the website does not matter: before this file the office hides the switch,
-- and before the deploy ticking it sends nothing.
--
-- WHAT THIS ADDS
--   1. follow_up_settings.quote_expiring_enabled / quote_expiring_days
--      (days BEFORE the quote's last day, 1 to 7), and set_follow_up_settings()
--      able to save them. Off for everybody.
--   2. 'quote_expiring' as a kind follow_up_log accepts. Without it the
--      sender could not claim a letter, and would stop.
--
-- The function below is r128's word for word, plus the two new settings in all
-- three lists. Before running, compare the live body with r128's:
--   select md5(prosrc) from pg_proc where proname = 'set_follow_up_settings';
-- and the live check with r128's list.
--
-- TO UNDO: delete the quote_expiring rows from follow_up_log, re-run r128,
-- then
--   alter table public.follow_up_settings
--     drop column if exists quote_expiring_enabled,
--     drop column if exists quote_expiring_days;
-- ============================================================

begin;

alter table public.follow_up_settings
  add column if not exists quote_expiring_enabled boolean not null default false,
  add column if not exists quote_expiring_days    integer not null default 3;

comment on column public.follow_up_settings.quote_expiring_enabled is
  'Email the customer a few days before an unanswered quote runs out, saying until when its price holds. Once per last day. Off by default.';
comment on column public.follow_up_settings.quote_expiring_days is
  'Days before the quote''s last day that letter goes, 1 to 7.';

alter table public.follow_up_log drop constraint if exists follow_up_log_kind_check;
alter table public.follow_up_log
  add constraint follow_up_log_kind_check
  check (kind = any (array[
    'new_lead_not_contacted',
    'quote_sent_no_view',
    'quote_viewed_not_approved',
    'approved_no_deposit',
    'job_done_review',
    -- r113: up to three times per finished job, told apart by stage_key.
    'balance_unpaid',
    -- r128: once per install date; stage_key is the date.
    'install_reminder',
    -- r131: once per last day of a quote; stage_key is that day.
    'quote_expiring'
  ]));

-- r128's function. What is new: the two quote_expiring settings, in all
-- three lists. An absent key keeps what is stored, so an office page that was
-- open before this cannot switch the letter off.
create or replace function public.set_follow_up_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    co uuid := public.current_company_id();
    raw_url text := nullif(btrim(coalesce(p->>'review_url', '')), '');
    clean_url text;
begin
    if co is null then
        raise exception 'Sign in first.' using errcode = '42501';
    end if;
    if not coalesce(public.has_permission('EDIT_CATALOG_AND_SETTINGS'), false) then
        raise exception 'You cannot change follow-up settings.' using errcode = '42501';
    end if;

    -- A missing scheme is the likely typo, so it is fixed. Anything that is
    -- still not a URL is refused loudly: saving it would hand every finished
    -- customer a broken button, and a blank would at least be honest.
    if raw_url is null then
        -- An emptied box clears the link. r50 read it as "no key sent" and put
        -- the old link back. Null still means no key was sent.
        clean_url := case when p ? 'review_url' then '' end;
    else
        if raw_url !~* '^https?://' then
            raw_url := 'https://' || raw_url;
        end if;
        if raw_url !~* '^https?://[^/\s.]+\.[^/\s]+' then
            raise exception 'That review link does not look like a web address: %', raw_url
                using errcode = '22023';
        end if;
        clean_url := raw_url;
    end if;

    insert into public.follow_up_settings (
        company_id, enabled,
        new_lead_not_contacted_enabled, quote_sent_no_view_enabled,
        quote_viewed_not_approved_enabled, approved_no_deposit_enabled,
        new_lead_not_contacted_hours, quote_sent_no_view_days,
        quote_viewed_not_approved_days, approved_no_deposit_days,
        quiet_hours_start, quiet_hours_end, timezone, daily_cap,
        job_done_review_enabled, job_done_review_days, review_url,
        drawing_changed_enabled, drawing_changed_hours,
        balance_unpaid_enabled, balance_unpaid_days,
        install_reminder_enabled, install_reminder_days,
        quote_expiring_enabled, quote_expiring_days,
        updated_at, updated_by
    )
    values (
        co, coalesce((p->>'enabled')::boolean, false),
        coalesce((p->>'new_lead_not_contacted_enabled')::boolean, false),
        coalesce((p->>'quote_sent_no_view_enabled')::boolean, false),
        coalesce((p->>'quote_viewed_not_approved_enabled')::boolean, false),
        coalesce((p->>'approved_no_deposit_enabled')::boolean, false),
        coalesce((p->>'new_lead_not_contacted_hours')::integer, 4),
        coalesce((p->>'quote_sent_no_view_days')::integer, 2),
        coalesce((p->>'quote_viewed_not_approved_days')::integer, 3),
        coalesce((p->>'approved_no_deposit_days')::integer, 2),
        coalesce((p->>'quiet_hours_start')::smallint, 21),
        coalesce((p->>'quiet_hours_end')::smallint, 8),
        coalesce(p->>'timezone', 'America/New_York'),
        coalesce((p->>'daily_cap')::integer, 25),
        coalesce((p->>'job_done_review_enabled')::boolean, false),
        -- Clamped, not trusted: a 0 would ask the customer the same day the
        -- crew left, and a 400 would never arrive inside the age window.
        greatest(1, least(30, coalesce((p->>'job_done_review_days')::integer, 3))),
        coalesce(clean_url, ''),
        coalesce((p->>'drawing_changed_enabled')::boolean, false),
        greatest(1, least(72, coalesce((p->>'drawing_changed_hours')::integer, 2))),
        coalesce((p->>'balance_unpaid_enabled')::boolean, false),
        -- At most 40: the last of three letters a week apart still falls inside
        -- the 60 days after which a job is left alone.
        greatest(1, least(40, coalesce((p->>'balance_unpaid_days')::integer, 7))),
        coalesce((p->>'install_reminder_enabled')::boolean, false),
        -- 1 to 7, the sender's INSTALL_REMINDER_MAX_DAYS: a reminder a month
        -- ahead is not a reminder, and 0 would be the morning of the day.
        greatest(1, least(7, coalesce((p->>'install_reminder_days')::integer, 2))),
        coalesce((p->>'quote_expiring_enabled')::boolean, false),
        -- 1 to 7, the sender's QUOTE_EXPIRING_MAX_DAYS: a quote lasts 30 days,
        -- and a week out is already "soon".
        greatest(1, least(7, coalesce((p->>'quote_expiring_days')::integer, 3))),
        now(), auth.uid()
    )
    on conflict (company_id) do update set
        enabled = excluded.enabled,
        new_lead_not_contacted_enabled = excluded.new_lead_not_contacted_enabled,
        quote_sent_no_view_enabled = excluded.quote_sent_no_view_enabled,
        quote_viewed_not_approved_enabled = excluded.quote_viewed_not_approved_enabled,
        approved_no_deposit_enabled = excluded.approved_no_deposit_enabled,
        new_lead_not_contacted_hours = excluded.new_lead_not_contacted_hours,
        quote_sent_no_view_days = excluded.quote_sent_no_view_days,
        quote_viewed_not_approved_days = excluded.quote_viewed_not_approved_days,
        approved_no_deposit_days = excluded.approved_no_deposit_days,
        quiet_hours_start = excluded.quiet_hours_start,
        quiet_hours_end = excluded.quiet_hours_end,
        timezone = excluded.timezone,
        daily_cap = excluded.daily_cap,
        -- An absent key keeps what is already stored.
        job_done_review_enabled = coalesce(
            (p->>'job_done_review_enabled')::boolean,
            follow_up_settings.job_done_review_enabled),
        job_done_review_days = greatest(1, least(30, coalesce(
            (p->>'job_done_review_days')::integer,
            follow_up_settings.job_done_review_days))),
        review_url = coalesce(clean_url, follow_up_settings.review_url),
        drawing_changed_enabled = coalesce(
            (p->>'drawing_changed_enabled')::boolean,
            follow_up_settings.drawing_changed_enabled),
        drawing_changed_hours = greatest(1, least(72, coalesce(
            (p->>'drawing_changed_hours')::integer,
            follow_up_settings.drawing_changed_hours))),
        balance_unpaid_enabled = coalesce(
            (p->>'balance_unpaid_enabled')::boolean,
            follow_up_settings.balance_unpaid_enabled),
        balance_unpaid_days = greatest(1, least(40, coalesce(
            (p->>'balance_unpaid_days')::integer,
            follow_up_settings.balance_unpaid_days))),
        install_reminder_enabled = coalesce(
            (p->>'install_reminder_enabled')::boolean,
            follow_up_settings.install_reminder_enabled),
        install_reminder_days = greatest(1, least(7, coalesce(
            (p->>'install_reminder_days')::integer,
            follow_up_settings.install_reminder_days))),
        quote_expiring_enabled = coalesce(
            (p->>'quote_expiring_enabled')::boolean,
            follow_up_settings.quote_expiring_enabled),
        quote_expiring_days = greatest(1, least(7, coalesce(
            (p->>'quote_expiring_days')::integer,
            follow_up_settings.quote_expiring_days))),
        updated_at = now(), updated_by = auth.uid();
end;
$function$;

-- Refuse to commit a half-applied file.
do $$
begin
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'follow_up_settings'
                      and column_name = 'install_reminder_days') then
        raise exception 'r131: apply r128 first -- this function saves its settings too';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'jobs'
                      and column_name = 'quote_last_sent_at') then
        raise exception 'r131: apply r83 first -- without it no quote runs out, so nothing would ever be sent';
    end if;
    if (select pg_get_constraintdef(oid) from pg_constraint
         where conrelid = 'public.follow_up_log'::regclass and conname = 'follow_up_log_kind_check')
       not like '%quote_expiring%' then
        raise exception 'r131: follow_up_log would refuse the letter, so nothing would ever be sent';
    end if;
end $$;

commit;

notify pgrst, 'reload schema';

select 'quote-runs-out letter installed, off for everybody' as done;
