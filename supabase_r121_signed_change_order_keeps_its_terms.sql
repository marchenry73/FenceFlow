-- ============================================================
-- FenceFlow -- a signed change order keeps the terms it was signed for.
-- NOT APPLIED. Written 2026-12-19 on the night shift, with no Postgres to run
-- it on: test it on a local copy first (the checks at the bottom), then only
-- with the owner's yes. Safe to re-run. No data changes.
--
-- The phones and the office push change orders through the table. A phone
-- leaves signed_at out of a row it holds unsigned (EntitySync,
-- changeOrdersInSameColumnBatches), so a signature taken elsewhere stays -- but
-- the description and the figures it sends do not. Edit $400 to $650 on a
-- phone without signal; the customer signs $400 on the quote link (a697) or on
-- another phone; the first phone reconnects: the order reads "signed" at $650
-- on every screen and on the bill. Only crew_push_change_orders froze signed
-- terms (supabase_r6_crew_change_orders.sql).
--
-- The rule, the phone's own (ChangeOrderEdits.kt: "only new terms take the
-- signature off"): while a row stays signed with the SAME signature, its
-- description, feet, charge and materials are what was signed. A write that
-- clears the signature (a phone's terms edit sends signed_at null), or brings a
-- NEW one (signed_at moves: the customer signed the new terms), changes them as
-- before. The service role (quote-view, mark_change_orders_accepted) is left
-- alone. Held quietly, as hold_money_columns does, rather than refused: a
-- refusal would fail the phone's whole batch and stop its sync.
--
-- Runs after "00_hold_change_order_costs" (names fire in order), so a caller
-- who may not see money is already held on the two money columns.
--
-- UNDO:
--   drop trigger if exists "01_hold_signed_change_order_terms" on public.change_orders;
--   drop function if exists public.hold_signed_change_order_terms();
-- ============================================================
begin;

create or replace function public.hold_signed_change_order_terms()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
    -- Compared to the millisecond: a phone keeps a date as epoch milliseconds
    -- (CloudTime.parseMillis truncates), so a signature stored with
    -- microseconds comes back from it 0.000456 s earlier, which is the same
    -- signature, not a new one. Review 20 Dec.
    if old.signed_at is not null
       and new.signed_at is not null
       and date_trunc('milliseconds', new.signed_at) = date_trunc('milliseconds', old.signed_at)
       and not public.is_service_role() then
        new.description     := old.description;
        new.additional_feet := old.additional_feet;
        new.additional_cost := old.additional_cost;
        new.material_cost   := old.material_cost;
    end if;
    return new;
end;
$function$;

comment on function public.hold_signed_change_order_terms() is
    'r121: a change order that stays signed with the same signature keeps the terms it was signed for. '
    'Clearing the signature, or a new one, lets new terms through. Service role exempt.';

drop trigger if exists "01_hold_signed_change_order_terms" on public.change_orders;
create trigger "01_hold_signed_change_order_terms"
    before update on public.change_orders
    for each row execute function public.hold_signed_change_order_terms();

commit;

-- ------------------------------------------------------------
-- Checks for the local copy (not run tonight). As an owner/manager login,
-- on an order O signed at T with cost 400:
--   update change_orders set additional_cost = 650 where id = O;
--       -> cost stays 400, signed_at stays T.
--   update change_orders set additional_cost = 650, signed_at = null,
--          signature_storage_path = null where id = O;
--       -> cost 650, unsigned (the phone's terms edit).
--   update change_orders set additional_cost = 700, signed_at = now() where id = O;
--       -> cost 700, the new signature (a phone that edited and re-signed).
--   the same first update as the service role -> cost 650.
--   on O signed at '2026-12-20 01:02:03.123456+00':
--   update change_orders set additional_cost = 650,
--          signed_at = '2026-12-20T01:02:03.123Z' where id = O;
--       -> cost stays 400 (the phone's copy of the same signature).
--   an unsigned order -> every edit as before.
-- And the phone: sync a phone holding a stale unsigned copy with a cost edit;
-- after its push and the next pull it shows the signed terms.
