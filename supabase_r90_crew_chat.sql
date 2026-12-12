-- ============================================================
-- FenceFlow -- crew chat: one team chat, and one chat per job
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- THE OWNER'S ASK (2026-12-12): text the crew from app to app, for free.
--
-- APPLIED to production 2026-12-12. The order was:
--   1. deploy supabase/functions/notify-crew-message (verify_jwt = false);
--   2. run this file;
--   3. publish the website and the app.
-- The app and the website hide the chat until crew_chat_list() exists, so
-- either may ship first. A missing edge function costs only the phone alert:
-- the message itself is saved either way.
--
-- WHO SEES WHAT is the rule that already exists, asked and not copied:
--   job chat   can_see_job() -- whoever sees every job, plus the crew on it.
--              Taken off the job, or the job cancelled: the chat goes too.
--   team chat  everyone in the company, except a login whose own crew record
--              has been switched off and who does not see every job.
-- A suspended or removed company reads and writes nothing.
--
-- NO CLIENT WRITES THE TABLE. Sending is send_crew_message(), which takes the
-- name and the time from the server, so nobody can write as somebody else.
-- The id comes from the sender's device: a phone that lost signal mid-send
-- sends the same id again and gets the same row, never a second message.
--
-- ROLLBACK: drop trigger crew_messages_push on public.crew_messages. The app
-- and the website hide the chat if crew_chat_list() is dropped.
-- ============================================================

create table if not exists public.crew_messages (
    id          uuid primary key,
    company_id  uuid not null references public.companies(id) on delete cascade,
    -- null is the team chat.
    job_sync_id uuid,
    -- The account can go; what it said, and the name it said it under, stay.
    sender_id   uuid references public.profiles(id) on delete set null,
    sender_name text not null default '',
    body        text not null check (char_length(body) between 1 and 2000),
    sent_at     timestamptz not null default now()
);

comment on table public.crew_messages is
  'Crew chat. job_sync_id null is the team chat. Written only by send_crew_message() '
  '(supabase_r90_crew_chat.sql).';

create index if not exists crew_messages_chat_idx
    on public.crew_messages (company_id, job_sync_id, sent_at desc);
create index if not exists crew_messages_sender_idx
    on public.crew_messages (sender_id, sent_at desc);

-- How far each person has read each chat, on the server so that reading on
-- the phone clears the count in the office too. chat is 'team' or a job id.
create table if not exists public.crew_chat_reads (
    user_id    uuid not null references public.profiles(id) on delete cascade,
    company_id uuid not null references public.companies(id) on delete cascade,
    chat       text not null,
    read_at    timestamptz not null default now(),
    primary key (user_id, company_id, chat)
);

alter table public.crew_messages   enable row level security;
alter table public.crew_chat_reads enable row level security;
revoke all on public.crew_messages, public.crew_chat_reads from public, anon, authenticated;
grant select on public.crew_messages to authenticated;
grant all on public.crew_messages, public.crew_chat_reads to service_role;


-- ---------- Who may be in a chat ----------
create or replace function public.can_use_team_chat()
returns boolean
language sql stable security definer set search_path = public as $$
    select public.current_company_id() is not null
       and not public.company_is_suspended()
       and (public.sees_all_jobs()
            or exists (select 1 from public.my_employee_sync_ids())
            or not exists (select 1 from public.employees e
                            where e.company_id = public.current_company_id()
                              and e.profile_id = auth.uid()))
$$;

-- can_see_job() answers true for anything at all when the caller sees every
-- job, so whose job it is has to be asked here as well.
create or replace function public.can_use_job_chat(p_job_sync_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
    select p_job_sync_id is not null
       and not public.company_is_suspended()
       and exists (select 1 from public.jobs j
                    where j.company_id = public.current_company_id()
                      and j.sync_id = p_job_sync_id
                      and j.deleted_at is null)
       and public.can_see_job(p_job_sync_id)
$$;

drop policy if exists crew_messages_read on public.crew_messages;
create policy crew_messages_read on public.crew_messages
    for select to authenticated
    using (company_id = (select public.current_company_id())
           and case when job_sync_id is null
                    then (select public.can_use_team_chat())
                    else public.can_use_job_chat(job_sync_id) end);


-- ---------- Sending ----------
create or replace function public.send_crew_message(p_id uuid, p_job_sync_id uuid, p_body text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
    co   uuid := public.current_company_id();
    said text := btrim(coalesce(p_body, ''), E' \t\r\n');
    row_ public.crew_messages;
begin
    if auth.uid() is null or co is null then
        raise exception 'Sign in to send a message.' using errcode = '42501';
    end if;
    if p_id is null or said = '' or char_length(said) > 2000 then
        raise exception 'A message needs between 1 and 2000 characters.' using errcode = '22023';
    end if;
    if not (case when p_job_sync_id is null then public.can_use_team_chat()
                 else public.can_use_job_chat(p_job_sync_id) end) then
        raise exception 'You are not in this chat.' using errcode = '42501';
    end if;

    -- Sent before and the answer was lost on the way back: give it again.
    select * into row_ from public.crew_messages where id = p_id;
    if not found then
        -- One stuck phone must not ring everybody's all day.
        if (select count(*) from public.crew_messages
             where sender_id = auth.uid() and sent_at > now() - interval '1 minute') >= 60 then
            raise exception 'Too many messages at once. Wait a minute.' using errcode = '54000';
        end if;
        insert into public.crew_messages (id, company_id, job_sync_id, sender_id, sender_name, body)
        select p_id, co, p_job_sync_id, p.id, btrim(coalesce(p.full_name, '')), said
          from public.profiles p where p.id = auth.uid()
        on conflict (id) do nothing;
        select * into row_ from public.crew_messages where id = p_id;
    end if;
    if row_.sender_id is distinct from auth.uid() or row_.company_id is distinct from co
       or row_.job_sync_id is distinct from p_job_sync_id then
        raise exception 'That message id is taken.' using errcode = '42501';
    end if;
    return to_jsonb(row_);
end $$;


-- ---------- Reading: the list of chats, and "I have read this" ----------
-- Every chat the caller is in that has a message, plus the team chat always.
create or replace function public.crew_chat_list()
returns table (job_sync_id uuid, job_name text, last_body text, last_sender text,
               last_sender_id uuid, last_at timestamptz, unread bigint)
language sql stable security definer set search_path = public as $$
    with mine as (
        select m.* from public.crew_messages m
         where m.company_id = public.current_company_id()
           and m.job_sync_id is null and public.can_use_team_chat()
        union all
        select m.* from public.crew_messages m
         where m.company_id = public.current_company_id()
           and m.job_sync_id in (
               select c.job_sync_id
                 from (select distinct x.job_sync_id from public.crew_messages x
                        where x.company_id = public.current_company_id()
                          and x.job_sync_id is not null) c
                where public.can_use_job_chat(c.job_sync_id))
    ), chats as (
        select null::uuid as job_sync_id where public.can_use_team_chat()
        union
        select m.job_sync_id from mine m
    )
    select c.job_sync_id,
           (select j.customer_name from public.jobs j
             where j.company_id = public.current_company_id() and j.sync_id = c.job_sync_id),
           l.body, l.sender_name, l.sender_id, l.sent_at,
           (select count(*) from mine m
             where m.job_sync_id is not distinct from c.job_sync_id
               and m.sender_id is distinct from auth.uid()
               and m.sent_at > coalesce(
                   (select r.read_at from public.crew_chat_reads r
                     where r.user_id = auth.uid() and r.company_id = public.current_company_id()
                       and r.chat = coalesce(c.job_sync_id::text, 'team')),
                   -- Never opened: only what was said since this person joined.
                   (select p.created_at from public.profiles p where p.id = auth.uid())))
      from chats c
      left join lateral (select m.* from mine m
                          where m.job_sync_id is not distinct from c.job_sync_id
                          order by m.sent_at desc limit 1) l on true
     order by (c.job_sync_id is null) desc, l.sent_at desc nulls last
$$;

-- p_upto is the newest message that was on screen, so one that lands while
-- the page is being read is not marked as read unseen.
create or replace function public.mark_crew_chat_read(p_job_sync_id uuid, p_upto timestamptz)
returns void
language plpgsql security definer set search_path = public as $$
begin
    if p_upto is null then return; end if;
    if not (case when p_job_sync_id is null then public.can_use_team_chat()
                 else public.can_use_job_chat(p_job_sync_id) end) then
        raise exception 'You are not in this chat.' using errcode = '42501';
    end if;
    insert into public.crew_chat_reads (user_id, company_id, chat, read_at)
    values (auth.uid(), public.current_company_id(), coalesce(p_job_sync_id::text, 'team'),
            least(p_upto, now()))
    on conflict (user_id, company_id, chat) do update
        set read_at = greatest(crew_chat_reads.read_at, excluded.read_at);
end $$;

revoke all on function public.can_use_team_chat(), public.can_use_job_chat(uuid),
    public.send_crew_message(uuid, uuid, text), public.crew_chat_list(),
    public.mark_crew_chat_read(uuid, timestamptz) from public, anon;
grant execute on function public.can_use_team_chat(), public.can_use_job_chat(uuid),
    public.send_crew_message(uuid, uuid, text), public.crew_chat_list(),
    public.mark_crew_chat_read(uuid, timestamptz) to authenticated;


-- ---------- The phone alert ----------
-- The pattern of supabase_r9_displaced_device_push.sql: a secret only Vault
-- and the edge function's door know, and a trigger that can never fail the
-- write it follows. The body carries the message id and nothing it says.
do $$
begin
    if not exists (select 1 from vault.secrets where name = 'crew_message_trigger_secret') then
        perform vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'crew_message_trigger_secret',
            'Shared secret between the crew_messages_push trigger and the notify-crew-message '
            'edge function (supabase_r90_crew_chat.sql). Never expose. Rotate by deleting it '
            'and re-running that file.');
    end if;
end $$;

create or replace function public.crew_message_push_ok(p_secret text)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare stored text;
begin
    if p_secret is null or length(p_secret) <> 64 then return false; end if;
    select decrypted_secret into stored from vault.decrypted_secrets
     where name = 'crew_message_trigger_secret';
    -- No secret is NOT "let everyone in".
    if stored is null then return false; end if;
    return extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256')
         = extensions.digest(convert_to(stored, 'UTF8'), 'sha256');
end $$;
revoke all on function public.crew_message_push_ok(text) from public, anon, authenticated;
grant execute on function public.crew_message_push_ok(text) to service_role;

create or replace function public.queue_crew_message_push()
returns trigger
language plpgsql security definer set search_path = public as $$
declare secret text;
begin
    begin
        select decrypted_secret into secret from vault.decrypted_secrets
         where name = 'crew_message_trigger_secret';
        if secret is null then
            raise warning 'crew message alert not queued: Vault secret crew_message_trigger_secret is missing';
            return null;
        end if;
        perform net.http_post(
            url     := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/notify-crew-message',
            body    := jsonb_build_object('message_id', new.id),
            headers := jsonb_build_object('Content-Type', 'application/json',
                                          'x-fenceflow-crew-message', secret),
            timeout_milliseconds := 5000);
    exception when others then
        raise warning 'crew message alert not queued for %: %', new.id, sqlerrm;
    end;
    return null;
end $$;
revoke all on function public.queue_crew_message_push() from public, anon, authenticated;

drop trigger if exists crew_messages_push on public.crew_messages;
create trigger crew_messages_push after insert on public.crew_messages
    for each row execute function public.queue_crew_message_push();


-- ---------- Live on every open screen ----------
do $$
begin
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public'
                      and tablename = 'crew_messages') then
        alter publication supabase_realtime add table public.crew_messages;
    end if;
end $$;

notify pgrst, 'reload schema';

-- Every row should say true.
select 'nobody signed in can write the table directly' as check,
       not has_table_privilege('authenticated', 'public.crew_messages', 'insert, update, delete, truncate') as ok
union all select 'a visitor with no login can read nothing',
       not has_table_privilege('anon', 'public.crew_messages', 'select')
       and not has_function_privilege('anon', 'public.crew_chat_list()', 'execute')
union all select 'row level security is on for both tables',
       (select bool_and(relrowsecurity) from pg_class
         where oid in ('public.crew_messages'::regclass, 'public.crew_chat_reads'::regclass))
union all select 'the alert door refuses a wrong secret',
       public.crew_message_push_ok(repeat('0', 64)) is false;
