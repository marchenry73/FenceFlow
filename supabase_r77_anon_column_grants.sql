-- r77: anon must not read the companies columns authenticated is denied.
--
-- STATUS: APPLIED 3 December 2026, on the owner's instruction, after the
-- first version of this file refused itself. See THE FIRST VERSION WAS INERT
-- below -- that section is the point of this file now.
--
-- ---------------------------------------------------------------------------
-- WHAT IS WRONG
-- ---------------------------------------------------------------------------
-- Careful column-grant work keeps a signed-in owner away from the Stripe
-- identifiers and the leads token. It was never applied to `anon`, which still
-- holds the blanket table-level SELECT it was created with.
--
-- Measured live, 24 November 2026 and again 3 December 2026 -- every column
-- where the two roles disagree:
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
-- THE FIRST VERSION WAS INERT, AND ITS OWN SELF-TEST IS WHAT SAID SO
-- ---------------------------------------------------------------------------
-- The first version of this file ran
--
--     revoke select (admin_notes, leads_token, ...) on public.companies from anon;
--
-- and then asserted that no column disagreed. Applied live on 3 December 2026
-- it raised, inside its own transaction, and committed nothing:
--
--     ERROR: r77: anon still reads 5 column(s) authenticated is denied:
--            admin_notes, leads_token, stripe_account_id, stripe_customer_id,
--            stripe_subscription_id
--
-- The reason is a Postgres rule this file had not accounted for: a
-- COLUMN-level revoke does not cut through a TABLE-level grant. The statement
-- ran without error and changed nothing anyone can observe.
--
-- Measured after that failed attempt, the two roles are held differently:
--
--     anon           table-level SELECT on companies  (and therefore all 35 columns)
--     authenticated  no table grant; 30 explicit column grants
--     service_role   table-level SELECT
--     PUBLIC         nothing
--
-- So `authenticated` is denied those five because its table grant was revoked
-- and thirty columns were handed back one at a time. That is the only shape
-- that works, and it is the shape used here.
--
-- ---------------------------------------------------------------------------
-- WHY THIS IS NOT THE BARE TABLE-LEVEL REVOKE THE FIRST VERSION REJECTED
-- ---------------------------------------------------------------------------
-- The first version rejected `revoke select on public.companies from anon` on
-- the grounds that an anon read returning zero rows today would start
-- returning 401 -- this project has already had a revoke turn working tables
-- into 401s. That objection is sound and it still stands.
--
-- It does not apply to a revoke FOLLOWED BY the thirty column grants. After
-- this file, an anon read of any ordinary column still returns zero rows, from
-- RLS, exactly as before. Only a read that actually asks for one of the five
-- -- or a `select=*`, which expands to all thirty-five -- becomes a 401, and
-- that is the entire point of the change.
--
-- Checked before applying, so that claim is not an assumption:
--   * No read of companies anywhere in website/ uses `select('*')`. Every one
--     names its columns, and every column named is in the thirty.
--   * Every browser-side read of companies is signed-in (dashboard.html,
--     admin.html, welcome.html -- which reaches it only after `user.id`, and
--     the Android app). The unauthenticated pages reach companies only
--     through lead-intake and quote-view, which use the service role.
--   * Nothing in the Android app requests companies over REST with a bare
--     column list.
--
-- The thirty granted below are not a judgement call: they are exactly the set
-- `authenticated` already holds, so the two roles end up identical and the
-- self-test asserts that rather than trusting this list to have been typed
-- correctly.

begin;

revoke select on public.companies from anon;

grant select (
  agreement_signed_at, agreement_signed_name, agreement_version,
  auto_charge_balance, billing_email, created_at, deleted_at, deleted_by,
  details_completed_at, email, grace_ends_at, id, invited_at, invited_email,
  is_sandbox, joined_at, license_no, logo_path, monthly_price, name,
  pass_card_fee, phone, signup_sent_at, subscription_ends_at,
  subscription_plan, subscription_status, suspended, suspended_reason,
  trial_ends_at, welcome_sent_at
) on public.companies to anon;

-- ---------------------------------------------------------------------------
-- Self-test. Raises inside the transaction, so a partial apply is impossible.
-- ---------------------------------------------------------------------------
do $$
declare
  leaking text;
  n_leaking int;
  n_missing int;
  missing text;
  n_anon_ok int;
  n_auth_ok int;
  n_service int;
  n_cols int;
begin
  select count(*) filter (where not a.attisdropped) into n_cols
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass and a.attnum > 0;

  -- 1. Nothing anon reads may be denied to authenticated. This is the finding.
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

  -- 2. And the other direction. A revoke that overshot would satisfy check 1
  -- perfectly while quietly taking `name` or `phone` away from the lead and
  -- quote pages. The two roles must end up with the SAME set, not a subset.
  select count(*), string_agg(a.attname, ', ' order by a.attname)
  into n_missing, missing
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('authenticated', 'public.companies', a.attname, 'SELECT')
    and not has_column_privilege('anon', 'public.companies', a.attname, 'SELECT');

  if n_missing <> 0 then
    raise exception
      'r77: anon LOST % column(s) authenticated still reads: %. The grant list '
      'above is short -- fix it rather than accepting the narrower set.',
      n_missing, missing;
  end if;

  -- 3. The mechanism, asserted directly. Checks 1 and 2 would both pass if
  -- this file had done nothing at all and `authenticated` happened to hold the
  -- table grant too. The first version of this file passed its statement and
  -- changed nothing; what makes THIS one work is that the table grant is gone.
  if exists (
    select 1 from aclexplode((select relacl from pg_class
                               where oid = 'public.companies'::regclass)) x
     where pg_get_userbyid(x.grantee) = 'anon' and x.privilege_type = 'SELECT')
  then
    raise exception
      'r77: anon still holds the TABLE-level SELECT on companies. Every column '
      'revoke is inert while that grant stands -- this is exactly how the first '
      'version of this file passed its statement and fixed nothing.';
  end if;

  -- 4. POSITIVE CONTROLS. Zeros in checks 1 and 2 could mean the grants are
  -- right, or that has_column_privilege is being asked something it answers
  -- false to for every column -- a misspelled table, a role that does not
  -- exist -- in which case those checks proved nothing. anon must still read
  -- the thirty ordinary columns, authenticated must still read them, and
  -- service_role must still read all thirty-five.
  select count(*) into n_anon_ok
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('anon', 'public.companies', a.attname, 'SELECT');

  select count(*) into n_auth_ok
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('authenticated', 'public.companies', a.attname, 'SELECT');

  select count(*) into n_service
  from pg_attribute a
  where a.attrelid = 'public.companies'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('service_role', 'public.companies', a.attname, 'SELECT');

  if n_anon_ok = 0 then
    raise exception
      'r77: anon now reads NO column of companies. Either the probe cannot see '
      'a grant -- so the zeros above mean nothing -- or the grant statement did '
      'not run and an anon read will now 401 instead of returning no rows.';
  end if;
  if n_auth_ok = 0 then
    raise exception
      'r77: authenticated reads no column of companies, which cannot be right. '
      'The probe is broken, so the zeros above proved nothing.';
  end if;
  if n_service <> n_cols then
    raise exception
      'r77: service_role reads % of % columns of companies. It is meant to read '
      'all of them; either this revoke reached further than anon or the probe '
      'is broken.', n_service, n_cols;
  end if;
  if n_anon_ok >= n_cols then
    raise exception
      'r77: anon reads % of % columns -- the whole table. Nothing was closed.',
      n_anon_ok, n_cols;
  end if;

  raise notice
    'r77 ok: anon and authenticated both read % of % columns; the five credential '
    'columns are closed to both; service_role reads all %',
    n_anon_ok, n_cols, n_service;
end $$;

commit;
