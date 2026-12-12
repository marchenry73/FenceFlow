-- ============================================================
-- FenceFlow -- crew chat: write to the people you pick, and tag somebody
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- THE OWNER'S ASK (2026-12-12): "I also want to be able to tag, and to send
-- to specific people." Needs supabase_r90_crew_chat.sql first.
--
-- APPLIED to production 2026-12-12. The order: this file, then the notify-crew-message
-- edge function, then the website and the app. Until the function was updated
-- a private message was saved and rang nobody; nothing else changed.
--
-- A PRIVATE CHAT IS FOR ITS MEMBERS AND NOBODY ELSE, the owner included. The
-- same people always get the same chat, so there are never two of them.
--
-- ITS ID GOES WHERE A JOB'S WOULD, in crew_messages.job_sync_id. A phone or
-- page from before this file therefore shows it as one more chat and can
-- answer in it, instead of dropping it into the team chat. An id that names a
-- private chat is never looked up as a job: a job's id is chosen by the phone
-- that made it, so a job given the same id must open nothing.
--
-- ROLLBACK: re-run supabase_r90_crew_chat.sql after
--   drop function public.send_crew_message(uuid, uuid, text, uuid[]);
--   drop function public.crew_chat_list();
-- r90 has no idea of a private chat, so its messages are then seen by nobody.
-- ============================================================

create table if not exists public.crew_groups (
    id         uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete cascade,
    -- The members' ids, sorted and joined: one chat per set of people.
    member_key text not null,
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz not null default now(),
    unique (company_id, member_key)
);
create table if not exists public.crew_group_members (
    group_id uuid not null references public.crew_groups(id) on delete cascade,
    user_id  uuid not null references public.profiles(id) on delete cascade,
    primary key (group_id, user_id)
);
create index if not exists crew_group_members_user_idx on public.crew_group_members (user_id);

-- Nobody signed in reads these directly: the functions below answer for them.
alter table public.crew_groups        enable row level security;
alter table public.crew_group_members enable row level security;
revoke all on public.crew_groups, public.crew_group_members from public, anon, authenticated;
grant all on public.crew_groups, public.crew_group_members to service_role;

alter table public.crew_messages add column if not exists tagged uuid[] not null default '{}';
comment on column public.crew_messages.job_sync_id is
  'Which chat: null the team, else a job''s sync id or a crew_groups id (supabase_r91_chat_people.sql).';


-- ---------- The same rules, asked about somebody else ----------
-- has_permission() only ever answers for the caller. This is sees_all_jobs()
-- for a named person; scripts/test-crew-chat-sql.mjs holds the two together.
create or replace function public.person_sees_all_jobs(p_user uuid)
returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.profiles p
         cross join unnest(array['SEE_MONEY', 'EDIT_JOBS', 'SCHEDULE_AND_ASSIGN']) perm
         where p.id = p_user
           and case when position('-' || perm in coalesce(p.permission_overrides, '')) > 0 then false
                    when position('+' || perm in coalesce(p.permission_overrides, '')) > 0 then true
                    else (p.role::text, perm) in (
                        ('OWNER', 'SEE_MONEY'), ('MANAGER', 'SEE_MONEY'), ('SALES', 'SEE_MONEY'),
                        ('ACCOUNTANT', 'SEE_MONEY'), ('OWNER', 'EDIT_JOBS'), ('MANAGER', 'EDIT_JOBS'),
                        ('SALES', 'EDIT_JOBS'), ('OWNER', 'SCHEDULE_AND_ASSIGN'),
                        ('MANAGER', 'SCHEDULE_AND_ASSIGN'), ('FOREMAN', 'SCHEDULE_AND_ASSIGN'))
               end)
$$;

-- The name people know them by: the login's, else their crew record's.
create or replace function public.crew_person_name(p_user uuid)
returns text
language sql stable security definer set search_path = public as $$
    select coalesce(nullif(btrim(p.full_name), ''),
                    (select nullif(btrim(e.name), '') from public.employees e
                      where e.profile_id = p.id and e.company_id = p.company_id and e.deleted_at is null
                      order by e.is_active desc limit 1),
                    initcap(p.role::text), '')
      from public.profiles p where p.id = p_user
$$;


-- ---------- Who may be in a chat ----------
-- Replaces r90's: a private chat's id is answered first, and only by membership.
create or replace function public.can_use_job_chat(p_job_sync_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
    select p_job_sync_id is not null
       and not public.company_is_suspended()
       and case when exists (select 1 from public.crew_groups g where g.id = p_job_sync_id)
           then public.can_use_team_chat()
                and exists (select 1 from public.crew_groups g
                              join public.crew_group_members m on m.group_id = g.id
                             where g.id = p_job_sync_id and g.company_id = public.current_company_id()
                               and m.user_id = auth.uid())
           else exists (select 1 from public.jobs j
                         where j.company_id = public.current_company_id()
                           and j.sync_id = p_job_sync_id
                           and j.deleted_at is null)
                and public.can_see_job(p_job_sync_id)
           end
$$;

-- The other people in a chat: who can be tagged there, and, for the team
-- chat (null), who a private chat can be started with.
create or replace function public.crew_chat_people(p_chat uuid default null)
returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
    select p.id, public.crew_person_name(p.id)
      from public.profiles p
     where p.company_id = public.current_company_id()
       and p.id <> auth.uid()
       and case when p_chat is null then public.can_use_team_chat()
                else public.can_use_job_chat(p_chat) end
       -- can_use_team_chat(), about them.
       and (public.person_sees_all_jobs(p.id)
            or exists (select 1 from public.employees e
                        where e.company_id = p.company_id and e.profile_id = p.id
                          and e.deleted_at is null and e.is_active and e.sync_id is not null)
            or not exists (select 1 from public.employees e
                            where e.company_id = p.company_id and e.profile_id = p.id))
       and case
           when p_chat is null then true
           when exists (select 1 from public.crew_groups g where g.id = p_chat) then
                exists (select 1 from public.crew_group_members m where m.group_id = p_chat and m.user_id = p.id)
           else public.person_sees_all_jobs(p.id)
                -- my_visible_job_sync_ids(), about them.
                or exists (select 1 from public.jobs j
                             join public.employees e on e.company_id = j.company_id and e.profile_id = p.id
                                  and e.deleted_at is null and e.is_active
                            where j.company_id = p.company_id and j.sync_id = p_chat and j.cancelled_at is null
                              and (j.assigned_employee_sync_id = e.sync_id::text
                                   or exists (select 1 from public.job_assignments a
                                               where a.company_id = j.company_id and a.job_sync_id = j.sync_id
                                                 and a.employee_sync_id = e.sync_id and a.ended_at is null)))
           end
     order by 2, 1
$$;


-- ---------- Starting a private chat ----------
create or replace function public.start_crew_chat(p_people uuid[])
returns uuid
language plpgsql security definer set search_path = public as $$
declare
    co     uuid := public.current_company_id();
    others uuid[];
    key_   text;
    chat_  uuid;
begin
    if auth.uid() is null or co is null or not public.can_use_team_chat() then
        raise exception 'You are not in this chat.' using errcode = '42501';
    end if;
    select array_agg(distinct x) into others from unnest(p_people) x where x is not null and x <> auth.uid();
    if coalesce(cardinality(others), 0) not between 1 and 50 then
        raise exception 'Pick who to write to.' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(others) x where x not in (select c.id from public.crew_chat_people(null) c)) then
        raise exception 'Somebody you picked is not on your team.' using errcode = '42501';
    end if;
    select string_agg(x::text, ',' order by x) into key_ from unnest(others || auth.uid()) x;
    insert into public.crew_groups (company_id, member_key, created_by) values (co, key_, auth.uid())
    on conflict (company_id, member_key) do nothing;
    select g.id into chat_ from public.crew_groups g where g.company_id = co and g.member_key = key_;
    insert into public.crew_group_members (group_id, user_id)
    select chat_, x from unnest(others || auth.uid()) x
    on conflict do nothing;
    return chat_;
end $$;


-- ---------- Sending ----------
-- One function, not two: a phone that names only the first three still calls it.
drop function if exists public.send_crew_message(uuid, uuid, text);
create or replace function public.send_crew_message(
    p_id uuid, p_job_sync_id uuid, p_body text, p_tagged uuid[] default '{}')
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
        insert into public.crew_messages (id, company_id, job_sync_id, sender_id, sender_name, body, tagged)
        select p_id, co, p_job_sync_id, auth.uid(), public.crew_person_name(auth.uid()), said,
               -- Only people who are in this chat. Anybody else is dropped, not
               -- refused: they may have left it since the words were written.
               case when coalesce(cardinality(p_tagged), 0) = 0 then '{}'::uuid[]
                    else coalesce((select array_agg(c.id) from public.crew_chat_people(p_job_sync_id) c
                                    where c.id = any(p_tagged)), '{}') end
        on conflict (id) do nothing;
        select * into row_ from public.crew_messages where id = p_id;
    end if;
    if row_.sender_id is distinct from auth.uid() or row_.company_id is distinct from co
       or row_.job_sync_id is distinct from p_job_sync_id then
        raise exception 'That message id is taken.' using errcode = '42501';
    end if;
    return to_jsonb(row_);
end $$;


-- ---------- The list of chats ----------
-- r90's, and: a private chat is named after the other people in it, is listed
-- for whoever started it before anything is said, and says when a message
-- nobody has read yet tags the reader.
drop function if exists public.crew_chat_list();
create function public.crew_chat_list()
returns table (job_sync_id uuid, job_name text, last_body text, last_sender text,
               last_sender_id uuid, last_at timestamptz, unread bigint,
               is_group boolean, tagged boolean)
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
         where m.sender_id is distinct from auth.uid()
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
           l.body, l.sender_name, l.sender_id, l.sent_at,
           (select count(*) from new_ n where n.job_sync_id is not distinct from c.job_sync_id),
           g.id is not null,
           exists (select 1 from new_ n where n.job_sync_id is not distinct from c.job_sync_id
                                          and auth.uid() = any(n.tagged))
      from chats c
      left join public.crew_groups g on g.id = c.job_sync_id
      left join lateral (select m.* from mine m
                          where m.job_sync_id is not distinct from c.job_sync_id
                          order by m.sent_at desc limit 1) l on true
     order by (c.job_sync_id is null) desc, l.sent_at desc nulls last
$$;

revoke all on function public.person_sees_all_jobs(uuid), public.crew_person_name(uuid),
    public.crew_chat_people(uuid), public.start_crew_chat(uuid[]), public.crew_chat_list(),
    public.send_crew_message(uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.crew_chat_people(uuid), public.start_crew_chat(uuid[]),
    public.crew_chat_list(), public.send_crew_message(uuid, uuid, text, uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- Every row should say true.
select 'nobody signed in can read or write who is in a private chat' as check,
       not has_table_privilege('authenticated', 'public.crew_groups', 'select, insert, update, delete')
       and not has_table_privilege('authenticated', 'public.crew_group_members', 'select, insert, update, delete') as ok
union all select 'a visitor with no login can do none of it',
       not has_function_privilege('anon', 'public.crew_chat_list()', 'execute')
       and not has_function_privilege('anon', 'public.crew_chat_people(uuid)', 'execute')
       and not has_function_privilege('anon', 'public.start_crew_chat(uuid[])', 'execute')
       and not has_function_privilege('anon', 'public.send_crew_message(uuid, uuid, text, uuid[])', 'execute')
union all select 'row level security is on for both tables',
       (select bool_and(relrowsecurity) from pg_class
         where oid in ('public.crew_groups'::regclass, 'public.crew_group_members'::regclass))
union all select 'there is one way to send, not two',
       (select count(*) = 1 from pg_proc where proname = 'send_crew_message');
