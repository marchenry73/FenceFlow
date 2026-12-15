-- ============================================================
-- FenceFlow -- crew chat: pictures, documents, voice, reactions and the rest
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- THE OWNER'S ASK (2026-12-14): "Add the ability to send pictures, and
-- documents on the messaging. Also be able to like, thumbs up and other
-- emojis. Do everything that texting would be able to do."
-- Needs supabase_r90_crew_chat.sql and supabase_r91_chat_people.sql first.
--
-- APPLIED 2026-12-14. The order was: this file, then the notify-crew-message edge
-- function, then the website and the app. Phones and pages from before it keep
-- working: they send with the same names, and where a message is only a file
-- they read a small sign such as a camera instead of words.
--
-- WHO SEES A FILE is who sees the message it hangs on, asked of the same two
-- functions as r90 and r91. A file nobody has sent yet, or whose message was
-- deleted, is readable by the person who uploaded it and nobody else. So the
-- owner of the company cannot open a file from a private chat they are not in.
--
-- WHERE A FILE LIVES: chat-files/<company>/<team or chat id>/<who>/<message id>/<name>
-- Size and type are read from storage here, never believed from the sender.
--
-- ROLLBACK: the website and the app before this one work on top of it. To take
-- the buttons away, publish those.
-- ============================================================

-- ---------- What a message can carry ----------
alter table public.crew_messages
    add column if not exists files      jsonb not null default '[]',
    -- Person -> emoji: one each, like a phone's own messages.
    add column if not exists reactions  jsonb not null default '{}',
    add column if not exists reply_to   uuid,
    add column if not exists edited_at  timestamptz,
    add column if not exists deleted_at timestamptz;

-- A picture needs no words, and a deleted message has none.
alter table public.crew_messages drop constraint if exists crew_messages_body_check;
alter table public.crew_messages add constraint crew_messages_body_check check (
    char_length(body) <= 2000
    and (char_length(body) >= 1 or jsonb_array_length(files) > 0 or deleted_at is not null));

create table if not exists public.crew_chat_mutes (
    user_id    uuid not null references public.profiles(id) on delete cascade,
    company_id uuid not null references public.companies(id) on delete cascade,
    chat       text not null,
    primary key (user_id, company_id, chat)
);
alter table public.crew_chat_mutes enable row level security;
revoke all on public.crew_chat_mutes from public, anon, authenticated;
grant all on public.crew_chat_mutes to service_role;

-- What stands for a message with no words, in every language at once.
-- Kept the same in supabase/functions/_shared/crew-message.ts (filesLabel).
create or replace function public.crew_files_label(p_files jsonb)
returns text
language sql immutable set search_path = public as $$
    select case
        when n = 0 then null
        when kinds = array['image'] then U&'\+01F4F7' || case when n > 1 then ' ' || n else '' end
        when kinds = array['video'] then U&'\+01F3AC' || case when n > 1 then ' ' || n else '' end
        when kinds = array['audio'] then U&'\+01F3A4'
        else U&'\+01F4CE' || ' ' || coalesce(p_files->0->>'name', '') || case when n > 1 then ' +' || (n - 1) else '' end
        end
      from (select count(*) n, array_agg(distinct split_part(f->>'type', '/', 1)) kinds
              from jsonb_array_elements(coalesce(p_files, '[]')) f) x
$$;


-- ---------- Who may touch a file ----------
-- 'team', or a job's or a private chat's id.
create or replace function public.can_use_chat_key(p_chat text)
returns boolean
language sql stable security definer set search_path = public as $$
    select case when p_chat = 'team' then public.can_use_team_chat()
                when p_chat ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then public.can_use_job_chat(p_chat::uuid)
                else false end
$$;

-- The message a stored file hangs on, if it is still there.
create or replace function public.chat_file_is_sent(p_name text)
returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.crew_messages m
         where m.id = case when split_part(p_name, '/', 4) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                           then split_part(p_name, '/', 4)::uuid end
           and m.deleted_at is null
           and m.company_id::text = split_part(p_name, '/', 1)
           and coalesce(m.job_sync_id::text, 'team') = split_part(p_name, '/', 2)
           and m.files @> jsonb_build_array(jsonb_build_object('path', p_name)))
$$;

create or replace function public.can_read_chat_file(p_name text)
returns boolean
language sql stable security definer set search_path = public as $$
    select split_part(p_name, '/', 1) = public.current_company_id()::text
       and public.can_use_chat_key(split_part(p_name, '/', 2))
       and (split_part(p_name, '/', 3) = auth.uid()::text or public.chat_file_is_sent(p_name))
$$;

-- Five parts exactly, in my own folder, and nothing a computer or phone would
-- run when somebody taps it.
create or replace function public.can_add_chat_file(p_name text)
returns boolean
language sql stable security definer set search_path = public as $$
    select split_part(p_name, '/', 1) = public.current_company_id()::text
       and public.can_use_chat_key(split_part(p_name, '/', 2))
       and split_part(p_name, '/', 3) = auth.uid()::text
       and split_part(p_name, '/', 4) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       and split_part(p_name, '/', 5) <> '' and split_part(p_name, '/', 6) = ''
       and not public.chat_file_is_sent(p_name)
       and p_name !~* '\.(apk|bat|chm|cmd|com|cpl|dll|exe|hta|htm|html|jar|js|jse|lnk|mjs|msi|msix|pif|ps1|reg|scr|sh|svg|vbe|vbs|wsf|xhtml)$'
$$;

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists chat_files_read on storage.objects;
create policy chat_files_read on storage.objects for select to authenticated
    using (bucket_id = 'chat-files' and public.can_read_chat_file(name));
drop policy if exists chat_files_insert on storage.objects;
create policy chat_files_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'chat-files' and public.can_add_chat_file(name));
-- Only one's own, and only once no message shows it: a file cannot be pulled
-- out from under a message that still offers it. No update policy at all.
drop policy if exists chat_files_delete on storage.objects;
create policy chat_files_delete on storage.objects for delete to authenticated
    using (bucket_id = 'chat-files'
           and split_part(name, '/', 1) = (select public.current_company_id())::text
           and split_part(name, '/', 3) = (select auth.uid())::text
           and not public.chat_file_is_sent(name));


-- ---------- Sending ----------
-- One function, not two: what an older phone sends still fits it.
drop function if exists public.send_crew_message(uuid, uuid, text, uuid[]);
create or replace function public.send_crew_message(
    p_id uuid, p_job_sync_id uuid, p_body text, p_tagged uuid[] default '{}',
    p_files jsonb default '[]', p_reply_to uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
    co    uuid := public.current_company_id();
    said  text := btrim(coalesce(p_body, ''), E' \t\r\n');
    sent_ jsonb := coalesce(p_files, '[]');
    kept  jsonb := '[]';
    f     jsonb;
    meta  jsonb;
    row_  public.crew_messages;
begin
    if auth.uid() is null or co is null then
        raise exception 'Sign in to send a message.' using errcode = '42501';
    end if;
    if jsonb_typeof(sent_) <> 'array' or jsonb_array_length(sent_) > 10 then
        raise exception 'Up to 10 files in one message.' using errcode = '22023';
    end if;
    if p_id is null or char_length(said) > 2000 or (said = '' and jsonb_array_length(sent_) = 0) then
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
        for f in select * from jsonb_array_elements(sent_) loop
            select o.metadata into meta from storage.objects o
             where o.bucket_id = 'chat-files' and o.name = f->>'path'
               and starts_with(o.name, concat_ws('/', co, coalesce(p_job_sync_id::text, 'team'), auth.uid(), p_id, ''));
            if not found then
                raise exception 'A file did not arrive.' using errcode = '22023';
            end if;
            kept := kept || jsonb_strip_nulls(jsonb_build_object(
                'path', f->>'path',
                'name', left(coalesce(nullif(btrim(regexp_replace(coalesce(f->>'name', ''), '[[:cntrl:]/\\]', ' ', 'g')), ''), 'file'), 200),
                'type', lower(coalesce(meta->>'mimetype', 'application/octet-stream')),
                'size', coalesce((meta->>'size')::bigint, 0),
                -- Only so the page can keep room for it: a picture's shape, a recording's length.
                'w',  case when f->>'w'  ~ '^[0-9]{1,5}$' then (f->>'w')::int end,
                'h',  case when f->>'h'  ~ '^[0-9]{1,5}$' then (f->>'h')::int end,
                'ms', case when f->>'ms' ~ '^[0-9]{1,8}$' then (f->>'ms')::int end));
        end loop;
        insert into public.crew_messages
               (id, company_id, job_sync_id, sender_id, sender_name, body, tagged, files, reply_to)
        select p_id, co, p_job_sync_id, auth.uid(), public.crew_person_name(auth.uid()), said,
               -- Only people who are in this chat. Anybody else is dropped, not
               -- refused: they may have left it since the words were written.
               case when coalesce(cardinality(p_tagged), 0) = 0 then '{}'::uuid[]
                    else coalesce((select array_agg(c.id) from public.crew_chat_people(p_job_sync_id) c
                                    where c.id = any(p_tagged)), '{}') end,
               kept,
               -- An answer to something said in this very chat, or to nothing.
               (select m.id from public.crew_messages m
                 where m.id = p_reply_to and m.company_id = co
                   and m.job_sync_id is not distinct from p_job_sync_id)
        on conflict (id) do nothing;
        select * into row_ from public.crew_messages where id = p_id;
    end if;
    if row_.sender_id is distinct from auth.uid() or row_.company_id is distinct from co
       or row_.job_sync_id is distinct from p_job_sync_id then
        raise exception 'That message id is taken.' using errcode = '42501';
    end if;
    return to_jsonb(row_);
end $$;


-- ---------- Afterwards: react, edit, delete ----------
-- The message, locked, if the caller is in its chat and it is still there.
create or replace function public.crew_message_for_change(p_id uuid)
returns public.crew_messages
language plpgsql security definer set search_path = public as $$
declare row_ public.crew_messages;
begin
    select * into row_ from public.crew_messages m
     where m.id = p_id and m.company_id = public.current_company_id() and m.deleted_at is null
     for update;
    if not found or not (case when row_.job_sync_id is null then public.can_use_team_chat()
                              else public.can_use_job_chat(row_.job_sync_id) end) then
        raise exception 'That message is not there any more.' using errcode = '42501';
    end if;
    return row_;
end $$;

-- One emoji each. Null takes it back.
create or replace function public.react_to_crew_message(p_id uuid, p_emoji text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
    row_ public.crew_messages := public.crew_message_for_change(p_id);
    e    text := nullif(btrim(coalesce(p_emoji, '')), '');
begin
    -- A sign, not words: nobody writes a message into a reaction.
    if char_length(e) > 16 or e ~ '[[:ascii:]]' then
        raise exception 'Pick an emoji.' using errcode = '22023';
    end if;
    update public.crew_messages
       set reactions = case when e is null then reactions - auth.uid()::text
                            else reactions || jsonb_build_object(auth.uid()::text, e) end
     where id = row_.id returning * into row_;
    return to_jsonb(row_);
end $$;

-- One's own words, for 15 minutes. Everybody sees that it was edited.
create or replace function public.edit_crew_message(p_id uuid, p_body text, p_tagged uuid[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
    row_ public.crew_messages := public.crew_message_for_change(p_id);
    said text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
    if row_.sender_id is distinct from auth.uid() then
        raise exception 'Only the person who wrote it can change it.' using errcode = '42501';
    end if;
    if row_.sent_at < now() - interval '15 minutes' then
        raise exception 'A message can be changed for 15 minutes.' using errcode = '22023';
    end if;
    if char_length(said) > 2000 or (said = '' and jsonb_array_length(row_.files) = 0) then
        raise exception 'A message needs between 1 and 2000 characters.' using errcode = '22023';
    end if;
    if said = row_.body then return to_jsonb(row_); end if;
    update public.crew_messages
       set body = said, edited_at = now(),
           tagged = case when coalesce(cardinality(p_tagged), 0) = 0 then '{}'::uuid[]
                         else coalesce((select array_agg(c.id) from public.crew_chat_people(row_.job_sync_id) c
                                         where c.id = any(p_tagged)), '{}') end
     where id = row_.id returning * into row_;
    return to_jsonb(row_);
end $$;

-- One's own message, for everybody. What it said is gone from the server too;
-- the device that deletes it then removes the files, which nobody else can
-- open from this moment on.
create or replace function public.delete_crew_message(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare row_ public.crew_messages;
begin
    -- Deleted already and the answer was lost: that is a yes.
    select * into row_ from public.crew_messages
     where id = p_id and sender_id = auth.uid() and company_id = public.current_company_id() and deleted_at is not null;
    if found then return to_jsonb(row_); end if;
    row_ := public.crew_message_for_change(p_id);
    if row_.sender_id is distinct from auth.uid() then
        raise exception 'Only the person who wrote it can delete it.' using errcode = '42501';
    end if;
    update public.crew_messages
       set deleted_at = now(), body = '', files = '[]', reactions = '{}', tagged = '{}', reply_to = null
     where id = row_.id returning * into row_;
    return to_jsonb(row_);
end $$;


-- ---------- Seen, muted ----------
-- How far each of the others has read this chat.
create or replace function public.crew_chat_seen(p_chat uuid default null)
returns table (id uuid, read_at timestamptz)
language sql stable security definer set search_path = public as $$
    select p.id, r.read_at
      from public.crew_chat_people(p_chat) p
      join public.crew_chat_reads r on r.user_id = p.id and r.company_id = public.current_company_id()
                                   and r.chat = coalesce(p_chat::text, 'team')
$$;

-- A muted chat rings this person only when somebody tags them.
create or replace function public.mute_crew_chat(p_chat uuid, p_muted boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
    if not (case when p_chat is null then public.can_use_team_chat()
                 else public.can_use_job_chat(p_chat) end) then
        raise exception 'You are not in this chat.' using errcode = '42501';
    end if;
    if p_muted then
        insert into public.crew_chat_mutes (user_id, company_id, chat)
        values (auth.uid(), public.current_company_id(), coalesce(p_chat::text, 'team'))
        on conflict do nothing;
    else
        delete from public.crew_chat_mutes
         where user_id = auth.uid() and company_id = public.current_company_id()
           and chat = coalesce(p_chat::text, 'team');
    end if;
end $$;


-- ---------- The list of chats ----------
-- r91's, and: a deleted message is neither the last word nor unread, a message
-- that is only files has a sign for its last words, and muted chats say so.
drop function if exists public.crew_chat_list();
create function public.crew_chat_list()
returns table (job_sync_id uuid, job_name text, last_body text, last_sender text,
               last_sender_id uuid, last_at timestamptz, unread bigint,
               is_group boolean, tagged boolean, muted boolean)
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
        union
        select g.id from public.crew_groups g
         where g.company_id = public.current_company_id() and g.created_by = auth.uid()
           and public.can_use_job_chat(g.id)
    ), new_ as (
        select m.* from mine m
         where m.sender_id is distinct from auth.uid() and m.deleted_at is null
           and m.sent_at > coalesce(
               (select r.read_at from public.crew_chat_reads r
                 where r.user_id = auth.uid() and r.company_id = public.current_company_id()
                   and r.chat = coalesce(m.job_sync_id::text, 'team')),
               -- Never opened: only what was said since this person joined.
               (select p.created_at from public.profiles p where p.id = auth.uid()))
    )
    select c.job_sync_id,
           case when g.id is not null then
                (select string_agg(public.crew_person_name(m.user_id), ', '
                                   order by public.crew_person_name(m.user_id))
                   from public.crew_group_members m where m.group_id = g.id and m.user_id <> auth.uid())
                else (select j.customer_name from public.jobs j
                       where j.company_id = public.current_company_id() and j.sync_id = c.job_sync_id) end,
           coalesce(nullif(l.body, ''), public.crew_files_label(l.files)), l.sender_name, l.sender_id, l.sent_at,
           (select count(*) from new_ n where n.job_sync_id is not distinct from c.job_sync_id),
           g.id is not null,
           exists (select 1 from new_ n where n.job_sync_id is not distinct from c.job_sync_id
                                          and auth.uid() = any(n.tagged)),
           exists (select 1 from public.crew_chat_mutes u
                    where u.user_id = auth.uid() and u.company_id = public.current_company_id()
                      and u.chat = coalesce(c.job_sync_id::text, 'team'))
      from chats c
      left join public.crew_groups g on g.id = c.job_sync_id
      left join lateral (select m.* from mine m
                          where m.job_sync_id is not distinct from c.job_sync_id and m.deleted_at is null
                          order by m.sent_at desc limit 1) l on true
     order by (c.job_sync_id is null) desc, l.sent_at desc nulls last
$$;


-- ---------- "Cal is typing", and "seen" the moment it happens ----------
-- Broadcast only: passed on and never stored. The channel is
-- crewchat:<company>:<team or chat id>, and only the people in that chat may
-- listen or speak on it.
create or replace function public.can_use_chat_live(p_topic text)
returns boolean
language sql stable security definer set search_path = public as $$
    select split_part(p_topic, ':', 1) = 'crewchat'
       and split_part(p_topic, ':', 2) = public.current_company_id()::text
       and public.can_use_chat_key(split_part(p_topic, ':', 3))
$$;
drop policy if exists crew_chat_live_read on realtime.messages;
create policy crew_chat_live_read on realtime.messages for select to authenticated
    using (extension = 'broadcast' and public.can_use_chat_live((select realtime.topic())));
drop policy if exists crew_chat_live_write on realtime.messages;
create policy crew_chat_live_write on realtime.messages for insert to authenticated
    with check (extension = 'broadcast' and public.can_use_chat_live((select realtime.topic())));


revoke all on function public.crew_files_label(jsonb), public.can_use_chat_key(text), public.chat_file_is_sent(text),
    public.can_read_chat_file(text), public.can_add_chat_file(text), public.can_use_chat_live(text),
    public.send_crew_message(uuid, uuid, text, uuid[], jsonb, uuid), public.crew_message_for_change(uuid),
    public.react_to_crew_message(uuid, text), public.edit_crew_message(uuid, text, uuid[]),
    public.delete_crew_message(uuid), public.crew_chat_seen(uuid), public.mute_crew_chat(uuid, boolean),
    public.crew_chat_list() from public, anon, authenticated;
-- The policies run as the person asking, so the checks they name must be callable.
grant execute on function public.chat_file_is_sent(text), public.can_read_chat_file(text),
    public.can_add_chat_file(text), public.can_use_chat_live(text),
    public.send_crew_message(uuid, uuid, text, uuid[], jsonb, uuid),
    public.react_to_crew_message(uuid, text), public.edit_crew_message(uuid, text, uuid[]),
    public.delete_crew_message(uuid), public.crew_chat_seen(uuid), public.mute_crew_chat(uuid, boolean),
    public.crew_chat_list() to authenticated;

notify pgrst, 'reload schema';

-- Every row should say true.
select 'nobody signed in can write a message or a mute directly' as check,
       not has_table_privilege('authenticated', 'public.crew_messages', 'insert, update, delete, truncate')
       and not has_table_privilege('authenticated', 'public.crew_chat_mutes', 'select, insert, update, delete') as ok
union all select 'a visitor with no login can do none of it',
       not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                      and p.proname in ('send_crew_message', 'react_to_crew_message', 'edit_crew_message',
                          'delete_crew_message', 'crew_chat_seen', 'mute_crew_chat', 'crew_chat_list', 'can_read_chat_file')
                      and has_function_privilege('anon', p.oid, 'execute'))
union all select 'the files are private',
       (select not public and file_size_limit = 26214400 from storage.buckets where id = 'chat-files')
union all select 'there is one way to send, not two',
       (select count(*) = 1 from pg_proc where proname = 'send_crew_message');
