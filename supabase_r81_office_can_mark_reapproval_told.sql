-- THE OFFICE NEEDS SOMEWHERE TO RECORD THAT IT TOLD THE CUSTOMER.
--
-- When a drawing changes after the customer approved it, the live triggers
-- already do the right thing: reapp_on_run_change nulls quote_approved_at,
-- stamps jobs.reapproval_required_at, and writes one quote_reapprovals row
-- describing the change. reapp_resolve_on_approval clears it when the
-- customer approves again. That machine is complete and was verified live.
--
-- What is missing is the notification. Nothing tells the customer, and
-- nothing records that anyone did. Right now 3 live jobs are sitting in that
-- state, the oldest since 28 Sep, and the customer was never asked.
--
-- WHY THIS TABLE AND NOT follow_up_log (which r80 prepared).
--
-- r80 added a scoped office INSERT policy on follow_up_log for exactly this
-- marker. Probing it against the live database showed that was the wrong
-- home, for two independent reasons:
--
--   1. follow_up_log.kind carries a CHECK listing five sweep kinds.
--      'reapproval_needed' is not one, so every office write would have been
--      refused with 23514 -- the office list would have said "not told"
--      about customers who HAD been told. That is the same silent-failure
--      shape r49 fixed for job_done_review, and the same shape this whole
--      piece of work exists to remove.
--
--   2. send-follow-ups counts the daily email cap as
--         select count(id) from follow_up_log where company_id = ? and sent_at >= today
--      with no filter on kind. Every office "told the customer" row would
--      have eaten the nightly sales-nudge budget: tell 25 customers about
--      drawing changes and that night's nudges all skip with "daily cap
--      reached". A transactional re-approval notice must not consume a
--      marketing cap.
--
-- quote_reapprovals already holds exactly one row per change event, which is
-- the thing being notified about. So the marker is three columns on that row
-- and an UPDATE, not an INSERT into a different table's ledger.
--
-- WHAT CONFINES THE OFFICE TO THOSE THREE COLUMNS.
--
-- A policy alone would not. An UPDATE policy admits the whole row, and this
-- table carries prior_contract_total, prior_signed_at and
-- prior_signature_path -- the money and the signature captured at the moment
-- approval was withdrawn. They are evidence of what the customer agreed to.
-- The office must never be able to rewrite them from a browser.
--
-- So the grant is COLUMN-scoped and there is no table-level UPDATE grant for
-- authenticated to swallow it. That direction matters: a column REVOKE
-- underneath a table-level grant runs clean and changes nothing. Here the
-- column grant is the only route to UPDATE that exists, so it is the fence.
--
-- The migration asserts CATALOGUE state. The functional half -- that a real
-- office session can set told_at and is refused on prior_contract_total --
-- is supabase_r81_office_mark_told_probe.sql, which always rolls back.

begin;

alter table public.quote_reapprovals
  add column if not exists told_at         timestamptz,
  add column if not exists told_to         text not null default '',
  add column if not exists told_message_id text not null default '';

comment on column public.quote_reapprovals.told_at is
  'When the office sent the customer a fresh approval request for this change. '
  'Null means the customer has not been told. Set only by the office through '
  'the column-scoped UPDATE grant; never by a trigger.';
comment on column public.quote_reapprovals.told_to is
  'The address that notice went to, recorded as sent, not as configured.';
comment on column public.quote_reapprovals.told_message_id is
  'Provider message id, so a bounce can be traced back to this change.';

-- The office may UPDATE these three columns and nothing else. No table-level
-- UPDATE grant exists for authenticated, so this is the whole surface.
grant update (told_at, told_to, told_message_id)
  on public.quote_reapprovals to authenticated;

drop policy if exists quote_reapprovals_office_mark_told on public.quote_reapprovals;
create policy quote_reapprovals_office_mark_told
  on public.quote_reapprovals
  for update
  to authenticated
  using (
    company_id = public.current_company_id()
    and (
      (select public.sees_all_jobs())
      or job_sync_id in (select public.my_visible_job_sync_ids())
    )
  )
  with check (
    company_id = public.current_company_id()
    and (
      (select public.sees_all_jobs())
      or job_sync_id in (select public.my_visible_job_sync_ids())
    )
  );

-- r80 aimed the same marker at follow_up_log. Nothing was ever written
-- through it -- the CHECK above would have refused it -- and leaving an
-- unused INSERT policy on an audit ledger is a permission with no reader:
-- an office session could pre-claim a (company, job, kind, stage_key) row
-- and silently suppress a real sales nudge, because that claim is exactly
-- how send-follow-ups decides a nudge was already sent. Removed.
--
-- The anon REVOKE that r80 also carried is NOT undone. anon never needed
-- write access to an audit ledger and still must not have it.
drop policy if exists follow_up_log_office_insert on public.follow_up_log;

-- ---------------------------------------------------------------------------
-- Self-tests. Catalogue state, read back, each with a control.
-- ---------------------------------------------------------------------------
do $$
declare
  n            int;
  cols         text;
  has_tbl_upd  boolean;
  ctrl         int;
begin
  -- 1. the three columns exist, with the intended nullability
  select count(*) into n from information_schema.columns
   where table_schema='public' and table_name='quote_reapprovals'
     and column_name in ('told_at','told_to','told_message_id');
  if n <> 3 then
    raise exception 'r81 FAILED: expected 3 told_* columns, found %', n;
  end if;
  if (select is_nullable from information_schema.columns
       where table_schema='public' and table_name='quote_reapprovals'
         and column_name='told_at') <> 'YES' then
    raise exception 'r81 FAILED: told_at must be nullable -- null IS "not told yet"';
  end if;

  -- 2. There must be no table-level UPDATE grant for authenticated. This is
  --    checked FIRST and deliberately so: a table-level grant makes
  --    information_schema.column_privileges report EVERY column, so the
  --    exact-column check below would fire on it and this one would never be
  --    reached -- a guard that can never run. Proven by canary: with a table
  --    grant added, this is the assertion that fires.
  select exists (
    select 1 from information_schema.role_table_grants
     where table_schema='public' and table_name='quote_reapprovals'
       and grantee='authenticated' and privilege_type='UPDATE'
  ) into has_tbl_upd;
  if has_tbl_upd then
    raise exception 'r81 FAILED: authenticated holds TABLE-level UPDATE, so the column grant confines nothing';
  end if;

  -- 3. authenticated holds UPDATE on EXACTLY those three columns
  select string_agg(column_name, ',' order by column_name) into cols
    from information_schema.column_privileges
   where table_schema='public' and table_name='quote_reapprovals'
     and grantee='authenticated' and privilege_type='UPDATE';
  if cols is distinct from 'told_at,told_message_id,told_to' then
    raise exception 'r81 FAILED: authenticated UPDATE columns are [%], expected exactly told_at,told_message_id,told_to', coalesce(cols,'none');
  end if;

  -- 4. positive control on the grant query itself. If this finds nothing,
  --    assertions 2 and 3 were reading an empty view and proved nothing.
  select count(*) into ctrl from information_schema.role_table_grants
   where table_schema='public' and table_name='quote_reapprovals'
     and grantee='authenticated' and privilege_type='SELECT';
  if ctrl < 1 then
    raise exception 'r81 FAILED: positive control -- the grant view reports no SELECT for authenticated either, so the checks above measured nothing';
  end if;

  -- 5. anon holds no UPDATE on any column of this table
  select count(*) into n from information_schema.column_privileges
   where table_schema='public' and table_name='quote_reapprovals'
     and grantee='anon' and privilege_type='UPDATE';
  if n <> 0 then
    raise exception 'r81 FAILED: anon holds UPDATE on % column(s)', n;
  end if;

  -- 6. the UPDATE policy exists, is permissive, and is scoped to authenticated
  if not exists (
    select 1 from pg_policy p
     where p.polrelid='public.quote_reapprovals'::regclass
       and p.polname='quote_reapprovals_office_mark_told'
       and p.polcmd::text='w'
       and p.polpermissive
       and (select string_agg(r.rolname,',' order by r.rolname)
              from pg_roles r where r.oid = any(p.polroles)) = 'authenticated'
  ) then
    raise exception 'r81 FAILED: the office UPDATE policy is missing, not an UPDATE policy, restrictive, or not scoped to authenticated alone';
  end if;

  -- 7. the two existing read policies are untouched, and the restrictive one
  --    is still RESTRICTIVE. If it ever became permissive it would OR with
  --    the company-match policy and stop restricting anything.
  if not exists (
    select 1 from pg_policy where polrelid='public.quote_reapprovals'::regclass
      and polname='quote_reapprovals_only_visible_jobs' and polpermissive = false
  ) then
    raise exception 'r81 FAILED: quote_reapprovals_only_visible_jobs is gone or is no longer restrictive';
  end if;
  if not exists (
    select 1 from pg_policy where polrelid='public.quote_reapprovals'::regclass
      and polname='quote_reapprovals_read' and polcmd::text='r'
  ) then
    raise exception 'r81 FAILED: quote_reapprovals_read is gone or changed command';
  end if;

  -- 8. r80's INSERT policy is gone, and anon still has no write on the ledger
  if exists (
    select 1 from pg_policy where polrelid='public.follow_up_log'::regclass
      and polname='follow_up_log_office_insert'
  ) then
    raise exception 'r81 FAILED: the unused r80 INSERT policy is still on follow_up_log';
  end if;
  select count(*) into n from information_schema.role_table_grants
   where table_schema='public' and table_name='follow_up_log'
     and grantee='anon' and privilege_type in ('INSERT','UPDATE','DELETE');
  if n <> 0 then
    raise exception 'r81 FAILED: anon regained % write grant(s) on follow_up_log', n;
  end if;

  raise notice 'r81 ok';
end $$;

commit;

select 'r81 applied' as migration,
       (select count(*) from information_schema.column_privileges
         where table_schema='public' and table_name='quote_reapprovals'
           and grantee='authenticated' and privilege_type='UPDATE') as office_updatable_columns,
       (select count(*) from pg_policy
         where polrelid='public.follow_up_log'::regclass
           and polname='follow_up_log_office_insert')                as r80_policy_left;
