-- ============================================================
-- FenceFlow -- an old phone cannot put back an old gate code.
-- APPLIED live 2026-12-17, with the owner's yes. Run AFTER supabase_r118 and supabase_r119. Safe to re-run.
-- No data changes.
--
-- The app sends the whole job. protect_customer_identity() keeps the office's
-- name, address, phone and emails when the sender may not edit jobs, but it
-- did not know the r118 and r119 columns. An accountant may save a job without
-- EDIT_JOBS, so their phone could send back an old gate code, second phone or
-- lost reason over the office's newer one. Now those three are held too.
-- (Crew and foremen were already stopped by crew_save_job.)
--
-- The body is the live one of 2026-12-17 plus the three lines marked r120.
-- UNDO: run it again without those three lines, BEFORE dropping any of the
-- columns: while they are here, a missing column would refuse job saves.
-- ============================================================
begin;

do $$
begin
    if (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'jobs'
           and column_name in ('site_access', 'second_phone', 'lost_reason')) <> 3 then
        raise exception 'r120: run r118 and r119 first';
    end if;
end $$;

CREATE OR REPLACE FUNCTION public.protect_customer_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    -- A direct database connection -- a migration, a backup, psql -- has no
    -- request context at all. Only requests arriving through the API are
    -- judged here. Checking is_service_role() alone was not enough: that
    -- reads a JWT claim, and a direct connection has no JWT, so maintenance
    -- ran as an unprivileged caller and had its writes quietly reverted.
    claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
    -- Keeps the office's version rather than refusing the write.
    --
    -- Refusing looked right and would have broken crew sync outright. The app
    -- pushes the WHOLE job row whenever the phone's copy is the newer one
    -- (JobSync.kt:373-390), so an installer who edits a punch-list item at
    -- 10:00 pushes the customer name as it was on their phone -- which may be
    -- yesterday's, if the office corrected it since. Raising there would have
    -- rejected the entire update and thrown away their field work, and only
    -- for crew, who are exactly the people working offline all day.
    --
    -- So the columns are held at their existing values instead. Their field
    -- work goes up, the office's correction stays put, and nobody loses
    -- anything. Who the customer is, where they live and how to reach them is
    -- office information; changing it needs EDIT_JOBS, which OWNER, MANAGER
    -- and SALES have.
    --
    -- Asks whether the caller IS the backend rather than inferring it from the
    -- absence of a user: "no auth.uid()" is also what an anonymous caller
    -- looks like, and that assumption is what opened admin_mark_invited and
    -- release_for_payment earlier tonight.
    if claims is not null
       and not public.is_service_role()
       and not has_permission('EDIT_JOBS') then
        new.customer_name := old.customer_name;
        new.address       := old.address;
        new.phone         := old.phone;
        new.customer_id   := old.customer_id;
        -- Added: where the quote link is SENT is part of who the customer is.
        -- Both are NOT NULL with a '' default, so this is a plain hold, never
        -- a null. A crew phone that pushes the whole row pushes back exactly
        -- the address it pulled from jobs_crew, so an honest push is a no-op
        -- here and only a changed value is stopped.
        new.email         := old.email;
        new.hoa_email     := old.hoa_email;
        -- r120: the gate code, the second phone and why a quote was lost (r118,
        -- r119). NOT NULL with a '' default, so a plain hold, never a null.
        new.site_access   := old.site_access;
        new.second_phone  := old.second_phone;
        new.lost_reason   := old.lost_reason;
    end if;
    return new;
end;
$function$
;

commit;

select 'an old phone cannot put back an old gate code' as "check",
       (pg_get_functiondef('public.protect_customer_identity()'::regprocedure) ~ 'new\.site_access\s+:= old\.site_access') as ok;
