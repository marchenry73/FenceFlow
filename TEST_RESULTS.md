# Test results

25 November 2026. The suite figures below were read from a run on
`bdb6e94` (build 963); the Kotlin figures are from build 954, as section 1
says. A build number naming the commit that contains it chases its own
tail — two commits went on that earlier in this work — so these name a
commit that already exists.

Every figure here was read from an artefact — a result file, a summary line, a
catalog — never from an exit code. That rule exists because a Gradle run in
this work returned **exit 127** (a shell error, nothing ran) and would have
been recorded as a pass by anything reading `$?`.

---

## 1. What ran

| suite | result | how it was read |
|---|---|---|
| **Kotlin unit tests** | **1,716 tests, 0 failures, 0 errors, 1 skipped** | parsed from all 176 `testDebugUnitTest/*.xml`, every one written within 0.1 s of the others by the run being reported — checked, because stale classes have faked a pass here before, and because a loose staleness window had quietly accepted a previous run's files |
| **Node suite, stage 1** | **240 of 240 pass, 0 fail, 0 timeout** | the runner's own summary line, 26 Nov |
| **Node suite, stage 2** | **77 more pass with the network blocked** | the runner's stage-2 summary line, 27 Nov. 240 + 77 = **317 of 317, 0 fail, 0 timeout**, with 35 of 351 genuinely needing the world |
| Android instrumentation | **nothing to run** | `app/src/androidTest` contains 0 files |
| Live-database tests | **not run** | 35 files, measured rather than guessed — see section 6 |

The Kotlin figure is from a run of this tree, not an earlier build. It was
1,672 before cycle 5 and the extra seven are accounted for one at a time:
`RealRowsParityCheck` went from 1 test to 4 (+3), `SignOutDecisionTest` gained
the check that holds its subject wired in (+1), `LogoAdjustTest` gained the
non-finite case (+1), `TestClassesAreFindableTest` is new (+2),
`GridScaleIsCustomTest` is new (+8), `WipeNoticeHasAReaderTest` is new (+3),
`GraceNoticeTest` is new (+8), and `PermissionsOfferedAreRealTest` is new
(+5). 1,672 + 31 = **1,703** at the end of cycle 5. Cycle 6 adds
`PdfImportIsBoundedTest` (+13), the bounds on the one place a stranger's PDF
is parsed: 1,703 + 13 = **1,716**, across 176 result XMLs. The figure is
itemised every time because a test count that moves by an unexplained amount
is the first sign of a class that stopped being collected.

**The one skip is still one skip**, and it is the right one:
`RealRowsParityCheck`'s real-rows test needs a fixture exported from a live job
and is gated on an environment variable. What changed in cycle 5 is that the
machinery it depends on is no longer gated with it — see section 7.

---

## 2. Coverage changed more than the pass count did

| | before this work | now |
|---|---|---|
| test files in `tests/` | 333 | 346 |
| run by CI on every push | **19** | **237** |
| gates on the website deploy path | 20, **two of them below the deploy step** | 21, all above it |
| Room migrations with an exported schema | **0 of 55** | v59 onward |

The 19 is the number worth pausing on. Before this work, CI ran nineteen of
three hundred and thirty-three test files. The rest existed, passed locally,
and guarded nothing — a green tick on a push meant almost nothing had been
checked. `.github/workflows/tests.yml` now runs the whole offline suite on
every push, deliberately *outside* the deploy path so a slow suite cannot
block a publish.

The "two of them after the deploy" is the same shape: two gates sat below
`actions/deploy-pages`, so if either went red the site was already live. That
was confirmed from the run's own step order — steps 27, 28, 29 of run
45320703201 were `deploy-pages`, then the two gates — not inferred from the
workflow file. `a216` now refuses any test step placed after the deploy.

---

## 3. The 109 that did not run, grouped by why

> **Superseded by section 6.** This grouping came from the text classifier,
> and the classifier was measured afterwards: 74 of these 109 run perfectly
> well with the network blocked. The 35 that genuinely need the world are the
> real list. The grouping below is kept because the reasoning in it is what
> was believed at the time, and because which patterns misfired is the useful
> part.

```
  supabase CLI ....... needs the pinned CLI and a linked project
  http ............... makes a real request
  supabase client .... constructs a client
  service key ........ needs a credential
```

These are not failures and not passes. They are **unknown**, and they include
the live RLS probes — which is the same gap §4 of `SECURITY_AUDIT.md` records
for the CREW audience. Run them with:

```powershell
node scripts/run-website-tests.mjs
```

### One classification bug, found and fixed

`a233` — a new deploy gate — was classified `http` and silently skipped,
because it *quotes* CDN URLs in its own fixtures. The suite still printed a
clean **236 of 236**. A check that never runs reports nothing, and nothing
reads as fine.

The runner now honours one declaration line in a test file, waiving only the
two markers that describe the *shape* of a call (`http`, `supabase client`)
and never the three that describe *credentials*. Every declaration is printed
in the run header, so it is auditable rather than a quiet exemption. That is
how the count went 236 → 237.

**Nothing has audited the other 109 for the same mistake.** Some of them may
also be offline tests that merely mention a URL.

---

## 4. Tests written in this work, and what each one caught

Each was watched failing with the real error before the fix, and the ones
marked ✗ caught a defect in my own first attempt at them.

| test | what it proved |
|---|---|
| a223 | `TRUNCATE` granted to `anon` on 48 of 69 tables |
| a225 | `anon` reads five `companies` columns `authenticated` is denied |
| a226 | 33 pricing invariants against arithmetic, not against the other engine |
| a228 | a **negative post count** on a quote, which parity was green on |
| a229 | all 55 migration steps present and registered |
| a231 ✗ | three `auth.uid() is null` hatches — and that `'%auth.uid() is n%null%'` cannot match "is null", so two assertions had passed over unfixed code |
| a232 ✗ | the takeoff bills what it stands; its first teeth block collapsed to the literal `true` |
| a233 ✗ | three pages fetching their auth client from a CDN; its first version falsely accused a hash-verified loader |
| a235 | the sandbox cannot be talked out of it — 22 checks, including the named-import hole that had run two live-database tests before it was found |
| `PermissionsOfferedAreRealTest` | that `SEE_REPORTS`, whose per-person switch is now hidden, is still read by nothing — and that Reports is still gated on SEE_MONEY, so the reasoning for hiding it cannot go stale. Its canary scans for SEE_MONEY and demands more than one reader, because "no readers" would otherwise pass on a scan that found nothing |
| a237 | that no column whose migration is unplaced is selected beside one that is — because the whole select fails and the error arm's default replaces a value somebody configured on purpose. Found `sender_provider` being discarded that way. Ten checks, four canaries, prints the state it guards |
| `GraceNoticeTest` | the countdown a past-due owner should have been seeing: the seven days `stripe-webhook` actually writes, a part-day rounding up rather than down, both spellings of a Postgres `timestamptz`, and silence once access has already stopped. Takes a fixed instant rather than the real clock, so it cannot start failing in March. Four canaries: always-null, a past date still warning, rounding down, and ignoring `allowed` |
| `WipeNoticeHasAReaderTest` | that the wipe flag is read and acknowledged somewhere a person will see it, and that `onSignedIn` still refuses to wipe unsynced work — because the day that guard changes, the banner's "nothing was lost" becomes a lie. **Two of its three canaries found defects in the test itself**: a bare-name check satisfied by a local variable, and a fixed-size source window that ran into the next function's identical guard |
| `GridScaleIsCustomTest` | when a grid job is on a scale that is not its grid's — and that the predicate the drawing screen used to ask (`!= PIXELS_PER_FOOT_GRID`, a flat 20) was wrong for every grid that is not 400 ft across. Two canaries: restoring the old comparison turns 4 red, making nothing custom turns 2 red |
| a236 | that a `can_use_mailbox` caller can never ship ahead of the migration that defines it. Written because the gap it guards (`SECURITY_AUDIT.md` A13) has a fix whose *order* is the dangerous part: the mail path refuses on an RPC error, so the caller-first version of the fix is a company-wide mail outage. Prints the state it is guarding on a green run, so 13 passed is not read as "closed" |

---

## 5. What is still untested, stated plainly

- **Nothing executes a Room migration.** `exportSchema` is on now so steps
  after v59 can be tested; v4–v58 never emitted a schema and that history is
  gone. `app/src/androidTest` has zero files. The app is at database
  version 59 with 55 migrations and no test has ever run one.
- **The phone's Kotlin pricing engine is not property-tested.** The 33
  invariants hold for the server engine, which is the half node can call.
  Both engines got the same fix and the Kotlin compiles.
- **No screen has been seen on a handset**, and the curved-fence tool became
  reachable in this work and has never been used by anyone.
- **109 live tests** were not run — a figure section 6 corrects to **35**:
  the other 74 run fine with the network blocked and were skipped on a
  guess about their text.
- **`SECURITY_AUDIT.md` A2 and A7** are the audit's claims, not measurements.
  A1, A3, A4, A5 and A6 were verified; two were worse than reported.
- **No load testing.** Every measurement in `PERFORMANCE_AUDIT.md` comes from
  a database holding 13 companies and 45 jobs.

---

## 6. The guess was measured, and it was wrong 74 times out of 111

Section 3 grouped the skipped tests "by why" using the runner's text
classifier: a test was called live if it so much as mentioned a way out of the
process. Deliberately over-eager, on the reasoning that over-eagerness costs
only coverage the suite never had.

That reasoning was wrong, and the way to find out was to stop reading the files
and run them. Every skipped test now runs a second time inside
`scripts/sandbox/`, where `fetch` and the outbound commands throw. Three
outcomes: it passes (so it reached nothing), it is seen reaching out (so it
genuinely needs the world, and the runner prints what it called), or it does
neither — which is red.

| | guessed | measured |
|---|---|---|
| run by the offline suite | 238 | **317** |
| needs credentials or the network | 110 | **35** |

**74 tests existed, passed, and protected nothing.** (The suite's own line
reads 75: the seventy-fifth is `a235`, written in this work and classified live
because it quotes the commands it blocks.) Three of the 74 were worse than
merely idle:

- **`a221-the-offline-suite-is-honest`** — the test written to stop precisely
  this. It quotes the classifier's own regex as a literal, the classifier
  matched its own pattern inside it, and so the watchdog was excluded from the
  suite it watches. `OFFLINE-BY-DECLARATION` could not save it: `supabase CLI`
  is a credential marker and deliberately unwaivable.

  **Correction to my own first account of this.** I wrote that a221 "had never
  run". It had: `.github/workflows/tests.yml` runs it as a named step of its
  own, and I had run it by hand. What was true is narrower and more useful —
  a221 checks the classifier's *shape* (its markers, its bait cases, its
  exit code) and never its *results*, so it could not have found a single one
  of the 74. A watchdog that runs and cannot see the thing it was pointed at
  is a different failure from one that never runs, and the fix is the same:
  measure the outcome. a221 now carries seven checks tying it to stage 2.
- **`notify-job-change.test.mjs`** — not merely skipped, **unparseable**. Commit
  `cfabfb4` inserted `import { CLI_CMD, CLI_PREFIX } ...` *inside another
  import's brace list*. `node --check` has failed on it ever since. It is the
  only unparseable file of the 389 `.mjs` files in the repo; fixed, and it now
  reports 62 passing assertions and one that needs the database.
- **`a25-test-fixture-containment.test.mjs`** — red since `09ef631`, the commit
  that stopped the admin console reporting `0` companies when it cannot read
  the table. That fix wrapped every KPI figure in `num()`; the test pinned the
  old spelling `${clients.length}` and has failed on a formatting change ever
  since. The assertion now checks the property and additionally pins the
  platform-blind guard itself, so the em-dash-not-zero behaviour is what is
  defended rather than a string.

The pattern in all three is one sentence: **a check that does not run reports
nothing, and nothing reads as fine.**

### Why there is no exemption list

The first design for stage 2 was a committed list of tests allowed to fail in
the sandbox. It was dropped. A hardcoded list drifts behind the thing it
describes — this repo has a backup script whose table list ran 13 tables
behind — and the rule needs none: *passes* and *was seen reaching out* are both
acceptable outcomes, and everything else is red. A test added tomorrow is
covered the day it lands.

### What guards the guard

`tests/a235-the-sandbox-cannot-be-talked-out-of-it.test.mjs`, 22 checks. The
sandbox is now load-bearing: one that quietly stopped blocking would mark every
live test "offline" and run live-database tests in CI. Two of its checks exist
because of mistakes made building it:

- The first version monkeypatched `cp.spawnSync`. A **named** import binds to
  the builtin's snapshotted export, so the patch missed exactly the tests that
  matter — and two live-database tests had already run against the live
  database before the hole was found. The block is a module resolve hook now,
  and a235 pins that.
- The second version proved it was "not too wide" by spawning `node -e 0`,
  whose own preload ran the same check, which spawned another. It forked
  without bound and had to be killed. The width probe spawns nothing now, and
  a235 pins that too.

---

## 7. The Kotlin suite had the same disease, in a worse form

Section 6 is a suite that **skipped** tests on a guess. This is a suite that
**ran** them: six checks that executed, passed, and could not fail. They were
named in `PRE_LAUNCH_BASELINE.md` §2 and are itemised in `FULL_BUG_AUDIT.md`
§3c; the short version is three tautologies, one test of dead code, one case
switched off in place, and one test that had never executed a line.

Three of them are worth stating here because of what they were guarding:

- **The canary on minting a payment link** asserted `val permissionOnly =
  true`. Its real premise — that `ACCOUNTANT` carries `REQUEST_PAYMENT`, which
  is the entire reason the gate checks the role and not just the permission —
  was asserted nowhere in the repository.
- **`EstimateEngineTest` compared the engine with itself.** `computeTotals(job,
  items, 100f)` against `computeTotals(job, items, 100f, emptyList())`: there
  is no three-argument overload, so both sides were the identical call, and it
  was that test's only assertion. Doubling every price left it green. It now
  pins a total computed by hand from the owner's stated rules.
- **The only phone-vs-server check against a real customer's rows had never
  run.** It is the tool for the day the office and a phone disagree about a
  job's money, and it was `assumeTrue`-gated on a fixture that by design is
  never committed, so Gradle counted it as not-failed from the day it was
  written. A diagnostic that crashes when it is finally reached for looks
  exactly like two engines agreeing.

Each repair was watched failing against a deliberate break of the thing it
guards — six breaks, six reds, each restored. That matters more than usual
here, because five of the six checks had passed every run of their lives.

### The canary that did not bite, and why it is the useful finding

One of the six came back GREEN against a break that was definitely in place: I
had removed the guard, and a probe printed the non-finite matrix to prove it.
The test had not held. It had not run. `LogoCropTest.kt` declared two test
classes, and `--tests "*LogoCropTest*"` runs the first, reports BUILD
SUCCESSFUL, and silently skips the second. Gradle does not warn, because the
filter matched something.

The full suite always ran both, so nothing was unguarded. What was broken is
the targeted run — which is what anybody uses while fixing something, and what
every canary in this project is run with. Across the whole suite exactly **2 of
170** classes were in that position; both are now in their own files, and
`TestClassesAreFindableTest` fails on the next one, naming the file and the
class. No exemption list, for the reason in section 6: a list drifts behind the
thing it describes, and this rule needs none.

The general lesson is narrower than "canaries are good" and more useful: **a
canary proves nothing until you have seen the test it belongs to execute.** A
GREEN canary has one more meaning than the three already written down in this
project — missing test, inert guard, another code path — and the fourth is that
the runner never reached it.

---

## 8. The honest shape of this

317 and 1,716 are good numbers, and they are not the same thing as "the
product works". What they mean precisely:

- the **pure** layers — pricing arithmetic, takeoff geometry, parsers,
  language files, SQL text — are well covered, and that coverage found real
  money defects in this work;
- the **impure** layers — a real database under real policies, a real phone
  under a real migration, a real browser with a real session — are covered by
  the 35 that still cannot run here and by nothing at all. That number was 109
  until the guess was measured, which makes the hole smaller than it looked and
  **much** sharper: those 35 are irreducibly about the world, not about text
  that mentions it.

Every defect found in this work was in the second group. That is not a
coincidence, and it is the single most useful sentence in this document.
