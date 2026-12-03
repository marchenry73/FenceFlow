# Go-live checklist

Written 24 November 2026, against build **950**. Ordered so that the things
that can stop a launch come before the things that merely improve it.

Every line is either **yours** (a decision, a credential, or a device I cannot
reach) or **done** with the evidence named. Nothing here is a guess; where
something is unverified it says so, because "unverified" and "fine" are not the
same thing.

Nothing in this work has been pushed or deployed.

---

## 0. The two questions that decide whether a launch is possible at all

Neither is a code problem and neither can be answered from the repository.

### 0.1 Is Stripe in live mode or test mode?

`website/welcome.html` and `website/dashboard.html` carry the **same** price
ids, and a comment in the repo calls them "the same test-mode price ids the
dashboard uses". Two possibilities, and they are very different:

- the secret is **live** and those ids are test → every checkout fails with
  "No such price", and **nobody can subscribe**;
- both are **test** → checkout works and **no real money has ever been
  collected**.

**How to settle it:** look at the prefix of `STRIPE_SECRET_KEY` in the Supabase
function secrets — `sk_live_` or `sk_test_`. Or fetch one price id with the live
key; a 404 confirms the mismatch.

Until this is answered, no other item on this list matters commercially.

### 0.2 The free month and Stripe's trial collide

`supabase_r75_first_month_free.sql` grants **30 days** free (`trial_ends_at =
now() + interval '30 days'`, plan `crew`, no Stripe customer).
`create-checkout-session/index.ts:335` separately sends
`subscription_data[trial_period_days]=14` for any company that never
subscribed.

So an owner who picks a plan on **day 1** of his free month is charged by
Stripe on **day 15** — sixteen days before the month you promised him free.

Three ways out, all yours:

1. set `trial_period_days` to the days remaining on the free month;
2. refuse checkout until the free month has ended;
3. accept it and say so plainly on the page.

The signup wording was rewritten to state the mechanism and promise no charge
date, so it does not paper over this — but it does not resolve it either.

---

## 1. Legal text a contractor is already signed up against

### 1.1 Terms clause 14 is a placeholder — **yours**

`website/terms.html:253` reads `State of **[STATE]**` and `:255`
`**[COUNTY, STATE]**`, unfilled in all three languages. Other companies are
already subscribed. A governing-law clause is a legal decision and I have not
invented one.

### 1.2 The shipped contract still says to replace itself — **yours**

`ContractTemplate.kt:121` is still the shipped default and contains
`[REPLACE THIS BLOCK BEFORE USING THIS CONTRACT]`. The code detects it and
warns; only you can type the terms.

### 1.3 The hero video still says FENCEFLOW — **yours**

`website/media/fenceflow-demo.mp4` is 61 seconds long, it is the hero of
`index.html`, and the wordmark in its top-left corner reads **FENCEFLOW** in
every frame. So does `fenceflow-demo.jpg`, the poster, which is what loads
before anyone presses play.

Commit 58df9f9 settled that the name is FenceFlowApp, and `tests/a217` pins it
across every page — but a217 reads text, and these words are pixels, so the
sweep went round them. It is the same legal question as 1.1 and 1.2: there is a
live USPTO application colliding on the shorter name, so which name the product
displays is not a styling choice.

Re-rendering it needs the source project, which is not in this repo, so this
one is yours. Nothing is blocked meanwhile: the share card that now appears
when the site is linked is generated separately and says FenceFlowApp, and
`tests/a239` pins the poster's hash so the day it is re-rendered the suite says
so and asks whether the video went with it.

### 1.4 Does `support@fenceflowapp.com` receive mail? — **yours**

It is the only contact on the homepage, in the privacy policy, in the terms, in
every crew invitation and in four billing refusals — and Pro at $349 advertises
"Priority support". `CHECK_LIST_2026-10-05.md:191` is the item that would prove
it and is still unticked. Send one line to it from an outside address and
confirm both that it lands and that a reply goes out.

---

## 2. SQL — r76, r77 and r78 are APPLIED

**Applied live on 3 December 2026, on March's instruction, in this order.**
Each carries its own self-test with positive controls in both directions, so a
clean result cannot come from a check that sees nothing; each runs inside
`begin/commit` and raises rather than half-applying. Every line of the
"verified after" column below is a separate live query run after the apply, not
the runner's exit code.

| order | file | what it closed | verified after, from the live database |
|---|---|---|---|
| 1 | `supabase_r76_revoke_truncate.sql` | `TRUNCATE` was granted to `anon` on **50 of 69** tables and to `authenticated` on 51 — `audit_log` among them, so the record would go with the event. RLS does not filter TRUNCATE. | anon **0**, authenticated **0**, service_role **69 of 69** (the positive control: the probe can still say yes) |
| 2 | `supabase_r77_anon_column_grants.sql` | `anon` read **five** `companies` columns `authenticated` is denied, one of them `leads_token` — a bearer credential that lets its holder post leads into that company | anon reads **30 of 35**, the same set as `authenticated`; `leads_token` closed, `name` still open, service_role still reads all 35 |
| 3 | `supabase_r78_trusted_backend_not_null_uid.sql` | Three triggers open for `auth.uid() is null`, which `anon` satisfies exactly as the backend does — billing columns, the platform-admin flag, held line-item identity | **0** of the three still test `auth.uid()` for null, **3** gate on `is_trusted_backend()`, **3** triggers still attached, and the predicate is true on a direct connection |

**r77 refused itself on the first attempt, and that is the useful part.** Its
original statement was a column-level `revoke select (admin_notes,
leads_token, ...) on companies from anon`. In Postgres a column-level revoke
does not cut through a **table-level** grant, and `anon` held one — so the
statement ran without error and changed nothing. Its own self-test raised and
the transaction rolled back:

```
ERROR: r77: anon still reads 5 column(s) authenticated is denied: ...
```

The file was rewritten to the shape `authenticated` already had — revoke the
table grant, then grant the thirty ordinary columns back — and `tests/a225`
now asserts the **mechanism** (no table-level grant for `anon`) and the
**other direction** (`anon` lost no column `authenticated` still reads), not
only the leak count. Both of those new checks were watched failing on a
mutated probe before being trusted.

The command, for the files still pending:

```powershell
node scripts/apply-migrations.mjs --apply --only <file> --yes
```

**Note on r78:** the obvious fix (`is_service_role()`) would make every
migration touching those three tables raise, because a direct connection
carries no JWT. r78 uses a predicate that admits the backend *and* a no-JWT
connection while refusing `anon`, verified under all three shapes.

Also still pending from before this work, and **not mine to decide**:
`supabase_a4_record_money_is_a_write_permission.sql`,
`supabase_a4_record_money_follows_the_ledger.sql`,
`supabase_a4_deposit_is_pinned_after_approval.sql`. The first is what makes
`RECORD_MONEY` real server-side — until it runs, the server is not enforcing it.

These were run after the apply and are green — 5, 7 and 7 checks, 0 failed:

```powershell
node tests/a223-truncate-is-not-granted.test.mjs
```
```powershell
node tests/a225-anon-reads-no-credential-columns.test.mjs
```
```powershell
node tests/a231-no-uid-null-escape-hatch.test.mjs
```

---

## 3. Deploy order — this one is not optional

**`price-job` deploys BEFORE any new phone build.** Both engines carry a
version stamp and the newer one wins, so shipping the phone first lets it
overwrite an older office. `price-job` carries a pricing change from this work
(the clamp in `applyJoinAdjustment`), so the order matters more than usual.

1. Deploy the edge functions — `price-job` first, then the rest.
2. Commit, then build, then publish. **Never commit between the build and the
   publish:** `versionCode` comes from the commit count, so a commit in between
   makes the APK and the release disagree.
3. Verify the APK you published is the one you built — its own
   `output-metadata.json` and its mtime, not the publish script's summary. A
   publish has silently shipped a stale APK here before.

---

## 4. What has been verified, and how

Not a claim of correctness — a list of what was actually run.

| area | state | evidence |
|---|---|---|
| Kotlin suite | **1716 tests, 0 failures, 1 skipped** | read from the 176 result XMLs, not the exit code (one run returned 127 and would have read as a pass). All 176 written within 0.08 s of each other by the run reported, because a loose staleness window would have accepted the previous run's files |
| Offline node suite | **317 of 317, 0 fail, 0 timeout** | `node scripts/run-offline-tests.mjs`, ~10 min, no credentials. Read from the runner's own summary line, which states its composition: 240 direct + 77 sandboxed, and 35 of 352 genuinely needing the world. This row said "235 of 235" for three cycles after the figure moved, which is why it now records where the number comes from: quote the line the runner prints, not a number |
| CI coverage | 19 → 235 files per push | `.github/workflows/tests.yml`, deliberately outside the deploy path |
| Pages deploy | green | the two gates that ran *after* the deploy now run before it |
| Pricing totals | 33 invariants | checked against arithmetic, not against the other engine |
| Material takeoff | 120 invariants | found a negative post count on a quote that parity was green on |
| Paging | 150 reads swept | nothing truncates at 1000; the catalog is the one to watch, 128 rows of headroom |
| Migration chain | 23 assertions | all 55 steps present and registered; a gap still crashes rather than wiping |
| Migration SQL | 21 assertions | agrees with the schema that shipped |

---

## 5. Known-unverified — do not read these as fine

- **Nothing executes a Room migration.** `exportSchema` is on now, so steps
  after v59 can be tested; v4–v58 never emitted a schema and that history is
  gone. `app/src/androidTest` has zero files.
- **The phone's Kotlin pricing engine** is not property-tested. The invariants
  hold for the server engine, which is the half node can call. Both got the
  same fix and the Kotlin compiles.
- **`suggestQuantities`** — where post counts meet unit prices — is untouched by
  the new tests. It is the next place I would look for a money bug.
- **71 live-database tests** were not run in this work.
- **`SECURITY_AUDIT.md` items A2 and A7** are the audit's claims, not my
  measurement. A1, A3, A4, A5 and A6 were verified; two were worse than
  reported.
- **No screen has been looked at on a real handset**, and the curved-fence tool
  is reachable for the first time and has never been used by anyone.
- **B2** — the empty money list on a second phone — still needs one occurrence.
  When it happens: close and reopen the app once (the reason uploads one launch
  late), and do not clear data or reinstall.

---

## 6. If something goes wrong

- **Nothing is pushed**, so the live site is untouched by all of this. The
  website deploys from `main` on push; a push *is* a production deploy.
- Every SQL file here runs in one transaction and raises rather than
  half-applying, so a failed apply leaves the database as it was.
- The signing key at `C:/keys/fenceflow-release.jks` is the app's identity.
  Updates need the same signature. It has not been read, moved or overwritten.
- To undo a code change, `git revert <commit>` — each commit in this work is one
  finding with its own canary, so reverting one does not disturb the others.

---

## 7. Honest verdict

**NOT READY FOR LAUNCH** this week — and not because of the code, which is in
better shape than it was: four P0/P1 money or access defects are fixed, each
with a test that was watched failing first.

It is not ready because §0 is unanswered (either nobody can subscribe or no
money has ever been collected), §1 has legal text a signed-up contractor is
already bound by, and §5 includes a migration path that nothing exercises
against a database at version 59.

**Ready for a controlled launch** is within reach: answer §0, fill §1, apply
§2, follow §3. None of that is a large piece of work. All of it is yours.
