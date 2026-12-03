# Launch task checklist

The persistent state of the launch-preparation work. **This file is the resume
point**: if a session ends, the next one starts by reading this and
`PRE_LAUNCH_BASELINE.md`.

Statuses: `NOT STARTED` · `IN PROGRESS` · `FIXED — NOT VERIFIED` ·
`VERIFIED` · `BLOCKED — OWNER ACTION REQUIRED` · `DEFERRED — REASON DOCUMENTED`

**`VERIFIED` requires evidence named in the row** — a test that was watched to
fail before the fix and pass after, or a measurement. "The code looks right" is
not evidence, and neither is a passing test whose ability to fail was never
demonstrated.

Baseline: `208f0f8`, build 927. Last updated: 24 Nov 2026, cycle 1.

---

## Cycle 1 — landed and verified

| # | Task | Status | Evidence | Commit |
|---|---|---|---|---|
| 1 | Live tests could not finish, so four money/identity guarantees went unproven | **VERIFIED** | npx 71/29/18s vs binary 8.8/5.5/7.1s, interleaved; a165 14/14 in 110s, a167 8/8, a173 11/11, a174 8/8 — all four previously TIMEOUT | `cfabfb4` |
| 2 | Pin rule never covered the 43 live tests (a158 scans `scripts` only) | **VERIFIED** | a188 8/8, incl. a bait string proving the scan catches an unpinned call, and a 2.58.5 copy present and rejected | `cfabfb4` |
| 3 | A pasteable technical brief for an outside AI | **VERIFIED** | `node scripts/chatgpt-brief.mjs` → 32.5 KB; counts cross-checked against a second scan; two false claims in my own first draft corrected | `5c5c07f` |
| 4 | **P0** quote-view: a suspended company's quote stayed viewable, approvable, signable | **VERIFIED** | a215: 31 assertions, 8 gates; watched it fail naming `quote-view/index.ts:1161` | `053b35d` |
| 5 | **P0** invite-crew and price-job: NULL walked through `=== false` | **VERIFIED** | same run; both named in the pre-fix failure | `053b35d` |
| 6 | **P0** two deploy gates ran after the deploy | **VERIFIED** | a216 7/7; pre-fix failure named pages.yml:255 and :260; confirmed against run `45320703201`'s real step order | `053b35d` |
| 7 | Protect pre-existing uncommitted work | **VERIFIED** | 5 files identified (not 7); 3 customer files backed up untouched; 1 unrequested rewrite reverted with a copy kept — see baseline §1 | — |

## Cycle 1 — in flight

| # | Task | Status | Owner |
|---|---|---|---|
| 8 | **P0** phone pays the unpaid break, office does not (raised on 5 dates) | **VERIFIED** — `252a691` | a190 10/10, and the office's own `paidHoursOf` extracted from dashboard.html and executed against the ported phone rule over 8 vectors, agreeing on all. Teeth proved independently: reverting `payableHours` to the raw-clock form turned test 2 red with its real message; restoring gave 10/10 |
| 9 | **P1** money owed vanishes from Reports behind a date filter | **VERIFIED** — `252a691` | a191 8/8; window pinned in both directions for the 15 figures it does belong to |
| 10 | **P0** crew can delete the site-marker X and "Clear" | **VERIFIED** — `252a691` | a192 11/11; both gates re-checked in the view model, not only on the screen |
| 11 | **P0** Pay tab pays rejected shifts | IN PROGRESS | dashboard agent |
| 12 | **P1** "rounded up to the next $10" is no longer true (reported twice) | IN PROGRESS | dashboard agent |
| 13 | **P1** $200 minimum job charge dropped on the import path | IN PROGRESS | dashboard agent |
| 14 | **P2** "Send the quote again" only copies a link | IN PROGRESS | dashboard agent |
| 15 | **P1** signup page contradicts the pricing page, demands a card | IN PROGRESS | welcome agent |
| 16 | **P1** failed `my_onboarding` offers a paid owner a second subscription | IN PROGRESS | welcome agent |
| 17 | **P2** lead page shows a raw "Failed to fetch" to a prospect | IN PROGRESS | welcome agent |
| 18 | **P1** admin console renders all-zeros with no error (door ≠ data predicate) | IN PROGRESS | admin agent |
| 19 | **P1** "Sent to 0." in green, and the typed letter erased | IN PROGRESS | admin agent |
| 20 | **P0** `/dev/admin.html` armed against the live database | IN PROGRESS | admin agent |
| 21 | **P1** admin silent-emptiness family (drift, release audience, crashes, flood guard) | IN PROGRESS | admin agent |
| 22 | **P1** hardcoded English on the customer quote page | IN PROGRESS | quote agent |
| 23 | **P1** approve POST never sends `lang`, so the contract arrives in English | IN PROGRESS | quote agent |
| 24 | **P2** "could not look up other ways to pay" reads as "none offered" | IN PROGRESS | quote agent |
| 25 | Phase 2 competitor research and feature matrix | IN PROGRESS | research agent |

## Needs the owner — not mine to decide

| # | Item | Why it is yours |
|---|---|---|
| 26 | **Is Stripe in live or test mode?** | `welcome.html` and `dashboard.html` carry the same price ids, and a comment calls them "the same test-mode price ids". Either the secret is live and every checkout 400s "No such price" (nobody can subscribe), or both are test and no real money has ever been collected. Check the prefix of `STRIPE_SECRET_KEY`. **This is the single biggest launch blocker and it cannot be answered from the repo.** |
| 26a | **P0 — the free month and Stripe's trial collide, and the customer pays for days he was promised free** | `supabase_r75_first_month_free.sql` grants **30 days** free (`trial_ends_at = now() + interval '30 days'`, plan `crew`, no Stripe customer). `create-checkout-session/index.ts:335` separately sends `subscription_data[trial_period_days]=14` for any company that never had a subscription. So an owner who picks a plan on **day 1** of his free month is charged by Stripe on **day 15** — **sixteen days before the month he was promised free has ended.** Three ways out, all yours: set `trial_period_days` to the days remaining on the free month; refuse checkout until the free month ends; or accept it and say so plainly on the page. Billing behaviour is not mine to change. The new signup wording states the mechanism and promises no charge date, so it does not paper over this. |
| 27 | **Does `support@fenceflowapp.com` receive mail?** | It is the only contact on the homepage, in the privacy policy, the terms, every crew invite and four billing refusals — and Pro at $349 advertises "Priority support". `CHECK_LIST_2026-10-05.md:191` is the item that would prove it and is still unticked. |
| 28 | **Terms clause 14 is a placeholder** | `terms.html:253` says `State of [STATE]`, `:255` `[COUNTY, STATE]`, unfilled in all three languages, and other companies are already signed up. A governing-law clause is a legal decision; I will not invent one. |
| 29 | **The shipped contract still prints `[REPLACE THIS BLOCK BEFORE USING THIS CONTRACT]`** | `ContractTemplate.kt:121`. The code detects and warns; only you can type the terms. |
| 30 | **Card fee: charge one or say nothing?** | A document told you this was DONE. It is not: `stripeFee = 0`. Your original ask was to tell the customer there is a fee for paying online. Unmet, and the decision is yours. |
| 31 | **Does a corrected shift keep the rate it was worked at?** | Today it does not — the rate trigger fires on UPDATE and re-stamps today's rate. You have been asked twice. The fix is a trigger change, which is live SQL. |
| 32 | **Change orders are worth different amounts before vs after acceptance** | Pre-acceptance work gets the markup, post-acceptance does not: a $1,000 order is $1,150 or $1,000 depending on when it was signed. Which is right is a pricing decision. |
| 33 | **The grid-scale split** | Drawing measures by extent, pricing by a flat 20 px/ft. Measured error 16× over at a 25 ft grid. Closing it reprices every uncalibrated job. |
| 34 | **Room CASCADE destroys unsynced crew hours when a job is deleted** | The migration to `SET NULL` was written and never run. Needs a schema change at Room 59 and, by my reading, a tested migration — which this project has no harness for (see 36). |
| 35 | **B2** — the empty money list on a second phone | Instrumentation is live; needs one occurrence. When it happens: close and reopen the app once (the reason uploads one launch late), and do not clear data or reinstall. |
| 36 | **Deploy order if any of this ships** | `price-job` is in `053b35d` as source. It must be deployed BEFORE a new phone build, or a newer phone overwrites an older office. Nothing has been deployed. |
| 36a | **The office's crew scorecard disagrees with its own pay maths** | `dashboard.html` (~20207) builds each crew member's per-job cost from **raw** hours over **all** shifts, approved or not, while the same file's timesheet and `renderPay` use break-subtracted, approved-only hours. The two already disagreed; fixing the break widened the gap. Correcting it changes a money figure on a screen you read, so it is your call. |
| 36b | **"Still owed" now ignores the date range, and nothing on screen says so** | Correct behaviour (money owed is a state, not a period) but a user who set the range to "March" has no label telling them this one card is all-time. Needs wording from you for `rep_still_owed`. |
| 36c | **"Works out per hr" pairs raw hours with break-subtracted cost** | `ReportsScreen.kt:545` divides one by the other, so the rate shown shifts slightly. Left alone **deliberately**: it matches the office exactly (`dashboard.html:16945-16949` pairs raw hours with paid cost), so "fixing" it would break parity rather than restore it. Flagging because the number moved. |

## Cycle 2 — the loss audit ("make sure nothing is removed")

A five-sweep audit for capability that existed and stopped being reachable. The
history turned out remarkably clean on deletions — **nine source files deleted
in 935 commits**, all accounted for, and all 24 items on the September owner
list still have implementing code. What it found instead was worse in one way
and better in another: almost nothing was *deleted*, but several things were
**built and never wired**.

| # | Finding | Status | Evidence |
|---|---|---|---|
| 49 | **Curved fences were never reachable.** Geometry, tap handling, dashed preview, half-curve discard and four localized strings all shipped 6 Oct; the one line that puts the chip on screen never existed (`git log -S"SurveyMode.CURVE to"` returns nothing). You asked for curved fences and have had 177 commits' reason to think they shipped. | **FIXED — NOT VERIFIED ON A SCREEN** | chip added; arithmetic is tested (`CurvedRunTest.kt`), the interaction is not, and the three hint strings still have no display site. **Needs your eyes before you rely on it.** |
| 50 | **P0 — the office did not know `RECORD_MONEY` existed.** Zero hits in all of `website/`. Because `hold_money_columns()` *reverts* the column instead of refusing, the save returned 200: a manager set "Paid in full", Save succeeded, the next read said UNPAID, and nothing was said. The guard that was meant to prevent exactly this drift (a180) reads Kotlin, the SQL and two app files — never `dashboard.html`. Three role tables, not two. | **VERIFIED** | a219 20/20, watched failing on all five counts first; the control is now locked and left out of the patch; the misleading comment in `Permissions.kt` corrected to name a219 |
| 51 | **P0 — `pushEmployees` was guarded by the job-money scope, not the pay scope.** Its own comment names the hazard ("its local copy may have come from the roster, which carries no rates"), and what decides that is `employeePayScope` — `pullEmployees` is literally `fromRoster = !maySeePay`. A phone allowed job money but not employee pay could push roster zeros over the office's rates: the 25→0 overwrite the guard was written to stop, walking through the guard. | **VERIFIED** | a218 15/15, watched failing first |
| 52 | **`can_clock_in` was reset to `true` by every roster pull.** `phone`, `email`, `notes` and `profileId` are each guarded `if (rosterRow) existing.X else row.X`; `canClockIn` was not, and `CloudEmployee` defaults that field to `true`. You switched someone's clock-in off, the next roster pull on any crew phone turned it back on, and you got hours from someone you had stopped. | **VERIFIED** | same test; the insert path was correctly left alone (nothing to preserve there) |
| 53 | **The pull sheet — 1,348 lines across four files, no route.** Deliberately held on 5 Oct ("the screen exists but isn't hooked up. Don't tell crew it exists"). The hold is now 53 days old and `FIELD_FEEDBACK` records you wanting it. `InventoryScreen` is not a substitute — it is a hand-entered checklist, not a takeoff-derived quantity sheet. | **BLOCKED — OWNER ACTION REQUIRED** | one `composable(Routes.PULL_SHEET, …)` plus one button, same shape as the live INVENTORY route. Say the word and it is a short job. |
| 54 | **Crew email invitations are broken one way or the other, and which one matters.** `invite-crew` fails closed with HTTP 500 when `crew_join_code_for_invite` is missing — and that RPC exists only inside a **block comment** in `supabase_r18_join_door.sql`, whose header says NOT APPLIED. Either crew email invites have 500'd since 1 Oct, **or** r18 is unapplied and the "any signed-in stranger can join as CREW" hole is still open. `a26-join-door` stayed green because it *mocks* the RPC as present. | **BLOCKED — OWNER ACTION REQUIRED** | one live call settles it; meanwhile `AccountScreen` still shares `profile.companyId` as the team code, which post-r18 `join_company` refuses |
| 55 | **Square payments send no customer receipt.** `config.toml` says `payment-receipt` is "Called by stripe-webhook (and square-webhook)". `stripe-webhook` calls it; `square-webhook` contains the string "receipt" **zero** times in 619 lines. A customer who pays by Square gets nothing. | **FIXED — `b39ff95`, "A customer who paid by Square was emailed no receipt".** Checked on 25 Nov against the code, not against this row: `square-webhook/index.ts` is now 695 lines, says "receipt" 17 times, and calls `askForReceipt(markedPaid[0].id)` at :623 on a COMPLETED payment, mirroring the Stripe path. **This row said NOT STARTED for a job already done** — see the note below the table | — |
| 56 | **"Your data was wiped for a new account" — a flag with no reader.** `SessionManager` declares it, sets it, and nothing collects the flow. The person whose jobs vanish is never told why. | **FIXED — NOT VERIFIED ON A SCREEN.** A dismissible banner above the nav host in `MainActivity`, localized in all three languages, with `acknowledgeWipe()` wired to the dismiss. `WipeNoticeHasAReaderTest` keeps the flag read and the wording true; three canaries, two of which caught defects in that test before it was trusted. See the cycle 5 note | NOT STARTED | collect the flow in `AccountScreen`, show a dismissible banner |
| 57 | **Four more settings with no switch or no reader** | **ALL FOUR ADDRESSED, 25 Nov — and not all four fixed, which is the point.** `graceEndsAt` fixed (a banner). The mail fallback fixed **in source only** and needing a deploy that changes which service carries customer mail. `SEE_REPORTS`'s no-op switch hidden rather than wired, because wiring it would take Reports from SALES. Per-mailbox access written up as `SECURITY_AUDIT.md` A13 and left to the owner, because the fix has an order and getting it wrong is a mail outage. Two of the four were decisions, not code | mail fallback provider — **confirmed 25 Nov, and the neighbour was worse.** `admin_set_mail_fallback` really has no caller anywhere, so nothing can configure a fallback; the send-side retry it feeds is fully built in both send functions. But `supabase_r21_mail_fallback.sql`, which adds `fallback_provider`, is **not in `apply-order.txt`**, and both send paths selected that column in the same breath as `sender_provider` — so on a database without r21 the whole select fails and the platform admin's **chosen sender was silently replaced by resend**, while the admin panel went on reporting the choice. Split into separate reads (source only, **needs deploying**); `tests/a237` holds the rule; `SEE_REPORTS` — **confirmed 25 Nov and its switch is now hidden, which is as far as I should go.** In three role tables, `canSeeReports` on `SessionManager`, listed in `job-push.ts`, and read by **no layer**: what decides Reports is SEE_MONEY (`HomeAttention.kt:55`). Wiring it would take Reports away from SALES, which holds SEE_MONEY and not SEE_REPORTS — a real audience losing a screen, so the owner's call. Hiding the no-op toggle changes nobody's access; `PermissionsOfferedAreRealTest` holds the claim that nothing reads it; per-mailbox access — **verified on 25 Nov and written up as `SECURITY_AUDIT.md` A13 (P1).** The read policy on `mail_accounts` carries no per-account clause, so every manager who passes `can_use_company_mail()` can open and send from `billing@`. `can_use_mailbox(uuid)` and `mail_account_access` exist in `supabase_m2_mail_drafts_and_mailbox_access.sql`, which has **zero callers, no writer for the table, and is not in `apply-order.txt`**. The fix has an order, and getting it wrong is an outage rather than a loose gate: `_shared/mail/caller.ts` refuses on an RPC *error* as well as a false answer, so a caller deployed before the migration is applied takes company mail down for every user. `tests/a236-a-caller-never-precedes-its-function.test.mjs` holds that ordering; ~~`graceEndsAt` decoded and never shown, so a past-due customer is never told how long they have~~ — **FIXED 25 Nov (not verified on a screen).** A warning banner above the trial banners in `MainActivity`, localized, driven by `GraceNotice` — pure, tested 8 ways, four canaries. What it cannot see is written down in that file: the gate also falls back to the paid-through date, and `my_service_status` sends the raw `grace_ends_at` rather than the effective one, so a company past due with no explicit grace is still told nothing. Closing that is a SQL change |
| 58 | **The "Reset scale" button was deleted by a commit about something else** | **FIXED — NOT VERIFIED ON A SCREEN.** Restored on 25 Nov, and **not as it was**: the predicate it used was wrong too. See the cycle 5 note | `resetGridCalibration()` had no callers from 14 Aug to 25 Nov; the effect survived only by re-tapping the already-selected grid chip, which nobody would guess. The arithmetic is tested 8 ways (`GridScaleIsCustomTest`, two canaries). No instrumented tests exist in this project, so the composable compiles and the rule is proven while the interaction is unseen — the same honest caveat as the curved-fence chip in row 49 |
| 59 | **The rebuild path reported "fine" while 143 files short.** `apply-order.txt` lists 228 of 371 `supabase_*.sql`; measured here, **104 of the 143 unplaced files declare schema** (the audit's estimate of 78 was low). `apply-migrations.mjs` printed the count and **exited 0**, and the order file's own history records the same silence once before, at 43 behind. | **VERIFIED (the alarm)** — `a220` 10/10, watched failing at exit 0 first. Read-only now exits **3** with a plain statement of what it costs; `--apply` still works, because refusing that would punish the wrong action. **Placing the 143 is still yours** — see 62. |
| 62 | **Three migrations are PENDING, and one of them is the server half of a fix in this cycle** | **BLOCKED — OWNER ACTION REQUIRED.** `supabase_a4_record_money_is_a_write_permission.sql`, `supabase_a4_record_money_follows_the_ledger.sql`, `supabase_a4_deposit_is_pinned_after_approval.sql` are in the order and not recorded as applied. The first is what makes `has_permission('RECORD_MONEY')` and `hold_money_columns()` real server-side. My office fix (item 50) is right either way — it stops the office reporting a save the database would discard — but **until that file is applied the server is not enforcing RECORD_MONEY at all.** Also note `supabase_a92_can_see_pay_checks_see_pay.sql` is a tombstone reading "SUPERSEDED. DO NOT RUN. The fix already existed: r11" while **r11 has never been applied** — so that reads as fixed and may not be. |
| 63 | **Placing the 104 unplaced schema files in apply-order.txt** | **BLOCKED — OWNER ACTION REQUIRED.** Deliberately not done here: the ORDER decides whether a rebuild works, a wrong order fails more confusingly than not starting, and nothing in this environment can rehearse a rebuild (no Docker, no disposable database). `git log --diff-filter=A` gives a chronological candidate order to start from. |
| 60 | **287 of 307 node tests have no automatic trigger.** CI runs 20 named files; the publish gate runs only `check-parity` and `testDebugUnitTest`. | **OVERTAKEN — the premise is no longer true.** `.github/workflows/tests.yml` runs `scripts/run-offline-tests.mjs` itself, not a list of named files, so **313 node tests run on every push** to main and dev, plus a221 as its own step. What is actually left of this item is two things, both stated elsewhere: the **35** tests that genuinely need the database (item 53), and the **Kotlin suite, which no workflow runs at all** — it is gated at publish by `publish-release.mjs:443`. The 20 named gates still exist, but in `pages.yml`, where their job is to block the *deploy* | — |
| 61 | **`dist/` is 19 days behind `website/`** and `dashboard.html.bak-office-recipient` still sits beside the file it backs up — the shape that ships the wrong artifact | **PART DONE.** `dist/` is gitignored and built fresh by the Pages workflow, so nothing stale deploys from it — that half was a false alarm. The stray `.bak` is closed at the funnel instead: `build-dev-site.mjs` now refuses to publish stray files (`a222`), so a committed backup of the office page can never be served. The file itself is left alone — it is yours. |
| 64 | **P1 — a joined zero-length run put a NEGATIVE post count on a quote** | **VERIFIED — fixed in both engines.** `POST_CAP` is priced off `totalPosts` and the line concrete off `totalPosts − gatePosts`. A double-tap on the drawing makes a run with two coincident points: two END vertices and **zero feet** — documented in `takeoff.ts` as reproduced from the field on 5 Oct. `computePostCounts` forces `endPosts` to 0 when there is no fence line; `isLive` admits the run anyway (`!isTeardown && endCount >= 2`, never length); the join then takes an end post it does not have → `endPosts −1`, `totalPosts −1` → **a negative quantity, i.e. money off the customer's price for posts that were never in the ground.** What kept it was a comment asserting the clamp "cannot fire… endPosts IS that end count" — true everywhere except the one case that reaches it. Both engines now clamp, in one commit, because a clamp on one only is a price disagreement. A real join still gives up its post (14 → 13), and `postsSharedAtJoints` now reports what actually came off rather than what was asked for. `a228` 120/120, watched failing on six assertions first. |

### This list was audited against the code on 25 Nov, and it was wrong twice

Every `NOT STARTED` and `BLOCKED` row above was checked against the code rather
than read. Two were stale:

- **55, the Square receipt** — fixed in `b39ff95`. The row described a customer
  who pays by Square getting nothing; `square-webhook` has called
  `payment-receipt` since that commit.
- **60, "287 of 307 node tests have no automatic trigger"** — overtaken by
  cycles 3 and 4. `tests.yml` runs the whole offline suite, so 317 run on every
  push.

Five were confirmed still open, by looking for the thing each one claims is
missing: `resetGridCalibration()` has no callers (58); `admin_set_mail_fallback`
and `can_use_mailbox` have none either, `graceEndsAt` is declared in
`ServiceGate.kt` and read nowhere, and `canSeeReports` exists in
`SessionManager` while every apparent use of `SEE_REPORTS` elsewhere turns out
to be a comment or a role table (57); nothing collects the wiped-account flow
(56).

**Why this matters more than two wrong rows.** This file says of itself that it
is the resume point — the next session starts by reading it. A row that says
NOT STARTED for finished work sends that session to redo it, and a row whose
premise expired sends it to solve a problem that no longer exists. It is the
same failure as the test suite's: a document that reports work remaining when
there is none reads exactly like a document that is correct. The fix is the
same too — check the claim against the code, not against the previous
paragraph.

**One hazard left in place deliberately:** the numbers 49–57 appear in *two*
tables in this file with *different meanings* (55 is the Square receipt in one
and the skipped-test audit in the other; 57 is four dead settings in one and a
list of five loose ends in the other). Renumbering would invalidate every
reference to an item in the commit history and in the other eleven documents,
which is worse. Quote the row's words, not its number.


## Not started — later cycles

| # | Task | Phase |
|---|---|---|
| 37 | No instrumented tests exist; no Room migration past V46 is tested at all, at DB version 59 | **PARTLY ADDRESSED — and the reason it existed is now fixed.** The gap was not neglect: a migration test needs a database built at the OLD version, Room's `MigrationTestHelper` reads those from exported JSON, and `exportSchema = false` meant there were none. The prerequisite was missing, so the test was never writable. **`exportSchema` is now `true` with `room.schemaLocation` set to `app/schemas`** (not gitignored, so the JSON commits as the record of what shipped). That cannot recover v4..v58 — those schemas were never emitted and that history is gone — but every step after this commit can be tested properly. Meanwhile **`a229` (17/17)** guards what is checkable without them: all 55 steps from 4→59 exist, every one is handed to Room, the top migration lands exactly on the declared version, each is a single hop, and — the one that could get much worse — `fallbackToDestructiveMigration()` is still **not** used, so a future gap crashes instead of dropping every table. The `From(1, 2, 3)` list is pinned, because adding a version to it converts a crash into data loss. **Still open:** nothing executes a migration yet, and instrumented tests still do not exist (`app/src/androidTest` has 0 files). |
| 38 | Dark checks: PaymentLinkGateTest, EstimateEngineTest self-comparison, CachedIdentityContractTest tautology, SignOutDecisionTest, LogoCropTest NaN, RealRowsParityCheck permanently skipped | 8 |
| 39 | Correct the two wrong documents (card fee "DONE"; the runner's "red on purpose" note naming a file that does not exist) | 1 |
| 40 | `website/dashboard.html` — 34k lines, the largest unaudited surface; the silent-emptiness class almost certainly lives in it | 6 |
| 41 | Brand and design recommendation; design system; Android and web visual work | 3, 5 |
| 42 | Security audit: cross-company, anonymous, suspended, webhook replay, storage grants | 7 |
| 43 | Financial accuracy: independent vectors with known answers, not engine-vs-engine | **STARTED — `a226`, 33/33.** The server engine is now checked against arithmetic rather than against the phone: a subtotal is the sum of its lines, tax on nothing taxable is nothing, a floor floors, doubling the quantities doubles the materials, a discount cannot make a total negative, a higher labour rate cannot make a job cheaper, a change order must cost something, and the components reconcile to the charged figure. A hand-computed vector from your stated rules (1000 materials + 800 labour + 70 tax = 1870) agrees. Teeth proved by mutation: removing the taxable filter turns three red, including the shape of A1. **Still to do:** the Kotlin engine cannot be reached from node, so these properties are unproven on the phone — and the material-takeoff side (post counts, panels, concrete per fence type and height) is untouched by this file. |
| 44 | Offline and sync audit against the real device scenarios | 8 |
| 45 | Performance at volume; PostgREST 1000-row paging proofs | **PAGING DONE -- a227, 12/12.** 150 reads of growing tables swept across the edge functions, the Kotlin app and both office pages: **nothing is truncating today.** The discipline is real -- dashboard pages through its own q() and pagedRows(), EntitySync uses pagedList 32 times, the admin audit view pages explicitly. One latent risk, measured: price-job reads the whole company catalog unbounded, biggest catalog **128 rows of 1000** (864 live across all companies). Left as a watched exemption rather than rewritten, because adding paging to a money path for a condition no company has reached is the bigger risk. a227 names it the moment a catalog approaches the cap. **Still to do: volume testing itself** -- hundreds of customers, thousands of jobs, large photos, repeated sync. |
| 46 | SEO and conversion; `/dev/` not in robots.txt; `lead.html` indexable | 13 |
| 47 | Legacy page publishes the retired 14-day offer; wordmark reads "FenceFlow" on six pages | 4, 13 |
| 48 | Remaining deliverable documents | 19 |

---

## Rules carried forward

- Nothing is pushed. The website deploys from `main` on push, so **a push is a
  production deploy** and is the owner's call.
- A canary is written and watched to fail before its fix. A check that was never
  seen to fail is not evidence, and this project has had whole audits voided by
  fixtures that could not fail.
- Agents own disjoint files. Nothing is committed with `git add -A`.
- An empty answer is never rendered as good news — that is the house bug class
  and most of the P1 list above is an instance of it.

---

## Where this stopped — 24 Nov 2026, usage limit

Baseline was `208f0f8` (build 927). HEAD is now **build 938**, twelve commits on.
Working tree is clean apart from the three customer files and the CLI's own
version cache, all deliberately untouched.

**Resume here.** Everything below is unstarted or unreviewed, in the order I
would take it:

1. **A1 of the security audit is CONFIRMED and the fix is written, unapplied.**
   `TRUNCATE` really is granted to `anon` on **48 of 69** public tables and to
   `authenticated` on **49** -- measured live, with a positive control proving
   the probe can say no (21 tables answer false) and yes (service_role holds it
   on all 69). RLS does not filter TRUNCATE, and `audit_log` is on the list, so
   the record would go with the event. No reachable caller exists today:
   PostgREST has no TRUNCATE verb, `anon`/`authenticated` are not login roles,
   and the one SECURITY INVOKER function doing dynamic SQL checks its table name
   against an allow-list before interpolating. That is a fact about today's
   code, not about the grant.
   **`supabase_r76_revoke_truncate.sql` APPLIED 3 Dec 2026** on March's
   instruction. Verified from a live query afterwards, not from an exit code:
   anon 0, authenticated 0, service_role 69 of 69 -- that last figure being the
   positive control that proves the probe can still say yes.
   `tests/a223-truncate-is-not-granted.test.mjs` is now GREEN, 5 of 5.
   **A4 verified too, and it is enforced today — but by accident, not by rule.**
   `admin_second_factor_ok()` opens if the admin has NO verified factor
   (`not exists (... status = 'verified') or aal2 ...`). Live: there is exactly
   one verified factor and it belongs to the platform admin, so aal2 really is
   required right now. Unenrol it, or lose the phone and re-enrol later, and the
   second factor silently becomes nothing — on the account that reads all 13
   companies, removes a company and emails every client. **Your call, and the
   audit's "require aal2 unconditionally" is not free:** lose your factor and
   you lock yourself out of your own console. The only break-glass is the
   Supabase SQL editor as `service_role`. Not written as a migration for that
   reason — the decision is the hard part, not the SQL.

   **One piece of good news, measured:** there is exactly **one**
   `is_platform_admin` profile, on the expected address. So the door-vs-data
   defect fixed in item 50 was **latent, not live** — nobody has been looking at
   a false all-zeros console. That also settles the website audit's open
   question S5.

   **A3 confirmed, and worse than reported — fix written, unapplied.** `anon`
   reads **five** `companies` columns that `authenticated` is denied, not the
   three the audit said: `admin_notes`, `leads_token`, `stripe_account_id`,
   `stripe_customer_id`, `stripe_subscription_id`. `leads_token` is a bearer
   credential — whoever holds it can post leads into that company. Contained
   today only because `companies_read` is `id = current_company_id()`, NULL for
   anon, so an anon read returns 0 of 13 rows: **one RLS policy is the whole
   defence.** `supabase_r77_anon_column_grants.sql` APPLIED 3 Dec 2026;
   `tests/a225` is GREEN, 7 of 7. anon now reads 30 of 35 columns -- exactly
   the set `authenticated` reads -- with `leads_token` closed and `name` still
   open.

   **The first version of the file was inert and refused itself.** It revoked
   the five **columns**, not the table, on purpose: a bare table-level revoke
   turns today's "zero rows" into a 401, and this project has already had a
   revoke turn working tables into 401s. That reasoning was sound and it was
   attached to a statement that cannot work -- in Postgres a column-level
   revoke does not cut through a table-level grant, and `anon` held one. The
   statement ran clean and changed nothing; the file's own self-test raised and
   rolled the transaction back.

   What shipped is the shape `authenticated` already had: revoke the table
   grant, then grant the thirty ordinary columns back. That keeps the property
   the original reasoning wanted -- an anon read of any ordinary column still
   returns zero rows, not a 401 -- and only `select=*` or an explicit ask for
   one of the five now 401s, which is the point. Checked before applying: no
   read of `companies` anywhere in `website/` uses `select('*')`, every browser
   read is signed-in, and the two public pages reach it only through
   `lead-intake` and `quote-view` on the service role.

   **A5 is real and needs a design decision, not a patch.** `quote-map`'s
   `paidAllowed` gate compares the caller's bearer token against the
   *publishable* anon key — which is served to every visitor in
   `website/config.js`. So presenting it is free, and it is the only thing
   gating `GOOGLE_MAPS_TILES_KEY` and `MAPBOX_TOKEN`. The function's own comment
   claims that gate "is NOT what protects the money — `paidProvidersAllowed`
   below is". It isn't; they are the same check. Its IP limiter is already
   documented as measured and ineffective (600 requests, not one refusal). This
   is a billing-abuse exposure, not a data breach, and a real fix means tying
   the call to the quote's own token rather than to a public string — a change
   to how homeowners are authenticated on that endpoint. Not attempted here.

   **A6 verified, and the audit's own fix would have broken every migration.**
   Three triggers open a hatch on `auth.uid() is null`, and one says so in a
   comment — "Service-role writes carry no user; they are the backend's own."
   **`anon` carries no user either.** Measured: `uid is null` is true for a
   direct `postgres` connection, for `service_role`, **and for `anon`**. So the
   hatch is open to anonymous callers on the billing columns of `companies`, on
   the `is_platform_admin` flag, and on held line-item identity. Latent only
   because `anon` currently holds no INSERT/UPDATE there — "safe because of a
   grant that is absent", and Supabase grants `anon` on new objects by default
   in this project, which has already taken a feature down once.
   **The audit said to swap in `is_service_role()`. That would raise on every
   migration touching those three tables:** a direct connection carries no JWT,
   so `is_service_role()` is `false`. Measured, not reasoned.
   `supabase_r78_trusted_backend_not_null_uid.sql` adds
   `public.is_trusted_backend()` — the backend's `service_role` JWT **or** no
   JWT context at all — verified to allow `postgres` and `service_role` and
   refuse `anon`, and rewrites the three **in place by substitution** rather
   than by pasting 65 lines of security plpgsql into a migration, asserting the
   needle matched exactly once (checked live: it does, in each). Written,
   placed, APPLIED 3 Dec 2026. Verified live afterwards: 0 of the three
   still test `auth.uid()` for null, 3 gate on `is_trusted_backend()`, all 3
   triggers are still attached, and the predicate is true on a direct
   connection. `tests/a231` is GREEN, 7 of 7.

   **A2 and A7 read but NOT independently re-verified** — I am reporting the
   audit's claims, not my own measurement: any signed-in user of any company can
   write unbounded rows into the platform-wide `app_errors` table (P2); two
   `auth.uid() is null` escape hatches of the shape this project has been bitten
   by, both currently latent (P2); `jobs.quote_token` has no unique constraint
   (P3). Treat each as a lead to confirm. It is committed with a
   caveat because the run that wrote it was cut short and I did not review it.
   Its headline — `TRUNCATE` granted to `anon` and `authenticated` on nearly
   every table — would be a P1 if it holds, and it is a one-line `REVOKE` if so.
   Confirm against the live database before acting.
2. **The owner decisions, items 26 to 36c above.** Two of them gate a launch and
   neither is a code question: whether Stripe is in live or test mode, and
   whether the 30-day free month colliding with Stripe's 14-day trial is
   acceptable. Nothing else in this list matters if nobody can subscribe.
3. **Items 53 to 61** — the things built and never wired (the pull sheet, the
   Square receipt, the wiped-account notice, the four settings with no switch,
   the Reset-scale button), and the 104 unplaced migrations.
4. **Phases not begun at all**: brand and design (3), the remaining UX work (5),
   financial accuracy with independent known-answer vectors rather than
   engine-vs-engine (6), offline and sync against real device scenarios (8),
   performance at volume (11), SEO and conversion (13). `COMPETITOR_RESEARCH.md`
   and `COMPETITIVE_FEATURE_MATRIX.md` are done and are the input to (3) and the
   pricing questions.
5. **The deliverable documents still owed**: `FULL_BUG_AUDIT.md`,
   `FINANCIAL_ACCURACY_AUDIT.md`, `UX_AND_PRODUCT_IMPROVEMENTS.md`,
   `PERFORMANCE_AUDIT.md`, `GO_LIVE_CHECKLIST.md`, `TEST_RESULTS.md`,
   `FINAL_LAUNCH_REPORT.md`, `BRAND_AND_DESIGN_RECOMMENDATION.md`. The findings
   for several of them are already in this file and in the commit messages.

**Launch verdict as it stands: NOT READY.** Not because of the code fixed this
session — that is in better shape than it was — but because two commercial
questions are unanswered (Stripe's mode, the trial collision), the Terms still
say `State of [STATE]` while contractors are signed up, the shipped contract
still prints `[REPLACE THIS BLOCK BEFORE USING THIS CONTRACT]`, and no Room
migration past V46 is tested at all while the live database is at version 59.

**Nothing was pushed.** The website deploys from `main` on push, so a push is a
production deploy and is the owner's call. `price-job` is in `053b35d` as source
and must be deployed BEFORE any new phone build.

## Cycle 3 — 25 Nov 2026, build 960

### Landed

| # | What | Evidence |
|---|---|---|
| 49 | **The three session pages fetched their auth client from a third-party CDN.** `dashboard.html`, `admin.html`, `welcome.html` imported supabase-js from esm.sh at run time — 17 further requests, transitive packages resolved from semver *ranges*, so `2.39.0` in our source ran `gotrue-js@2.119.2`. Vendored with esbuild to the versions already running; 27 requests → 9, third-party → 0. | `11bca98`, `a233`, gate in `pages.yml` |
| 50 | **`a233` was silently skipped by the offline runner** (classified `http` because it quotes URLs) while the suite printed a clean 236/236. Runner now honours one narrow declaration line, waiving only the two *shape* markers and never the three *credential* ones, printing every waiver. | `a221` 20/20, mutation-proved |
| 51 | **Performance audit** — and the finding it withdrew. The query runs in 0.75 ms; five causes eliminated by measurement. | `PERFORMANCE_AUDIT.md`, `639e397` |
| 41 | **Brand and design recommendation** — measured, and the recommendation is *not* to redesign. | `BRAND_AND_DESIGN_RECOMMENDATION.md` |
| 48 | **All twelve deliverable documents written.** | see `FINAL_LAUNCH_REPORT.md` footer |

### Now the owner's

- The four launch blockers, all decisions or commands: `FINAL_LAUNCH_REPORT.md` §10.
- **Open the Supabase dashboard** — CPU, connections, compute tier. Every
  in-database explanation for the 45–105 ms calls is eliminated; the answer is
  in the instance or the pooler, which I cannot reach. This is the whole of
  the remaining performance work.
- **The live wordmark still reads FENCEFLOW** — fixed in the tree, not pushed.
  (The phone header is fixed, `a234`. The hero "two zeros" finding was
  withdrawn: my browser pane was hidden and `requestAnimationFrame` does not
  run in one — the counters land on 31/2/2/2/34/37/$9,840 when it is shown.)

### Still not started

| # | Task | Phase |
|---|---|---|
| ~~38~~ | ~~Dark checks: PaymentLinkGateTest, EstimateEngineTest self-comparison, CachedIdentityContractTest tautology, SignOutDecisionTest, LogoCropTest NaN, RealRowsParityCheck permanently skipped~~ — **done, Cycle 5.** All six repaired, each watched failing against a deliberate break. Two further defects fell out of the work (B-34 dead-code tests, B-35 a hidden test class) | 8 |
| ~~40~~ | ~~`website/dashboard.html` — 34,425 lines, still the largest unaudited surface~~ — **audited, Cycle 6.** §1 of `UX_AND_PRODUCT_IMPROVEMENTS.md` said what to expect and it was there: **nine** instances of an empty answer rendered as good news, five of them money (B-42…B-50 in `FULL_BUG_AUDIT.md` §3d). **Nine** fixed, each watched failing. The ninth, B-50 — `loadAll`'s `employees = roster.error ? [] : ...`, which showed a company with a full crew as having none — was held back from the first commit and done on its own, because `employees` is read in 96 places in this file | 6 |
| 44 | Offline and sync audit against real device scenarios | 8 |
| 46 | ~~SEO and conversion~~ — **DONE 27 Nov as far as it can be done here; `FULL_BUG_AUDIT.md` §3f is the result.** Three defects, all in the layer that is invisible from inside the site: no `og:image` on any of the ten pages, so every share unfurled as a bare line of text (B-52); no favicon on any page except the retired `legacy/index.html`, which carries the retired brand's mark (B-53); and no 404 page (B-54). All three fixed, 58 checks in `a239`, 11 of 11 mutations red. **The owner item underneath them:** the obvious share card, `media/fenceflow-demo.jpg`, is the hero video's poster and **its wordmark reads FENCEFLOW** — as does all 61 seconds of the video it posters, above the fold on the one indexable page. a217 pins that rule across the site and is blind here because the words are pixels. Re-rendering the video needs the source project; a239 pins the poster's hash so the day it changes the suite asks. The card shipped instead is generated from the page's own words, colours and the app's own typeface. The conversion path itself was traced end to end and is clean — four suspicions disproved, recorded in §4 of the audit. Titles and descriptions on the indexable pages were read and left alone; what remains of keyword targeting is writing more pages, which is a content decision, not a defect. *Prior work, 25 Nov:* `robots.txt` disallows `/dev/` and `/lead.html` (both with the reasoning written beside them), `legacy/index.html` carries `noindex`, is absent from the sitemap and no longer publishes the retired 14-day offer, and `a217` guards all of it — with three of its own checks repaired this cycle. What is genuinely left is the rest of the item: page titles and meta descriptions, keyword targeting, structured data, and the conversion path itself. None of that has been looked at | 13 |
| 52 | Volume testing — hundreds of customers, thousands of jobs, large photos, repeated sync. Every performance number so far comes from 13 companies and 45 jobs | 11 |
| 53 | The **35** live tests (was 109 — Cycle 4 measured it; the other 74 now run offline), CREW audience first — the audit's biggest hole, and the audience that touches pay | 7, 14 |
| 54 | An instrumented test that actually executes a Room migration, at DB version 59 | 14 |
| ~~55~~ | ~~Audit the other 108 skipped tests for the same misclassification `a233` had~~ — **done, Cycle 4.** Measured, not read: 74 of 111 ran clean with the network blocked. Now a permanent second stage of the suite | 14 |
| 56 | ~~A dependency review~~ — **DONE 26 Nov as far as it can be done here; `SECURITY_AUDIT.md` A14 is the result, and what is left is named at the end of it.** The useful question was not which version is behind (almost everything is) but **where a stranger's file meets an old parser**. There is exactly one such place and it was unbounded — B-51, now fixed. Two library decisions are the owner's and A14 says why each is not done here: `pdfbox-android` **has no newer release** (2.0.27.0 is the latest; upstream dormant), and a forced Bouncy Castle bump past the 1.72 PDFBox pins cannot be verified without running the import **on a device**. The DOMPurify advisories a scanner flags are **not reachable** as configured, and the sandboxed script-less frame behind it means a bypass would still have nowhere to run. Remaining: an advisory check over the other **189** resolved modules one by one — a tool's job, not an afternoon's reading. The web client vendors exactly three libraries, all in `website/vendor/`: **DOMPurify 3.4.15**, **three.js r144** (used by `quote.html` alone) and the Supabase bundle, whose banner lists the resolved versions (`supabase-js@2.39.0`, `gotrue-js@2.119.2`, `postgrest-js@1.21.4`, `realtime-js@2.119.2`, `storage-js@2.119.2`). **That banner is trustworthy:** `scripts/build-vendor-supabase.mjs:93` reads each number out of the installed package's own `package.json` after `npm install`, so it is not a hand-kept list — which also explains why the sub-packages are far newer than the one pinned version: only `supabase-js` is pinned and its dependencies resolve from ranges (`MEMORY.md` "Pinned version isn't what runs"). The Android side has ~25 direct dependencies in `app/build.gradle.kts:431-490`, every one explicitly versioned, no version catalog. **What is actually left is the review itself:** the transitive Gradle tree (`gradlew app:dependencies`) and an advisory check on each. Two searches done so far found nothing that names these versions — three.js's two CVEs were both fixed well before r144 and one has since been withdrawn, and the auth-js advisory CVE-2025-48370 was fixed in 2.70.0, below the 2.119.2 actually bundled — but **two searches are not a dependency review** and this row stays open | 7 |
| 57 | Pull sheet route, wiped-account notice, four settings with no switch, Reset scale button, ~~curved-fence hints with no display site~~ (**done, Cycle 4**) | 5, 9 |

---

## Cycle 5 — 25 Nov 2026, from build 965 (`9b904b4`)

Item 38. Cycle 4 found the JavaScript suite skipping tests on a guess about
their text; item 38 named six places where the **Kotlin** suite does something
worse — the tests run, pass, and cannot fail. All six are repaired and the
details are in `FULL_BUG_AUDIT.md` §3c; what follows is only the shape of it.

### Landed

| what | where | how it was proved |
|---|---|---|
| The six dark checks named in `PRE_LAUNCH_BASELINE.md` §2 | `PaymentLinkGateTest`, `EstimateEngineTest`, `CachedIdentityContractTest`, `SignOutDecisionTest`, `LogoAdjustTest`, `RealRowsParityCheck` | each repaired check **watched failing** against a deliberate break of the thing it guards: `REQUEST_PAYMENT` removed from `ACCOUNTANT`; tax dropped out of the sum; the role parse's guard deleted; the sign-out condition written out again; the non-finite guard removed; the divergence comparison stubbed to `null`. 6 of 6 bit |
| **B-34** — `allowSignOut` was dead code, and its five tests proved a function no handset reached | `DataOwnership.onSignedOut` now asks it | `!force && X` and `!(force \|\| !X)` are the same predicate, so no behaviour changed; a sixth test holds the wiring and was watched failing with the condition re-inlined |
| **B-36** — the only phone-vs-server check against a real customer's rows had never executed a line | `RealRowsParityCheck` went from 1 test (always skipped) to 4 | the replay is extracted and driven by fixtures written in-process from the repository's own invented cases. One proves a clean replay; one alters a total by $1,000 and proves it is **caught** and the stage named; one proves a fixture from another engine version is refused |

### Found by fixing them

**B-35 — a canary that did not bite, and the reason was better than the fix.**
`LogoCropTest.kt` declares two test classes: `LogoCropTest` and
`LogoAdjustTest`. Running `--tests "*LogoCropTest*"` executes 17 tests, reports
success, and silently skips the other class's 10 — so the NaN canary came back
GREEN not because the guard was sound but because the test had never run. The
full suite does run both, so nothing was unguarded; what was wrong is that
every targeted run anyone has ever done on that file, mine included, measured
half of it. Across the whole suite this happens in exactly **2 of 170** test
classes, so the convention already holds everywhere else.

Stated plainly: **none of the six dark checks, and none of B-34/B-35/B-36, was
a bug a customer could see.** They are six places where 1,672 tests / 0
failures was an overstatement, and three rounds of audit used that count as
evidence.

Both offenders are now in their own files -- `LogoAdjustTest.kt` and
`DurationFirstEmissionTest.kt` -- and `TestClassesAreFindableTest` fails on the
next one, naming the file and the class. It was watched failing against a
planted hidden class. No exemption list, for the same reason as cycle 4's stage
two: a list drifts behind the thing it describes, and this rule needs none.

The split was proved to have moved nothing by its per-class counts: 17 / 10 /
7 / 5 before, 17 / 10 / 7 / 5 after, with no duplicate or stale classes left
behind.

### Then the same question of the node suite

Having repaired six Kotlin checks that could not fail, the obvious next move was
to ask whether the node suite had any. `a217-the-site-does-not-contradict-itself`
had three, detailed in `FULL_BUG_AUDIT.md` §3c as D-7/D-8/D-9: its robots teeth
read `['/lead.html'].includes('/lead.html')`, its date teeth read
`'2026-08-17' < '2026-11-23'`, and its no-git fallback decided "is this a file"
using the **arity of the `readdirSync` function**. All three repaired, each
watched failing; a217 goes 22 checks to 28, and the fallback is now held to
git's own answer on every run instead of being tried for the first time on the
day git breaks.

A sweep for the same four shapes across all 358 `.mjs` files under `tests/`
found no others: 16 candidates, 14 false positives of the shape, 2 legitimate
reporting idioms. The sweep's own patterns were proved on planted bait first,
and that check immediately caught a bug in one of the four — which is the only
reason I trust the result. Its recall limit is written down in
`FULL_BUG_AUDIT.md` §3c rather than left for a reader to assume.

One worry of mine checked and found **wrong**, recorded so nobody re-audits it:
`git ls-files "website/*.html"` *does* match subdirectories, so the
retired-offer scan has always covered `website/legacy/index.html`.

Where that Kotlin guard actually fires, checked rather than assumed: **no GitHub
workflow runs the Kotlin suite at all** — `tests.yml` runs the node suite on
push and nothing else does — but `scripts/publish-release.mjs:443` runs
`testDebugUnitTest` and refuses to publish on red. So the Kotlin suite, and
this guard with it, is gated at **publish** time rather than on push. That is
weaker than CI (a red Kotlin test can sit in `main` until somebody publishes)
and stronger than nothing (it cannot reach an APK). Adding an Android job to CI
means provisioning the SDK and roughly twelve minutes on every push, which is
the owner's call, not a change to make quietly.

### Measured at the end of the cycle

| suite | result | read from |
|---|---|---|
| Kotlin `testDebugUnitTest` | **1,716 tests, 0 failures, 0 errors, 1 skipped** | all 176 result XMLs, every one written within 0.08 s of the others by that run -- checked, because a 25-minute staleness window had quietly accepted the previous run's files |

1,672 + 31 = 1,703 at the end of cycle 5 (1,716 after cycle 6 added
PdfImportIsBoundedTest), and every addition is accounted for one at a time in
`TEST_RESULTS.md` §1 -- the figure moved five times in this cycle (+7 from the
dark-check repairs, +8 `GridScaleIsCustomTest`, +3 `WipeNoticeHasAReaderTest`,
+8 `GraceNoticeTest`, +5 `PermissionsOfferedAreRealTest`), and every part is
itemised there rather than left as a number that grew. The node suite went 313
to 315 over the same stretch (a236 and a237) and to **316** in cycle 6 (a238). The single
skip is still `RealRowsParityCheck`'s real-rows test, which needs a fixture
exported from a live job; its machinery is no longer gated with it.

### Then one of the still-open rows turned out to be a security finding

Row 57's "per-mailbox access" clause was checked rather than read, and it is
true. The read policy on `mail_accounts` has no per-account clause, so **every
manager who passes `can_use_company_mail()` can open and send from the
company's `billing@`**. Written up as `SECURITY_AUDIT.md` **A13 (P1)**, with
the exposure, who it covers, and the reason this audit missed it: Phase 7 asked
whether one company can reach another's data and answered that thoroughly; it
never asked what one *colleague* can reach inside a company beyond the role
tables.

**Not fixed here, deliberately, and the reason is the order rather than the
difficulty.** `can_use_mailbox(uuid)` and `mail_account_access` are already
written in `supabase_m2_mail_drafts_and_mailbox_access.sql`. That file has zero
callers, no writer for its table, and is not in `apply-order.txt`. And
`_shared/mail/caller.ts` refuses on an RPC **error** as well as on a false
answer — which is right, and which means a caller deployed before the migration
is applied takes company mail down for every user, in the name of security.
Applying SQL and deploying functions are the owner's.

`tests/a236-a-caller-never-precedes-its-function.test.mjs` holds the ordering
instead: 13 checks, red if any source file calls `can_use_mailbox` while the
migration is unplaced, and it prints the state it is guarding on a green run so
"13 passed" cannot be read as "the gap is closed". Watched failing with a
caller planted in `scripts/`, and passing again once the migration was placed
in the order file — both reverted.

What the owner has to decide is not the code: it is whether a manager should be
able to send as `billing@` at all. If the answer is no, the sequence is place →
apply → confirm the function exists → deploy the caller → build the screen that
writes `mail_account_access`, because a gate with no way to grant access is an
outage with extra steps.

### And the deleted button was worth restoring, but not as it was

Row 58: `SurveyViewModel.resetGridCalibration()` had been reachable by nothing
since **14 Aug 2026**, when `c2aac7b` — a commit about Suggest Quantities
duplicating — deleted the "Reset scale" button along with the Calibrate step it
sat beside. Dropping Calibrate from the grid was right, and the commit says why
("the grid already knows its own scale, so the step asked people to solve a
problem they did not have"). Dropping the only way back from a *wrong*
calibration was not — and removing Calibrate made the Reset button more
necessary, not less, because after it there is no other route back.

**The interesting part is that restoring it verbatim would have shipped a
second bug.** The deleted code decided "is this scale custom?" with

```kotlin
job2.calibrationPixelsPerFoot != SurveyViewModel.PIXELS_PER_FOOT_GRID
```

against the flat `20f`. But 20 is the correct scale for a **400 ft** grid and
nothing else: the grid's own scale is `GRID_CANVAS_SIZE / extentFt`, so a 100 ft
grid is 80 units per foot and a 25 ft grid is 320. That comparison was therefore
true for every job whose grid is not 400 ft across — most of them — and the
screen told those owners "Using your own scale" while they sat on the standard
one for their grid size, offering to "reset" a scale that was already right.

The question now lives in `DrawingScale.gridScaleIsCustom(job)`, against the
grid's own units per foot with a 1% relative tolerance (these are floats from a
division; 8000/300 does not round-trip). `GridScaleIsCustomTest` holds it with
8 tests over the grid sizes a contractor actually picks, and two canaries: one
restores the old flat-20 comparison and must disagree at every size except 400
ft, the other makes nothing custom. **Both watched failing** — 4 reds and 2
reds respectively, then restored.

Who this is actually for: a grid-only job carrying a stale calibration. The one
named in `resetGridCalibration`'s own KDoc has `grid_extent_ft 25` with
`calibration_pixels_per_foot 20`, where the grid's scale is 320 — a **16x**
error, and the same number item 33 reports. Nothing is drawn on that job, so no
price moved; the function exists so it cannot be written again.

Two things stated plainly rather than glossed:

- **Resetting reprices.** `resetGridCalibration()` routes through
  `setGridExtent(gridExtentFt)`, which rescales anything drawn by the ratio
  back to its real-world length — deliberately, and unchanged by me. On a
  16x-wrong job that is a 16x change in measured footage and therefore in the
  quote. The new status text says so before the button is tapped. I added no
  confirmation dialog; whether a one-tap reprice wants one is the owner's call.
- **The photo-then-grid case is deliberately untouched.** Calibrate a survey
  photo, then tap Use Grid, and `gridBackdropPlan` keeps the photo's
  calibration (`of(job) != null` → `seed = null`). That job lands in the
  `else if (usingGrid)` branch, which offers no scale controls at all because
  "a photo job's scale is not the grid's to rewrite". I left that decision
  alone; the button appears only on grid-only jobs.

Four strings added in all three languages — the deleted original was hardcoded
English. `StringResourceSanityTest` 7/7 holds key and placeholder parity across
`values`, `values-es` and `values-fr`, now 2,276 each.

### And the flag nobody read

Row 56. `SessionManager.wipedForNewAccount` has been raised since the day it
was written, and `acknowledgeWipe()` has had no callers: a flag written for no
reader. Somebody signed in, the home screen came up empty, and the app said
nothing. There is now a dismissible banner above the nav host in
`MainActivity` — the same place the guest and trial banners already live, so it
is seen wherever the person lands rather than only if they open Account.

**What it says is bounded by when it is raised, and that bound is the
interesting part.** `DataOwnership.onSignedIn` returns true — which is what
raises the flag — in exactly two cases: the previous owner was the guest demo
(sample data, never real), or it was a different company **and**
`hasUnsyncedWork()` was false, so the work was already in that company's cloud.
When there *is* unsynced work the wipe is **refused** and `heldWork` is raised
instead, which is a different screen entirely. So "nothing was lost" is true by
construction, and the banner says so. Writing something vaguer to sound careful
would have been its own harm: telling somebody their unsynced work is gone when
it is not is not caution, it is a false alarm about their own livelihood.

`WipeNoticeHasAReaderTest` holds both halves — that the flow is read and
acknowledged somewhere, and that `onSignedIn` still refuses to wipe unsynced
work, because the day that guard changes is the day the wording becomes a lie.
It is deliberately **not** pinned to `MainActivity`: moving the notice to a
better home is an improvement, and a guard that goes red for an improvement is
a guard people delete.

**Two of its three canaries found defects in the test itself**, which is the
only reason the third is worth anything:

- The reader check asked whether the source contained `wipedForNewAccount`.
  The mutation `val wipedForNewAccount = false` — a local variable reading
  nothing — left it green, because the bare name was still there. It now
  requires `.wipedForNewAccount`, the qualified read, and the local-variable
  case is a bait in the canary.
- The wording check took a fixed 2,000-character window from
  `suspend fun onSignedIn(`. That window runs past the end of the function and
  into `onSignedInWithoutCompany`, which carries a guard of exactly the same
  shape — so deleting the guard this test is about still found one, and it
  stayed green. The region is bounded at the next function now.

Two strings in all three languages. `StringResourceSanityTest` holds parity at
2,278 each. The banner is the one thing in `MainActivity` that is localized:
the guest and trial banners beside it are still hardcoded English, which is
not this item's business but is worth somebody's.

### And the countdown a past-due owner should have been seeing

Row 57's last clause, and the most consequential of the four: `ServiceStatus`
has decoded `graceEndsAt` off the wire since the field existed and **nothing
read it**. `company_allowed` admits a `past_due` company only while
`coalesce(grace_ends_at, subscription_ends_at, '-infinity') > now()`, and
`stripe-webhook/index.ts:1499` writes a **seven-day** `grace_ends_at` the
moment it marks a card failed. So there is a date, the server sends it, the
owner carries on working — and then one morning the app stops. As
`supabase_access_gate_patch.sql` puts it about the old infinite grace: *"the
only place anyone was told was the Billing tab if they happened to open it."*

There is now a warning banner above the trial banners, localized in all three
languages. The rule is in `GraceNotice`, pure and taking its own clock, so it
is held to known-answer cases rather than to a screenshot — and so the test
does not read a real clock, because a date-sensitive test that passes today and
fails in March is a test people delete. Eight cases, including the seven days
the webhook actually writes, a part-day rounding **up** (telling somebody they
have less time than they do is the safe direction when the deadline stops
their business), both spellings of a Postgres `timestamptz`, and silence once
access has already stopped — a countdown on top of the blocked screen would be
contradicting the screen it sits above. Four canaries: always-null, a past date
still warning, rounding down, and `shouldWarn` ignoring `allowed`. All four
watched failing in the right places.

**What it deliberately does not cover, written into `GraceNotice`'s own KDoc
rather than left to be discovered:** the gate's `coalesce` falls back to
`subscription_ends_at` when `grace_ends_at` is null, and `my_service_status`
returns the raw column rather than that effective date. A company past due with
no explicit grace but a future paid-through date therefore has a real deadline
this banner cannot see, and will be told nothing. Sending the effective date
from the RPC is a SQL change and the owner's to apply. Half the cases warned is
better than none; saying which half is better than implying it is all of them.

### The mail fallback has no switch, and asking for it broke its neighbour

Row 57's second clause, confirmed: `admin_set_mail_fallback` has no caller in
`app/src`, `website/`, `supabase/functions` or `scripts`, so there is no way to
configure a fallback provider at all. The send-side half is fully built — both
`mail-send` and `admin-mail-send` implement the retry, and
`supabase_r21_mail_fallback.sql` documents carefully which failures may be
retried and which may not ("a fallback that fires on *I don't know* is worse
than no fallback").

**The neighbour was the real finding.** r21 is **not in
`supabase/dev/apply-order.txt`**, and both send paths read:

```ts
.select("sender_provider, fallback_provider").eq("id", 1).maybeSingle()
```

On a database without r21, PostgREST fails that select outright — *column does
not exist* — for both columns. `mail-send`'s error arm returned
`{ primary: "resend", fallback: null }`, and `admin-mail-send` never looked at
`error` at all. So the platform admin's **chosen sender was silently replaced
by resend**, while the admin panel — which reads `admin_mail_sender()`, and
that function reads `sender_provider` on its own — went on reporting the
choice. A console disagreeing with reality, caused by asking for a column that
was not there yet.

The comment that justified the default is half right and worth quoting,
because the half that is wrong is the interesting half: *"a read that FAILS
answers 'resend' for the same reason: the fallback has to be the provider that
is already configured and already paid for."* Sound for a **missing row**. Not
sound for a **malformed query**, and an unplaced migration produces the second.
The two are separate reads now: the primary from a column that certainly
exists (`admin_mail_sender()` has read it since r27), the fallback on its own
and allowed to be absent, which is the same answer as "none configured".

`tests/a237-an-unplaced-column-must-not-sink-its-neighbour` holds the **rule**
rather than the instance: any column whose migration is unplaced must be read
alone. Ten checks, four canaries, and it prints the state it is guarding on a
green run. Watched failing with the combined select put back.

**THIS NEEDS DEPLOYING AND IT CHANGES WHICH SERVICE CARRIES REAL MAIL.** If
r21 is applied, nothing changes. If it is not, behaviour goes from "always
resend" to "whatever the admin configured" — which is the intended behaviour
and still a change to how customer mail leaves the building, so it is the
owner's to deploy, not mine. Two things to decide together: place and apply
r21, and whether a fallback should be configurable at all (if yes, it needs one
control beside the sender picker that `AdminRepository.setMailSender` already
drives).

### A switch reporting a decision it never made

Row 57's third clause, and it completes the row. `SEE_REPORTS` sits in all
three role tables — MANAGER and ACCOUNTANT hold it by default, SALES does not
— `SessionManager` exposes `canSeeReports`, `job-push.ts` lists it, and
`AccessScreen` offers it as a per-person switch. **Nothing reads any of it.**
What actually decides whether somebody sees Reports is SEE_MONEY:
`HomeAttention.kt:55` sets `showMoney = Permission.SEE_MONEY in permissions`,
and the Reports entry point sits inside `if (showMoney)`. So an owner revoking
SEE_REPORTS from a manager changed nothing, and granting it to somebody without
SEE_MONEY changed nothing either.

**The fix was already designed; it just had not been applied to this
permission.** `AccessScreen` carries a property called `grantableToday` whose
KDoc states the rule in its own words: *"A toggle that changes nothing is worse
than no toggle: it reads as a feature, it gets granted, and then nothing happens
on the crew member's phone. That is the mismatch that has already produced a
fake button here once."* It withholds `CAPTURE_ENQUIRY` for exactly this reason,
listing the four things that must land first. `SEE_REPORTS` now joins it, with
the same kind of note.

**WHY WITHHELD RATHER THAN WIRED, and this is the part that is not mine to
decide.** Gating Reports on SEE_REPORTS would take Reports away from **SALES**,
which holds SEE_MONEY and not SEE_REPORTS — a real audience losing a screen
they see today. Hiding the toggle changes nobody's access and stops the switch
lying; wiring it changes somebody's access and needs a decision. The permission
stays in the role tables so that decision stays open.

`PermissionsOfferedAreRealTest` holds both halves: that nothing reads
SEE_REPORTS (so the day something does, the switch has to come back), and that
Reports is still reached through SEE_MONEY (so the reasoning cannot quietly go
stale). Five checks. Its canary scans for SEE_MONEY and requires more than one
reader, because "SEE_REPORTS has no readers" would otherwise pass on a scan
that found nothing at all. A fifth check demands that every permission
`grantableToday` withholds is named in the KDoc above it — a clause added
without an explanation is how a capability disappears and nobody can say why.
Watched failing with a reader planted in `app/src/main`.

**What the owner sees change:** one switch disappears from the per-person
access list. Nobody's access moves.

---

## Cycle 6 — the dashboard audit, 26 November 2026

Item 40, the one remaining engineering item that needed neither live
credentials nor a deployment. The brief for it was written in cycle 4 and was
right: *"`dashboard.html` is 34,425 lines — the largest unaudited surface in
the product, and the most likely place for more of these."*

**Nine found, all fixed, five of them money.** `FULL_BUG_AUDIT.md` §3d has
each one; the short version:

| | What an owner saw | What was true |
|---|---|---|
| B-42 | a gate priced at $20 | the settings row had not been read |
| B-43 | a job missing from the map, forever | the geocoder returned 500 once |
| B-44 | "addresses need street, city and ZIP" | the lookup service was down |
| B-45 | "Nothing has been deleted" | a table could not be read |
| B-46 | no Mail tab, until the next sign-in | one RPC blipped |
| B-47 | "No payment requests yet" | the payment list was refused |
| B-48 | "No change orders on this job" | the change-order read failed |
| B-49 | "0 of 3 seats used" | nobody counted them |
| B-50 | "No crew members yet", and empty assignment pickers | the crew list could not be read |

**What the fixes have in common.** None of them changes a single thing on a
good read. Every one is about the sentence shown when a read did not happen,
and in five cases that sentence was a number or a reassurance.

**The one that could have cost real money is B-43**, because it is the only
one that **writes**. A permanent `0,0` on a job's coordinates, from a
geocoder that returned 500, with nothing in the product that undoes it and
nothing that retries. Twenty-five jobs a batch. The fix is one `else if`, and
the behaviour it should have had was already in this same file, two thousand
lines down, in the satellite measuring tool.

**B-42 is the one that reaches a customer.** The wizard now refuses to create
a job when the settings row will not read, which is a visible change to the
new-job flow — but only on a failed read, where the alternative was writing
a made-up gate price into a quote. `wizLoadTemplates()`, a few functions
below, already refused in exactly this shape for exactly this reason.

**Proof.** `tests/a238-the-dashboard-says-which-empty-it-is.test.mjs`, 32
checks, which **run the real functions** lifted out of the page —
`companySettingsRow`, `settingOr`, `wizSaveWho`, `geocodeMissingJobs`,
`renderOtReadNote`, `loadTrash` — against stub pages and databases, in the
idiom of `a15` and `a25`. Thirteen mutations of the shipped code were planted
one at a time and every one turned the suite red. One read "GREEN" on the
first pass and was a **broken harness**, not a passing canary (a cp1252
decode error swallowing the French strings), which is why the sweep reports
`fail=None` separately from `fail=0`.

**Two of my own tests were wrong, and this work is what found them.** `a88`
pinned the spelling of a call this cycle renamed and went red over a correct
fix — the third rotted name-pin, updated rather than loosened. `a188`'s CLI
scanner had been reading the quoted bait fixtures in `a221` and `a235` as
real shell-outs **since cycle 5**: a red gate, over two files I wrote, caused
by my own scanner reading a string as code. It now ignores a match inside a
string literal, and a planted real call in `a221` is still caught.

**One live test failed and then passed.** `company-golden-path` stopped at
`unexpected login role status 500: Failed to create login role` — a Supabase
platform error, not a code failure — and returned 44 of 44 on an immediate
re-run, having rolled its fixtures back correctly. Recorded because a live
test's infrastructure failure is not a verdict about the code, in either
direction.

**The ninth, done on its own.** B-50: `loadAll()` set `employees =
roster.error ? [] : ...`, so a failed `crew_roster()` showed a company with a
full crew as having **none** — "No crew members yet" on the Crew tab, and
every assignment picker on every job empty with it. Held back from the first
commit because `employees` is read in **96** places in this file and a hasty
fix there is worse than the bug. What made a narrow one possible: only
**one** of those 96 renders an empty state keyed on it. The fix also clears
the flag on a read that works, because `loadAll()` runs again on a data
reload and a stale warning over a healthy list is this same bug pointing the
other way.

### Still the owner's, unchanged by this cycle

Nothing in cycle 5 touched money, a customer-facing screen, the database, or a
deployment. The four launch blockers in `FINAL_LAUNCH_REPORT.md` §10 are
exactly as they were: Stripe's mode, the free-month/`trial_period_days`
collision, Terms clause 14's `[STATE]`, and the contract template's
`[REPLACE THIS BLOCK BEFORE USING THIS CONTRACT]`.

**Nothing was pushed, deployed or applied.**

## Cycle 4 — 25 Nov 2026, from build 962 (`bdb6e94`, `b304279`)

Started from item 55 and it turned out to be the largest hole in the audit.

### Landed

| what | where | how it was proved |
|---|---|---|
| **The suite now measures which tests need the world instead of reading their text.** Stage 2 runs every skipped test with `fetch` and the outbound commands throwing. 74 pre-existing tests pass there: they existed, passed, and protected nothing. Suite total 238 → **313 of 313, 0 fail**, with 35 genuinely needing the world | `scripts/run-offline-tests.mjs`, `scripts/sandbox/` | planted a test that quotes a URL and fails without touching the network; stage 2 reported `FAIL (sandbox)`, printed its output, runner exited 2 |
| **`a221-the-offline-suite-is-honest` was excluded from the suite it watches** — it quotes the classifier's own regex, so the classifier matched its own pattern inside it. **Correcting my own commit message:** it was still run, by its own named step in `tests.yml`. The real hole is that all of its checks test the classifier's *shape* and none its *results*, so it could not have caught one of the 74 | `tests/a221-...` | it now runs in stage 2 as well, with seven new checks on the measurement, and immediately caught an unrelated change of mine |
| **`notify-job-change.test.mjs` was unparseable** since `cfabfb4`, which inserted an import *inside another import's brace list*. `node --check` fails on it. The only unparseable file of 389 `.mjs` in the repo | `tests/notify-job-change.test.mjs` | `node --check` clean; 62 assertions pass, 1 correctly needs the database |
| **`a25-test-fixture-containment` had been red since `09ef631`** — the commit that stopped the admin console reporting `0` companies when it cannot read the table. It pinned the old spelling of the figure | `tests/a25-...` | removed the blind guard from `admin.html`, watched the new assertion go red, restored, watched it pass |
| **The curved-fence hints have a display site.** Three strings, translated into Spanish and French, that no screen could show — on the one mode where each of three taps does something different | `SurveyDrawScreen.kt` | `:app:compileDebugKotlin` exit 0 **and** fresh class files timestamped after the edit |
| **22 checks on the sandbox itself**, including the two mistakes made building it: a monkeypatch that a named import walked straight past, and a width probe that forked without bound | `tests/a235-...` | each assertion canaried |

### What this cycle did NOT do

- **Did not touch the 35 that genuinely need the world.** They are now a
  measured list rather than a guess, which makes item 53 sharper, not done.
- **Did not clean out the 70 orphan strings** (§3.5 of
  `UX_AND_PRODUCT_IMPROVEMENTS.md`). Checked for backing code first: the big
  clusters have none, so they are a plan written down and not built — clutter,
  not missing features. A clean-out is a separate pass.
- **Nothing pushed, deployed or applied.** Same four owner blockers as Cycle 3.

### The rule this cycle adds

> **A classification is a guess until something runs.** The runner had a
> careful, well-argued, conservative text classifier and a comment explaining
> why over-eagerness was the cheap direction. It was wrong 74 times out of
> 111, and the single worst case was the test written to catch it.
