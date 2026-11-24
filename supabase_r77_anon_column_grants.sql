-- r77: anon must not read the companies columns authenticated is denied.
--
-- STATUS: WRITTEN, NOT APPLIED. Applying it is the owner's call.
--
-- ---------------------------------------------------------------------------
-- WHAT IS WRONG
-- ---------------------------------------------------------------------------
-- Careful column-grant work keeps a signed-in owner away from the Stripe
-- identifiers and the leads token. It was never applied to `anon`, which still
-- holds the blanket table-level SELECT it was created with.
--
-- Measured live, 24 November 2026 -- every column where the two roles disagree:
--
--     column                    anon    authenticated
--     admin_notes               true    false
--     leads_token               true    false
--     stripe_account_id         true    false
--     stripe_customer_id        true    false
--     stripe_subscription_id    true    false
--
-- Five, not the three a first pass reported. `leads_token` is the one that
-- stings: it is a bearer credential, and whoever holds it can post leads into
-- that company's pipeline.
--
-- ---------------------------------------------------------------------------
-- WHY IT IS CONTAINED TODAY, AND WHY THAT IS NOT ENOUGH
-- ---------------------------------------------------------------------------
-- An anon sweep read 0 of 13 rows from public.companies. `companies_read` is
-- `id = current_company_id()`, which is NULL for anon, and
-- `companies_platform_admin_read` is `is_platform_admin()`, false for anon. So
-- nothing leaks right now: the only thing standing between an unauthenticated
-- caller and a bearer credential is one RLS policy.
--
-- This project has already lost a column grant once, and the lesson recorded
-- from it was that grants drift silently. A grant is the layer that does not
-- depend on a policy staying exactly as it is.
--
-- ---------------------------------------------------------------------------
-- WHY COLUMNS AND NOT THE WHOLE TABLE
-- ---------------------------------------------------------------------------
-- `revoke select on public.companies from anon` is the tidier statement and it
-- was deliberately NOT chosen. Today an anon read of companies returns zero
-- rows; after a table-level revoke the same call returns a 401. Nothing is
-- working through anon reads -- zero rows cannot be powering anything -- but
-- code that currently ignores an empty result would start seeing an error, and
-- this project has already had a revoke turn working tables into 401s.
--
-- Revoking the five columns closes the credential exposure and changes no
-- status code. Every browser-side read of companies was checked and all of
-- them are signed-in (dashboard.html, admin.html, the Android app); the two
-- unauthenticated pages reach it only through lead-intake and quote-view,
-- which use the service role. If the table-level revoke is wanted later it is
-- one more line, but it should be its own change with its own rehearsal.

begin;

revoke select (admin_notes, leads_token, stripe_account_id,
               stripe_customer_id, stripe_subscription_id)
  on public.companies from anon;

-- ---------------------------------------------------------------------------
-- Self-test. Raises inside the transaction, so a partial apply is impossible.
-- ---------------------------------------------------------------------------
do $$
declare
  leaking text;
  n_leaking int;
  n_anon_ok int;
  n_service int;
begin
  select count(*), string_agg(a.attname, ', ' order by a.attname)
  into n_leaking, leaking
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('anon', 'public.companies', a.attname, 'SELECT')
    and not has_column_privilege('authenticated', 'public.companies', a.attname, 'SELECT');

  if n_leaking <> 0 then
    raise exception
      'r77: anon still reads % column(s) authenticated is denied: %',
      n_leaking, leaking;
  end if;

  -- POSITIVE CONTROL, twice. A zero above could mean the revoke worked, or
  -- that has_column_privilege is being asked something it answers false to for
  -- every column -- a misspelled table, a role that does not exist -- in which
  -- case the check proved nothing.
  --
  -- anon must still read the ordinary columns (the table grant is deliberately
  -- left in place; see the note above), and service_role must still read the
  -- five. If either count is zero the probe is broken, not the schema fixed.
  select count(*) into n_anon_ok
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('anon', 'public.companies', a.attname, 'SELECT');

  select count(*) into n_service
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('service_role', 'public.companies', a.attname, 'SELECT');

  if n_anon_ok = 0 then
    raise exception
      'r77: anon now reads NO column of companies. Either the probe cannot see '
      'a grant -- so the zero above means nothing -- or this revoked more than '
      'the five columns and an anon read will now 401 instead of returning no rows.';
  end if;
  if n_service = 0 then
    raise exception
      'r77: service_role reads no column of companies, which cannot be right. '
      'The probe is broken, so the zero above proved nothing.';
  end if;

  raise notice
    'r77 ok: 0 columns leak to anon; anon still reads % ordinary column(s); service_role reads %',
    n_anon_ok, n_service;
end $$;

commit;
