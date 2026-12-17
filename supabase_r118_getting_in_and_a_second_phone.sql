-- r118: how to get in (gate code, dogs, call first) and a second phone, per job.
--
-- APPLIED live 2026-12-17, with the owner's yes. Tested first on
-- a local copy with made-up data. Written on the night shift of 2026-12-16, then not
-- run anywhere. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
-- Needs: r89 already applied (it is).
--
-- WHAT WAS MISSING
--   A gate code went into the job's notes. A company can hide the notes from its
--   crew, and then the people standing at the gate were the ones who could not
--   read it. A second phone number went into the same box as the first.
--
-- WHAT THIS ADDS
--   jobs.site_access    free text. The crew on the job always see it.
--   jobs.second_phone   free text, for example a name and a number.
--   Both are also in jobs_crew, the list a crew phone reads. That list already
--   leaves out jobs the person is not on, and cancelled jobs.
--
-- WHO MAY CHANGE THEM: whoever may edit the job. crew_save_job has its own list
-- of columns and these two are not on it, so a crew phone cannot write them.
--
-- The office page and the app work without this file: the two boxes are not
-- shown until the columns are there. Run it in any order with them.
--
-- KIND: two new columns, one view widened. No existing row changes.
--
-- TO UNDO: nothing has to be. The columns can stay empty. Do not drop them while
-- a phone or an office page that knows them is in use: its saves would be refused.

begin;

alter table public.jobs
  add column if not exists site_access  text not null default '',
  add column if not exists second_phone text not null default '';

comment on column public.jobs.site_access is
  'How to get in: gate code, dogs, call first. Shown to the crew on the job, never to the customer.';
comment on column public.jobs.second_phone is
  'Another number for this customer, free text.';

-- Appended to the live view, whatever it carries today (the way r89 did it).
do $$
declare was text; now_is text;
begin
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs_crew' and column_name = 'site_access') then
        return;
    end if;
    was := pg_get_viewdef('public.jobs_crew'::regclass, true);
    now_is := regexp_replace(was, '\n\s+FROM jobs\n', E',\n    site_access,\n    second_phone\n   FROM jobs\n');
    if now_is = was then raise exception 'r118: jobs_crew is not the shape this file expects; nothing changed'; end if;
    execute 'create or replace view public.jobs_crew with (security_barrier = true) as ' || now_is;
end $$;

-- A rebuilt view is how a money column, or somebody else's job, reaches a crew
-- phone. Any of these undoes the whole file.
do $$
declare def text := pg_get_viewdef('public.jobs_crew'::regclass, true);
begin
    if (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'jobs_crew'
           and column_name in ('site_access', 'second_phone', 'is_cancelled', 'locate_not_required')) <> 4 then
        raise exception 'r118: jobs_crew lost a column, or did not get the new ones';
    end if;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'jobs_crew'
                  and column_name in ('contract_total', 'accepted_total', 'amount_paid', 'markup_percent',
                                      'deposit_amount', 'labor_cost', 'cancellation_retained')) then
        raise exception 'r118: the crew view carries money';
    end if;
    if def not like '%current_company_id()%' or def not like '%company_is_suspended()%'
       or def not like '%my_visible_job_sync_ids()%' then
        raise exception 'r118: the crew view no longer filters by company, suspension and job';
    end if;
    if not exists (select 1 from pg_class c where c.oid = 'public.jobs_crew'::regclass
                    and 'security_barrier=true' = any(coalesce(c.reloptions, '{}'))) then
        raise exception 'r118: jobs_crew has no security_barrier';
    end if;
    if not has_table_privilege('authenticated', 'public.jobs_crew', 'select')
       or has_table_privilege('anon', 'public.jobs_crew', 'select') then
        raise exception 'r118: jobs_crew is open to the wrong people';
    end if;
end $$;

commit;

-- The server keeps its own list of columns; until it reads them again a save
-- that names a new one is refused.
notify pgrst, 'reload schema';

select 'site_access and second_phone added' as done;
