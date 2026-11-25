# Pre-launch baseline — 24 November 2026

The state of FenceFlowApp **before** this launch-preparation work began, so every
later claim of improvement has something to be measured against.

Baseline commit: **`208f0f8`** on `main`, build **927**.
Measured, not quoted from documentation. Where a figure came from a document
rather than from the tree or a run, it says so.

---

## 1. What was on disk, and whose it was

Five files were uncommitted at the start, not seven. Naming them matters because
three are real customer work and must never be swept into a commit:

| file | what it is | handled how |
|---|---|---|
| `RATE_SHEET_2026-10-16.txt` | supplier blended price-per-foot working, 66 lines | untouched, backed up |
| `docs/MAKAYLA_EMAIL_DRAFT.md` | a live customer email and the figure to put in it | untouched, backed up |
| `docs/MAKAYLA_QUOTE_READY.md` | the three-sided job, where it stands before going out | untouched, backed up |
| `supabase/.temp/cli-latest` | Supabase CLI's own version-check cache (`v2.117.0` → `v3.4.0`) | transient, deliberately not committed |
| `OVERNIGHT_2026-10-24.md` | **an unrequested rewrite of a historical log** | **reverted — see below** |

**The one file I reverted, and why.** `OVERNIGHT_2026-10-24.md` carried an
uncommitted rewrite (83 insertions, 82 deletions) of a log written a month
earlier. It was not an addition: it dropped content. Checked needle by needle
against the committed version, the working copy had lost the word "lookalike"
and the setup-code lookalike finding around it, the `CANCELLED` status note,
the "Re-price to see this" decision, and one of each `r41`/`r42` reference.
Nobody asked for a month-old record to be condensed, and a record that has
quietly lost its findings is worse than no record.

The rewrite was copied to the session scratchpad as
`OVERNIGHT_2026-10-24.REWRITE-DISCARDED.md` before `git checkout` restored the
committed text, so nothing was destroyed and it can be put back on request.
Everything else above was left exactly as found.

---

## 2. Measured baseline

### Tests
| suite | result | how it was established |
|---|---|---|
| Kotlin `testDebugUnitTest` | **1672 tests, 0 failures, 0 errors, 1 skipped**, exit 0, 9m09s | read from the 170 XML files in `app/build/test-results/`, not from console output |
| Node, offline files | **235 of 235 exit 0** | each run individually; the 13 near-silent ones confirmed to execute real assertions |
| Node, live-DB files | **71 not run** | they query the live project; a concurrent run held it |
| Last full node suite | 306 pass / 0 fail / 0 timeout | report file stamped 23 Nov 18:05 — a document, not a run of mine |

**The green is less reassuring than it looks.** Proven dark checks in the Kotlin
suite, each verified individually:

> **All six were repaired on 25 Nov 2026 (cycle 5), and each repair was watched
> failing against a deliberate break of the thing it guards. The list below is
> left as written, because this file is the record of what the baseline was.
> What was done about it is in `FULL_BUG_AUDIT.md` §3c and `TEST_RESULTS.md`
> §7. Two further defects came out of the work: the sign-out guard's five tests
> were about a function nothing called (B-34), and one of the six lived in a
> test class that no targeted run on its file ever executed (B-35), which is
> why its canary came back green.**

- `PaymentLinkGateTest.kt:60` asserts a local `val permissionOnly = true`. No
  input and no production change can fail it. Its premise — that `ACCOUNTANT`
  carries `REQUEST_PAYMENT` — is asserted nowhere.
- `EstimateEngineTest.kt:303-307` compares `computeTotals(job, items, 100f)`
  with `computeTotals(job, items, 100f, emptyList())`. There is no 3-arg
  overload; the 4th parameter defaults to `emptyList()`, so both sides are the
  identical call. It is that test's only assertion.
- `CachedIdentityContractTest.kt:104-109` — line 104 requires a string that
  *contains* `"?: return null"`, which makes line 109's disjunct true by
  construction. The guard on the role parse, which every `canSeeMoney` and
  `canDelete` decision on a crew handset rests on, is unfalsifiable.
- `SignOutDecisionTest.kt` — all five tests pin `allowSignOut`, which nothing
  in `app/src/main` calls. The live gate is `DataOwnership.kt:277`.
- `LogoCropTest.kt:293` — `Float.NaN.takeIf { false } ?: 2f` is always `2f`, so
  the NaN case the test is named for never runs.
- `RealRowsParityCheck.kt:28-30` — the only phone-vs-server check against real
  rows is `assumeTrue`-gated on a fixture its own KDoc says is never committed.
  It is the `skipped=1`, and Gradle counts a skip as not-failed.

Also: `app/build/test-results/testDebugUnitTest/` held only **2** XMLs before
this run, stamped 23 Nov, against 151 for `testLinkUnitTest`. Anyone who read
the debug reports yesterday was reading a two-class filtered run.

### Coverage gaps that matter at launch
1. **No instrumented tests exist at all** (`app/src/androidTest` has 0 Kotlin
   files). Room is at **version 59** with 89 `MIGRATION_` references, and
   migration tests exist for V44/V45/V46 only — and those three assert by
   reflection and string-matching, so **no migration is ever run against a real
   database.** A bad migration bricks the app on open for everyone who updates.
2. **Job delete → unsynced crew hours** is untested anywhere.
   `tests/DeletedJobCascadeEvidenceTest.kt` is a Kotlin file sitting in the
   *node* tests directory, outside any Gradle source set, body commented out.
3. **Phone-vs-server pricing on real rows** — committed-fixture parity is live
   and solid (90 fixtures, manifest pinned, expected values read from JSON) but
   proves only that the engines agree on invented cases.
4. Money bucketing by period (`HomeDashboard.kt:727`, `WeeklySummary.kt:90`) has
   no test that can fail.

### Deploy
Both Pages runs since the `actions: read` fix succeeded (`45317097607`,
`45320703201`). The permissions block was re-checked against what the steps
need and is complete: `actions: read`, `contents: read`, `pages: write`,
`id-token: write`.

---

## 3. P0 and P1 conditions found in the first pass

Each was verified in code at `208f0f8`. Fixes and their commits are tracked in
`LAUNCH_TASKS.md`; this section records the baseline condition.

### P0 — money or access
1. **A suspended company's quote stayed viewable, approvable and signable.**
   `quote-view/index.ts` dropped the rpc error and asked `allowed === false`;
   `company_allowed` is a bare scalar subquery, so NULL (no such company) and
   `undefined` (failed rpc) both walked through. The only copy of this bug a
   homeowner reaches with no login. **Fourth copy** — create-payment-link's own
   comment already called itself the third.
2. **The same NULL hole in `invite-crew` and `price-job`**, which the earlier
   fixes recorded as having "got this right". They handled the error and then
   asked `=== false`.
3. **The phone pays a crew member for an unpaid break; the office does not.**
   `Entities.kt` `payableHours = if (isApproved) hours else 0.0` on raw clock
   time, while `dashboard.html` does `max(0, hoursOf − breakHoursOf)`.
   `breakMinutes` is synced and read by **no** pay path on the phone. A recorded
   30-minute break: 8.0h on the handset, 7.5h paid. **Raised by the owner on 5
   separate dates.**
4. **The Pay tab will pay a shift that was turned down.** `renderPay` filters on
   `t.ended_at` only. The payroll CSV already excludes rejected shifts, so the
   two office surfaces disagree with each other as well as with the phone.
5. **The office payment link has no cap on an unpriced job.** In
   `create-payment-link/index.ts` the entire over-owed check sits inside
   `if (contractTotal > 0)`, and the fall-through is a bare `return { ok: true }`.
6. **Approving a shift re-prices it at today's rate.** The
   `stamp_time_entry_rate` trigger is `before insert OR UPDATE` and overwrites
   `hourly_rate` from the employee's current rate, discarding the rate the shift
   was worked at. The owner asked twice whether a corrected shift keeps its
   rate; it does not.
7. **Two gates ran *after* the deploy.** a96 and a97 sat below
   `actions/deploy-pages` — confirmed in run `45320703201`'s step order. A red
   result meant the broken page was already live.

### P1 — commercial and customer-facing
8. **The signup page contradicts the pricing page** and asks for the card the
   pricing page promises it will not take: `index.html` sells "Your first month
   is free. No card", `welcome.html` says "14 days free. We take card details
   now", in all three languages. The free month is what the code does
   (`supabase_r75_first_month_free.sql`: 30 days, plan `crew`, no Stripe
   customer). The pricing page's own comment records a prospect refusing on
   17 Nov over exactly this.
9. **A failed `my_onboarding` read sends a paid owner back through onboarding**
   and offers three live checkout buttons — the error is discarded, so all three
   flags read false.
10. **The admin console can render all-zeros with no error.** The door reads the
    *column* `profiles.is_platform_admin`; every read behind it is authorised by
    the *function*, which demands more. `admin_companies()` filters rather than
    raises, and `admin_companies_count()` filters too, so there is no positive
    control. Companies 0, MRR $0, "No crashes" — indistinguishable from a
    platform with no customers.
11. **"Sent to 0." in green, and the typed letter erased.** The success branch
    is `failed === 0`, which nothing-sent satisfies.
12. **`/dev/admin.html` is a fully armed platform console against the live
    database**, under a banner promising the opposite. `REQUIRE_SANDBOX` is
    enforced in exactly one place on the whole site, and it is not admin.html.
13. **Money owed vanishes from Reports** because `outstanding` is built from the
    date-filtered job list.
14. **Hardcoded English on the customer quote page** — "Remove old Wood fence,
    White — 6 ft tall · 1 portón" to a Spanish reader. The existing
    language-parity gate reads `dashboard.html` and nothing else.
15. **The approve POST never sends `lang`**, so a customer who approves in
    Spanish gets her contract in English.
16. **Crew can still delete two things on the drawing** — the site-marker X and
    "Clear" — against a standing rule enforced on three sibling controls.
17. **The office still says the total is "rounded up to the next $10"**, which
    stopped being true. Reported twice.
18. **The $200 minimum job charge is dropped on the import path** (defaults to 0
    there, 200 everywhere else), with a comment still giving the pre-r66 reason.

### Documentation that is wrong, which is its own hazard
- `FIELD_CHECK_2026-10-22.md` states the card fee is **DONE** ("2.9% + 30¢
  grossed up, capped at 3%"). `create-payment-link/index.ts` has
  `const stripeFee = 0;` and `quote.html` says, deliberately, "Nothing here
  says a fee will be added, because none is." The owner was told a feature
  shipped that did not. **His request is unmet and the decision is still his.**
- `run-website-tests.mjs`'s header says two files are "red ON PURPOSE". One is
  fully green and self-reports success; the other **does not exist**. Anyone
  using that note to interpret a clean run is told to expect reds that cannot
  come.

---

## 4. Standing constraints respected throughout

No production deploy, no live SQL, no APK published, no price changed, no
customer emailed, no credential touched, no `git add -A`, and the signing key at
`C:/keys/fenceflow-release.jks` not read, moved or overwritten. Edge-function
changes in this work are **source only**; `price-job` must be deployed before any
new phone build, and that deploy is the owner's to authorise.

---

## 5. Honest limits of this baseline

- The live database schema was not dumped, so **which `.sql` files are actually
  applied is unknown**. Eight are committed and deliberately unapplied. Every
  finding that turns on a deployed function body or a grant is marked as needing
  a live check rather than asserted.
- The 71 live-DB node tests were not run in this pass.
- No screen was looked at on a real handset, and no Android instrumented test
  exists to stand in for that.
- Stripe mode (test vs live) was not established; if the keys are test-mode,
  nobody can subscribe and no real money has been collected. That is a check
  only the owner can run.
