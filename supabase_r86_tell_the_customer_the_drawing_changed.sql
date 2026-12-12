-- ============================================================
-- FenceFlow -- R86: the customer is emailed when a drawing change withdraws
-- their approval
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
-- Needs: r47, r50 and r81 already applied.
--
-- NOT APPLIED. Written 12 December 2026. Nothing changes until it has run AND
-- a company ticks "Drawing changed after approval" in Automation. The order of
-- this file, the send-follow-ups deploy and the website does not matter: before
-- this file the office hides the switch, and before the deploy ticking it
-- sends nothing.
--
-- WHAT THIS ADDS
--   1. follow_up_settings.drawing_changed_enabled / drawing_changed_hours, and
--      set_follow_up_settings() able to save them. Off for everybody.
--   2. quote_reapprovals.tell_tried_at: the sender's claim, so two runs cannot
--      write twice. told_at (r81) stays the record that the customer HAS been
--      told, and is written only after the mail provider accepted the letter.
--      The office cannot write tell_tried_at: r81 grants it three columns and
--      this is not one of them.
--
-- TO UNDO: re-run r50, then
--   alter table public.quote_reapprovals drop column if exists tell_tried_at;
--   alter table public.follow_up_settings
--     drop column if exists drawing_changed_enabled,
--     drop column if exists drawing_changed_hours;
-- ============================================================

begin;

alter table public.follow_up_settings
  add column if not exists drawing_changed_enabled boolean not null default false,
  add column if not exists drawing_changed_hours   integer not null default 2;

comment on column public.follow_up_settings.drawing_changed_enabled is
  'Email the customer, once per change, when a drawing change withdrew their approval. Off by default.';
comment on column public.follow_up_settings.drawing_changed_hours is
  'Hours to wait after the change before that email, so several edits make one letter.';

alter table public.quote_reapprovals
  add column if not exists tell_tried_at timestamptz;

comment on column public.quote_reapprovals.tell_tried_at is
  'When send-follow-ups took this change to write to the customer about. Set before sending, so it is never sent twice; told_at says whether the letter went.';
comment on column public.quote_reapprovals.told_at is
  'When the customer was sent a fresh approval request for this change, by the office or by send-follow-ups. '
  'Null means the customer has not been told. Never set by a trigger.';

-- r50's function. What is new: the two drawing_changed settings, in all three
-- lists. An absent key keeps what is stored, so an office page that was open
-- before this cannot switch the letter off. Also new: an emptied review link
-- is saved as empty.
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
        updated_at = now(), updated_by = auth.uid();
end;
$function$;

-- Refuse to commit a half-applied file.
do $$
begin
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'quote_reapprovals'
                      and column_name = 'told_message_id') then
        raise exception 'r86: apply r81 first -- there is nowhere to record that the customer was told';
    end if;
    if not has_column_privilege('service_role', 'public.quote_reapprovals', 'tell_tried_at', 'update')
       or not has_column_privilege('service_role', 'public.quote_reapprovals', 'told_at', 'update') then
        raise exception 'r86: send-follow-ups could not claim a change, so nothing would ever be sent';
    end if;
    if has_column_privilege('authenticated', 'public.quote_reapprovals', 'tell_tried_at', 'update')
       or has_column_privilege('anon', 'public.quote_reapprovals', 'tell_tried_at', 'update') then
        raise exception 'r86: tell_tried_at is writable from a browser';
    end if;
end $$;

commit;

select 'drawing-changed letter installed, off for everybody' as done;
