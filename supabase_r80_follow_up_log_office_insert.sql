-- r80: the office may record that it told a customer, and anon may not write
--      this ledger at all.
--
-- ---------------------------------------------------------------------------
-- WHY
-- ---------------------------------------------------------------------------
-- When a drawing changes on an approved job, reapp_withdraw_approval takes the
-- approval away, stamps jobs.reapproval_required_at and logs a
-- quote_reapprovals row. Everything downstream of that already works: the
-- quote page prints the notice in three languages, a fresh approval clears the
-- flag (10_reapproval_resolve), putting the drawing back restores the approval
-- (reapp_restore_approval), and create-payment-link refuses to bill the new
-- price meanwhile.
--
-- NOTHING TELLS THE CUSTOMER. Measured live on 7 December 2026: three real
-- jobs (zero test fixtures) sit withdrawn, every one with a working quote
-- link, the oldest since 28 September. Their owners were never told and the
-- payment link has been refusing money on them the whole time.
--
-- The office is getting a one-click "tell the customer", and it has to
-- remember which ones it has already told -- otherwise the list cannot
-- distinguish "not told" from "told twice", which is the whole value of it.
-- follow_up_log is already that ledger (company_id, job_sync_id, kind,
-- stage_key, channel, sent_at, message_id) and needs no new column. It just
-- cannot be written from the office:
--
--     follow_up_log_only_visible_jobs   SELECT   RESTRICTIVE   authenticated
--     follow_up_log_read                SELECT   permissive    all roles
--
-- Two policies, both SELECT. With RLS on and no INSERT policy, an office
-- insert is refused. Only send-follow-ups and attention-sweep write it today,
-- both with SERVICE_ROLE_KEY, which bypasses RLS -- so this gap has never
-- shown up.
--
-- ---------------------------------------------------------------------------
-- AND THE HOLE THAT WAS FOUND WHILE LOOKING
-- ---------------------------------------------------------------------------
-- Measured live, 7 December 2026:
--
--     role            privileges on public.follow_up_log
--     anon            DELETE, INSERT, REFERENCES, SELECT, TRIGGER, UPDATE
--     authenticated   DELETE, INSERT, REFERENCES, SELECT, TRIGGER, UPDATE
--
-- `anon` is the UNAUTHENTICATED role, and it holds every write privilege on an
-- append-only audit ledger. Nothing can use it today, because RLS has no
-- INSERT, UPDATE or DELETE policy for any role to pass -- RLS is the only
-- thing standing there.
--
-- That is exactly the trap: this file ADDS an INSERT policy. A permissive
-- policy that named no role, or named `public`, would hand anonymous writes
-- out with it. So the grant goes at the same time as the policy arrives, in
-- the same transaction, and the policy is scoped `to authenticated`.
--
-- UPDATE and DELETE are revoked too, not just INSERT. It is one defect -- write
-- grants to the unauthenticated role on an audit ledger -- and leaving two
-- thirds of it because the fix was described as "the anon revoke" would be
-- choosing the wording over the hole. Neither has a policy, so neither revoke
-- changes any behaviour today; both close the same door for good.
--
-- NOT TOUCHED: `authenticated` keeps its UPDATE and DELETE grants, which are
-- equally policy-less and equally inert. Narrowing a signed-in role's grants
-- is a wider change than this file is for, and it belongs with the audit that
-- looks at every table rather than being smuggled in here.
--
-- ---------------------------------------------------------------------------
-- WHAT A SELF-TEST CAN AND CANNOT PROVE HERE
-- ---------------------------------------------------------------------------
-- r77 is the reason this file ends in assertions. Its first version ran a
-- revoke, asserted the outcome, and discovered inside its own transaction that
-- the revoke had been inert -- a column revoke does nothing while a table-level
-- grant stands. So: test the MECHANISM, in the catalogue, not the hope.
--
-- What is asserted below is catalogue state: the policy exists, for INSERT,
-- for `authenticated` only, permissive; and anon holds no INSERT, UPDATE or
-- DELETE. What it CANNOT assert is that a real office session passes the
-- WITH CHECK, because that needs a JWT. That is a functional question and it
-- is asked by supabase_r80_follow_up_log_probe_live.sql, which impersonates
-- both roles inside a transaction it always rolls back.
--
-- STATUS: applied 7 December 2026 on the owner's instruction ("you do it all,
-- migration and apply").
-- ---------------------------------------------------------------------------

begin;

-- Idempotent: this file must be safe to run twice, and a half-applied
-- migration is worse than one that refuses.
drop policy if exists follow_up_log_office_insert on public.follow_up_log;

-- The same two conditions the READ policies enforce between them, carried in
-- one WITH CHECK because the restrictive policy above is `for select` and so
-- constrains nothing on insert. A crew member may send this particular letter
-- (JOB_EMAIL_CARRIES_MONEY.reapproval_needed is false, so it carries no
-- figure), which is why job visibility is here and not just the company: a
-- crew phone must not be able to log against a job it cannot open.
create policy follow_up_log_office_insert
  on public.follow_up_log
  for insert
  to authenticated
  with check (
    company_id = public.current_company_id()
    and (
      (select public.sees_all_jobs())
      or job_sync_id in (select public.my_visible_job_sync_ids())
    )
  );

revoke insert, update, delete on public.follow_up_log from anon;

-- ---------------------------------------------------------------------------
-- ASSERTIONS. Any failure raises and the whole transaction is discarded.
-- ---------------------------------------------------------------------------
do $$
declare
  n int;
  bad text;
begin
  -- 1. The policy exists, and is the shape intended: INSERT, permissive,
  --    authenticated and nothing else.
  select count(*) into n
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
   where c.relname = 'follow_up_log'
     and p.polname = 'follow_up_log_office_insert'
     and p.polcmd = 'a'            -- 'a' is INSERT
     and p.polpermissive
     and (select string_agg(r.rolname, ',' order by r.rolname)
            from pg_roles r where r.oid = any(p.polroles)) = 'authenticated';
  if n <> 1 then
    raise exception 'r80: the INSERT policy is not there in the shape intended (found %)', n;
  end if;

  -- 2. anon holds no write privilege on this table. THE MECHANISM, read back
  --    from the catalogue -- not "the revoke ran without error".
  select string_agg(privilege_type, ', ' order by privilege_type) into bad
    from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'follow_up_log'
     and grantee = 'anon' and privilege_type in ('INSERT','UPDATE','DELETE');
  if bad is not null then
    raise exception 'r80: anon still holds % on follow_up_log', bad;
  end if;

  -- 3. A POSITIVE CONTROL for assertion 2. If the query in 2 were broken --
  --    wrong table name, wrong column, a typo that matches nothing -- it would
  --    report "clean" for a hole that is still wide open. authenticated still
  --    holds INSERT, so the same query MUST find something when pointed at it.
  --    An empty answer here means the probe is broken, not that the table is.
  select string_agg(privilege_type, ', ' order by privilege_type) into bad
    from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'follow_up_log'
     and grantee = 'authenticated' and privilege_type in ('INSERT','UPDATE','DELETE');
  if bad is null then
    raise exception 'r80: POSITIVE CONTROL FAILED -- the grant query finds nothing even for authenticated, so assertion 2 proved nothing';
  end if;

  -- 4. The read policies are untouched. A migration that changes a policy it
  --    was not asked to change is the quiet kind of damage.
  select count(*) into n
    from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relname = 'follow_up_log'
     and p.polname in ('follow_up_log_only_visible_jobs', 'follow_up_log_read')
     and p.polcmd = 'r';
  if n <> 2 then
    raise exception 'r80: the two SELECT policies are no longer both there as SELECT (found %)', n;
  end if;

  raise notice 'r80 OK: office INSERT policy in place, anon holds no write grant, both SELECT policies intact';
end $$;

commit;
