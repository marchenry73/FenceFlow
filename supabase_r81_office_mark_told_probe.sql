-- r81 PROBE: can a real office session set the told_* marker, and is it
--            genuinely walled off from everything else on that row?
--
-- r81 asserts CATALOGUE state -- the columns exist, the column-scoped UPDATE
-- grant names exactly three columns, no table-level UPDATE grant sits
-- underneath it, and the policy is scoped to authenticated. That is the
-- mechanism. It cannot answer the functional questions, because reaching a
-- policy's USING/WITH CHECK needs a JWT:
--
--   1. does an office session's UPDATE of told_at actually land?
--   2. is the SAME session refused on prior_contract_total?
--   3. is it unable to touch another company's row?
--   4. is anon refused outright?
--
-- (1) matters because a marker that can never be written leaves the office
-- list saying "not told" about customers who were told -- the silent-failure
-- shape this work exists to remove. (2) matters because that row carries the
-- money and signature captured when approval was withdrawn: evidence of what
-- the customer agreed to. If a browser can rewrite it, the record is worth
-- nothing.
--
-- EVERY SECTION ENDS IN ROLLBACK. Nothing is left behind.
--
-- Fixtures are chosen BY PREDICATE, not by role name: the probe impersonates
-- candidate profiles until it finds one for which sees_all_jobs() is actually
-- true, and says NO FIXTURE loudly if none is, rather than reporting a
-- correctly-refused write as a broken policy. Results come back as a row,
-- because `raise notice` is not surfaced by `supabase db query`.
--
--   npx supabase@2.115.0 db query --linked --project-ref <ref> -f this
-- No identifier is printed.

begin;
do $$
declare
  r record;
  v_uid uuid; v_cid uuid; v_row uuid; v_other_row uuid; v_other_cid uuid; v_other_job uuid;
  n int; v_state text; v_wrote boolean := false;
begin
  perform set_config('p81.t1','',false);
  perform set_config('p81.t2','',false);
  perform set_config('p81.t3','',false);

  -- an office profile (by predicate) that has a reapproval row in its company
  for r in
    select p.id as uid, p.company_id as cid, q.id as qid
      from public.profiles p
      join public.quote_reapprovals q on q.company_id = p.company_id
     where p.company_id is not null
     limit 500
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', r.uid, 'role','authenticated')::text, true);
    if coalesce(public.sees_all_jobs(), false)
       and public.current_company_id() = r.cid then
      v_uid := r.uid; v_cid := r.cid; v_row := r.qid; exit;
    end if;
  end loop;

  if v_uid is null then
    perform set_config('p81.t1','NO FIXTURE: no profile satisfying sees_all_jobs() has a reapproval row, so NOTHING was tested', false);
    return;
  end if;

  -- A row in a DIFFERENT company for the cross-company control. Built here as
  -- the connecting role if live data has none, so the control always runs
  -- rather than passing vacuously. The rollback removes it.
  select q.id, q.company_id into v_other_row, v_other_cid
    from public.quote_reapprovals q where q.company_id <> v_cid limit 1;
  if v_other_row is null then
    select j.company_id, j.id into v_other_cid, v_other_job
      from public.jobs j where j.company_id <> v_cid and j.deleted_at is null limit 1;
    if v_other_cid is null then
      perform set_config('p81.t1','NO FIXTURE: only one company has data, so the cross-company control could not run -- NOT a pass', false);
      return;
    end if;
    insert into public.quote_reapprovals (company_id, job_id, run_label, reason)
    values (v_other_cid, v_other_job, 'r81-probe-rollback', 'r81-probe-rollback')
    returning id into v_other_row;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  if current_user <> 'authenticated' then
    perform set_config('p81.t1','role switch did not take; RLS was never in force', false);
    return;
  end if;
  if public.current_company_id() is distinct from v_cid then
    perform set_config('p81.t1','the impersonated claim is not reaching current_company_id(); the policy was evaluated for the wrong session', false);
    return;
  end if;

  -- (1) the marker must land
  update public.quote_reapprovals
     set told_at = now(), told_to = 'probe@example.invalid', told_message_id = 'r81-probe-rollback'
   where id = v_row;
  get diagnostics n = row_count;
  if n <> 1 then
    perform set_config('p81.t1', format('FAIL: the office UPDATE of told_at affected %s row(s), expected 1', n), false);
  else
    perform set_config('p81.t1','PASS: an office session can set told_at', false);
  end if;

  -- (2) the SAME session must be refused on the money column
  begin
    update public.quote_reapprovals set prior_contract_total = 1 where id = v_row;
    v_wrote := true;
  exception when others then
    v_state := sqlstate;
  end;
  if v_wrote then
    perform set_config('p81.t2','FAIL: an office session REWROTE prior_contract_total -- the column grant confines nothing', false);
  elsif v_state <> '42501' then
    perform set_config('p81.t2', format('FAIL: refused with SQLSTATE %s, not 42501 -- refused for the WRONG REASON', v_state), false);
  else
    perform set_config('p81.t2','PASS: the same session is refused on prior_contract_total, SQLSTATE 42501', false);
  end if;

  -- (3) another company's row must be invisible to the UPDATE. A row failing
  --     USING is filtered out rather than erroring, so the assertion is on
  --     the row count -- and the target row is known to exist, checked below
  --     as the connecting role, so 0 cannot mean "no such row".
  update public.quote_reapprovals set told_at = now() where id = v_other_row;
  get diagnostics n = row_count;
  execute 'reset role';
  if n <> 0 then
    perform set_config('p81.t3', format('FAIL: the office session wrote %s row(s) belonging to ANOTHER COMPANY', n), false);
  elsif not exists (select 1 from public.quote_reapprovals where id = v_other_row) then
    perform set_config('p81.t3','FAIL: the cross-company target row does not exist, so the 0 above proves nothing', false);
  else
    perform set_config('p81.t3','PASS: another company''s row is untouchable, and that row does exist', false);
  end if;
end $$;

do $$
declare v_row uuid; v_state text; v_wrote boolean := false;
begin
  execute 'reset role';
  perform set_config('p81.t4','',false);
  select id into v_row from public.quote_reapprovals limit 1;
  if v_row is null then
    perform set_config('p81.t4','NO FIXTURE: no reapproval row at all, so the anon test tested nothing', false);
    return;
  end if;
  execute 'set local role anon';
  if current_user <> 'anon' then
    perform set_config('p81.t4','could not become anon; nothing was tested', false);
    return;
  end if;
  begin
    update public.quote_reapprovals set told_at = now() where id = v_row;
    v_wrote := true;
  exception when others then
    v_state := sqlstate;
  end;
  execute 'reset role';
  if v_wrote then
    perform set_config('p81.t4','FAIL: ANON WROTE the reapproval row', false);
  elsif v_state <> '42501' then
    perform set_config('p81.t4', format('FAIL: anon refused with SQLSTATE %s, not 42501 -- WRONG REASON', v_state), false);
  else
    perform set_config('p81.t4','PASS: anon refused, SQLSTATE 42501', false);
  end if;
end $$;
-- Read the verdicts BEFORE the rollback. A rollback undoes GUC changes too,
-- is_local=false included, so a select placed after it reads four empty
-- strings and a clean-looking run that measured nothing.
select current_setting('p81.t1', true) as t1_office_can_mark,
       current_setting('p81.t2', true) as t2_money_column_refused,
       current_setting('p81.t3', true) as t3_other_company_refused,
       current_setting('p81.t4', true) as t4_anon_refused;

rollback;

-- The survival check has to run after the rollback, so it cannot report
-- through the row above. It RAISES instead: silence here means clean, and a
-- failure is surfaced by the CLI as an error rather than as a quiet column.
do $$
declare n int;
begin
  select count(*) into n from public.quote_reapprovals
   where told_message_id = 'r81-probe-rollback'
      or run_label = 'r81-probe-rollback'
      or told_to = 'probe@example.invalid';
  if n <> 0 then
    raise exception 'r81 probe: % probe row(s)/marker(s) SURVIVED the rollback -- clean them up', n;
  end if;
end $$;
