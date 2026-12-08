-- RETIRED BY r81 -- KEPT AS THE RECORD OF WHY.
--
-- The policy this probe exercises, follow_up_log_office_insert, was removed by
-- supabase_r81_office_can_mark_reapproval_told.sql. Running this file now will
-- fail at test 1, and that failure is CORRECT, not a regression.
--
-- Running it is also what found the problem. It got past the role switch and
-- the company-claim assertion and then died on
--   23514 follow_up_log_kind_check
-- because follow_up_log.kind permits five sweep kinds and 'reapproval_needed'
-- is not one of them. So the office could never have written this ledger, and
-- the marker belonged on quote_reapprovals -- which already holds one row per
-- drawing change -- not here. See r81's header for the second reason
-- (send-follow-ups counts its daily email cap over this table with no filter
-- on kind, so office notices would have eaten the nightly nudge budget).
--
-- The live replacement is supabase_r81_office_mark_told_probe.sql.
--
-- A probe kept in the tree that is EXPECTED to fail is a trap, so this guard
-- says so out loud instead of letting the next reader debug a dead policy.
do $$
begin
  if not exists (
    select 1 from pg_policy
     where polrelid = 'public.follow_up_log'::regclass
       and polname  = 'follow_up_log_office_insert'
  ) then
    raise exception 'r80 probe is RETIRED: follow_up_log_office_insert was removed by r81, which moved this marker to quote_reapprovals. Run supabase_r81_office_mark_told_probe.sql instead. Nothing is wrong.';
  end if;
end $$;

-- r80 PROBE: does the office INSERT policy actually let the office in, and
--            actually keep everyone else out?
--
-- The migration (supabase_r80_follow_up_log_office_insert.sql) asserts
-- CATALOGUE state -- the policy exists, in the right shape, and anon holds no
-- write grant. That is the mechanism. It cannot answer the functional
-- question, because passing a WITH CHECK needs a JWT:
--
--     does a real office session's insert SUCCEED, and does a wrong-company
--     or anonymous insert FAIL?
--
-- Both halves matter. A policy whose WITH CHECK can never pass would leave the
-- office's "told the customer" record failing silently forever -- the list
-- would say "not told" about customers who had been told, which is the exact
-- shape of bug this whole piece of work exists to remove.
--
-- EVERY SECTION ENDS IN ROLLBACK. This file can never leave a row behind, and
-- the stage_key it writes says so out loud in case one ever escapes.
--
-- THREE THINGS THIS PROBE DOES THAT A NAIVE ONE DOES NOT:
--
-- 1. It picks its fixture BY THE PREDICATE, not by a role name. The policy
--    needs company_id = current_company_id() AND (sees_all_jobs() OR the job
--    is in my_visible_job_sync_ids()). sees_all_jobs() is itself three
--    permission lookups. So the probe impersonates candidate profiles until
--    it finds one for which sees_all_jobs() is actually TRUE, and raises if
--    none is found -- rather than grabbing an arbitrary profile, landing on a
--    crew member, and reporting a correctly-refused insert as a broken policy.
--
-- 2. The successful insert carries its own positive control. Straight after
--    it, in the same transaction and as the same role, it tries to write
--    against ANOTHER company and requires that to be refused. Without that,
--    a success could simply mean the role switch never took and the statement
--    ran as the connecting role, which bypasses RLS entirely.
--
-- 3. It requires the refusals to be refused FOR THE RIGHT REASON: SQLSTATE
--    must be 42501 (insufficient_privilege). A not-null or foreign-key
--    violation would otherwise read as "RLS refused it" when RLS never ran.
--
-- The fixture is carried in plpgsql variables, not a temp table: once the
-- statement switches to the authenticated role it has no rights on a temp
-- table, and the probe would die on its own scaffolding.
--
--   npx supabase@2.115.0 db query --linked --project-ref <ref> -f this
-- Read-only in effect. Run it after the migration, and again any time the
-- policy or those helper functions change. No identifier is printed.

-- ---------------------------------------------------------------- test 1 + 2
-- An office session CAN write its own company's row, and CANNOT write another
-- company's. Both in one transaction, so the second is a live control on the
-- first.
begin;
do $$
declare
  r          record;
  v_uid      uuid;
  v_cid      uuid;
  v_jsid     uuid;
  v_other    uuid;
  v_wrote    boolean := false;
  v_state    text;
  n          int;
begin
  for r in
    select p.id as uid, p.company_id as cid, j.sync_id as jsid
      from public.profiles p
      join public.jobs j on j.company_id = p.company_id
     where j.deleted_at is null
       and p.company_id is not null
       and j.sync_id is not null
     limit 500
  loop
    perform set_config('request.jwt.claims',
                       json_build_object('sub', r.uid, 'role', 'authenticated')::text,
                       true);
    if coalesce(public.sees_all_jobs(), false)
       and public.current_company_id() = r.cid then
      v_uid := r.uid; v_cid := r.cid; v_jsid := r.jsid;
      exit;
    end if;
  end loop;

  -- The fixture's own positive control. An empty fixture makes everything
  -- below vacuously green.
  if v_uid is null then
    raise exception 'r80 probe: found no profile that satisfies sees_all_jobs() over a live job, so NOTHING below was tested';
  end if;

  select c.id into v_other from public.companies c where c.id <> v_cid limit 1;
  if v_other is null then
    raise exception 'r80 probe: only one company exists, so the wrong-company control could not run -- NOT a pass';
  end if;

  -- The role claim AND the database role, both. Setting only the claim leaves
  -- the statement running as the connecting role, which bypasses RLS and makes
  -- a refusal look like a pass.
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text,
                     true);
  execute 'set local role authenticated';

  if current_user <> 'authenticated' then
    raise exception 'r80 probe: role switch did not take (current_user=%), so RLS was never in force', current_user;
  end if;
  if public.current_company_id() is distinct from v_cid then
    raise exception 'r80 probe: the impersonated claim is not reaching current_company_id(), so the policy was evaluated for the wrong session';
  end if;

  -- (1) the office's own row must land
  insert into public.follow_up_log
         (company_id, job_sync_id, kind, stage_key, channel, sent_at)
  values (v_cid, v_jsid, 'reapproval_needed', 'r80-probe-rollback', 'email', now());

  -- (2) the SAME session must be refused against another company. If this
  --     passes, the insert above proved nothing.
  begin
    insert into public.follow_up_log
           (company_id, job_sync_id, kind, stage_key, channel, sent_at)
    values (v_other, v_jsid, 'reapproval_needed', 'r80-probe-rollback-x', 'email', now());
    v_wrote := true;
  exception when others then
    v_state := sqlstate;
  end;

  if v_wrote then
    raise exception 'r80 probe: an office session WROTE A ROW AGAINST ANOTHER COMPANY -- the policy is not isolating companies';
  end if;
  if v_state <> '42501' then
    raise exception 'r80 probe: the wrong-company insert failed with SQLSTATE %, not 42501 -- it was refused for the WRONG REASON, so RLS may never have run', v_state;
  end if;

  -- Count as the connecting role, so a missing SELECT policy cannot be
  -- mistaken for a missing row.
  execute 'reset role';
  select count(*) into n
    from public.follow_up_log
   where stage_key = 'r80-probe-rollback';
  if n <> 1 then
    raise exception 'r80 probe: the office insert did not land (found % row(s))', n;
  end if;

  raise notice 'r80 probe 1 OK: an office session can write the ledger';
  raise notice 'r80 probe 2 OK: the same session is refused against another company, SQLSTATE 42501';
end $$;
rollback;

-- -------------------------------------------------------------------- test 3
-- anon must not be able to write the audit ledger at all.
begin;
do $$
declare
  v_cid   uuid;
  v_jsid  uuid;
  v_wrote boolean := false;
  v_state text;
begin
  select p.company_id, j.sync_id into v_cid, v_jsid
    from public.profiles p
    join public.jobs j on j.company_id = p.company_id
   where j.deleted_at is null
     and p.company_id is not null
     and j.sync_id is not null
   limit 1;
  if v_cid is null then
    raise exception 'r80 probe: fixture missing for the anon test, so it tested nothing';
  end if;

  execute 'set local role anon';
  if current_user <> 'anon' then
    raise exception 'r80 probe: could not become anon (current_user=%), so the anon test tested nothing', current_user;
  end if;

  begin
    insert into public.follow_up_log
           (company_id, job_sync_id, kind, stage_key, channel, sent_at)
    values (v_cid, v_jsid, 'reapproval_needed', 'r80-probe-rollback-anon', 'email', now());
    v_wrote := true;
  exception when others then
    v_state := sqlstate;
  end;

  if v_wrote then
    raise exception 'r80 probe: ANON WROTE THE AUDIT LEDGER';
  end if;
  if v_state <> '42501' then
    raise exception 'r80 probe: the anon insert failed with SQLSTATE %, not 42501 -- refused for the WRONG REASON', v_state;
  end if;

  execute 'reset role';
  raise notice 'r80 probe 3 OK: anon refused, SQLSTATE 42501';
end $$;
rollback;

-- -------------------------------------------------------------------- test 4
-- Nothing survived. Run as the connecting role so RLS cannot hide a row.
do $$
declare n int;
begin
  select count(*) into n
    from public.follow_up_log
   where stage_key like 'r80-probe-rollback%';
  if n <> 0 then
    raise exception 'r80 probe: % probe row(s) survived -- delete them', n;
  end if;
  raise notice 'r80 probe 4 OK: no probe row survived';
end $$;

select 'r80 probe: ALL FOUR PASSED' as verdict;
