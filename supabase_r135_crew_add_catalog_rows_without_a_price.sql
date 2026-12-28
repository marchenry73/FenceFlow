-- ============================================================
-- FenceFlow -- R135: a catalog row added by a login that cannot see money has no price
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 28 December 2026, from reading the SQL files and the
-- phone's sync; the live database was not seen. Try it on the copy first.
--
-- THE HOLE
--   "00_hold_material_price" (supabase_crew_money_shield_patch.sql) holds
--   material_items.unit_price on UPDATE for a caller without SEE_MONEY, but
--   nothing looks at an INSERT, and the insert policy is company-only. So a
--   crew login can add, with one REST call, a catalog row at any price. The
--   engine (EstimateEngine, _shared/pricing/line-items.ts) prefers the
--   cheapest PRICED row of the nearest width, so a planted $1 panel prices
--   every later quote of that fence type.
--
-- THE RULE
--   On a DIRECT insert (current_user is authenticated or anon: the REST path)
--   by a caller without SEE_MONEY, unit_price is set to 0. A row at 0 is never
--   picked over a priced row (both engines filter "unitPrice > 0" first), so
--   a planted row changes nothing while a priced one exists.
--   Held, not refused, the way every money hold here holds.
--
-- WHY NOT hold_money_columns('unit_price') ON INSERT, the obvious one line:
--   the starting catalog of every new company is inserted by
--   seed_starting_catalog() from an AFTER INSERT trigger on companies, inside
--   create_company_with_owner(), BEFORE the caller's profile is made OWNER.
--   hold_money_columns judges the request claims, so it would have read that
--   caller as having no SEE_MONEY and zeroed all 92 starting prices of every
--   company signed up after it. This trigger judges current_user instead: in
--   a SECURITY DEFINER function it is the function's owner and the row passes.
--   That is also why this function is INVOKER. The service role (a server
--   job) is not authenticated or anon and passes too.
--
-- NOTHING OF OURS IS STOPPED: the phone pushes the catalog only when its
--   money scope is ALLOWED (EntitySync, before pushCatalog; can_see_pay() is
--   has_permission('SEE_MONEY')). The office's catalog window was not
--   traced for its gate: a login without SEE_MONEY adding an item there
--   would now see it saved at 0.
--
-- NOT CLOSED, written down: a SALES login has SEE_MONEY and no
--   EDIT_CATALOG_AND_SETTINGS, and can still add a priced row (and change
--   one: the UPDATE hold is SEE_MONEY too). Closing it means a phone signed in
--   as SALES no longer uploads its catalog; the owner's call.
--
-- TO UNDO:
--   drop trigger if exists "00_zero_new_material_price" on public.material_items;
--   drop function if exists public.zero_untrusted_catalog_price();
-- ============================================================

begin;

create or replace function public.zero_untrusted_catalog_price()
returns trigger language plpgsql security invoker set search_path to 'public' as $fn$
begin
    if current_user not in ('authenticated', 'anon') then
        return new;
    end if;
    if coalesce(public.has_permission('SEE_MONEY'), false) then
        return new;
    end if;
    new.unit_price := 0;
    return new;
end;
$fn$;

comment on function public.zero_untrusted_catalog_price() is
  'R135: a catalog row a caller without SEE_MONEY adds through REST goes in at unit_price 0. Definer functions (the starting-catalog seed) and the service role are not affected.';

drop trigger if exists "00_zero_new_material_price" on public.material_items;
create trigger "00_zero_new_material_price"
    before insert on public.material_items
    for each row execute function public.zero_untrusted_catalog_price();

commit;

notify pgrst, 'reload schema';

select 'a catalog row added without money rights has no price' as done;
