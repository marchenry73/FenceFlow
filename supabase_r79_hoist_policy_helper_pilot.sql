-- r79: ONE TABLE, so the sweep can be justified by a number instead of by a
--      theory.
--
-- STATUS: WRITTEN, NOT APPLIED, AND PROBABLY NOT WORTH APPLYING.
--
-- READ THIS FIRST. This file was written to fix what I believed was the
-- product's main performance problem. Then I measured it, and the belief was
-- wrong. EXPLAIN (ANALYZE) of the slowest read, run as `authenticated` with a
-- real profile's claims, says:
--
--     One-Time Filter: (current_company_id() = (InitPlan 1).col1)
--     Execution Time: 0.753 ms
--
-- The planner ALREADY hoists the helper. It is not being called per row, and
-- the statement this file was meant to speed up executes in three quarters of
-- a millisecond. PERFORMANCE_AUDIT.md §1.1 has the full refutation.
--
-- What is left: hoisting is still correct practice and still the documented
-- Supabase recommendation, so this file is kept as the way to SETTLE the
-- question on one table rather than as a fix. Expect it to change nothing.
-- Do not use it as the basis for sweeping the other 103 policies.
--
-- AND IT HAS NEVER BEEN EXECUTED -- not applied, not even run and rolled
-- back, because executing DDL against the live database is not mine to do.
-- There is no Docker here and so no local Postgres to parse it against, so
-- the plpgsql below has been read but not compiled. Expect the first run to
-- be the first time anything has checked its syntax. It is one transaction
-- and raises rather than half-applying, so a syntax error costs nothing but
-- the error.
--
-- ---------------------------------------------------------------------------
-- WHAT THIS IS
-- ---------------------------------------------------------------------------
-- Measured on the live project, 25 Nov 2026 (pg_stat_statements, 104 days):
--
--     INSERT INTO job_steps   6,732 calls   mean 105.8 ms   (450 rows in it)
--     SELECT FROM job_steps   6,159 calls   mean  70.7 ms
--
-- A tenth of a second to insert into a 450-row table, in a database holding
-- 45 jobs. And from pg_stat_user_tables:
--
--     profiles    11 rows   36,673,759 sequential scans   303M tuples read
--
-- On an 11-row table a sequential scan is the right plan, so that is not a
-- missing index. It is current_company_id() -- STABLE, SECURITY DEFINER,
-- reads profiles -- being called ONCE PER ROW by every policy that names it
-- bare. Written `(select current_company_id())` it is hoisted to an InitPlan
-- and runs once per statement. The two are identical in meaning for a
-- function with no arguments.
--
-- Across the schema: 173 policies, 104 calling the helper bare, 0 hoisted.
--
-- ---------------------------------------------------------------------------
-- WHY ONE TABLE AND NOT ALL 104
-- ---------------------------------------------------------------------------
-- Because I have a mechanism and a correlation, NOT a before and after.
-- Rewriting 104 security policies on the strength of a mechanism is how a
-- performance fix becomes a data leak. This file changes job_steps -- the
-- slowest thing in the product -- and nothing else.
--
-- Apply it, use the office and the phone for a day, then:
--
--     node scripts/measure-policy-cost.mjs job_steps
--
-- If the mean falls, the sweep has a number behind it. If it does not, the
-- theory was wrong and 103 policies were never touched.
--
-- Somebody already knew this trick, by the way: job_steps_only_visible_jobs
-- is ALREADY written `( SELECT sees_all_jobs() )`. It was applied in one
-- place and nowhere else.
--
-- ---------------------------------------------------------------------------
-- WHY SUBSTITUTION AND NOT RETYPING THE POLICIES
-- ---------------------------------------------------------------------------
-- A policy retyped by hand is a policy that can come out weaker, and nothing
-- would say so. This rewrites the expression PostgreSQL itself reports, and
-- then proves the only difference is the wrapper: strip `(select ` and its
-- closing paren back out of the new text and it must equal the old text
-- exactly. A substitution that changed anything else cannot pass that, and
-- the whole thing is one transaction, so a failure leaves the policies as
-- they were.

begin;

do $$
declare
  p record;
  new_qual text;
  new_check text;
  n_changed int := 0;
  stmt text;
  -- Zero-argument helpers that read a table and are called per row. Add to
  -- this list ONLY after checking the function takes no arguments: a function
  -- whose result depends on the row must NOT be hoisted.
  helpers text[] := array['current_company_id', 'company_is_suspended'];
  h text;

  -- The wrapper stripped back out, used to prove nothing else moved.
  undone_qual  text;
  undone_check text;
begin
  for p in
    select policyname, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public' and tablename = 'job_steps'
    order by policyname
  loop
    new_qual  := p.qual;
    new_check := p.with_check;

    foreach h in array helpers loop
      -- Only the BARE call. An already-hoisted one contains "select " before
      -- it and is left alone; running this file twice must be a no-op.
      if new_qual is not null and position('(select ' || h || '())' in new_qual) = 0 then
        new_qual := replace(new_qual, h || '()', '(select ' || h || '())');
      end if;
      if new_check is not null and position('(select ' || h || '())' in new_check) = 0 then
        new_check := replace(new_check, h || '()', '(select ' || h || '())');
      end if;
    end loop;

    if new_qual is not distinct from p.qual and new_check is not distinct from p.with_check then
      raise notice 'r79: % unchanged', p.policyname;
      continue;
    end if;

    -- PROOF OF EQUIVALENCE. Strip the wrapper back out of the new text; it
    -- must be the old text, character for character. A substitution that
    -- touched anything else cannot pass this.
    undone_qual  := coalesce(new_qual, '');
    undone_check := coalesce(new_check, '');
    foreach h in array helpers loop
      undone_qual  := replace(undone_qual,  '(select ' || h || '())', h || '()');
      undone_check := replace(undone_check, '(select ' || h || '())', h || '()');
    end loop;
    if undone_qual is distinct from coalesce(p.qual, '') then
      raise exception 'r79: rewriting % changed more than the wrapper. was [%] now [%]',
        p.policyname, p.qual, new_qual;
    end if;
    if undone_check is distinct from coalesce(p.with_check, '') then
      raise exception 'r79: rewriting % WITH CHECK changed more than the wrapper. was [%] now [%]',
        p.policyname, p.with_check, new_check;
    end if;

    stmt := format('alter policy %I on public.job_steps', p.policyname);
    if new_qual  is not null then stmt := stmt || format(' using (%s)', new_qual); end if;
    if new_check is not null then stmt := stmt || format(' with check (%s)', new_check); end if;
    execute stmt;
    n_changed := n_changed + 1;
    raise notice 'r79: % hoisted', p.policyname;
  end loop;

  -- A migration that changed nothing must not report success. Measured
  -- today: job_steps_insert (WITH CHECK), job_steps_read (USING),
  -- job_steps_update (USING) and job_steps_not_suspended (both) -- four.
  if n_changed < 4 then
    raise exception
      'r79: only % policies were rewritten, expected at least 4. The policies '
      'on job_steps have changed shape since this was written -- read them '
      'before rerunning.', n_changed;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Self-test, with a positive control in both directions.
-- ---------------------------------------------------------------------------
do $$
declare
  n_bare int;
  n_hoisted int;
  n_elsewhere int;
begin
  -- 1. Nothing bare left on this table.
  select count(*) into n_bare
  from pg_policies
  where schemaname = 'public' and tablename = 'job_steps'
    and (coalesce(qual, '') ~ '(^|[^.a-z_])current_company_id\(\)'
         or coalesce(with_check, '') ~ '(^|[^.a-z_])current_company_id\(\)')
    and coalesce(qual, '') || coalesce(with_check, '') not like '%select current_company_id()%';
  if n_bare <> 0 then
    raise exception 'r79: % job_steps policies still call the helper bare', n_bare;
  end if;

  -- 2. And they call it hoisted -- "not bare" could also mean "deleted".
  select count(*) into n_hoisted
  from pg_policies
  where schemaname = 'public' and tablename = 'job_steps'
    and (coalesce(qual, '') like '%(select current_company_id())%'
         or coalesce(with_check, '') like '%(select current_company_id())%');
  if n_hoisted < 3 then
    raise exception
      'r79: only % job_steps policies call (select current_company_id()). The '
      'predicate was removed rather than hoisted, which would open the table.',
      n_hoisted;
  end if;

  -- 3. POSITIVE CONTROL. This file is a PILOT. If the detector reports zero
  --    bare calls across the whole schema then it is matching nothing at all,
  --    and check 1 above proved nothing either.
  select count(*) into n_elsewhere
  from pg_policies
  where schemaname = 'public' and tablename <> 'job_steps'
    and (coalesce(qual, '') like '%current_company_id()%'
         or coalesce(with_check, '') like '%current_company_id()%')
    and coalesce(qual, '') || coalesce(with_check, '') not like '%select current_company_id()%';
  if n_elsewhere = 0 then
    raise exception
      'r79: the detector finds no bare calls anywhere else either. Before this '
      'ran there were ~100. Either someone swept them already or this check is '
      'broken -- and if it is broken, check 1 proved nothing.';
  end if;

  raise notice
    'r79 ok: job_steps hoisted (% policies); % policies on other tables still '
    'bare, which is expected -- this is a pilot. Measure before sweeping them: '
    'node scripts/measure-policy-cost.mjs job_steps',
    n_hoisted, n_elsewhere;
end $$;

commit;
