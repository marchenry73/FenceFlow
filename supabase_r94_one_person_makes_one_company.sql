-- r94: pressing "Create my company" in two places at once makes one company
-- APPLIED live 13 December 2026. Written 13 December 2026. Additive: no table, column or grant changes.
--
-- BEFORE: the "already belong to a business" check took no lock. Two tabs, or the
-- office and the phone, could both pass it and make two companies. The profile ended
-- up on the second; the first stayed behind, empty, with nobody in it. And when the
-- reply to the first press was lost, the next press was refused in red although the
-- company was there.
--
-- AFTER: the same person's calls wait for each other. The one that waited is given
-- the company the first one made, when it is theirs, has the same name and is less
-- than ten minutes old. Anything else is refused as before.
--
-- The function is supabase_r75_first_month_free.sql's with those two additions, and
-- it stays usable by the same callers: create or replace keeps the grants. Joining
-- by code or by invitation does not take this lock. Safe to run twice.
-- TO UNDO: run the function from r75 again.

begin;

create or replace function public.create_company_with_owner(company_name text, owner_name text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare new_company_id uuid;
begin
    if auth.uid() is null then
        raise exception 'You must be signed in to create a business.';
    end if;
    -- Held until this transaction ends. Each statement below looks afresh, so the
    -- call that waited sees what the first one saved.
    perform pg_advisory_xact_lock(hashtextextended('create_company:' || auth.uid()::text, 0));
    select c.id into new_company_id
      from profiles p join companies c on c.id = p.company_id
     where p.id = auth.uid() and p.role = 'OWNER'
       and trim(c.name) = trim(company_name)
       and c.created_at > now() - interval '10 minutes';
    if new_company_id is not null then
        return new_company_id;
    end if;
    if exists (select 1 from profiles where id = auth.uid() and company_id is not null) then
        raise exception 'You already belong to a business.';
    end if;
    -- THE FIRST MONTH, FREE, WITH NO CARD. See the header: without a
    -- trial_ends_at this company is refused by company_allowed on its first
    -- day, and 'crew' is what gives it the owner + 5 logins he asked for
    -- (a blank plan is no seat cap at all, not one seat).
    insert into companies (name, trial_ends_at, subscription_plan)
         values (company_name, now() + interval '30 days', 'crew')
      returning id into new_company_id;
    insert into profiles (id, company_id, full_name, role)
        values (auth.uid(), new_company_id, coalesce(nullif(trim(owner_name), ''), ''), 'OWNER')
    on conflict (id) do update
        set company_id = excluded.company_id,
            full_name  = coalesce(nullif(excluded.full_name, ''), profiles.full_name),
            role       = 'OWNER';
    return new_company_id;
end $function$;

commit;

select 'one person makes one company at a time' as done;

-- Companies this may already have left behind: nobody in them, no jobs. Look only;
-- one made by staff and not yet claimed is also empty, and is meant to be.
--   select c.id, c.name, c.created_at from public.companies c
--    where not exists (select 1 from public.profiles p where p.company_id = c.id)
--      and not exists (select 1 from public.jobs j where j.company_id = c.id)
--      and not exists (select 1 from public.company_setup_codes s where s.company_id = c.id);
