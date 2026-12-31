-- r141 -- A MAIL NOTE KEEPS ITS AUTHOR; ONLY WHO MAY WRITE TO HER MARKS HER TOLD.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live. Any order with the website.
--
-- 1. mail_thread_notes (m1) takes author_id from the caller. Anybody with
--    company email could write an internal note under a colleague's name, or
--    change the words of one already written. Now, for every caller but the
--    backend: a new note is its writer's, written now, whatever was sent; a note keeps its
--    author, its conversation and its time; and only its author changes its
--    words. Deleting is left as it is (the office has no button for either).
--    A note also has to be on a conversation of its own company.
--
-- 2. quote_reapprovals.told_at (r81) says the customer was told her drawing
--    changed, and stops the automatic letter (r86). Its rule let any login
--    that can see the job write it, crew included. The office writes it in one
--    place, after an email it has just sent, so the rule now also asks for
--    company email. RESTRICTIVE: it only takes away. The sweep that sends the
--    automatic letter is the backend and is not asked.
--
-- TO UNDO:
--   drop trigger if exists mail_thread_notes_keep_author on public.mail_thread_notes;
--   drop function if exists public.hold_mail_note_author();
--   drop policy if exists quote_reapprovals_told_needs_mail on public.quote_reapprovals;

begin;
set local lock_timeout = '5s';

create or replace function public.hold_mail_note_author()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare
    claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
    if claims is null or public.is_service_role() then
        return new;
    end if;
    if tg_op = 'INSERT' then
        new.author_id := auth.uid();
        new.created_at := now();
        if not exists (select 1 from public.mail_threads t
                        where t.id = new.thread_id and t.company_id = new.company_id) then
            raise exception 'That conversation is not in this company.' using errcode = '42501';
        end if;
        return new;
    end if;
    -- A person removed from the company leaves the note with no author (the
    -- table's own "on delete set null"). Putting the old id back would point
    -- at nobody, so that one change passes.
    if new.author_id is not null
       or exists (select 1 from public.profiles p where p.id = old.author_id) then
        new.author_id := old.author_id;
    end if;
    new.thread_id := old.thread_id;
    new.company_id := old.company_id;
    new.created_at := old.created_at;
    if new.body is distinct from old.body and old.author_id is distinct from auth.uid() then
        raise exception 'Only the person who wrote a note can change it.' using errcode = '42501';
    end if;
    return new;
end;
$fn$;
revoke all on function public.hold_mail_note_author() from public, anon, authenticated;

drop trigger if exists mail_thread_notes_keep_author on public.mail_thread_notes;
create trigger mail_thread_notes_keep_author
    before insert or update on public.mail_thread_notes
    for each row execute function public.hold_mail_note_author();

drop policy if exists quote_reapprovals_told_needs_mail on public.quote_reapprovals;
create policy quote_reapprovals_told_needs_mail on public.quote_reapprovals
    as restrictive for update to authenticated
    using (coalesce((select public.can_use_company_mail()), false))
    with check (coalesce((select public.can_use_company_mail()), false));

do $check$
begin
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quote_reapprovals'
                    and policyname = 'quote_reapprovals_told_needs_mail' and permissive = 'RESTRICTIVE' and cmd = 'UPDATE') then
        raise exception 'r141: the told rule is not in place; nothing committed';
    end if;
    -- Without r81's own rule there would be nothing to narrow, and no office could mark it.
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quote_reapprovals'
                    and policyname = 'quote_reapprovals_office_mark_told' and permissive = 'PERMISSIVE') then
        raise exception 'r141: quote_reapprovals_office_mark_told (r81) is missing; nothing committed';
    end if;
end $check$;

commit;

select 'a note keeps its author, and told is marked by who may write to her' as done;
