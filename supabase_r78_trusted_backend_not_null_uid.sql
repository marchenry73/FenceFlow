-- r78: an escape hatch must name the role it means, not a condition anon also
--      satisfies.
--
-- STATUS: WRITTEN, NOT APPLIED. Third in the queue behind r76 and r77.
--
-- ---------------------------------------------------------------------------
-- WHAT IS WRONG
-- ---------------------------------------------------------------------------
-- Three trigger functions open a hatch for "the backend" by testing
-- `auth.uid() is null`, and one of them says so in a comment:
--
--     -- Service-role writes carry no user; they are the backend's own.
--     if auth.uid() is not null and not is_platform_admin() then
--
-- `anon` carries no user either. Measured on this database, 24 Nov 2026:
--
--     caller                        auth.uid() is null
--     direct postgres (migrations)  true
--     service_role (the backend)    true
--     anon (a browser, no login)    true
--
-- So the hatch is open to anonymous callers in all three:
--
--   * protect_billing_columns (on companies, SECURITY DEFINER) --
--     `if auth.uid() is null then return new;` leaves the billing columns
--     writable.
--   * protect_platform_admin_flag (on profiles, SECURITY DEFINER) --
--     is_platform_admin becomes writable when uid is null.
--   * hold_line_item_takeoff_identity (on estimate_line_items, SECURITY
--     INVOKER) -- the held-identity check is skipped.
--
-- ---------------------------------------------------------------------------
-- WHY IT IS LATENT, AND WHY THAT IS NOT A REASON TO LEAVE IT
-- ---------------------------------------------------------------------------
-- None is reachable today, and the reason is a grant that happens to be
-- absent: `anon` holds no INSERT or UPDATE on companies or profiles, and both
-- tables' UPDATE policies require current_company_id(), which is NULL for
-- anon. estimate_line_items has no anon-satisfiable UPDATE policy.
--
-- "Safe because of a grant that is currently absent" is the thinnest kind of
-- safe in this project: Supabase grants `anon` on new objects by default, and
-- that has already taken a feature down here once. One `grant` in a future
-- patch turns the first of these into a billing bypass with no error anywhere.
--
-- ---------------------------------------------------------------------------
-- WHY NOT THE OBVIOUS FIX
-- ---------------------------------------------------------------------------
-- The obvious fix is to swap `auth.uid() is null` for `is_service_role()`.
-- THAT WOULD BREAK EVERY MIGRATION that touches these three tables. Measured
-- on a direct psql/CLI connection:
--
--     current_user                       postgres
--     current_setting('request.jwt.claims', true)  NULL
--     is_service_role()                  FALSE
--
-- A migration or an admin fix running as postgres carries no JWT at all, so
-- is_service_role() is false and the trigger would raise. The predicate has to
-- admit TWO trusted shapes -- the backend's service_role JWT, and no JWT
-- context at all -- while refusing anon, which carries a JWT naming its role.
--
-- Verified under each shape before this was written:
--
--     caller          claims                      is_trusted_backend()
--     postgres        NULL                        true
--     service_role    {"role":"service_role"}     true
--     anon            {"role":"anon"}             FALSE
--
-- A second reason not to call is_service_role() from these: `anon` has no
-- EXECUTE on it (measured -- "permission denied for function
-- is_service_role"), and hold_line_item_takeoff_identity is SECURITY INVOKER.
-- The new helper is granted to anon so the INVOKER trigger can evaluate it
-- cleanly rather than failing with a permission error that happens to deny.

begin;

-- ---------------------------------------------------------------------------
-- The predicate, named for what it means.
-- ---------------------------------------------------------------------------
create or replace function public.is_trusted_backend()
returns boolean
language sql
stable
set search_path to 'public'
as $$
  -- The backend's own service_role JWT, or no request context at all (a
  -- direct connection: a migration, a backup, a fix run by hand). Anything
  -- carrying a JWT that names another role -- anon, authenticated -- is a
  -- browser or a phone and is not trusted here.
  select coalesce(
           nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
           ''
         ) = 'service_role'
      or nullif(current_setting('request.jwt.claims', true), '') is null
$$;

comment on function public.is_trusted_backend() is
  'True for the backend (service_role JWT) and for a direct connection with no '
  'request context (migrations, backups, manual fixes). False for anon and '
  'authenticated. Use this, never `auth.uid() is null`, which anon satisfies too.';

-- The INVOKER trigger evaluates this as the calling role, so every role that
-- can reach those tables needs EXECUTE. It reads only the caller's own request
-- context, so granting it leaks nothing.
grant execute on function public.is_trusted_backend() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The three hatches, rewritten IN PLACE.
-- ---------------------------------------------------------------------------
-- Done by substitution on the live definition rather than by pasting the
-- bodies in here. protect_billing_columns is 65 lines of security-sensitive
-- plpgsql and hold_line_item_takeoff_identity is 32; transcribing those into a
-- migration risks changing something nobody notices, and this project has been
-- bitten by a transcription that was never checked against its source. A
-- substitution cannot touch anything but the predicate it matches, and the
-- count is asserted, so a body that has changed shape stops the migration
-- instead of being silently skipped.
do $$
declare
  f record;
  src text;
  out_src text;
  n int;
  expected text;
begin
  for f in
    select p.oid, p.proname,
           case p.proname
             when 'protect_platform_admin_flag' then 'auth.uid() is not null'
             else 'auth.uid() is null'
           end as needle,
           case p.proname
             when 'protect_platform_admin_flag' then 'not public.is_trusted_backend()'
             else 'public.is_trusted_backend()'
           end as replacement
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('protect_billing_columns',
                        'protect_platform_admin_flag',
                        'hold_line_item_takeoff_identity')
  loop
    src := pg_get_functiondef(f.oid);

    -- Count first. A body that no longer contains the hatch has been changed
    -- by someone else, and guessing at it is how a security fix becomes a
    -- security hole.
    n := (length(src) - length(replace(src, f.needle, ''))) / length(f.needle);
    if n <> 1 then
      raise exception
        'r78: expected exactly one "%" in %, found % -- the body has changed, '
        'so read it before rerunning this',
        f.needle, f.proname, n;
    end if;

    out_src := replace(src, f.needle, f.replacement);
    if out_src = src then
      raise exception 'r78: substitution changed nothing in %', f.proname;
    end if;
    execute out_src;
    raise notice 'r78: % now gates on is_trusted_backend()', f.proname;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Self-test. Raises inside the transaction, so a partial apply is impossible.
-- ---------------------------------------------------------------------------
do $$
declare
  still_open text;
  n_open int;
  as_anon boolean;
  as_direct boolean;
begin
  -- 1. No hatch left.
  select count(*), string_agg(p.proname, ', ' order by p.proname)
  into n_open, still_open
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('protect_billing_columns',
                      'protect_platform_admin_flag',
                      'hold_line_item_takeoff_identity')
    -- BOTH SPELLINGS, SPELLED OUT. `like '%auth.uid() is n%null%'` looks like
    -- it covers both and cannot match "is null": after "is n" it still demands
    -- "null" later, and only "ull" remains. Written that way it passed over
    -- two of the three functions while they still carried the hatch.
    and (pg_get_functiondef(p.oid) like '%auth.uid() is null%'
         or pg_get_functiondef(p.oid) like '%auth.uid() is not null%');
  if n_open <> 0 then
    raise exception 'r78: % still tests auth.uid() for null: %', n_open, still_open;
  end if;

  -- 2. And all three really do call the new helper -- "no hatch" could also
  --    mean the predicate was deleted rather than replaced.
  select count(*) into n_open
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('protect_billing_columns',
                      'protect_platform_admin_flag',
                      'hold_line_item_takeoff_identity')
    and pg_get_functiondef(p.oid) like '%is_trusted_backend()%';
  if n_open <> 3 then
    raise exception 'r78: only % of 3 functions gate on is_trusted_backend()', n_open;
  end if;

  -- 3. POSITIVE CONTROL, both directions. The predicate must admit a direct
  --    connection -- this one -- and refuse anon. Two zeros from a helper that
  --    always returns false would satisfy nothing above.
  as_direct := public.is_trusted_backend();
  if not as_direct then
    raise exception
      'r78: is_trusted_backend() is FALSE on this direct connection, so every '
      'migration touching these three tables would now raise. That is the exact '
      'failure this file was written to avoid.';
  end if;

  begin
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    as_anon := public.is_trusted_backend();
    perform set_config('request.jwt.claims', '', true);
  exception when others then
    perform set_config('request.jwt.claims', '', true);
    raise;
  end;
  if as_anon then
    raise exception
      'r78: is_trusted_backend() is TRUE for an anon JWT, so the hatch is still '
      'open and nothing has been fixed';
  end if;

  raise notice
    'r78 ok: 3 functions gated; trusted on a direct connection, refused for anon';
end $$;

commit;
