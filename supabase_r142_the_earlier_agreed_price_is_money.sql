-- r142 -- THE PRICE AGREED BEFORE A DRAWING CHANGED IS FOR WHO MAY SEE MONEY.
--
-- WRITTEN 2026-12-29.  NOT APPLIED.  Never run on Postgres here (no database
-- on this PC); try it on the copy first, then live.
-- PUBLISH THE WEBSITE FIRST. The office page live today asks for this column
-- by name; run before the website, its "Withdrawn approvals" list says it could
-- not be read. The page on this branch works before and after.
--
-- What was wrong (LIVE): quote_reapprovals.prior_contract_total is what the
-- customer had agreed to pay. Crew may read the table, because "do not build
-- this yet" is meant for them, and with one REST call they could read that
-- figure too, on the jobs they are on. No screen shows it to them.
--
-- The change: signed-in callers may read every column of the table but that
-- one, and reapproval_prior_totals(job) answers it to who has SEE_MONEY, for
-- the jobs they can see. The phone's two reads name their columns and never ask
-- for it. Triggers and functions that use it run as their owner; the server
-- functions use the service role. Neither is touched.
--
-- A column added to this table later has to be granted by hand:
--   grant select (new_column) on public.quote_reapprovals to authenticated;
-- r81 cannot be run again after this file (it asks for the whole-table grant
-- and stops, changing nothing).
--
-- TO UNDO:
--   grant select on public.quote_reapprovals to authenticated;
--   drop function if exists public.reapproval_prior_totals(uuid);

begin;
set local lock_timeout = '5s';

create or replace function public.reapproval_prior_totals(p_job_id uuid)
returns table (id uuid, prior_contract_total numeric)
language sql stable security definer set search_path to '' as $f$
    select q.id, q.prior_contract_total
      from public.quote_reapprovals q
     where q.job_id = p_job_id
       and q.company_id = public.current_company_id()
       and (select public.has_permission('SEE_MONEY'))
       and not public.company_is_suspended()
       and ((select public.sees_all_jobs())
            or q.job_sync_id in (select public.my_visible_job_sync_ids()))
$f$;
revoke all     on function public.reapproval_prior_totals(uuid) from public, anon;
grant  execute on function public.reapproval_prior_totals(uuid) to authenticated;

do $r142$
declare cols text;
begin
    select string_agg(quote_ident(attname), ', ' order by attnum) into cols
      from pg_attribute
     where attrelid = 'public.quote_reapprovals'::regclass
       and attnum > 0 and not attisdropped and attname <> 'prior_contract_total';
    revoke select on public.quote_reapprovals from anon, authenticated;
    execute 'grant select (' || cols || ') on public.quote_reapprovals to authenticated';

    if has_column_privilege('authenticated', 'public.quote_reapprovals', 'prior_contract_total', 'select') then
        raise exception 'r142: the earlier price can still be read; nothing committed';
    end if;
    -- What the phone and the office still need, or the change is undone.
    if not (has_column_privilege('authenticated', 'public.quote_reapprovals', 'run_label', 'select')
        and has_column_privilege('authenticated', 'public.quote_reapprovals', 'resolved_at', 'select')
        and has_column_privilege('authenticated', 'public.quote_reapprovals', 'told_at', 'select')
        and has_column_privilege('authenticated', 'public.quote_reapprovals', 'told_at', 'update')) then
        raise exception 'r142: a column the screens read or write was lost; nothing committed';
    end if;
    if not has_column_privilege('service_role', 'public.quote_reapprovals', 'prior_contract_total', 'select') then
        raise exception 'r142: the server lost the column; nothing committed';
    end if;
end $r142$;

commit;

notify pgrst, 'reload schema';

select 'the earlier agreed price is for who may see money' as done;
