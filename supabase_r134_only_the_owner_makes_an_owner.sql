-- ============================================================
-- FenceFlow -- R134: only the owner makes an owner, or changes the owner
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 28 December 2026, from reading the SQL files; the live
-- database was not seen. Try it on the copy first.
--
-- THE HOLE
--   profiles_manage (supabase_permissions_patch.sql) lets a login holding
--   MANAGE_ACCESS update any other profile of the company, with no column
--   guard. The owner can give MANAGE_ACCESS to a manager by name (the phone's
--   Access screen and the office both offer it). That manager can then, with
--   one REST PATCH on profiles:
--     * set role = 'OWNER' on any colleague, or on a second login of their
--       own (profiles_manage refuses only their own row), and so get
--       everything;
--     * set the owner's role to CREW, or give the owner '-MANAGE_ACCESS,
--       -SEE_MONEY' overrides (has_permission reads the overrides before the
--       role, so they bite on the owner too), and lock the owner out.
--   set_member_role() refuses OWNER; the table itself did not.
--
-- THE RULE
--   On a DIRECT update of profiles (current_user is authenticated or anon, the
--   REST path) by somebody who is not an OWNER of that profile's company:
--     * the role cannot be made OWNER;
--     * a profile that is OWNER keeps its role and its permission overrides.
--   Everything profiles_manage was for is untouched: a MANAGE_ACCESS holder
--   still changes the role and overrides of every non-owner, as before.
--   The owner is not stopped at all.
--
--   Only the direct path, on purpose, and that is current_user, not the
--   claims: create_company_with_owner / the setup-code door make the CALLER an
--   owner (they are SECURITY DEFINER, so current_user is the function's owner)
--   and must keep working; set_member_role, the join door, letting somebody
--   go and the device lock are definer functions with their own checks.
--   A server job (service role) is not a direct client write either.
--   The owner test reads the caller's own profile row, which every login may
--   read (profiles_self_read), so the function needs no definer rights.
--
--   Refused, not held: nothing of ours sends these on purpose. The phone's
--   Access screen leaves OWNER out of the roles it offers (AccountScreen) and
--   sends a row's role back unchanged when only the overrides move; the
--   office changes roles through set_member_role. The phone reads a refusal
--   as "not saved" (AccessViewModel's runCatching).
--
-- TO UNDO:
--   drop trigger if exists profiles_owner_stays_the_owners on public.profiles;
--   drop function if exists public.guard_owner_role();
-- ============================================================

begin;

create or replace function public.guard_owner_role()
returns trigger language plpgsql security invoker set search_path to 'public' as $fn$
begin
    -- INVOKER on purpose: in a definer function current_user would always be
    -- the function's owner and this test would let everything through.
    if current_user not in ('authenticated', 'anon') then
        return new;
    end if;
    if  new.role is not distinct from old.role
    and (old.role::text <> 'OWNER'
         or new.permission_overrides is not distinct from old.permission_overrides) then
        return new;
    end if;
    if new.role::text <> 'OWNER' and old.role::text <> 'OWNER' then
        return new;
    end if;
    if exists (select 1 from public.profiles p
                where p.id = auth.uid()
                  and p.role::text = 'OWNER'
                  and p.company_id = old.company_id) then
        return new;
    end if;
    raise exception
        'Only the owner of the company can make somebody an owner, or change the owner''s role or access.'
        using errcode = '42501', hint = 'owner_role_is_the_owners';
end;
$fn$;

comment on function public.guard_owner_role() is
  'R134: on a direct REST update of profiles, nobody but an OWNER of the company makes a profile OWNER or changes an OWNER''s role or permission overrides. Definer functions (company setup, set_member_role) are not affected.';

drop trigger if exists profiles_owner_stays_the_owners on public.profiles;
create trigger profiles_owner_stays_the_owners
    before update on public.profiles
    for each row execute function public.guard_owner_role();

commit;

notify pgrst, 'reload schema';

select 'only the owner makes an owner' as done;
