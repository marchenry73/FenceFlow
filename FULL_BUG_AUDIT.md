# Full bug audit

25 November 2026, builds 928 → **956**.

Every defect below was **found, reproduced, fixed, and guarded by a test that
was watched failing first**. Where something was investigated and turned out
to be fine, it is in §4 — a negative result is a result, and leaving it out
would make this list look like the whole truth.

Severity: **P0** money or access is wrong right now · **P1** a customer or
crew member sees something wrong · **P2** latent, one grant or one deploy away
· **P3** cosmetic or internal.

---

## 1. P0 — money or access was wrong

### 1.1 Three company gates failed open — `053b35d`

`quote-view`, `invite-crew` and `price-job` each called `company_allowed` and
then **ignored the error path**. A suspended company's quote could still be
viewed and approved; crew could still be invited; jobs could still be priced.
A gate that returns an error and is not read is not a gate.

```ts
const { data: allowed, error: allowedError } = await admin
  .rpc("company_allowed", { cid: job.company_id });
if (allowedError || allowed !== true) { ... return json({...}, 404); }
```

### 1.2 The phone paid for the unpaid break — `252a691`

Break time was deducted from the hours *shown* but not from the hours *paid*.
Every shift with a recorded break was overpaid by the length of the break.
Fixed by making one property the single source of truth:

```kotlin
val breakHours: Double get() = if (hasRecordedBreak) (breakMinutes ?: 0) / 60.0 else 0.0
val paidHours: Double get() = (hours - breakHours).coerceAtLeast(0.0)
val payableHours: Double get() = if (isApproved) paidHours else 0.0
```

Note `payableHours`: **zero unless approved**. That is 1.3.

### 1.3 The Pay tab paid turned-down shifts — `09ef631`

The Pay tab summed shifts without checking approval, so a shift the owner had
explicitly **rejected** was still paid. The same screen's admin console showed
a zero where it could not read a figure, which reads as "nothing owed" rather
than "I could not tell you" — see `empty-answer-reads-as-good-news`.

Both now go through one shared predicate, `isPayableShift(t)`, so the two
screens cannot drift apart again.

### 1.4 `RECORD_MONEY` reported success and wrote nothing — `5fd5787`

Three things were built and never wired, and one of them silently reverted the
write it had just reported as saved. A user recorded a payment, saw it
confirmed, and it was not there.

Server-side enforcement of `RECORD_MONEY` still **needs
`supabase_a4_record_money_is_a_write_permission.sql`, which is not applied**.
Until it runs, the server is not enforcing this — only the page is.

### 1.5 A negative post count on a quote — `bc0f684`

A joined zero-length run produced a **negative** post count, which flowed into
the quantities a customer was billed for. Parity between the two pricing
engines was **green throughout**, because both engines agreed — on the same
mistake.

The clamp went into `applyJoinAdjustment` in both engines **in one commit**,
because shipping one without the other is how the office and the phone start
quoting different numbers.

> This is the clearest argument in this document for `a226` and `a232`:
> checking two implementations against each other cannot find an error they
> share. Checking them against arithmetic can.

---

## 2. P1 — a customer or a crew member saw it

| what | commit |
|---|---|
| The customer's quote page spoke English regardless of language, and silently hid anything it could not read | `a090dc1` |
| The signup page contradicted the pricing page, and guessed a figure when it could not read one | `a8e9cc2` |
| A customer who paid by Square was emailed **no receipt** | `b39ff95` |
| Roster sync overwrote real pay rates with zeros, and reset `can_clock_in` | `5fd5787` |
| **Curved fences were unreachable** — the tool was built, tested and never added to the mode list | `5fd5787` |

The curved-fence one is worth a sentence on its own. The feature existed, was
complete, and had **no chip in the UI**, so no one had ever used it. One line:

```kotlin
add(SurveyMode.CURVE to R.string.mode_curve)
```

It is now reachable for the first time — and therefore **completely
unexercised in the field**, with three hint strings that still have no display
site. Treat it as new, not as restored.

---

## 3. P1/P2 — the machinery that was supposed to catch these

These are not product bugs. They are the reason the product bugs survived.

| what was wrong | how wrong | commit |
|---|---|---|
| CI ran **19 of 333** test files on a push | a green tick meant almost nothing was checked | `adf9e0e` |
| **Two deploy gates ran *after* `deploy-pages`** | if either went red the site was already live | `053b35d` |
| The rebuild path was **143 files short and exited 0** | the "rebuild from scratch" story was untrue and said nothing | `12f9889` |
| `exportSchema` was off | **55 Room migrations, 0 testable**, and the history is gone | `e79d0f3` |
| Two guards were pinned to a function's **spelling**, not its rule | a rename walked straight past them | `e998d45` |
| Live tests paid `npx` a network round trip **per query** | they timed out instead of running | `cfabfb4` |
| `TRUNCATE` granted to `anon` on **48 of 69 tables** | RLS does not filter TRUNCATE; `audit_log` was among them | `6a9a2d3` (fix **unapplied**) |
| `anon` reads five `companies` columns `authenticated` is denied — one a bearer credential | nothing leaks today only because one policy returns zero rows | `f67106d` (fix **unapplied**) |
| Three `auth.uid() is null` "service role" hatches | `anon` satisfies that condition exactly as the backend does | `6bcba71` (fix **unapplied**) |
| Three pages fetched their **auth client from a third-party CDN** at run time | floating versions; the pinned one was not the one running | `11bca98` |

---

## 3b. P1/P2 — found on 25 Nov by running the tests nobody ran

The machinery in section 3 was itself measured, and three defects were behind
it. All three were invisible for the same reason: the file they live in was
classified "needs the network" by reading its text, so the suite never ran it
and printed a clean result.

| # | what | since | state |
|---|---|---|---|
| B-31 | **`tests/notify-job-change.test.mjs` cannot be parsed.** Commit `cfabfb4` inserted `import { CLI_CMD, CLI_PREFIX } ...` **inside another import's brace list**. `node --check` has failed on it ever since. It is the only unparseable file among the 389 `.mjs` files in the repo, and it covers the job-push audience — who gets told a job changed | `cfabfb4` | **fixed.** 62 assertions pass; one correctly reports it needs the database |
| B-32 | **`tests/a25-test-fixture-containment.test.mjs` has been failing.** It pinned `<b>${clients.length}${floorMark}</b>` in `admin.html`. Commit `09ef631` — *"the admin console lied by zero"* — wrapped every KPI figure in `num()`, which is the platform-blind guard that shows an em dash instead of `0` when the table cannot be read. The test went red on the formatting and stayed red | `09ef631` | **fixed**, and strengthened: it now also pins `num = v => platformBlind ? '—' : String(v)`, so what is defended is the em-dash-not-zero behaviour rather than a string |
| B-33 | **`tests/a221-the-offline-suite-is-honest.test.mjs` was excluded from the suite it watches.** It quotes the classifier's own regex as a test fixture; the classifier matched its own pattern inside it. `OFFLINE-BY-DECLARATION` could not save it, because `supabase CLI` is a credential marker and deliberately unwaivable. **Severity corrected down:** it *was* run — `tests.yml` has a named step for it — so it was not invisible. The real defect is that every one of its checks tests the classifier's **shape** and none tests its **results**, so it could not have found any of the 74 | the day it was written | **fixed** by measuring the results; a221 now carries seven checks tying it to stage 2, and proved itself live within minutes by catching an unrelated change of mine |

Severity note, stated plainly: none of the three was a defect a customer could
see. B-31 and B-33 were **absent guards**, and B-32 was a guard shouting at the
wrong thing. What makes them P1/P2 rather than housekeeping is the count behind
them: **74 tests** were in that condition, including every check on the
money-facing email, deposit and payment-link builders. A suite that reports
`238 of 238` while 74 of its members are inert is not a safety net, and three
rounds of audit had read its summary line as evidence.

---

## 3c. The same disease in the Kotlin suite — 25 Nov, cycle 5

Section 3b was the JavaScript suite skipping tests on a guess about their text.
`PRE_LAUNCH_BASELINE.md` had already named six places where the **Kotlin**
suite does something worse: the tests run, pass, and check nothing. Each was
read, confirmed and repaired, and each repair was watched failing against a
deliberate break of the thing it guards.

| # | the check | what it actually asserted | now |
|---|---|---|---|
| D-1 | `PaymentLinkGateTest`'s canary on minting a payment link | `val permissionOnly = true`, asserted directly. No input and no production change could fail it, and the premise it existed to state — that `ACCOUNTANT` carries `REQUEST_PAYMENT`, which is what makes the role half of the gate load-bearing — was asserted nowhere in the repository | reads `UserRole.ACCOUNTANT.defaultPermissions`. Watched failing with that permission removed |
| D-2 | `EstimateEngineTest`: "no change orders leaves the total exactly as it was" | `computeTotals(job, items, 100f)` vs `computeTotals(job, items, 100f, emptyList())`. There is no 3-arg overload — `changeOrders` defaults to `emptyList()`, so both sides were the identical call, and it was the test's only assertion. Doubling every price left it green | a total computed by hand from the owner's stated rules ($500 materials + $35 tax + $1,000 labour = $1,535), the change-order figures pinned at zero, and a change order proved to move the total. Watched failing with tax dropped from the sum |
| D-3 | `CachedIdentityContractTest` on the role parse | the second disjunct was `src.contains("?: return null")` — true by construction, because the assertion above it requires a string that *contains* that substring. The guard on the role parse, which every `canSeeMoney` and `canDelete` decision on a crew handset rests on, could be deleted outright | anchored inside `load()` (see B-35) and requires the role parse itself to both catch and bail. Watched failing with the guard removed |
| D-4 | `SignOutDecisionTest`, five tests including two planted failure cases | all five pinned `allowSignOut`, which **nothing in `app/src/main` called** — see B-34 | `DataOwnership.onSignedOut` now asks it, and a sixth test holds that wiring. Watched failing with the condition written out again |
| D-5 | `LogoAdjustTest`: "the sliders cannot be pushed past what the matrix can take" | the NaN case was switched off in place: `Float.NaN.takeIf { false } ?: 2f` is always `2f`. The case the test is named for never ran — and would have failed, because `coerceIn` does not clamp NaN | the case runs, over both infinities too, and `LogoCrop.colorMatrix` maps non-finite input to no adjustment. Watched failing with that guard removed. **Not a bug a customer could hit**: both call sites take the value from a Compose slider over -0.5f..0.5f. It is a contract guard that makes the test's own name true |
| D-6 | `RealRowsParityCheck`, the only phone-vs-server check against a real customer's rows | `assumeTrue`-gated on a fixture its own KDoc says is never committed, so it was the suite's single `skipped=1` and had **not executed a line since it was written** — see B-36 | the replay is extracted and driven by fixtures written in-process from the repository's own invented cases. 3 tests run every build; the real-rows test stays env-gated |

### Two defects found by fixing those

| # | what | since | state |
|---|---|---|---|
| B-34 | **The sign-out guard's tests were about dead code.** `SignOutDecision.kt`'s KDoc says it is "the pure half of the sign-out guard in `DataOwnership.onSignedOut`". It was not: `onSignedOut` wrote the condition out again as `!force && repository.hasUnsyncedWork()`, and nothing in `app/src/main` called `allowSignOut`. The two rules agreed by accident, so five tests — two of them deliberately planted failure cases — proved a function no handset reached, while nothing at all guarded the live condition losing its `!force`, which is "sign out anyway" silently doing nothing | the day it was written | **fixed.** `onSignedOut` delegates; the `!force` short-circuit on the measurement is kept on purpose, because a forced sign-out must not start failing on a database read |
| B-35 | **A second test class hides inside a file named after the first.** `LogoCropTest.kt` declares `LogoCropTest` (the crop rectangle) *and* `LogoAdjustTest` (the colour matrix). `--tests "*LogoCropTest*"` runs 17 tests, reports success, and silently skips the other class's 10. This was found the only way it could be: a canary that should have bitten did not, and the reason was that the test had never run. The full suite does run both, so nothing was unguarded — but every targeted run anyone has done on this file, mine included, measured half of it | the day the second class was added | **documented, not renamed.** Renaming a test class is how a guard pinned to a name rots; what this needs is the habit of filtering on the class, not the file |
| B-36 | **A diagnostic tool that had never run.** `RealRowsParityCheck` exists for the day the office and a phone disagree about a customer's money: export the rows, price them on the server, point the test at the file, read the first divergent stage. It was `assumeTrue`-gated on a fixture that by design is never committed, so Gradle counted it as not-failed and it sat untested from the day it was written. A tool that crashes when it is finally reached for looks exactly like two engines agreeing | the day it was written | **fixed.** The replay is a function, driven on every build by synthetic fixtures; one proves a clean replay, one proves a $1,000 discrepancy is *caught* and names the stage, one proves a fixture from another engine version is refused |

### And the same shape in the JavaScript suite, found by looking for it

Having repaired six Kotlin checks that could not fail, the obvious question was
whether the node suite had any. `a217-the-site-does-not-contradict-itself` --
the guard on robots.txt, the sitemap, the retired trial offer and the wordmark
-- had three:

| # | what | now |
|---|---|---|
| D-7 | its teeth for the robots/sitemap check read `['/lead.html'].includes('/lead.html')` — a literal array tested for the literal inside it. It proved that `Array.prototype.includes` works, and would have passed had the real parse of `robots.txt` stopped finding `Allow:` lines altogether | the parse is a function, and the teeth run **that** function over a bait `robots.txt` containing `Allow: /lead.html`. Watched failing with the Allow parse stubbed to `[]` |
| D-8 | its teeth for the staleness check read `'2026-08-17' < '2026-11-23'` — two literals, proving that JavaScript compares strings | the drift arithmetic is a function, and the teeth run it over the real historical fault (pages stating 17 Aug while carrying 23 Nov commits) and over an ordinary one-day edit, which must *not* fire. Watched failing with the drift stubbed to `0` |
| D-9 | its no-git fallback decided "is this a file" with `readdirSync.length && e.includes('.')`. The first half is the **arity of the `readdirSync` function** — a constant 2 — not anything about the directory. A directory named `v1.2` would have been skipped as a file; and the fallback had never run, because it only runs when `git ls-files` fails | asks `statSync(p).isDirectory()`, and is now held to git's own answer on every run, so the day it is needed is not the day it is first tried. Watched failing with the descent removed |

One thing checked and found **clean**, so it is recorded rather than left to be
re-audited: `git ls-files "website/*.html"` does match subdirectories — git's
pathspec `*` crosses `/` — so the retired-offer scan has always covered
`website/legacy/index.html`, the page it was written for. The worry that it had
not was mine, and it was wrong.

A sweep for the same four shapes across all 358 `.mjs` files under `tests/`
returned 16 candidates, of which 14 are false positives of the shape (a
variable subscript that looks like an array literal, a `.every` whose callback
reads outer state, the string `"11 !== 12"` inside a test's *name*) and two are
`a226`/`a26` reporting idioms where the condition is computed on the line above
or where the test's own name says it asserts nothing. **Recall limit, stated
rather than implied:** that sweep finds four shapes on a single line, so a
constant condition spread over several lines, or built from a variable that
only ever holds a literal, would not be found by it. Its own patterns were
proved to fire on planted bait first — and that check earned its keep
immediately by catching a bug in one of the four.

### One restored capability, and the second bug inside it

| # | what | since | state |
|---|---|---|---|
| B-37 | **"Reset scale" was deleted by a commit about something else, and its predicate was wrong anyway.** `c2aac7b` (14 Aug 2026, *"Stop Suggest Quantities duplicating"*) removed the button along with the Calibrate step beside it. Removing Calibrate from the grid was correct and the commit argues it well; removing the only way back from a wrong calibration was not, and it left `SurveyViewModel.resetGridCalibration()` reachable by nothing for three months. **The predicate it used was also wrong**: `calibrationPixelsPerFoot != PIXELS_PER_FOOT_GRID` compares against a flat `20f`, which is the grid's own scale only at a 400 ft extent (`GRID_CANVAS_SIZE / 20`). A 100 ft grid is 80 units per foot and a 25 ft grid is 320, so the line read "Using your own scale" to every owner whose grid is not 400 ft across — most of them — and offered to reset a scale that was already correct | `c2aac7b` | **fixed, and not restored as it was.** The question is now `DrawingScale.gridScaleIsCustom(job)`, against the grid's own units per foot with a 1% relative tolerance. `GridScaleIsCustomTest`, 8 tests, two canaries — one restoring the flat-20 comparison (4 reds), one making nothing custom (2 reds), both watched. Four strings added in all three languages; the deleted original was hardcoded English. **Not verified on a screen**: this project has no instrumented tests |

Who B-37 is for, stated so the fix is not oversold: a **grid-only** job carrying
a stale calibration. The one named in `resetGridCalibration`'s own KDoc has
`grid_extent_ft 25` against `calibration_pixels_per_foot 20` — a 16x error, the
same figure item 33 reports — and nothing is drawn on it, so no price has
moved. The photo-then-grid path keeps the photo's calibration deliberately
(`gridBackdropPlan` returns `seed = null` when the job already has one) and
lands in a branch that offers no scale controls at all, on the stated grounds
that "a photo job's scale is not the grid's to rewrite". That decision was left
alone. And resetting **reprices**: it routes through `setGridExtent`, which
rescales drawn geometry by the ratio, which is the point of it. The new status
text says so before the button is tapped.

**And the guard that should have caught the deletion had recorded it as
correct.** `tests/a41-footage-existing-sides` enumerates every function that
can move a job's scale and pins the screen's calls to an exact list:

```js
const want = ["applyCalibration", "clearSurveyImage", "ensureGridCalibration",
              "ensureSatelliteCalibration", "fitSurvey", "setGridExtent"];
```

`resetGridCalibration` is absent from that list, and the list was **right** --
after 14 Aug the screen genuinely no longer called it. So a41 went green for
three months over a deleted button, because an exact list records whatever the
code did on the day somebody wrote the list down. It is the same shape as a
guard made of an absence: correct, and silent about the thing that made it
correct.

It did earn its keep in the other direction: wiring the button up turned a41 red
within a minute, with the message its author left for exactly this moment -- *"A
new way to change the scale appeared. Before updating docs/FOOTAGE_DRIFT.md and
this list, confirm it cannot run when a side is added: that is the one thing the
diagnosis rules out."* Confirmed: the button is an `OutlinedButton` inside the
layers **dialog**, and adding a side is a tap on the canvas, so the one ruled-out
case still holds. The list and `docs/FOOTAGE_DRIFT.md` row 3 are updated, and
6e now doctors the call **away** and demands a41 goes red -- so the button cannot
be deleted silently a second time. Both directions watched: reverting the list
turns 2 red, restoring it turns them green.

| B-38 | **The person whose jobs vanished was told nothing.** `SessionManager.wipedForNewAccount` is raised when this phone's data is cleared because a different account signed in, and `acknowledgeWipe()` clears it. Nothing in `app/src/main` collected either, from the day they were written: a flag written for no reader. Signing in on a phone that held another company's jobs emptied the home screen in silence | the day it was written | **fixed.** A dismissible banner above the nav host in `MainActivity`, localized in all three languages. `WipeNoticeHasAReaderTest` keeps the flag read and the wording true |

What the banner is allowed to say is decided by when the flag is raised, and
that is worth spelling out because the careful-sounding wording would have been
the false one. `DataOwnership.onSignedIn` returns true in exactly two cases:
the previous owner was the guest demo, or it was a different company **and**
`hasUnsyncedWork()` was false. When there is unsynced work the wipe is refused
and `heldWork` is raised instead. So nothing recoverable has been lost by the
time this banner appears, and it says so. Telling somebody their unsynced work
is gone when it is not would be a false alarm about their own livelihood.

**Two of that test's three canaries found defects in the test**, which is the
only reason the third is worth reporting. The reader check asked whether the
source contained `wipedForNewAccount` — and `val wipedForNewAccount = false`, a
local variable reading nothing, satisfied it; it requires the qualified
`.wipedForNewAccount` now. The wording check took a fixed 2,000-character
window from `suspend fun onSignedIn(`, which runs into
`onSignedInWithoutCompany` and its identically-shaped guard, so deleting the
guard under test still found one; it is bounded at the next function now. Both
are the same mistake in two forms: **a region or a name that is nearly right
reads exactly like a check that passed.**

| B-39 | **A card that failed gave seven days and said nothing.** `ServiceStatus.graceEndsAt` has been decoded off the wire since the field existed and read by nothing. `company_allowed` admits a `past_due` company only while `coalesce(grace_ends_at, subscription_ends_at, '-infinity') > now()`, and `stripe-webhook/index.ts:1499` writes a seven-day grace when it marks a card failed — so a contractor kept working and the app stopped one morning with no warning. `supabase_access_gate_patch.sql` says it plainly: the only place anyone was told was the Billing tab if they happened to open it | the day the field was added | **fixed.** A localized warning banner in `MainActivity`, driven by `GraceNotice` — pure, 8 tests, 4 canaries. **Partial, and the part it misses is documented in the source:** the RPC sends the raw `grace_ends_at`, not the effective deadline, so a past-due company with no explicit grace but a future paid-through date is still warned about nothing. That needs a SQL change |

B-39 is the first item in this cycle a **customer could feel**: the others were
absent or inert guards. This one is a paying contractor losing access to the
job he is standing on, having been given a seven-day warning the app kept to
itself.

| B-40 | **Asking for an unplaced column silently discarded the sender somebody chose.** `supabase_r21_mail_fallback.sql` adds `mail_platform_settings.fallback_provider` and is not in `apply-order.txt`. Both send paths selected it beside `sender_provider`, so on a database without r21 the whole select fails — and `mail-send`'s error arm returned `primary: "resend"` while `admin-mail-send` ignored `error` entirely. The platform admin's chosen sender was replaced by resend on every send, while the admin panel kept reporting the choice, because `admin_mail_sender()` reads that column on its own | the day the fallback was added to those selects | **fixed in source, NOT DEPLOYED.** Separate reads: the primary from a column that certainly exists, the fallback alone and allowed to be absent. `tests/a237` holds the rule for any unplaced column, with four canaries. **Deploying it changes which service carries real customer mail**, so that is the owner's |

B-40 is the second item in this cycle a customer could feel, and it is the same
shape as B-39: a value the system had was discarded on the way to the person
who needed it. The difference is the direction of the silence — B-39 withheld a
warning, B-40 withheld a setting and reported it anyway.

Severity, stated plainly, and revised as this section grew: **none of the six
dark checks was a bug a customer could see, and neither were B-34, B-35, B-36
or B-37** — they are absent, inert or misdirected guards, and what makes them
matter is that 1,672 tests / 0 failures was an overstatement that three rounds
of audit used as evidence.

| B-41 | **A permission switch that decided nothing.** `SEE_REPORTS` is in all three role tables, exposed as `canSeeReports`, listed in `job-push.ts`, and offered as a per-person switch on `AccessScreen` — and read by no layer. Reports is gated on SEE_MONEY (`HomeAttention.kt:55`). Revoking it from a manager changed nothing; granting it to somebody without SEE_MONEY changed nothing | the day it was added | **switch hidden, permission kept.** It joins `CAPTURE_ENQUIRY` behind `AccessScreen`'s own `grantableToday`, which exists for precisely this ("a toggle that changes nothing is worse than no toggle"). **Not wired, deliberately:** gating Reports on it would take Reports from SALES, which holds SEE_MONEY and not SEE_REPORTS — somebody's access, so the owner's call. `PermissionsOfferedAreRealTest` holds that nothing reads it and that Reports still runs off SEE_MONEY |

**B-38, B-39 and B-40 are different, and this line used to say they were not.**
Each is something the system knew and did not pass on: a phone cleared with no
explanation (B-38), a seven-day deadline withheld (B-39), and a chosen mail
sender discarded while the console kept reporting it (B-40). B-39 and B-40 are
things a paying contractor could feel. Saying "none of these was
customer-visible" of the whole section would be the same kind of silence the
section is about. What they were is six places where the
suite's own count was overstated — 1,672 tests, 0 failures, with six of them
unable to fail. The reason that matters is the same one as in 3b: three rounds
of audit used those counts as evidence.

---

## 3d. The dashboard audit -- 26 Nov, cycle 6

Item 40 of the launch list: `website/dashboard.html`, 34,425 lines, the
largest unaudited surface in the product. Section 1 of
`UX_AND_PRODUCT_IMPROVEMENTS.md` had already named the bug class and said
where the rest of it would be -- "the most likely place for more of these" --
so this went looking for exactly that: **an empty answer rendered as good
news.** Nine, and five of them are money.

| # | What it was | Since | Now |
|---|---|---|---|
| B-42 | **The wizard priced a gate off a read that had not happened.** `companySetting(key, fallback)` destructured `data` alone, so any PostgREST error left `data` null and handed back the hardcoded fallback -- indistinguishable from a company that had set nothing. Four keys came through it: `gate_rate` ($20), `waste` (0%), `ot_after_hours` (40) and `ot_multiplier` (1.5x). The first is a **price** written onto every new job at creation and carried into the quote the customer signs; the last two are the **overtime rule** the pay tables split hours by. A company charging $450 a gate was quoted $20; a company paying overtime after 8 hours a day had it paid after 40 | the function's first day | `companySettingsRow()` keeps `ok`, one read for the whole row instead of four. The wizard **refuses to create the job** rather than invent a rate, and both pay tables say when the rule could not be read |
| B-43 | **A geocoder outage retired good addresses from the map for good.** `geocodeMissingJobs()` wrote `site_lat:0, site_lon:0` -- a permanent mark, no undo, read by nothing as "try again" -- in one `else` covering both *the geocoder looked and there is no such place* (true about the address) and *the geocoder did not answer* (true about the service). A 429 from a free geocoder, a 500, a redeploy: **25 jobs at a time** silently off the map forever | | only an **answer** writes the mark. A transport failure writes nothing and is counted. The satellite tool in the same file already did this correctly; this is that behaviour brought to the map |
| B-44 | **And then the empty map blamed the owner's addresses for it.** `mapNoneNote` reads *"addresses need street, city and ZIP (use Verify address on a job)"* -- right for a failed match, wrong for a service that never answered, and it sent the owner off correcting addresses that were already right | | three empties told apart: nothing to look up, looked up and not matched, or could not ask. A partial map says so too |
| B-45 | **Trash said "Nothing has been deleted" with a table unread.** `loadTrash()` reads seven tables and deliberately lets one failure through rather than emptying the list -- correct, and its comment says why -- but the failure only reached `console.error`. An owner hunting for something they deleted read its absence as gone for good, which is the one conclusion a recovery screen exists to prevent | | the unread kinds are kept and named, above the list **and** above the empty state |
| B-46 | **A blip took Mail away for the whole session.** `initMail()` runs once per sign-in and treated an RPC error as a no. A clean `false` is a plan or a role and is settled; an error is not, and it hid the Mail tab plus the five other things `canUseMail` gates until the next sign-in | | still a no for that paint -- a tab the server would refuse is worse -- but a no that asks again, three times, thirty seconds apart |
| B-47 | **The Billing list said "No payment requests yet" over a refused read.** `loadJobPayments()` turned an error into an empty list and showed the cheerful empty state under it. The owner's conclusion is that nobody has been asked to pay | | the empty state is suppressed on a failed read and the real reason is shown. Its own element, not a rewrite of `#payEmpty`, which carries a `data-t` key a language switch would undo |
| B-48 | **"No change orders on this job" over a refused read.** Change orders are money agreed **after** the quote was signed, and the sibling read in the very same `Promise.all` already reported its own failure -- this one did not. That is how a job gets invoiced without the extra work on it | | `jobExtras.ordersUnread`, and the panel says which empty it is |
| B-50 | **A company with a full crew shown as having none.** `loadAll` reads `employees` directly and falls back to `crew_roster()` when that comes back empty or erroring — the server function built for exactly this, because RLS hides the whole employee row from anyone without the pay permission. Its comment already said the right thing: a direct read coming back empty *"isn't necessarily 'no crew' — it's usually can't read this row"*. What it did not do was carry that one step further. When the **fallback itself** failed, `employees` became `[]`, so the Crew tab said "No crew members yet" and every assignment picker on every job was empty with it | the fallback's first day | `crewReadFailed`, set when the fallback errors and **cleared** on a read that works. The Crew tab says the list is unknown and names the pickers as empty for the same reason |
| B-49 | **A seat count claimed from a read that did not happen.** `"0 of 3 used"` is the figure an owner decides whether to buy a seat on, and it was printed from `error ? [] : data` | | "seats could not be counted" |

**The sweep, so the next pass knows what was covered.** 123 `catch` blocks
and 16 reads of the shape `error ? [] : (data || [])`. Most of both are
deliberate and say so in their own words -- `audit_log` ("an error here is a
permission answer, not a failure"), `ar_aging` ("only the function's real
answer is: an error stays an empty list"), `readStoredPaymentMethods` (whose
one-line comment states this whole rule and was the model for the fix to
B-42). **Two were left alone on purpose and the test holds their reasons:**
`refreshMailAllowance()`'s blank on failure, because a blank allowance
asserts nothing and its comment makes the case ("a number on a screen must
not be able to delay or fail an email"); and `renderCompanyLogo`'s null,
because the header keeps the name.

**B-50 was held back from the first commit of this audit and done on its
own**, because it is the widest-reaching of the set and the hardest to be
sure about: `employees` is read in 96 places in this file. Only one of them
renders an empty state keyed on it (`#empEmpty` on the Crew tab), which is
what made a narrow fix possible -- and the fix includes **clearing** the flag
on a read that works, because `loadAll()` runs again on a data reload and a
stale warning over a healthy list is the same bug pointing the other way.

**Two defects in my own tests, caught by this work rather than by me.**
`tests/a88` pinned the *spelling* of the call this fix renamed and went red
over a correct change -- the third time a guard pinned to a name has rotted
(MEMORY.md "Guards pinned to names rot"), and it was updated rather than
loosened. And `tests/a188`'s scanner, which forbids a test shelling out to
an unpinned Supabase CLI, was reading the **quoted fixtures** in `a221` and
`a235` as real calls: a false positive of my own making, red since cycle 5,
over two files I wrote. Its `EXEMPT` list was the first answer to that and
does not scale, because exempting a file stops the scan reading that file's
real code. It now skips a match that sits inside a string literal, and the
proof is in both directions: a planted real `spawnSync` in `a221` itself is
still caught.

---

## 3e. The dependency review -- 26 Nov, cycle 6

Launch item 56. A separate section from 3d because it is a different bug class
in a different half of the product, and folding it into that table made 3d's
own opening sentence -- "nine, and five of them are money" -- untrue.

`SECURITY_AUDIT.md` **A14** is the full result, including the two library
decisions that are the owner's and the reason each is not taken here. The one
defect it found:

| # | What it was | Since | Now |
|---|---|---|---|
| B-51 | **The one place a stranger's file meets an old parser had no bound.** `InvoiceParser.extractText` parses a supplier's invoice chosen from the phone's file picker -- through `pdfbox-android` 2.0.27.0, and Bouncy Castle 1.72 beneath it for anything signed or encrypted -- with **no size cap, no page cap and no timeout**. And `CatalogViewModel.importPdf` caught `Exception`, which an `OutOfMemoryError` is **not**: the known problems at those versions are allocation bombs, so the one failure certain to arrive was the one certain to get past the catch | the import's first day | **bounded with the office's own numbers**, not new ones: a streaming byte cap (not a check on the size the content provider reports -- one may report none, or lie), a page cap checked before the text is stripped, their own two sentences so a size refusal is not reported as "that PDF could not be read", and an `OutOfMemoryError` catch. `PdfImportIsBoundedTest`, 13 checks, holds the two limits EQUAL to the office's |

**The asymmetric sibling again, and it is the fourth time this cycle.** The
office, reading the same kind of file from the same kind of source, has had all
three bounds since its price-list import shipped -- `PP_MAX_BYTES` (5 MB, under
the comment *"a price list is kilobytes; this is for the wrong file"*),
`PP_PDF_MAX_PAGES` (40), `PP_MAX_ROWS` (3000), and separate refusals for
locked / broken / too-long. Every sharp finding in cycle 6 took this shape: one
read in a `Promise.all` reporting its failure while the one beside it did not;
the satellite tool writing nothing on a failed geocode while the map wrote a
permanent mark; and now one half of the product bounding a supplier's PDF while
the other did not. **The correct behaviour was already in the codebase every
time**, which is why the fix never had to invent a number.

**A hole in my own test, found by the sweep rather than by me.** Nine mutations
were planted in the shipped code; eight turned the suite red and one did not.
The check asked whether `cat_import_too_big` appeared anywhere in
`CatalogViewModel`, and a mutation that replaced it *inside the `TooBig` arm*
with the generic "could not be read" sentence stayed green -- because the same
string is used, correctly, by the `OutOfMemoryError` arm further down, and
`contains` found that one. Scoped to the arm, it bites. That is MEMORY.md
"Grep the region, not the body", for the third time in two cycles, and the
reason a mutation sweep is worth its fifteen minutes: the hole was in the test,
and nothing else would have shown it.

**The harness refused before it lied, too.** The sweep's first run reported
`BASELINE failures=None` and aborted. Gradle had left `testDebugUnitTest`
UP-TO-DATE on the unchanged baseline, so no result XML was written -- and a
harness that read "no new failures" off a stale file would have called an
unmeasured baseline green. `--rerun` fixed it; the refusal is the part worth
keeping.

---

## 3f. The share-and-bookmark layer -- 27 Nov, cycle 7

Launch item 46. Not an audit of one file this time but of one moment: what the
product looks like **at the instant somebody shares it or bookmarks it**. That
moment is invisible from inside the site, which is why nothing had ever been
checked there.

| # | What it was | Since | Now |
|---|---|---|---|
| B-52 | **Every share of the product was a bare line of text.** Not one of the ten shipped pages carried an `og:image`, so the outreach mail, a text message to a contractor and a paste into Slack all unfurled with no card at all. The site is the destination of the outreach mail, so this is the first thing a cold recipient sees of the product | the site's first day | `media/share-card.jpg`, 1200x630, on `index.html`, `privacy.html` and `terms.html`, with `og:site_name`, `og:image:alt`, the real dimensions and `twitter:card` (og:image alone is enough for Facebook, LinkedIn, iMessage, WhatsApp and Slack; X shows the small square card without it) |
| B-53 | **The only page on the domain with an icon was the retired one.** `legacy/index.html` -- noindex, superseded, carrying the *Legacy Solutions* placeholder mark of the previous product name -- was the single page with a `<link rel="icon">`. The homepage, the office a contractor keeps open all day, the quote a homeowner opens on their phone: all of them an unnamed blank tab. The asymmetric sibling for the fifth time this fortnight, and the fifth time the right behaviour was already in the tree | the site's first day | `website/favicon.svg` on all seven FenceFlowApp-branded pages, served from the root so subdirectories and `/dev/` resolve it. **The mark was not invented**: the path data and both colours are copied from `app/src/main/res/drawable/ic_launcher_*.xml`, the icon that ships on the phone -- and `#FF5A1F` is already the site's `--orange`, so the site and the app now show one mark. a239 compares the SVG against those drawables, so the two cannot drift |
| B-54 | **A mistyped or expired link showed the host's generic page**: no name on it, nothing to say whether the product was real or the link merely wrong, and no way back | the site's first day | `website/404.html` -- noindex, branded, three links out, and one sentence about the only URL people actually arrive on by mistake: a quote link, which is single-use and company-scoped, so "ask whoever sent it" is the only true advice |

**The finding underneath all three is the owner's, and it is why the card had
to be generated rather than chosen.** The obvious card was already in the repo:
`media/fenceflow-demo.jpg`, 1280x720, the poster of the homepage's hero video.
It cannot be used. **Its wordmark reads FENCEFLOW.** Commit 58df9f9
("FenceFlowApp, everywhere it is the name") settled that question for a reason
that is legal rather than cosmetic -- there is a live USPTO application
colliding on the shorter name -- and `tests/a217` pins the rule across every
page of the site. a217 is blind here because **the words are pixels**. The same
wordmark is burned into all 61 seconds of `fenceflow-demo.mp4`, which is the
hero of the one indexable product page. Putting that still into `og:image`
would have published the retired name to the most-copied place it appears.

So the card is generated by `scripts/build-share-card.mjs`, and generated from
things that already existed: the typeface is `barlow_condensed_bold.ttf`, which
**ships inside the Android app** (nothing downloaded, no licence touched); the
colours are read out of `index.html`'s own tokens at build time; and every word
on it is read out of that page's own `og:title` and `og:description`. The card
cannot say something the page does not, and a239 fails if the pitch is ever
retyped into the generator as a literal.

**What is NOT fixed, and is March's:** the video. Re-rendering 61 seconds of
motion design needs the source project, which is not in the repo. a239 pins the
poster's hash, so the day it is re-rendered the suite says so and asks the two
questions that matter then -- was the video re-rendered too, and can the poster
now be the card.

**Three pages were deliberately left unmarked, and the test pins each
omission** so that the next person to notice the gap has to read the reason
before closing it: `lead.html` is white-labelled to the contractor (the string
"FenceFlowApp" appears nowhere on it -- the homeowner filling it in is dealing
with the fence company); `fence-solutions/` is a different business's landing
page; `legacy/` is retired and carries another product's mark.

**A canary found a hole in its own canary.** The check that the hero poster can
never become the card was proved by rewriting `media/share-card.jpg` to
`media/fenceflow-demo.jpg` in `index.html` -- and it reported that it could not
catch it. `String.replace` takes the FIRST occurrence, and the first occurrence
was inside the comment I had just written above the `og:image` tag explaining
why the poster is not the card. The mutation landed in my own prose and the tag
was untouched. Mutate the value the check reads, not the file it sits in. That
is MEMORY.md "My check matched my own comment" for the third time, and the only
reason it surfaced is that the canary was watched rather than assumed.

**The sweep: 11 mutations planted in the shipped files, 11 red, 0 escaped** --
a stripped icon link, a relative one, the poster as the card, a stated width
that disagrees with the file, an og:image with no file behind it, a missing
`twitter:card`, a favicon repainted off-palette, a deleted 404, an indexable
404, our mark on the white-labelled lead page, and the pitch hardcoded into the
generator.

---

## 4. Investigated and found clean — do not re-audit these

**The conversion path, checked end to end and clean (27 Nov, item 46).** Four
suspicions, all disproved and recorded so they are not re-derived:

- **The homepage's primary CTA works.** `href="dashboard.html#signup"` appears
  three times; `dashboard.html` reads `location.hash === '#signup'` and calls
  `setAuthMode('signup')`, then clears the hash so a reload does not reopen it.
  The chain is whole -- which was worth proving, because an endpoint that works
  while the link into it does not is this repo's recurring shape.
- **No broken asset on any shipped page.** Every `src`/`href` on all ten pages
  was resolved against the tree; the only misses were template literals inside
  JavaScript (`src="'+url+'"`), not static references.
- **The one `href="#"` on the homepage is the language switcher**, with
  `preventDefault()` on it. The one link to `admin.html` is the deliberate
  "FenceFlowApp staff sign-in" in the footer.
- **The structured data makes no claim it cannot back.** `fence-solutions/` is
  the only page with `ld+json`, and it carries no `aggregateRating`, no review
  markup and no price -- the three things Google penalises and the brief
  forbids inventing. The demo video is likewise stamped "SAMPLE DATA ·
  FICTIONAL COMPANY" in every frame.

Titles and meta descriptions on the indexable pages were read and left alone:
all four say what their page is. The gap in keyword targeting is not a defect
to fix but a content decision -- there is exactly one indexable product page,
and more of them is writing, not engineering.

Each of these looked like a bug and was not. They are listed so the next pass
does not spend the same hours.

- **A language switch replacing a renderer's text (26 Nov 2026).** The sweep
  that found B-42…B-50 turned up a second shape worth checking, because
  `setLang()`'s own comment names it: `applyStaticText()` rewrites every
  `[data-t]` element, so where an element has **both** a `data-t` and a
  renderer that writes into it, the static text wins and replaces the more
  specific message. **21 such sites exist in `dashboard.html`** (187 ids carry
  a `data-t`). Checked all 21, and almost none of them can fire:
  - the four auth labels (`authTitle`, `authSub`, `authToggle`, `signIn`)
    looked like the worst case — switching language on the **sign-up** form
    would relabel it "Sign in". It cannot happen: `#langPicker` lives inside
    `#acctBox`, which is `display:none` until somebody is signed in, so there
    is no language control on the auth screen at all.
  - the dialog titles (`jobTitle`, `empTitle`, `catItemDialogTitle`,
    `supDialogTitle`, `tierDialogTitle`, `tplDialogTitle`) are set as a dialog
    opens, and those dialogs use `showModal()`, which traps focus — the
    account menu holding the picker is not reachable while one is open.
  - `renderFollowUps`, `renderAttention` and `renderBilling` are already
    redrawn by `setLang` for exactly this reason, which covers `attention`.
  **What is genuinely left is cosmetic and small:** `thisWeek`,
  `briefingBody` and `chaseList` are dashboard panels that `setLang` does not
  redraw, so switching language reverts them to their static placeholder until
  the next render. Not fixed; recorded here with the three names so the next
  pass does not re-derive the other eighteen.

- **PostgREST's 1000-row cap.** 150 reads swept; nothing truncates. The
  catalog is the one to watch — 128 rows of headroom (`f3de9ff`).
- **"Not priced" vs "priced at zero".** The distinction is handled correctly
  throughout; an earlier report that it was not was wrong.
- **The design system.** App and website agree to the exact hex on both
  accents and share a display family (`BRAND_AND_DESIGN_RECOMMENDATION.md`).
- **Per-row RLS evaluation as the cause of slow queries.** Two true
  measurements fitted the story; `EXPLAIN` refuted it
  (`PERFORMANCE_AUDIT.md` §1.1).
- **The pdf.js loader on the dashboard.** My own check accused it; it carries
  a pinned SHA-384 and refuses bytes that do not match. Better defended than
  the auth client was.
- **Indexes on the hot sync tables.** `(company_id, sync_id)` exists for
  exactly the query that needed it.

---

## 5. Defects in my own work, caught before they shipped

**r77 was inert, 3 Dec 2026, and only its own self-test said so.** The file
revoked five `companies` columns from `anon` and then asserted that no column
disagreed with `authenticated`. Applied live, it raised and rolled back: in
Postgres a **column-level revoke does not cut through a table-level grant**,
and `anon` held the table grant that `authenticated` had had revoked years of
commits ago. The statement ran clean, returned no error, and changed nothing
observable.

Two things kept this from shipping as a fix that fixed nothing. The self-test
asked about the OUTCOME (`does anon still read what authenticated cannot`)
rather than about the statement having run. And it sat inside `begin/commit`,
so the useless revoke was never committed either.

What it cost: the file's own reasoning section had argued carefully against a
table-level revoke, on grounds that were sound for a bare revoke and simply
did not apply to a revoke followed by re-granting the thirty ordinary columns.
Good reasoning about the wrong statement. `tests/a225` now checks the
mechanism directly — that `anon` holds no table-level SELECT — because the
outcome checks would have passed just as happily if the file had done nothing
and `authenticated` had happened to hold a table grant too.

**Cycle 7, 27 Nov -- four, and three of them were the same mistake in different
clothes.**

- **An LF block written into the only two CRLF pages.** The patch that added
  the icon joined its lines with a bare newline and applied it to all seven
  pages. `quote.html` and `admin.html` are CRLF files. `tests/a54` caught
  quote.html because it happens to pin that one file; **nothing pinned
  admin.html**, which took identical damage and would have shipped with it. I
  had checked line endings after the patch -- on five files, none of which was
  one of the two that mattered. a239 now asks it of every shipped page, and the
  canary was watched failing on admin.html specifically.
- **A patch script whose second edit undid its first.** It buffered the whole
  file before writing, which is the rule -- but it re-read from DISK for each
  edit, so two edits to one document were both computed against the original
  and the second write silently reverted the first. The lost section was
  noticed by grepping for it afterwards rather than by trusting the script's
  own "updated" line. Edits to one file must chain through one string.
- **A canary that my own comment ate.** Covered in 3f: `String.replace` took
  the first occurrence, and the first occurrence was in the prose I had just
  written above the tag.
- **A mutation that truncated the file it meant to mutate.**
  `io.open(f,'wb').write(io.open(f,'rb').read().replace(...))` evaluates the
  callee first, so the `'wb'` open emptied the file and the read returned
  nothing. The sweep still reported BITES -- on "admin.html carries the icon",
  because the page was now zero bytes. **A green sweep line is not proof the
  check you were testing is the check that fired**: read which assertion went
  red, not just that one did.


Recorded because a list of other people's mistakes with none of mine is not an
audit, it is a sales document.

| what I wrote | what was wrong with it |
|---|---|
| `a215` | miscounted a `json({error})` as an error read, and comment-stripping shifted line numbers, so it libelled an innocent file |
| `a216` | asserted the deploy was **not** the last step — a test that passes only while the bug exists |
| `a217` | went red on its own fix, because `iso >= lastCommit` has no tolerance |
| `a218` | anchored on the wrong code path and made three false accusations |
| `a220`, `a227` | line windows too small; a227 had to move to statement-based extraction |
| `a230` | three successive parser failures on concatenated Kotlin literals and `$table` interpolation |
| `a231` | `'%auth.uid() is n%null%'` **cannot match "is null"** — two assertions had passed over unfixed code |
| `a232` | the teeth block collapsed to asserting the literal `true` |
| `a233` | falsely accused a hash-verified loader; then `/\bsha384\b/` could not match `PP_PDFJS_LIB_SHA384` because `_` is a word character |
| `bc0f684` | targeted test runs were green; only the **full** suite caught that it broke the a61 tests |
| `PERFORMANCE_AUDIT.md` §1 | a confident causal story built on two correct measurements, withdrawn after `EXPLAIN` |

---

## 6. Still open

Everything here is either unapplied SQL or needs a decision. None of it is
mine to close.

1. ~~**Three security fixes written and not applied** — r76, r77, r78.~~
   **APPLIED 3 December 2026** on March's instruction, each verified from a
   live query rather than from an exit code. `GO_LIVE_CHECKLIST.md` §2 records
   what each one measured afterwards.
2. **Three `a4` files from before this work**, also unapplied. The first is
   what makes `RECORD_MONEY` real server-side (§1.4).
3. **The curved-fence tool has never been used** and its hints have no display
   site (§2).
4. **B2 — the empty money list on a second phone** — still needs one
   occurrence. When it happens: close and reopen the app once, and **do not**
   clear data or reinstall.
5. **Nothing executes a Room migration**, at database version 59.
6. **The CREW audience is untested** against live policies —
   `SECURITY_AUDIT.md` §3 calls it the audit's biggest hole, and it is the
   audience that touches pay.
