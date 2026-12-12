-- r83: when a quote was last sent, so it can expire after 30 days.
--
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. The website, quote-view and mail-send work unchanged without it:
-- until this runs, no quote has an expiry date. Running it is what turns
-- expiry on.
--
-- WHY A NEW COLUMN
--   jobs.quote_sent_at keeps the FIRST send on purpose (reports and follow-ups
--   count from it), so it cannot say when a quote was sent again.
--
-- HOW IT IS KEPT
--   Every sender already writes quote_sent_at when it sends: the office, the
--   scheduled-mail sweep and the phone. On a re-send they write the same first
--   date back. A trigger on that column sees the write even though the value
--   does not change, and stamps quote_last_sent_at. So no app update is needed,
--   and no caller can set the column itself.
--
--   The phone also writes that date back with every ordinary edit of a job,
--   because it saves the whole row (JobSync.kt). That is not a send. So the
--   stamp is given only when the date is new, or when nothing else in the row
--   changed except what a send itself may change: the status out of DRAFT, and
--   the email address the quote went to.
--
-- QUOTES ALREADY OUT
--   They start their 30 days when this file runs, not on the day they were
--   sent. The column is added with now() as its default, which gives every
--   existing row that moment without updating a single row: nothing is pushed
--   to phones and no other trigger fires. The default is then removed.
--
-- WHAT IT DOES NOT DECIDE
--   Which quotes can expire. That is quoteExpiryOf() in quote-view: never one
--   that was not sent, was approved or signed, or has a payment on it.
--
-- KIND: ADDITIVE. One column, two functions, two triggers.
--
-- TO UNDO (expiry stops at once):
--   drop trigger if exists "20_hold_quote_last_sent" on public.jobs;
--   drop trigger if exists zy_stamp_quote_last_sent on public.jobs;
--   alter table public.jobs drop column if exists quote_last_sent_at;

begin;

alter table public.jobs
    add column if not exists quote_last_sent_at timestamptz default now();
alter table public.jobs
    alter column quote_last_sent_at drop default;

comment on column public.jobs.quote_last_sent_at is
    'When the quote was last sent. Kept by triggers, never by a caller; quotes expire 30 days after it (r83).';

-- The column is the server's: whatever a caller puts in it is put back.
create or replace function public.hold_quote_last_sent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'INSERT' then
        new.quote_last_sent_at := case when new.quote_sent_at is not null then now() end;
    else
        new.quote_last_sent_at := old.quote_last_sent_at;
    end if;
    return new;
end $$;

-- Runs only when an UPDATE names quote_sent_at: a send, or a phone saving a
-- whole job. See HOW IT IS KEPT for how the two are told apart.
-- A crew phone may not write that column (00_protect_job_money puts it back),
-- so it may not restart the 30 days either.
create or replace function public.stamp_quote_last_sent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    -- What a send may change besides the date itself, and the two edit clocks.
    of_a_send constant text[] := array['quote_sent_at', 'quote_last_sent_at',
                                       'status', 'email', 'updated_at', 'edit_version'];
    first_send boolean := new.quote_sent_at is distinct from old.quote_sent_at;
    nothing_else boolean := (to_jsonb(new) - of_a_send) = (to_jsonb(old) - of_a_send)
        and (new.status is not distinct from old.status
             or (old.status::text = 'DRAFT' and new.status::text = 'SENT'));
begin
    if new.quote_sent_at is null then
        new.quote_last_sent_at := null;
    elsif (first_send or nothing_else) and public.money_caller_trusted() then
        new.quote_last_sent_at := now();
    end if;
    return new;
end $$;

revoke all on function public.hold_quote_last_sent() from public, anon, authenticated;
revoke all on function public.stamp_quote_last_sent() from public, anon, authenticated;

-- Same-event triggers fire in name order, and the order matters:
--   * the hold runs after the 00_ money guard and before the two edit clocks
--     (bump-jobs-edit-version, jobs_touch_updated_at);
--   * the stamp runs after both clocks, so they see an unchanged row on a
--     re-send. A send is bookkeeping: if it moved updated_at, a phone's older
--     offline edit to the same job would lose to it;
--   * it still sorts before zz_deposit_follows_price, which must stay last.
drop trigger if exists "20_hold_quote_last_sent" on public.jobs;
create trigger "20_hold_quote_last_sent"
    before insert or update on public.jobs
    for each row execute function public.hold_quote_last_sent();

drop trigger if exists zy_stamp_quote_last_sent on public.jobs;
create trigger zy_stamp_quote_last_sent
    before update of quote_sent_at on public.jobs
    for each row execute function public.stamp_quote_last_sent();

commit;

-- ---------------------------------------------------------------------------
-- PROOF. Every row must say true.
-- ---------------------------------------------------------------------------
select 'the column is there, with no default left on it' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs'
                  and column_name = 'quote_last_sent_at' and column_default is null) as ok
union all
select 'no quote already out has run out today',
       not exists (select 1 from public.jobs
                    where quote_sent_at is not null and deleted_at is null
                      and quote_last_sent_at is null)
union all
select 'the stamp fires on a write to quote_sent_at',
       exists (select 1 from pg_trigger
                where tgrelid = 'public.jobs'::regclass and tgname = 'zy_stamp_quote_last_sent'
                  and pg_get_triggerdef(oid) ilike '%before update of quote_sent_at%')
union all
select 'the stamp runs after both edit clocks and before the deposit trigger',
       not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                    where t.tgrelid = 'public.jobs'::regclass
                      and p.proname in ('touch_updated_at', 'bump_edit_version')
                      and t.tgname > 'zy_stamp_quote_last_sent'::name)
       and exists (select 1 from pg_trigger
                    where tgrelid = 'public.jobs'::regclass
                      and tgname = 'zz_deposit_follows_price')
union all
select 'a caller cannot set the column',
       exists (select 1 from pg_trigger
                where tgrelid = 'public.jobs'::regclass and tgname = '20_hold_quote_last_sent')
union all
select 'the crew view does not carry it',
       not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'jobs_crew'
                      and column_name = 'quote_last_sent_at');
