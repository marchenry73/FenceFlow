# SECURITY_AUDIT.md — Phase 7 (security, backend, permissions)

> **NOT YET INDEPENDENTLY REVIEWED.** This report was produced in a run that
> was cut short by a usage limit, so nothing in it has been re-verified by a
> second pass the way the fixes committed on 24 Nov 2026 were. Treat every
> finding here as a lead to confirm, not as established fact -- and in
> particular confirm the live-database claims yourself before acting on them.
> The fixes landed this session are listed in LAUNCH_TASKS.md with their own
> evidence; this file is not among them.


Audited 2026-11-24 against the **live** project `newcrgafcptspmapacrx`, not against the
repo's `.sql` files. Every schema statement below was read out of `pg_class`,
`pg_policy`, `pg_proc`, `information_schema` or `storage.*` on the running
database. Every behavioural claim was either executed as a read-only probe or
read out of the deployed function body / the committed edge-function source.

**Nothing was written.** Two write probes were run to establish the write
boundary; both were wrapped in `begin; … rollback;` and a follow-up
`select count(*) … where message like 'AUDIT-PROBE%'` returned **0**, so nothing
persisted. No SQL was applied, no migration run, no function deployed.

This is not a certification. It is a list of what I could prove in one pass,
plus an explicit list of what I could not test. "Unverified" below means
unverified, not safe.

---

## 1. What is actually live (the repo is not the schema)

| Fact | Live value |
|---|---|
| Public tables | 69 |
| Tables with **RLS disabled** | **0** |
| Tables with RLS on and **zero policies** | 11 (`admin_client_emails`, `company_join_codes`, `guest_device_trials`, `invite_sends`, `mail_account_secrets`, `mail_events`, `mail_folder_state`, `mail_inbound_events`, `mail_platform_settings`, `payment_connections`, `schema_migrations`) — deny-all to non-service callers |
| Views | 7, all owned by `postgres` |
| Functions in `public` | 241, of which **195 are `SECURITY DEFINER`** |
| DEFINER functions with no `search_path` pinned | **0** |
| Storage buckets | `company-logos`, `job-files`, `mail-files` (all private), `releases` (public) |

### The migration ledger does not tell you what is live
`schema_migrations` holds 225 rows; the repo root holds 378 `.sql` files.
**153 root `.sql` files are not in the ledger at all** — not 8. And most ledger
rows carry `origin = 'adopted'`, `notes = "recorded without running, pre-ledger
history"`. Several unrecorded files have demonstrably been applied: the objects
`supabase_r7_admin_second_factor.sql` and `supabase_r32_remove_and_restore_company.sql`
create (`admin_second_factor_ok`, `admin_remove_company`, `admin_restore_company`)
all exist live while neither filename appears in the ledger.

So the ledger has false negatives in both directions and is not usable as audit
evidence. Everything in this report was therefore taken from the live catalog.
**Finding B5 below.**

### Grants
All 69 tables sit behind RLS, which is what makes the broad default grants
survivable — `anon` holds table-level `SELECT, INSERT, UPDATE, DELETE,
TRUNCATE` on most tables, exactly as this project's notes predicted. Two things
stand out and are written up below: the `TRUNCATE` grant (**A1**) and the
`companies` column grants (**A3**).

Column-level grants *are* being maintained on `companies` for `authenticated`:
that role is denied `SELECT` on `admin_notes, leads_token, stripe_account_id,
stripe_customer_id, stripe_subscription_id`, and denied `INSERT`/`UPDATE` on
`is_sandbox`. That work was never mirrored onto `anon` (**A3**).

---

## 2. CONFIRMED findings

### A1 — `TRUNCATE` is granted to `anon` and `authenticated` on nearly every table — **P1**

**What it is.** `TRUNCATE` is not filtered by row-level security. Live:

- `anon` holds `TRUNCATE` on **48 of 69** public tables
- `authenticated` holds `TRUNCATE` on **49 of 69**
- includes `jobs`, `payment_records`, `job_payments`, `customers`,
  `estimate_line_items`, `time_entries`, `employees`, **`audit_log`**

Verified directly: `has_table_privilege('anon','public.jobs','TRUNCATE') = true`,
`has_table_privilege('authenticated','public.payment_records','TRUNCATE') = true`,
`has_table_privilege('authenticated','public.audit_log','TRUNCATE') = true`.

This is the only unguarded destructive privilege in the schema. Ordinary
`DELETE` is safe by contrast: there is exactly **one** `DELETE` policy in the
whole of `public` (`device_tokens_own_delete`), so every other table refuses
`DELETE` to every non-service caller even though the grant is there. The
soft-delete design is holding. `TRUNCATE` skips all of it.

**Who could exploit it and how — stated honestly.** I could not find a route
that reaches `TRUNCATE`, and I looked specifically:

- PostgREST emits `SELECT/INSERT/UPDATE/DELETE` and `rpc`. It has no `TRUNCATE` verb.
- I searched every `public` function for `truncate` in its body, and every
  `SECURITY INVOKER` function doing dynamic SQL that `anon` or `authenticated`
  may execute. **One** function matched: `public.restore_deleted(p_table text,
  p_sync_id uuid)`. I read it: `p_table` is checked against a seven-name
  allow-list *before* interpolation and interpolated with `%I`. No injection,
  no `TRUNCATE`.
- `anon`/`authenticated` are not login roles, so there is no direct-connection path.

So today this is a held privilege with no reachable caller, which is why it is
P1 and not P0. It is one `SECURITY INVOKER` helper doing dynamic DDL away from
being catastrophic, and `audit_log` being truncatable means the record of the
event would go with it.

**Smallest fix.** `revoke truncate on all tables in schema public from anon, authenticated;`
and add it to the default-privileges template so new tables do not re-acquire
it. Nothing in the product uses it — `purge_job` (the one legitimate destroyer)
runs `delete … where company_id = …` as `SECURITY DEFINER`.

---

### A2 — Any signed-in user of any company can write unbounded rows into the platform-wide `app_errors` table — **P2**

**Live object.** Policy `app_errors_insert` (PERMISSIVE, INSERT, roles
`{public}`), `WITH CHECK (auth.role() = 'authenticated')`. That is the whole
check: no `company_id = current_company_id()`, no rate limit, no size bound.
`app_errors_read`/`app_errors_update` are both `is_platform_admin()`, so the
table is read by the platform console only.

**Proved, not inferred.** Rolled-back probes:

- as `anon` → `ERROR: 42501 new row violates row-level security policy for table "app_errors"` (refused)
- as the **company-B owner** (`ccb9b8cd…`, a different tenant) → **insert ACCEPTED**

Both rolled back; the follow-up count of `AUDIT-PROBE%` rows was 0.

**Who and how.** Anyone who signs up for the free trial gets `authenticated`
and can then POST arbitrary rows to `/rest/v1/app_errors` from a browser with
the public publishable key. Consequences: the admin error console
(`website/admin.html:4347`, `:4522`) can be flooded or fed attacker-chosen text
with no tenant attribution the admin can trust, which is both a denial of the
console and a log-injection surface into a page the owner reads to decide what
is broken.

**Smallest fix.** Tighten the check to the caller's own company and user —
`WITH CHECK (company_id = current_company_id() and user_id = auth.uid())` — and
cap inserts per company per hour the way `lead-intake` already does (20/hour).

---

### A3 — `anon` can read the `companies` columns `authenticated` was deliberately denied — **P2**

**Live.** `has_column_privilege('anon','public.companies', …, 'SELECT')` is
`true` for `leads_token`, `stripe_customer_id` and `admin_notes`.
`has_column_privilege('authenticated', …, 'leads_token','SELECT')` is `false`.

The careful column-grant work that keeps a signed-in owner away from Stripe
identifiers and the leads token was never applied to `anon`, which still holds
the blanket table-level `SELECT`. The only thing between an unauthenticated
caller and those columns is RLS, and the project has already lost a column
grant once (`column-grants-go-stale`). `leads_token` is a bearer credential:
whoever holds it can post leads into that company.

**Currently contained.** My anon sweep (below) read **0 of 13** rows from
`companies` — `companies_read` is `id = current_company_id()`, which is NULL for
`anon`, and `companies_platform_admin_read` is `is_platform_admin()`, false for
`anon`. So nothing leaks today. It is a single-policy-mistake away from leaking.

**Smallest fix.** `revoke select on public.companies from anon;` (nothing
unauthenticated reads `companies` through PostgREST — `lead-intake` and
`quote-view` read it with the service role), or at minimum revoke the same five
columns that `authenticated` is already denied.

---

### A4 — `admin_second_factor_ok()` is satisfied by *not having* a second factor — **P2**

**Live body** (`SECURITY DEFINER`, `STABLE`):

```
select
    not exists (select 1 from auth.mfa_factors f
                 where f.user_id = auth.uid() and f.status = 'verified')
    or coalesce((select s.aal::text = 'aal2' from auth.sessions s
                  where s.id = nullif(auth.jwt() ->> 'session_id','')::uuid), false)
    or coalesce(auth.jwt() ->> 'aal','') = 'aal2';
```

The first disjunct makes the whole gate true for any admin account with no
verified factor. `is_platform_admin()` is `(profile flag AND the one hard-coded
email) AND admin_second_factor_ok()`, and it is the gate on reading every
company (`companies_platform_admin_read`), the audit log, `auth_events`,
`app_errors`, and on `admin_remove_company`, `admin-special`, `invite-company`
and `admin-mail-send`.

**Enforced today.** `auth.mfa_factors` holds exactly 1 row, status `verified`,
and it belongs to the platform-admin profile. So the first disjunct is false for
that account and `aal2` is genuinely required right now.

**Why it is still a finding.** The protection is "a factor happens to be
enrolled", not "a factor is required". Unenrol it — or lose it and re-enrol
later — and the second factor silently becomes nothing, with no error anywhere.
For an account that can read all 13 companies' data, remove a company, and email
every client, that is the wrong failure direction.

**Smallest fix.** Drop the first disjunct and require `aal2` unconditionally for
the admin account, so a missing factor locks the console rather than opening it.

*(Note for whoever re-checks this: `select admin_second_factor_ok()` run as
`postgres` returns **true** vacuously, because `auth.uid()` is NULL and the
`not exists` is trivially satisfied. That is a probe that cannot fail. The
evidence that matters is the `auth.mfa_factors` row count for the admin profile.)*

---

### A5 — `quote-map`'s "this is what protects the money" gate is a public string — **P2**

`supabase/functions/quote-map/index.ts:203-205`:

```
(req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
return header === anon || url.searchParams.get("apikey") === anon;
```

That boolean is `paidAllowed`, and it is the only thing gating
`GOOGLE_MAPS_TILES_KEY` and `MAPBOX_TOKEN` (`:220`, `:231`). The value it
compares against is the publishable key, which is served to every visitor in
`website/config.js:24`. So presenting it is free.

The function is `verify_jwt = false` (correctly — homeowners hold no JWT), and
its own in-memory IP limiter is documented at `:265-273` as measured and
ineffective ("600 requests fired at the deployed function produced not one
refusal, because Supabase spreads them across so many isolates"). The comment
at `:271` says `paidProvidersAllowed` "is NOT what protects the money —
`paidProvidersAllowed` below is". It isn't.

**Who and how.** Anyone who views the page, copies the key, and loops
`?tile=…`, on someone else's Google/Mapbox bill. No data exposure.

**Severity depends on an unread value** — see **SUSPECTED S1**: I cannot read
function secrets, so I do not know whether those two keys are set. If they are
unset, today's exposure is compute only.

**Smallest fix.** Gate the paid providers on something the page cannot hand out
— a short-lived token minted by `quote-view` for that quote — or move the paid
tile fetch behind a per-company daily cap stored in the database rather than in
isolate memory.

---

### A6 — Two `auth.uid() is null` escape hatches of exactly the shape this project has been bitten by — **P2 (latent)**

I grepped all 241 live function bodies for `uid() is null`. 24 matched. All but
three are the safe direction (`is null → raise`). The exceptions:

| Function | Shape | Reachable? |
|---|---|---|
| `protect_billing_columns` (trigger on `companies`) | `if auth.uid() is null then return new; end if;` → **billing columns writable** | No: `anon` holds no `INSERT`/`UPDATE` on `companies`, and both `UPDATE` policies require `current_company_id()`. |
| `protect_platform_admin_flag` (trigger on `profiles`) | `if auth.uid() is not null and not is_platform_admin() then raise` → **`is_platform_admin` writable when uid is null** | No: both `profiles` `UPDATE` policies require `current_company_id()`, NULL for `anon`. |
| `hold_line_item_takeoff_identity` (trigger on `estimate_line_items`) | `if auth.uid() is null then return new;` | No: no `anon`-satisfiable `UPDATE` policy. |

`admin_mark_invited` has the same shape but gets it **right** — it falls through
to `if not public.is_service_role() then raise`, and `is_service_role()` reads
`request.jwt.claims ->> 'role' = 'service_role'`, which a user JWT cannot carry.

**Why still a finding.** Each of these is "safe because of a grant that is
currently absent". Supabase re-grants `anon` on new objects by default in this
project's experience, and a single `grant all on public.companies to anon` in a
future patch converts the first row into a billing bypass with no error.

**Smallest fix.** Replace `auth.uid() is null` with
`public.is_service_role()` in all three, so the hatch names the role it means
instead of a condition `anon` also satisfies.

---

### A7 — `jobs.quote_token` has no unique constraint — **P3**

`quote_token` defaults to `gen_random_uuid()` and the only index is
`jobs_quote_token_idx` — a plain btree, not unique. Live data is clean (45 jobs,
45 non-null tokens, 45 distinct, 0 duplicates).

The token is the entire authorisation for the CUSTOMER audience, and both
`quote-view` (`:1128`) and `create-payment-link` (`:586`) look it up with
`.eq("quote_token", …).maybeSingle()`. Two rows sharing a token would make
`maybeSingle()` error, so the failure is closed, not open — but
`sandbox_refresh_from(p_source, p_target)` exists to copy one company's rows to
another, and a copy that carried tokens across would be the way duplicates
arrive.

**Smallest fix.** `create unique index … on public.jobs (quote_token) where quote_token is not null;`

---

### A8 — Unauthenticated read of global `build_templates` — **P3**

My anon sweep found anon reads **10 of 11** rows of `build_templates`. Cause:
`build_templates_read` is `USING ((company_id IS NULL) OR (company_id = current_company_id()))`,
and 10 rows are stock templates with `company_id IS NULL`.

I checked the column list: fence geometry only (`panel_width_ft`,
`post_spacing_ft`, `picket_gap_in`, `wood_rail_count`, …). **No prices, no
costs, no customer or company data.** The one company-owned row stayed
invisible, which is the part that matters.

This is probably deliberate (the guest demo has no session). Flagged only so it
is a decision rather than an accident. If the demo does not need it, add
`and auth.uid() is not null`.

---

### A9 — Ten `mail_*` tables answer `42501 permission denied` to an unauthenticated caller instead of an empty list — **P3**

Discovered because it broke my own sweep. The `mail_*` policies call
`can_use_company_mail()`, those policies apply to roles `{public}`, and `anon`
does **not** hold `EXECUTE` on that function — so Postgres raises rather than
filtering.

This is the trap from `revoke-breaks-rls-policies`, landing in the harmless
direction: fail-closed, and `anon` has no business in company mail. Recorded
because an anonymous request to those endpoints returns a server error rather
than `[]`, which reads like an outage in logs. See **B2** for the systematic
check that found no `authenticated` instance of the same problem.

---

### A10 — Company-scoped but not job-scoped: job photos and job files — **P3**

`job_photos` policies (`read`/`insert`/`update`) are `company_id =
current_company_id()` with no `my_visible_job_sync_ids()` term, and the
`job-files` storage policies are `(storage.foldername(name))[1] = <caller's
company_id>` with the same gap. So any signed-in member of a company — CREW
included — can read every job's photos, surveys, signatures and final sign-offs
in that company, including jobs they are not assigned to.

Every sibling table (`change_orders`, `estimate_line_items`, `expenses`,
`fence_runs`, `job_steps`, `site_markers`, `punch_list_items`,
`attention_findings`, `follow_up_log`, `quote_reapprovals`) carries a
RESTRICTIVE `… only_visible_jobs` policy. These two do not. Likely an omission
rather than a decision; flagged as the inconsistency it is. Signatures are at
least write-once (`job_files_signatures_are_write_once`, RESTRICTIVE).

---

### A11 — Two views granted full DML to `anon` that nothing appears to use — **P3**

`platform_clients` and `admin_release_audience` both carry
`SELECT, INSERT, UPDATE, DELETE, TRUNCATE` for **both** `anon` and
`authenticated`. Every other view is `SELECT` to `authenticated` only.

`platform_clients` selects `admin_notes`, `stripe_customer_id`, `monthly_price`,
`billing_email` out of `companies`. It is `security_invoker=true`, so it is
fail-closed twice over: `anon` gets no rows (RLS) and `authenticated` lacks the
column grants it needs (**A3**), so an ordinary signed-in user gets *permission
denied*, not data. `admin.html` does not appear to read it — it uses
`rpc('admin_companies')` and `from('companies')` — so this looks like dead
surface.

**Smallest fix.** `revoke all on public.platform_clients, public.admin_release_audience from anon;`
and drop `platform_clients` if nothing reads it. Worth confirming the admin
console does not depend on it before dropping — see **S4**.

---

## 3. The four audiences

Probes ran as `set local role <role>` with `request.jwt.claims` carrying both
`sub` **and** `role` (the missing-role-claim trap from
`supabase-rls-impersonation`), all inside `begin; … rollback;`.

**Baseline as `postgres` — the positive control for every row below:**
45 jobs · 26 payment_records · 29 job_payments · 13 companies · 11 profiles ·
13 time_entries · 4 employees · 2 customers · 6,989 audit_log · 490 estimate_line_items.

| Probe | own co. | jobs | payments | companies | profiles | time_entries | employees | audit_log |
|---|---|---|---|---|---|---|---|---|
| MANAGER of company A (`aba5b097`) | 37 jobs | **37 / 45** | 24 / 26 | **1 / 13** | 3 / 11 | 12 / 13 | 2 / 4 | 3,619 / 6,989 |
| OWNER of company B (`ccb9b8cd`, lapsed) | 1 job | **0** | 0 | 1 / 13 | 1 / 11 | 0 | 0 | 6 |
| Orphan session (profile with `company_id IS NULL`) | — | 0 | 0 | 0 | 1 (own) | 0 | 0 | — |
| Ghost session (valid JWT shape, no profile row) | — | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `anon` | — | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

### OWNER reaches own company and nothing else — CONFIRMED
`jobs_other_co` was computed explicitly as `count(*) from jobs where company_id
<> <own>` and returned **0** for both the manager and the owner probe. The
manager sees 37 of 45 jobs and 1 of 13 companies — 8 jobs and 12 companies in
other tenants stayed invisible, so the probe had something to find.

### CUSTOMER (unauthenticated, holding a quote token) — CONFIRMED, by code path
There is no RLS route for this audience at all: `anon` reads 0 rows from `jobs`.
The entire surface is `quote-view` (`verify_jwt = false`), and it is correct:

- token shape validated before any lookup: `/^[0-9a-f-]{36}$/` (`:1118`), so a
  malformed token is a 400, not a query
- exact-match lookup `.eq("quote_token", token).maybeSingle()` (`:1128`) — one
  job, nothing adjacent; a v4 UUID is not brute-forceable
- the returned columns are an explicit whitelist (`JOB_COLUMNS`, `:63`) that
  excludes labour rates, margins, markup and `supplier_unit_price`
- exactly one write action exists, `"approve"` (`:1189`), and it is applied with
  `.is("quote_approved_at", null)` (`:1457`) so a replayed approval is a no-op
- file access is **time-limited**: `createSignedUrl(path, 3600)` for job files
  (`:473`) and company logos (`:497`)

`create-payment-link`'s homeowner door is the same shape and gets the important
part right: *"The amount comes from the job row, never from the request — a
homeowner picks whether to pay, not how much a deposit is"* (`:574-576`), and
the code matches — `depositFigures()` is computed from `qjob`, and there is an
over-charge check at `:382`.

### PLATFORM ADMIN — CONFIRMED pattern, with A4 attached
Every admin edge function asks `is_platform_admin()` **as the caller**, not with
the service role: `admin-special:117`, `admin-mail-send:196`,
`invite-company:166`. `invite-company:144` records that it used to read
`profiles.is_platform_admin` with the service role and was changed — that is the
right lesson, learned. `admin_remove_company` re-asks `is_platform_admin()`
inside the function and additionally refuses to remove the admin's own company.
The one gate is genuinely one gate; its weakness is A4, not its wiring.

### CREW — **NOT TESTED. This is the audit's biggest hole.**
`select count(*) from profiles where role = 'CREW'` is **0**. There is no CREW
account in the live database, so I could not run a single CREW probe, and I will
not dress up code reading as a test. What I can say from live objects:

- `has_permission('CREW', …)` grants exactly `RECORD_FIELD_WORK` — so
  `SEE_MONEY`, `SEE_PAY`, `EDIT_JOBS`, `APPROVE_TIME` are all false
- the money gates are RESTRICTIVE, so they AND rather than OR:
  `job_payments_money_hidden_from_crew` (`USING has_permission('SEE_MONEY')`),
  `payment_records_read` (`company_id = … AND has_permission('SEE_MONEY')`),
  `attention_findings_money_hidden_from_crew`
- own-shift scoping is `time_entries_crew`'s
  `sees_all_jobs() OR has_permission('APPROVE_TIME') OR is_my_shift(employee_sync_id)`,
  and `is_my_shift` resolves through `employees.profile_id = auth.uid()`
- own-pay scoping is `employees_read`:
  `company_id = current_company_id() AND (has_permission('SEE_PAY') OR profile_id = auth.uid())`
- `my_employee_sync_ids()` additionally requires `is_active` and
  `deleted_at is null`, so a deactivated crew member loses job visibility

That reads correct. It is **unverified**. The check that would settle it is in
**S2**.

### The four crew views run with RLS bypassed — worth knowing
`jobs_crew`, `time_entries_crew`, `material_items_crew`,
`estimate_line_items_crew` and `change_orders_crew` are owned by `postgres`,
and none has `security_invoker=true` (`jobs_crew` and `time_entries_crew` carry
only `security_barrier=true`; the other three carry `security_invoker=false`
explicitly). Since no table has `relforcerowsecurity`, these views execute as
the table owner and **RLS on the underlying tables does not apply**. The view's
own `WHERE` is the only filter.

I read all five `pg_get_viewdef` bodies. Every one begins
`company_id = current_company_id() AND NOT company_is_suspended()`, and
`jobs_crew` additionally excludes `is_test_fixture`. So the filtering is there —
but it is load-bearing in a way a reader may not expect, and
`create-or-replace-view-clears-options` is a live hazard here: a `CREATE OR
REPLACE VIEW` on any of them that drops the `company_id` term removes tenant
isolation outright, with RLS no longer behind it. Probed as the company-B owner,
all four returned 0 rows. **P3, documentation/guard rather than a defect.**

### Boundaries tested

| Boundary | Result |
|---|---|
| Cross-company read | **0 rows** from any other tenant, for both tenant probes |
| Anonymous read | 42 tables swept; rows visible in **2** (`app_releases` 201, `build_templates` 10 — A8) |
| Anonymous write | **refused** (`42501`, RLS violation) |
| Unauthorized write (`anon` → `app_errors`) | refused; cross-tenant `authenticated` → **accepted** (A2) |
| Suspended / lapsed company | **CONFIRMED locked out.** Company B is not flagged `suspended` (0 companies are) but `company_allowed()` returns false for it — the probe showed `company_is_suspended() = true` and the owner saw **0 of their own 1 job**, 0 settings, 0 payments. The RESTRICTIVE `*_not_suspended` policies are doing real work. |
| Expired / unknown session | **CONFIRMED.** Valid-shaped JWT with no `profiles` row: 0 rows everywhere, `has_permission('SEE_MONEY') = false`. |
| Company removed | **NOT TESTED** — 0 removed companies live. `company_allowed()`'s first clause is `c.deleted_at is null`, so the lockout is written; no fixture to prove it. Note `companies_read` has no removal term, so a removed company's owner can still read their own `companies` row. |

**One soft spot worth naming:** the orphan probe (a `SALES` profile with
`company_id IS NULL`) returned `has_permission('SEE_MONEY') = true`.
`has_permission` is purely role-based and asks nothing about a company. It is
harmless today because every table's permissive policy *also* requires
`company_id = current_company_id()`, which is NULL. But every RESTRICTIVE
money gate (`job_payments_money_hidden_from_crew`,
`attention_findings_money_hidden_from_crew`,
`payment_records_write_needs_request_payment`) is `has_permission(...)` **alone**
— they pass for this caller and rely entirely on a sibling permissive policy to
scope the rows. That is a correct-by-collaboration design, which is the kind
that breaks when someone adds a table and writes only the restrictive half.

---

## 4. The named traps, each checked

### `auth.uid()` is null for `anon` too
Grepped all 173 live policies and all 241 live function bodies. **No policy**
has the shape (`0` policies contain `uid() is null`, `0` have `USING (true)`,
`0` have `WITH CHECK (true)`). Three function bodies do — **A6**. One function
(`admin_mark_invited`) has the shape and defends it correctly with
`is_service_role()`.

### A policy function whose EXECUTE was revoked makes its tables 401
Done systematically: I extracted every `public` function named inside any policy
expression (regex `\y<name>\s*\(` against `qual || with_check`) and checked
`has_function_privilege` for both roles. **11 functions are named in policies.
All 11 are executable by `authenticated`.** So no table 401s for a signed-in
user. Five are *not* executable by `anon` (`can_use_company_mail`, `is_my_shift`,
`my_employee_sync_ids`, `my_visible_job_sync_ids`, `sees_all_jobs`) — four of
those sit only in `{authenticated}`-scoped policies, which Postgres skips for
`anon`; `can_use_company_mail` sits in `{public}` policies and therefore raises
(**A9**).

### Edge functions and the gateway JWT
All 34 functions are declared in `supabase/config.toml`; **none is left
undeclared**, so none can inherit whatever flag the last deploy carried. Six are
`verify_jwt = true`, 28 are `false`. Every `false` function has its own gate,
and I checked each:

| Door | Functions | Gate, verified in code |
|---|---|---|
| Processor signature | `stripe-webhook`, `square-webhook`, `resend-inbound` | HMAC/svix over the **raw** body, constant-time, unset secret refuses everything |
| Shared trigger secret | `notify-job-change`, `notify-device-displaced`, `send-welcome-email`, `send-signup-email`, `quote-approval-email`, `payment-receipt`, `mail-sync` | `x-fenceflow-trigger` compared in constant time; unset → refuse (`:82-89`, `:89-95`, `:754-760`) |
| Caller's own JWT, checked in code | `price-job`, `invite-crew`, `square-oauth`, `stripe-connect`, `mail-connect`, `mail-message`, `mail-send` | `getUser(jwt)` on a client built from the caller's own header, then role/permission/`can_use_company_mail()` |
| Quote token | `quote-view`, `create-payment-link` (door two) | UUID-shaped token, exact match, amount from the row |
| Leads token | `lead-intake` | token shape → `company_allowed` (NULL handled explicitly, `:57-75`) → field caps → **20 leads/company/hour** flood cap (`:131-137`) |
| Genuinely open, by design | `apk-proxy`, `quote-map`, `guest-trial` | see below |

`verify_jwt = false` functions doing something privileged **without** their own
token check: **none found.** The three deliberately-open ones:

- **`apk-proxy`** — not an open proxy. `f` must match
  `/^fenceflow-\d+-[a-f0-9]+\.apk$/` and is appended to a hard-coded storage
  prefix. No traversal, no arbitrary host. Serves a file that is public anyway.
- **`guest-trial`** — fails closed without `GUEST_TRIAL_PEPPER` (`:89`), stores
  `sha256(pepper || device_id)` and never the identifier, and can only claim or
  read one device's demo.
- **`quote-map`** — the one real problem, **A5**.

### Payment webhooks: signature + replay
**Stripe.** `STRIPE_WEBHOOK_SECRET` unset → `500`, refuse (`:874-879`, with the
comment recording that an undefined secret once became the literal HMAC key).
Signature verified over the raw body; all `v1` signatures compared with a
per-byte XOR and **no early exit** (`:89-93`). Live secret tried first, optional
test secret only on live failure, and one identical refusal for both so the
caller learns nothing (`:917-923`).

**Replayed `payment_succeeded` does not record a second payment** — traced:

- `payment_records` is written by `_shared/record-payment.ts:161` as an
  **upsert keyed on the processor's own id**, so a replay re-upserts one row
- `job_payments` is written lookup-then-insert on
  `(processor, external_id)` (`:467-470`), backed by a live **unique partial
  index** `job_payments_processor_external_uidx ON (processor, external_id)
  WHERE external_id IS NOT NULL AND external_id <> ''` — verified in
  `pg_indexes`. So even a race between two concurrent first-deliveries loses
  one to a unique violation, which throws → 500 → Stripe retries → the retry
  finds the row.
- the discriminator is the **payment intent**, not the session (`:551`), so a
  redelivery of the same session is a no-op while a genuinely different intent
  is recorded as its own payment instead of silently swallowed
- ordering is booked-first-then-flipped (`:589` and the comment above it), so a
  failed booking does not leave a row reading "paid" that the retry skips

**Square.** Same shape: `SQUARE_WEBHOOK_SIGNATURE_KEY` + `SQUARE_WEBHOOK_URL`,
both required, constant-time compare, `400` on failure (`:212-224`), and "never
overwrite a request that already cleared" (`:466`).

**Resend inbound.** svix signature over the exact bytes, `401` for unsigned, and
idempotent on `svix-id` via `mail_inbound_events` (`:593-603`).

This is the strongest area of the backend. I found nothing to fix here.

### Service-role keys in published artefacts
**None found.**

- `website/config.js:22-26` carries `SUPABASE_URL` and a
  `sb_publishable_…` key. Publishable, correct.
- `scripts/build-dev-site.mjs:122` actively refuses a secret-shaped key
  (`/service_role|^eyJ/` or `sb_secret`) and refuses to build inside
  `website/`, so generated output cannot be scanned as source.
- No `eyJ…` or `sb_secret` literal anywhere in `website/`, `app/src/main/` or
  `scripts/`. The only JWT-shaped literals in the tree are synthetic fixtures in
  two unit tests (`app/src/test/java/com/fenceestimator/app/cloud/CrashReporterTest.kt:199`
  and `:224`, `ShownErrorTest.kt:29`) — test strings, not credentials.
- `scripts/prune-releases.mjs:24` and `scripts/seed-dev.mjs` read
  `SUPABASE_SERVICE_ROLE_KEY` from the environment. Correct; neither is served.
- `scripts/post-release-watch.mjs:87` greps its own output for key-shaped
  strings before printing. Good hygiene.

### PostgREST's silent 1000-row cap on security-relevant reads
The crew allow-list is read correctly: `job_assignments` and
`job_access_requests` both go through `pagedById<…>()`
(`app/src/main/java/com/fenceestimator/app/cloud/JobAccess.kt:394`, `:412`).
The server-side membership computation
(`my_visible_job_sync_ids()`, `my_employee_sync_ids()`, `sees_all_jobs()`) runs
inside Postgres as `SETOF`, where no PostgREST cap exists at all — so the
allow-list that actually decides access is never truncated. The admin console
pages `audit_log` and `app_errors` (`admin.html:3266`, `:4351`, `:4972`) and
`.limit()`s the rest. **No security-relevant unpaged read found.** This is the
section I am least confident in: see **B4**.

---

## 5. Storage

| Bucket | Public | Cross-company read | Notes |
|---|---|---|---|
| `job-files` | no | **blocked** — `(storage.foldername(name))[1] = <caller's company_id>` | 25 MB cap, any MIME. Not job-scoped (**A10**). Signatures and final sign-offs are write-once via a RESTRICTIVE policy. |
| `company-logos` | no | **blocked** — same folder-prefix rule; write/delete additionally `role = 'OWNER'` | 20 MB, images only |
| `mail-files` | no | **no SELECT policy at all** | Only an INSERT policy, and a tight one (4 path segments, company, `outgoing`, caller's own uid, `can_use_company_mail()`). Reads happen only through `mail-message`, which mints a **60-second** signed URL (`_shared/mail/limits.ts:110`). Correct. |
| `releases` | **yes** | n/a | `releases_public_read USING (bucket_id = 'releases')` for `{public}`. Intended — the APK. **Anything else dropped in this bucket is world-readable and enumerable**, which is a P3 footgun worth a note on the bucket. |

**Can an unauthenticated URL be guessed or enumerated?** Not for the three
private buckets: they are not public, so an unauthenticated object URL is
rejected regardless of the path, and the only unauthenticated reads are Supabase
signed URLs, which are HMAC'd server-side and cannot be forged.
**Are signed URLs time-limited?** Yes, everywhere I found one: 3600 s for quote
attachments and logos (`quote-view:473`, `:497`), 60 s for mail attachments.
`releases` needs no signature and has none.

---

## 6. SUSPECTED — real risks I could not safely settle, and the exact check for each

- **S1 — are `GOOGLE_MAPS_TILES_KEY` and `MAPBOX_TOKEN` set on `quote-map`?**
  Decides whether **A5** is "someone can waste our compute" or "someone can run
  up a Google bill". **Check:** Supabase dashboard → Edge Functions → Secrets,
  or `supabase secrets list`. I cannot read secrets and did not try.

- **S2 — does CREW isolation hold in practice?** There is no CREW profile live,
  so §3's CREW row is code reading, not a test. **Check:** create a CREW account
  in a sandbox company with one assigned job, then run as that user:
  `select count(*) from payment_records` (expect 0), `from job_payments`
  (expect 0), `from employees` (expect 1 — their own row only),
  `from time_entries_crew` (expect only their own shifts),
  `from jobs_crew` (expect 1), and `select has_permission('SEE_MONEY')`
  (expect false). Include a second crew member's shift as the positive control,
  so a zero means "filtered" and not "nothing there".

- **S3 — does a removed company actually lose access?** 0 companies are
  removed, so the `deleted_at` lockout in `company_allowed()` is untested.
  **Check:** in a sandbox, `admin_remove_company(<sandbox id>)`, then probe as
  that company's owner and confirm `company_is_suspended() = true` and 0 rows;
  then `admin_restore_company` and confirm access returns.

- **S4 — does the admin console depend on `platform_clients`?** My grep of
  `admin.html` found no read of it, but the file is ~5,200 lines and I grepped
  rather than read it end to end. **Check:** `grep -n platform_clients website/`
  across the whole tree including any generated `dist/`, before revoking or
  dropping it per **A11**.

- **S5 — is the live deployment of each edge function the committed source?**
  I read the repo's `.ts` files and the repo's `config.toml`. Per
  `deployed-timestamp-lies-both-ways`, that is not proof of what is deployed —
  most of §4's webhook and gate findings rest on it. **Check:** download each
  function (`supabase functions download <name>`) and diff against the tree,
  at least for `stripe-webhook`, `square-webhook`, `quote-view`,
  `create-payment-link` and `quote-map`.

- **S6 — do the `verify_jwt` flags in `config.toml` match the gateway?** Same
  problem: the file pins intent, not state. **Check:** for each function,
  `curl -X POST <url>` with no `Authorization` header and confirm the response
  comes from the function (its own 401/400 body) rather than the gateway's
  `{"message":"Missing authorization header"}`. Expect the gateway's message for
  exactly the six `verify_jwt = true` functions.

- **S7 — concurrency on the `app_errors` and lead-intake caps.** `lead-intake`'s
  flood cap is count-then-insert with no lock, so N concurrent posts can all
  pass the 20/hour check. Low harm (draft leads), but it is the same
  lookup-then-write shape the Stripe path defends with a unique index.
  **Check:** fire 50 concurrent `lead-intake` posts at a sandbox company and
  count the rows created.

---

## 7. How I know each check had teeth

Four of this project's past security proofs were voided by a fixture that could
not fail. For each section, the control that could have failed:

| Section | Positive control |
|---|---|
| Cross-company isolation | Baseline as `postgres` sees 45 jobs / 13 companies / 26 payments; the manager probe returned 37 / 1 / 24 and the owner-B probe 0 / 1 / 0. **8 jobs and 12 companies existed and stayed invisible**, so the probe was measuring filtering, not emptiness. |
| Anonymous read sweep | 42 tables swept, **36 of them hold rows**, and the sweep **did return rows for 2** (`app_releases` 201, `build_templates` 10). A sweep that can report 201 is not a sweep that returns 0 by construction. The 6 empty tables are named in the output and prove nothing. |
| Anonymous / unauthorized write | Paired probes on the same table: `anon` → refused with `42501`, company-B user → **accepted**. One refusal and one acceptance from one statement, so neither outcome is the harness. |
| Session handling | `anon`, orphan-profile and ghost-JWT probes are three different failure modes and returned three different fingerprints (`anon` read 201 `app_releases`; orphan read its own 1 `profiles` row and `has_permission = true`; ghost read 0 and `has_permission = false`). A probe that could not distinguish them would have returned one shape. |
| Suspended-company lockout | The owner of company B **owns a job** (confirmed as `postgres`: 1 job in `ccb9b8cd`) and could not see it. A fixture with no data would have proved nothing; this one had exactly one row to lose. |
| `auth.uid() is null` grep | The pattern matched **24 live function bodies**, three in the dangerous direction — so the grep was not matching nothing. I also confirmed it finds the *safe* direction (21 `is null → raise` cases), which is how I know it was reading real bodies and not comments: the query slices `pg_proc.prosrc` from the live catalog, not the repo. |
| Policy-function EXECUTE audit | The query found a **real asymmetry** — 5 of 11 functions not executable by `anon` — before concluding all 11 are executable by `authenticated`. A check that returns "all fine" for both roles cannot distinguish; this one did. |
| `app_errors` / mail `42501` | Not designed; the mail failure **broke my own sweep** and had to be diagnosed. An unplanned failure is the strongest evidence a probe was live. |
| Webhook idempotency | Not a claim from a comment: the unique partial index `job_payments_processor_external_uidx` was read out of `pg_indexes`, which is what turns "lookup then insert" from a race into a safe retry. |
| `admin_second_factor_ok()` | **This one nearly fooled me.** Called as `postgres` it returns `true` vacuously (`auth.uid()` is NULL, so `not exists` holds). I discarded that result and used the `auth.mfa_factors` row count for the admin profile instead. Flagged in A4 so the next reader does not repeat it. |

Where I had no control, I said so rather than reporting clean: CREW (**S2**),
removed company (**S3**), deployed-vs-committed functions (**S5**), gateway
flags (**S6**).

---

## 8. Process findings

- **B5 — the migration ledger is not evidence.** 153 root `.sql` files absent
  from `schema_migrations`, most ledger rows "recorded without running", and at
  least two unrecorded files demonstrably applied. Anyone auditing this schema
  from the repo will be wrong in both directions. Either make
  `scripts/apply-migrations.mjs` the only route and backfill honestly, or delete
  the ledger so it cannot be mistaken for truth.
- **B2** (policy-function EXECUTE) and **B4** (the 1000-row cap) are both
  one-query checks against the live database. They belong in
  `scripts/schema-fingerprint.mjs`, which already reads grants for
  `anon`/`authenticated`/`service_role` (`:113`) — adding `TRUNCATE` to what it
  asserts would have caught **A1**.
- `restore_deleted` is the schema's one `SECURITY INVOKER` function and relies
  on RLS to scope its `UPDATE`s. That is correct, but it returns
  `{"restored": 0}` when RLS filters everything out, which is the
  empty-answer-reads-as-good-news shape: a CREW member tapping Restore gets
  silence, not a refusal. P3.

---

## 9. Priority order for launch

1. **A1** — revoke `TRUNCATE` from `anon` and `authenticated`. One statement,
   removes the only RLS-exempt destructive privilege in the schema.
2. **A3** — revoke `SELECT` on `companies` from `anon`. One statement, closes
   the gap between the column work already done for `authenticated` and the
   blanket grant `anon` still holds over `leads_token` and the Stripe ids.
3. **A4** — make the admin second factor required rather than incidental.
4. **A2** — scope and cap `app_errors_insert`.
5. **A5** — re-gate `quote-map`'s paid providers on something not printed in
   `website/config.js`. Settle **S1** first; if neither key is set, this can
   wait until one is.
6. **S2** — stand up a CREW fixture and actually test the crew boundary. It is
   a quarter of the product's permission model and it is currently unmeasured.
7. **S5 / S6** — diff deployed functions and probe the gateway flags, so the
   webhook and door findings in §4 rest on what is running rather than on what
   is committed.
8. **A6, A7, A10, A11** — the latent ones, each a one-line change.

---

## Appendix — what I did not look at

Phase 7 scope was the backend, so outside it entirely: the Android app's local
data at rest, keystore and signing, WebView configuration, TLS/certificate
pinning, dependency CVEs, the GitHub Actions workflows' own secret handling
(beyond noting that `follow-ups.yml` and `mail-sync.yml` send a trigger secret),
Supabase Auth settings (password policy, session lifetime, email-OTP rate
limits), Postgres roles other than `anon`/`authenticated`/`service_role`,
`pg_cron` jobs, Realtime channel authorisation, and the `dev` schema under
`supabase/dev/`. Realtime deserves its own pass: `RealtimeWatcher.kt:256`
subscribes to `job_assignments` and `job_access_requests`, and Realtime
authorisation is configured separately from table RLS.

---

## Addendum — A12, A13 and A14, found after this audit was written

### A12 — The three privileged pages fetched their auth client from a third party — **P1, now FIXED**

Found on 25 Nov 2026 while measuring page load, not by this audit. It was
outside Phase 7's scope because Phase 7 looked at the backend, and this is on
the client — which is exactly why it had not been seen.

`dashboard.html`, `admin.html` and `welcome.html` each carried:

```js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';
```

Measured in a real browser against the live site: that line issued **seventeen
further requests** to that CDN, and the packages underneath were resolved from
**semver ranges** in the manifest, so the version pinned in our source was
decorative:

| our source says | the browser actually ran |
|---|---|
| `supabase-js@2.39.0` | `gotrue-js@2.119.2` (manifest `^2.56.0`) |
| | `postgrest-js@1.21.4` (manifest `^1.8.6`) |
| | `realtime-js@2.119.2`, `storage-js@2.119.2`, `functions-js@2.119.2` |
| | plus `tslib`, `phoenix`, `iceberg-js`, `node/buffer.mjs` |

Two separate problems:

- **Integrity.** The code that holds the session token and performs every
  database read arrived at run time from a host nobody here controls, with no
  subresource integrity — a module graph cannot carry an SRI hash — and with
  floating versions beneath it. It could change with no commit, no deploy and
  no notice. The three pages affected are the owner's office, the platform
  admin console and signup/checkout.
- **Availability.** If that host is slow, blocked by a network, or down, then
  nobody signs in, nobody is paid and nobody subscribes. A single point of
  failure outside the project, with no status page anyone here watches.

**Fixed in `11bca98`.** Vendored with esbuild into one self-contained file, the
way this site already vendors DOMPurify and three.js. npm resolves exactly the
versions that CDN serves today — checked package by package — so this freezes
what was already running rather than upgrading it, and there is no behaviour
change to re-test. Verified before wiring in: the bundle and the npm module,
driven side by side against the live project, agreed on all seven observations,
including `PGRST205` for a table that does not exist as the positive control.
`tests/a233` is now a gate on the Pages deploy path.

**One thing this audit should record in the other direction.** The first
version of that check also accused the pdf.js loader on the same page. It was
wrong: those two URLs each carry a pinned SHA-384, and `ppPdfFetchVerified`
refuses bytes that do not hash to it before any of them runs — hand-written
subresource integrity, because a dynamic import cannot carry the attribute.
That path was **better defended than the auth client was**. The rule the test
now enforces is "no third-party code runs unverified", not "no third-party
URL".

### What A12 says about the rest of this audit

The audit's scope note said the Android app's dependency surface was not
examined. A12 is the same class of gap on the web client, and it was found by
accident. **Neither surface has had a dependency review**, and nothing in this
document should be read as covering one. The app loads nothing from a CDN
(checked), but its Gradle dependency tree has not been looked at for known
vulnerabilities.

### A13 — Company mail is all-or-nothing, so a manager can open `billing@` — **P1, NOT fixed, and the fix has an order**

Found on 25 Nov 2026 by checking a launch-list row rather than reading it. Not
in this audit's findings because Phase 7 looked at cross-company isolation —
whether company A can reach company B — and this is *within* one company.

The read policy on the mailbox table carries no per-account clause:

```sql
create policy mail_accounts_read on public.mail_accounts
    for select to authenticated
    using (company_id = (select public.current_company_id())
           and (select public.can_use_company_mail()));
```

`can_use_company_mail()` is true for a non-CREW member of an allowed company
who holds `SEE_MONEY` and is **OWNER, or has `mail_access.allowed`, or is
MANAGER with no `mail_access` row**. So by default every manager passes it, and
once past it they can read every mailbox the company has. `loadAccountAsCaller()`
does check the account through the caller's own client first — so RLS really is
consulted — but RLS is the policy above, and it says yes to all of them.

In plain terms: **a manager can open, read and send from `billing@`**, and
nothing in the product distinguishes that mailbox from any other.

The refinement exists and is called by nothing:
`supabase_m2_mail_drafts_and_mailbox_access.sql` creates
`public.mail_account_access` and `public.can_use_mailbox(uuid)`. Grepped across
`supabase/functions`, `website`, `app/src/main` and `scripts`: **zero callers**.
The table has no writer either, so there is no way to grant or deny per-mailbox
access even if the function were called.

**Why this is not fixed here, and why the order matters more than the fix.**
Adding the call first looks like tightening a gate and is in fact a
company-wide mail outage. `supabase/functions/_shared/mail/caller.ts:177`
refuses on error as well as on a false answer — which is correct, and is the
reason an unknown function is fatal rather than permissive:

```ts
const { data: allowed, error } = await userClient.rpc("can_use_company_mail");
if (error) throw new MailError("server_error");
if (allowed !== true) throw new MailError("mail_forbidden");
```

A deploy that ships a `can_use_mailbox` caller before the migration is applied
therefore takes company mail down for every user, in the name of security,
which is the hardest kind of change to get reverted quickly. And
`supabase_m2` is **not in `supabase/dev/apply-order.txt`**, so a rebuild from
the order file would not create the function either.

The order is: place it in the order file; apply it; confirm the function exists
in the live database; then deploy a caller; then build the UI that writes
`mail_account_access`, because a gate with no way to grant access is an outage
with extra steps. Applying SQL and deploying functions are both the owner's.

`tests/a236-a-caller-never-precedes-its-function.test.mjs` holds that ordering:
it fails if any source file calls `can_use_mailbox` while the migration is
unplaced, and it prints the current state on a green run so "13 passed" is not
read as "the gap is closed". Watched failing with a caller planted, and passing
again once the migration was placed.

**What this says about the audit's scope, in the same spirit as A12 below:**
Phase 7 asked whether one company can reach another's data and answered it
thoroughly. It did not ask what one *colleague* can reach inside a company
beyond the role tables already checked. A13 is that question, found by
accident, which means the question has not been asked systematically.

### A14 — The dependency review: one untrusted-input path, unbounded — **P2, the bound is FIXED, the library bump is yours**

Launch item 56, done 26 November 2026. The item said *"neither the Gradle tree
nor the web client has had one"*, and the useful part of the answer turned out
not to be a list of version numbers.

**The inventory.** The release runtime classpath resolves to **189 modules**
(`gradlew app:dependencies --configuration releaseRuntimeClasspath`), from ~25
direct dependencies in `app/build.gradle.kts`, every one explicitly versioned
with no version catalog. The web client vendors exactly **three** libraries, in
`website/vendor/`: DOMPurify 3.4.15, three.js r144 and the Supabase bundle
(`supabase-js@2.39.0`, `gotrue-js@2.119.2`, `postgrest-js@1.21.4`,
`realtime-js@2.119.2`, `storage-js@2.119.2`).

**The question that mattered: where do untrusted bytes meet an old library?**
Not "which version is behind" — almost everything is behind something — but
which outdated parser a stranger's file actually reaches. There is one, and it
is in the app:

`InvoiceParser.extractText` parses a **supplier's invoice**, chosen from the
phone's file picker: a file from outside the company whose contents nobody here
chose. It goes through `pdfbox-android` **2.0.27.0** and, for anything signed or
encrypted, **Bouncy Castle 1.72** underneath it — and Bouncy Castle arrives for
exactly that reason and no other (`pdfbox-android` is its only path into the
tree). That call had **no size cap, no page cap and no timeout**, and
`CatalogViewModel.importPdf` caught `Exception` — which an `OutOfMemoryError`
is not. The known problems at those versions are allocation bombs and
infinite loops, so the one class of failure that was certain to arrive was the
one certain to get past the catch.

**The office, reading the same kind of file from the same kind of source, has
had all three bounds since the day its price-list import shipped:**
`PP_MAX_BYTES` (5 MB, under the comment *"a price list is kilobytes; this is
for the wrong file"*), `PP_PDF_MAX_PAGES` (40), `PP_MAX_ROWS` (3000), and
separate refusals for locked / broken / too-long. One half of the product
bounded it and the other did not.

**FIXED, with the office's own numbers rather than new ones.** A streaming byte
cap (not a check on the size the content provider reports — a provider may
report none, or lie), a page cap checked before the text is stripped, their own
two sentences so a size refusal is not reported as "that PDF could not be
read", and an `OutOfMemoryError` catch. `PdfImportIsBoundedTest`, 13 checks,
holds the two limits **equal to the office's**, because two halves of one
product bounding the same file at different numbers is its own kind of drift.

**WHAT IS STILL UNBOUNDED, said plainly:** the time spent inside a single page.
PDFBox's parse is blocking and not cancellable, so a `withTimeout` around it
would report a timeout the parse never honoured — a guard that only looks like
one. Bytes and pages bound the work in every case except a loop inside one
page; closing that means moving the parse to a thread this can abandon.

**THE LIBRARY BUMP IS THE OWNER'S, and here is why it is not done here.**

- **`pdfbox-android` has no newer release.** 2.0.27.0 is the latest published
  version of `com.tom-roush:pdfbox-android`; upstream looks dormant. There is
  nothing to upgrade to, which is why the input bound is the fix rather than a
  stopgap.
- **Bouncy Castle 1.72 is behind, and the path exists but is unverifiable
  here.** `bcprov-jdk15to18` and `bcpkix-jdk15to18` have releases well past
  1.72 (1.78.1, and later), so Gradle could force one over the version
  `pdfbox-android` pins. The reason I have not: PDFBox 2.0.x was built against
  1.72, and the only way to find out whether a forced newer Bouncy Castle
  still parses a real encrypted PDF is to run the import **on a device** —
  which this work has none of. A forced bump that quietly broke PDF import
  would be a worse outcome than the risk it closes, which is denial of service
  on a path that is now bounded anyway.
- Advisories consulted for 1.72: the fixes land in 1.73 (`CVE-2023-33201`,
  `CVE-2023-33202`) and 1.78 (`CVE-2024-29857`, `CVE-2024-30171`,
  `CVE-2024-34447`), plus an allocation advisory whose range covers 1.72.
  Their impact class on this path is denial of service, not code execution.

**The web client, checked and clear — and the scanner's severity was wrong.**
DOMPurify 3.4.15 carries two open advisories, which a scanner reports against
the version. Read properly, **neither is reachable here**:

| advisory | precondition, in its own words | FenceFlow |
|---|---|---|
| GHSA-cg2g-xh64-v4q7 | *"the application must enable `SAFE_FOR_TEMPLATES` and a DOM-returning mode"* | sets neither |
| GHSA-mrv2-3pqr-j5jr | `IN_PLACE` plus a hook that removes a parent or sibling | does not set `IN_PLACE` |

The strings `IN_PLACE`, `SAFE_FOR_TEMPLATES` and `RETURN_DOM` appear **nowhere**
in `website/` outside the vendored library, and there is exactly **one**
`sanitize()` call site in the whole product (`mail-render.mjs:294`), through
`purifyConfig()`. Both advisories are rated **Low, CVSS 2.3** on their own
pages — a search summary reported the first as "critical", which is the
library's worst case and not this application's. Upgrading to 3.4.17 is still
worth doing on its own merits and is not a launch blocker.

**And DOMPurify is not the only thing standing there**, which is what makes
this answer robust rather than a reading of one config object. The sanitized
HTML is rendered inside a frame carrying
`sandbox="allow-popups allow-popups-to-escape-sandbox"` — **no
`allow-scripts`**, so no script can run in it at all, bypass or no bypass —
under its own `Content-Security-Policy` beginning `default-src 'none'`.
`mailSandboxAttr()` is the one place that value is set, and
`tests/mail-render.test.mjs` greps the page for it. So a DOMPurify escape
would have to get past a frame that cannot execute script and a policy that
refuses every fetch. Three independent controls, each tested; this is the one
place in the product where a stranger's markup is rendered at all, and it is
the one place that looks like it was built for that.

three.js r144 is from 2022 and is used by `quote.html` alone, rendering the
contractor's own fence geometry (`build3D(q.runs)`) — not a stranger's input.
Its two known CVEs were both fixed before r144 and one has since been
withdrawn.

**Still unverified, and recorded as such:** `ktor` 3.0.1 is within the affected
range of a reported client-side cookie-domain issue fixed in 3.6.1. Whether it
is reachable depends on whether `supabase-kt` installs ktor's client cookie
storage; the app's own code installs no `HttpCookies` plugin, but the library's
internals were not read. Not a blocker, and named here rather than left as a
version number with no verdict.

**Not reviewed:** the transitive tree beyond the modules named above was
inventoried (189 modules) but not advisory-checked one by one. That is the
remaining work on item 56, and it is a different kind of task — a tool's job,
not an afternoon's reading.
