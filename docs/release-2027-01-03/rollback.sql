-- Puts the structure back exactly as it was on 31 Dec 2026 before r125. Loses only what the new tables held.
begin; set local lock_timeout='5s';
grant select on public.quote_reapprovals to anon, authenticated;
do $u$ declare c text; begin select string_agg(quote_ident(attname),',') into c from pg_attribute where attrelid='public.quote_reapprovals'::regclass and attnum>0 and not attisdropped; execute 'revoke select ('||c||') on public.quote_reapprovals from authenticated'; end $u$;
-- the line above also takes the whole-table right; give it back
grant select on public.quote_reapprovals to anon, authenticated;
drop function if exists public.reapproval_prior_totals(uuid);
drop function if exists public.note_company_time_zone(text);
drop function if exists public.note_payroll_file(date[],jsonb,jsonb); drop function if exists public.payroll_filed(); drop table if exists public.payroll_filed_items;
drop function if exists public.set_my_running_costs(numeric); drop function if exists public.my_running_costs(); drop table if exists public.company_running_costs;
drop trigger if exists mail_thread_notes_keep_author on public.mail_thread_notes; drop function if exists public.hold_mail_note_author(); drop policy if exists quote_reapprovals_told_needs_mail on public.quote_reapprovals;
select cron.unschedule(jobname) from cron.job where jobname in ('morning-email','ask-missed-receipts');
drop function if exists private.send_morning_emails_if_due(); drop function if exists public.claim_morning_emails(integer); drop function if exists public.set_my_morning_email(boolean,integer,text,text); drop function if exists public.my_morning_email(); drop function if exists public.morning_email_door_ok(text); drop function if exists private.morning_email_due(public.morning_emails); drop table if exists public.morning_emails;
drop function if exists private.ask_missed_receipts(); drop function if exists public.receipt_clock_door_ok(text);
delete from vault.secrets where name in ('morning_email_secret','receipt_clock_secret');
grant insert, update, delete on public.job_payments to anon, authenticated;
drop trigger if exists job_photos_keep_file_and_job on public.job_photos; drop function if exists public.hold_photo_file_and_job();
drop trigger if exists "00_zero_new_material_price" on public.material_items; drop function if exists public.zero_untrusted_catalog_price();
drop trigger if exists profiles_owner_stays_the_owners on public.profiles; drop function if exists public.guard_owner_role();
drop trigger if exists jobs_saved_card_held on public.jobs; drop function if exists public.hold_saved_card_columns();
drop trigger if exists time_entry_own_approved_clock_stays on public.time_entries; drop function if exists public.guard_own_approved_shift_clock(); drop trigger if exists time_entry_own_shift_sign_off on public.time_entries; drop function if exists public.guard_own_shift_sign_off();
drop table if exists public.quote_view_langs;
drop function if exists public.crew_days_off_between(date,date); drop function if exists public.set_crew_days_off(text,date,date,text); drop function if exists public.clear_crew_days_off(text,date,date); drop table if exists public.crew_days_off;
drop function if exists public.quote_phone_unlock(uuid);
drop trigger if exists jobs_one_option_approved on public.jobs; drop function if exists public.one_option_approved();
delete from public.follow_up_log where kind in ('install_reminder','quote_expiring');
alter table public.follow_up_log drop constraint follow_up_log_kind_check; alter table public.follow_up_log add constraint follow_up_log_kind_check CHECK ((kind = ANY (ARRAY['new_lead_not_contacted'::text, 'quote_sent_no_view'::text, 'quote_viewed_not_approved'::text, 'approved_no_deposit'::text, 'job_done_review'::text, 'balance_unpaid'::text])));
alter table public.follow_up_settings drop column if exists install_reminder_enabled, drop column if exists install_reminder_days, drop column if exists quote_expiring_enabled, drop column if exists quote_expiring_days;
CREATE OR REPLACE FUNCTION public.set_follow_up_settings(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        updated_at = now(), updated_by = auth.uid();
end;
$function$
;
CREATE OR REPLACE FUNCTION public.reapp_restore_approval(jid uuid, run_sync uuid, q quote_reapprovals)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    j public.jobs%rowtype;
    who uuid := auth.uid();
    who_email text;
    job_now text;
begin
    select * into j from public.jobs where id = jid;
    if not found then return false; end if;

    -- The price has to be back too. An approval is a price and a length.
    if q.prior_contract_total is null
       or j.contract_total is null
       or abs(j.contract_total::numeric - q.prior_contract_total::numeric) > 0.005 then
        return false;
    end if;

    -- And the WHOLE job has to be back, not just this fence line.
    --
    -- The per-run test below cannot see a run added or removed while the job was
    -- already unapproved, because no withdrawal row is written then -- so run A
    -- could be restored onto a job whose run B had quietly gone, and the
    -- approval would return naming a job the customer never saw. This compares
    -- every live run's takeoff against the shape recorded while the approval
    -- stood.
    --
    -- Empty means the withdrawal predates the column. There is nothing to
    -- compare and no way to reconstruct it, so those rows keep the older, weaker
    -- proof rather than becoming unrestorable -- and the file header says so.
    if coalesce(q.job_takeoff_before, '') <> '' then
        job_now := public.reapp_job_takeoff(
            j.sync_id, j.company_id, public.drawing_scale(j));
        if coalesce(job_now, '') is distinct from q.job_takeoff_before then
            return false;
        end if;
    end if;

    select email into who_email from auth.users where id = who;

    -- Is any OTHER fence line on this job still altered? Asked BEFORE anything
    -- is marked settled: resolved_at and resolved_name mean "the customer
    -- approved again", and stamping them on a run whose job is still not the
    -- approved job would put a name against an approval that never happened,
    -- in the history the office reads.
    if exists (select 1 from public.quote_reapprovals
                where job_id = jid and resolved_at is null
                  and run_sync_id is distinct from run_sync) then
        return false;
    end if;

    update public.quote_reapprovals
       set resolved_at = now(),
           resolved_name = coalesce(q.prior_approved_name, '')
     where job_id = jid
       and run_sync_id is not distinct from run_sync
       and resolved_at is null;

    -- Same escape hatch reapp_withdraw_approval uses, for the same reason:
    -- 11_hold_reapproval_columns pins these columns against every ordinary
    -- caller, and this is not an ordinary caller.
    perform set_config('app.reapproval_clear', '1', true);
    update public.jobs set
        quote_approved_at                  = q.prior_approved_at,
        quote_approved_name                = coalesce(q.prior_approved_name, ''),
        quote_approved_without_phone_check = coalesce(q.prior_without_phone_check, false),
        reapproval_required_at             = null,
        reapproval_reason                  = ''
      where id = jid;
    perform set_config('app.reapproval_clear', '0', true);

    -- On the record, in the same two places a withdrawal is recorded, so a
    -- restored approval is never something that just happened quietly.
    insert into public.audit_log (
        company_id, actor, actor_email, table_name, record_id, action,
        field, old_value, new_value, label)
    values (
        j.company_id, who, who_email, 'jobs', j.sync_id::text, 'update',
        'quote_approved_at', null, q.prior_approved_at::text,
        coalesce(j.customer_name, ''));

    insert into public.field_changes (
        company_id, sync_id, job_sync_id, summary, detail, changed_by, changed_by_role)
    values (
        j.company_id, gen_random_uuid()::text, j.sync_id,
        'Back to the approved drawing',
        format('The drawing was put back to what %s approved, at the same price, so the approval stands.',
               coalesce(nullif(q.prior_approved_name, ''), 'the customer')),
        coalesce(who_email, 'system'), '');

    return true;
exception when others then
    perform set_config('app.reapproval_clear', '0', true);
    raise;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.quote_phone_try(jid uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    per_lockout constant int := 5;
    before_tries int;
    was_locked boolean;
    tries int;
    lockout int;
begin
    if jid is null then return 'NOT_FOUND'; end if;
    select coalesce(j.quote_phone_attempts, 0),
           (j.quote_phone_locked_until is not null and j.quote_phone_locked_until > now())
      into before_tries, was_locked
      from jobs j
     where j.id = jid
       for update;
    if not found then return 'NOT_FOUND'; end if;
    if was_locked then return 'LOCKED'; end if;
    tries := before_tries + 1;
    if tries % per_lockout <> 0 then
        update jobs set quote_phone_attempts = tries where id = jid;
        return 'OK';
    end if;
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
$function$
;
CREATE OR REPLACE FUNCTION public.hold_money_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    cols text[] := case when tg_nargs > 0 then tg_argv else public.job_money_columns() end;
    guard_received boolean := tg_nargs = 0;
    /* The received-money columns that cannot be derived from the ledger, so
       they are held at OLD rather than recomputed. Taken FROM
       job_received_money_columns() minus the three that are derived below,
       so that list stays the single authoritative answer to "which columns
       mean money arrived" -- a new one added there is held automatically
       instead of being quietly unguarded. */
    held text[] := array(
        select c from unnest(public.job_received_money_columns()) c
         where c not in ('amount_paid', 'refunded_amount', 'payment_status'));
    sid uuid;
    co uuid;
    v_paid numeric;
    v_refunded numeric;
    v_net numeric;
    v_total numeric;
    v_rank_now int;
    v_rank_want int;
    v_want text;
begin
    if public.money_caller_trusted() then
        /* RECORD_MONEY.

           Being trusted to SEE money is not being trusted to DECLARE it. A
           MANAGER passes the test above -- SEE_MONEY is on their role -- and
           could until 20 Nov 2026 write amount_paid and payment_status
           directly, with no payment anywhere and no ledger row.

           What follows is not a freeze. amount_paid, refunded_amount and
           payment_status are DERIVED from payment_records here, exactly as
           recompute_job_totals derives the first two -- so money this caller
           really recorded still shows, and a figure they typed is replaced by
           the ledger's answer rather than by the previous value. */
        if guard_received and not public.record_money_trusted() then
            if tg_op = 'UPDATE' then
                -- The four that are not derivable: put back as they were.
                new := jsonb_populate_record(new, (
                    select jsonb_object_agg(c, to_jsonb(old) -> c) from unnest(held) c));

                sid := coalesce(old.sync_id, new.sync_id);
                co  := coalesce(old.company_id, new.company_id);

                -- Copied from recompute_job_totals, deliberately, so the two
                -- cannot disagree about what the ledger says.
                select coalesce(sum(amount) filter (where amount >= 0), 0),
                       coalesce(-sum(amount) filter (where amount < 0), 0)
                  into v_paid, v_refunded
                  from payment_records
                 where company_id = co and job_sync_id = sid and deleted_at is null;

                new.amount_paid := v_paid;
                new.refunded_amount := v_refunded;

                /* The same up-only ladder the webhooks use
                   (_shared/record-payment.ts nextPaymentStatus, direction
                   "up"): a payment may raise the status and must never lower
                   it, because the phone may have promoted the job on a total
                   this row does not carry. A job with no contract_total stops
                   at DEPOSIT_PAID, which is what the server has always done
                   for a job it has not priced. */
                v_net := v_paid - v_refunded;
                v_total := coalesce(old.contract_total, 0);
                v_want := case
                    when v_net <= 0.005 then 'UNPAID'
                    when v_total > 0 and v_net >= v_total - 0.005 then 'PAID_IN_FULL'
                    else 'DEPOSIT_PAID' end;
                v_rank_want := case v_want when 'PAID_IN_FULL' then 2
                                           when 'DEPOSIT_PAID' then 1 else 0 end;
                v_rank_now := case coalesce(old.payment_status, 'UNPAID')
                                   when 'PAID_IN_FULL' then 2
                                   when 'DEPOSIT_PAID' then 1 else 0 end;
                new.payment_status := case when v_rank_want > v_rank_now
                                           then v_want
                                           else coalesce(old.payment_status, 'UNPAID') end;
            else
                -- A new job may not arrive already paid. There is no ledger to
                -- derive from yet, so these are the empty values.
                new.amount_paid := 0;
                new.payment_status := 'UNPAID';
                new.refunded_amount := 0;
                new.refunded_at := null;
                new.refund_reason := '';
                new.tip_amount := 0;
                new.payments_from_processor := false;
            end if;
        end if;
        return new;
    end if;

    if tg_op = 'UPDATE' then
        new := jsonb_populate_record(new, (
            select jsonb_object_agg(c, to_jsonb(old) -> c) from unnest(cols) c));
    else
        new := jsonb_populate_record(new, (
            select jsonb_object_agg(ic.column_name, case
                    when ic.data_type in ('numeric', 'double precision', 'integer', 'bigint', 'real') then to_jsonb(0)
                    when ic.data_type = 'boolean' then to_jsonb(false)
                    when ic.data_type in ('text', 'character varying') then to_jsonb(''::text)
                    else 'null'::jsonb end)
              from information_schema.columns ic
             where ic.table_schema = tg_table_schema
               and ic.table_name = tg_table_name
               and ic.column_name = any(cols)));
        if tg_table_name = 'jobs' then
            new.payment_status := 'UNPAID';
            new.contract_total := null;
            -- A token a crew phone chose is a link a crew phone knows.
            new.quote_token := gen_random_uuid();
        end if;
    end if;
    return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.my_service_status()
 RETURNS TABLE(allowed boolean, subscription_status text, subscription_plan text, reason text, grace_ends_at timestamp with time zone, trial_days_left integer, suspended boolean, suspended_reason text, can_self_serve boolean, subscribed boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
    select
        coalesce(public.company_allowed(c.id), false) as allowed,
        c.subscription_status::text,
        coalesce(c.subscription_plan, '') as subscription_plan,
        case
            when c.suspended and coalesce(c.suspended_reason,'') = 'HOLD'
                then 'Your account is on hold while we sort something out. '
                     || 'Paying will not lift this — please get in touch and we will get you going again.'
            when c.suspended
                then 'Your FenceFlow account has been suspended. Please get in touch.'
            when c.subscription_status = 'past_due'
                then 'Your payment did not go through. Please update your card.'
            when c.subscription_status = 'canceled' then 'Your subscription has ended.'
            when c.trial_ends_at is not null and c.trial_ends_at <= now()
                then 'Your trial has ended. Pick a plan below to keep going.'
            else 'Pick a plan to start your 14-day free trial.'
        end as reason,
        c.grace_ends_at,
        case
            when c.subscription_status = 'trialing'
                 and c.trial_ends_at is not null and c.trial_ends_at > now()
            then ceil(extract(epoch from c.trial_ends_at - now()) / 86400.0)::int
        end as trial_days_left,
        c.suspended,
        coalesce(c.suspended_reason, '')::text as suspended_reason,
        (not (c.suspended and coalesce(c.suspended_reason,'') = 'HOLD')) as can_self_serve,
        -- A plan has been picked and a card taken: the trial is a countdown to
        -- the first charge, not to being shut out.
        (c.stripe_subscription_id is not null) as subscribed
    from companies c
    where c.id = (select company_id from profiles where id = auth.uid());
$function$
;
CREATE OR REPLACE FUNCTION public.hold_quote_gate_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
    -- No request claims at all: a trigger, a migration, psql. The service
    -- role is the quote-view function itself.
    if nullif(current_setting('request.jwt.claims', true), '') is null
       or public.is_service_role() then
        return new;
    end if;

    if tg_op = 'UPDATE' then
        if coalesce(current_setting('app.reapproval_clear', true), '') = '1' then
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
$function$
;
CREATE OR REPLACE FUNCTION public.mark_change_orders_accepted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
    if (tg_op = 'INSERT' and new.accepted_total is not null)
       or (tg_op = 'UPDATE' and (
               (new.quote_approved_at is not null and new.quote_approved_at is distinct from old.quote_approved_at)
            or (new.signed_at is not null and new.signed_at is distinct from old.signed_at)
            or (new.accepted_total is not null and new.accepted_total is distinct from old.accepted_total))) then
        update public.change_orders co
           set in_accepted_total = true
         where co.company_id = new.company_id
           and co.job_sync_id = new.sync_id
           and co.deleted_at is null
           and not co.in_accepted_total;
    end if;
    return null;
end;
$function$
;
commit;
notify pgrst, 'reload schema';
