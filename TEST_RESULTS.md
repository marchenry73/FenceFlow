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
| **Kotlin unit tests** | **1,672 tests, 0 failures, 0 errors, 1 skipped** | parsed from all 170 `testDebugUnitTest/*.xml`, written 24 Nov 20:01 |
| **Node suite, stage 1** | **238 of 238 pass, 0 fail, 0 timeout** | the runner's own summary line, 25 Nov |
| **Node suite, stage 2** (new) | **75 more pass with the network blocked** | the runner's stage-2 summary line, 25 Nov |
| Android instrumentation | **nothing to run** | `app/src/androidTest` contains 0 files |
| Live-database tests | **not run** | 35 files, measured rather than guessed — see section 6 |

The Kotlin figure is from build 954. `git diff --name-only 68e99f5 HEAD -- '*.kt'`
returns nothing, so no Kotlin has changed since that run and the result still
describes the current tree. That is stated rather than assumed because stale
test classes have faked a pass in this project before.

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
| run by the offline suite | 238 | **313** |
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

## 7. The honest shape of this

313 and 1,672 are good numbers, and they are not the same thing as "the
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
