-- r76: TRUNCATE must not be granted to anon or authenticated.
--
-- STATUS: WRITTEN, NOT APPLIED. Applying it is the owner's call.
--
-- ---------------------------------------------------------------------------
-- WHAT IS WRONG
-- ---------------------------------------------------------------------------
-- TRUNCATE is not filtered by row-level security. Measured on the live
-- database, 24 November 2026:
--
--     anon          holds TRUNCATE on 48 of 69 public tables
--     authenticated holds TRUNCATE on 49 of 69
--     public tables                      69
--
-- Among them: jobs, customers, payment_records, job_payments,
-- estimate_line_items, time_entries, employees -- and audit_log, so the record
-- of the event would go with the event.
--
-- This is the only unguarded destructive privilege in the schema. Ordinary
-- DELETE is safe by contrast: there is exactly ONE delete policy in all of
-- public (device_tokens_own_delete), so every other table refuses DELETE to
-- every non-service caller even though the grant exists. The soft-delete
-- design is holding. TRUNCATE skips all of it, because RLS does not apply to
-- it at all.
--
-- ---------------------------------------------------------------------------
-- WHY THIS IS P1 AND NOT P0, STATED HONESTLY
-- ---------------------------------------------------------------------------
-- No reachable caller was found, and it was looked for specifically:
--
--   * PostgREST emits SELECT / INSERT / UPDATE / DELETE and rpc. It has no
--     TRUNCATE verb, so the API cannot ask for it.
--   * Every function in public was searched for `truncate` in its body, and
--     every SECURITY INVOKER function doing dynamic SQL that anon or
--     authenticated may execute. One matched -- restore_deleted(p_table text,
--     p_sync_id uuid) -- and it checks p_table against a seven-name allow-list
--     BEFORE interpolating, with %I. No injection, no TRUNCATE.
--   * anon and authenticated are not login roles, so there is no
--     direct-connection path.
--
-- So this is a held privilege with no door to it today. It is one carelessly
-- written SECURITY INVOKER helper away from being catastrophic, and the cost
-- of closing it is a single statement that nothing in the product needs:
-- purge_job, the one legitimate destroyer, runs
-- `delete ... where company_id = ...` as SECURITY DEFINER.
--
-- A privilege nobody uses and nobody can reach is still worth revoking,
-- because "nobody can reach it" is a statement about today's code.
--
-- ---------------------------------------------------------------------------
-- WHY THE SECOND STATEMENT MATTERS AS MUCH AS THE FIRST
-- ---------------------------------------------------------------------------
-- New tables arrive granted to anon through Supabase's default privileges --
-- r51 found that out the hard way and r53 records it. A revoke alone fixes the
-- 69 tables that exist and nothing about the seventieth. Every public table is
-- owned by `postgres` (checked: 69 of 69), so one FOR ROLE clause covers the
-- creator. If a future table is created by a different role, the same line is
-- needed for that role -- check with:
--
--     select distinct pg_get_userbyid(relowner) from pg_class c
--       join pg_namespace n on n.oid = c.relnamespace
--      where n.nspname = 'public' and c.relkind = 'r';
--
-- service_role keeps TRUNCATE. It is the role the backend runs as, it is
-- already trusted with everything, and taking it away would be a change with
-- no security benefit and a real chance of breaking a maintenance path.

begin;

revoke truncate on all tables in schema public from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke truncate on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Self-test. Raises inside the transaction, so a partial apply is impossible.
-- ---------------------------------------------------------------------------
do $$
declare
  n_anon int;
  n_auth int;
  n_service int;
  n_tables int;
begin
  select
    count(*) filter (where has_table_privilege('anon', c.oid, 'TRUNCATE')),
    count(*) filter (where has_table_privilege('authenticated', c.oid, 'TRUNCATE')),
    count(*) filter (where has_table_privilege('service_role', c.oid, 'TRUNCATE')),
    count(*)
  into n_anon, n_auth, n_service, n_tables
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r';

  if n_anon <> 0 then
    raise exception 'r76: anon still holds TRUNCATE on % table(s)', n_anon;
  end if;
  if n_auth <> 0 then
    raise exception 'r76: authenticated still holds TRUNCATE on % table(s)', n_auth;
  end if;

  -- POSITIVE CONTROL. Two zeros above could mean the revoke worked, or that
  -- has_table_privilege is being asked something it always answers false to --
  -- a misspelled privilege name, say, which Postgres would have rejected, or a
  -- relkind filter that matched nothing. service_role is expected to KEEP
  -- TRUNCATE, so a non-zero count here proves the probe can still say yes.
  if n_tables = 0 then
    raise exception 'r76: the check found no tables at all, so it proved nothing';
  end if;
  if n_service = 0 then
    raise exception
      'r76: service_role shows TRUNCATE on 0 of % tables. Either the probe '
      'cannot detect a grant -- in which case the two zeros above mean '
      'nothing -- or service_role lost a privilege it is meant to keep.',
      n_tables;
  end if;

  raise notice
    'r76 ok: anon 0, authenticated 0, service_role % of % tables keep TRUNCATE',
    n_service, n_tables;
end $$;

commit;
