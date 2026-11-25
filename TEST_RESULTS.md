# Test results

25 November 2026, build **956**.

Every figure here was read from an artefact — a result file, a summary line, a
catalog — never from an exit code. That rule exists because a Gradle run in
this work returned **exit 127** (a shell error, nothing ran) and would have
been recorded as a pass by anything reading `$?`.

---

## 1. What ran

| suite | result | how it was read |
|---|---|---|
| **Kotlin unit tests** | **1,672 tests, 0 failures, 0 errors, 1 skipped** | parsed from all 170 `testDebugUnitTest/*.xml`, written 24 Nov 20:01 |
| **Node offline suite** | **237 of 237 pass, 0 fail, 0 timeout** | the runner's own summary line, 25 Nov |
| Android instrumentation | **nothing to run** | `app/src/androidTest` contains 0 files |
| Live-database tests | **not run** | 109 files need credentials or the Supabase CLI |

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
- **109 live tests** were not run.
- **`SECURITY_AUDIT.md` A2 and A7** are the audit's claims, not measurements.
  A1, A3, A4, A5 and A6 were verified; two were worse than reported.
- **No load testing.** Every measurement in `PERFORMANCE_AUDIT.md` comes from
  a database holding 13 companies and 45 jobs.

---

## 6. The honest shape of this

237 and 1,672 are good numbers, and they are not the same thing as "the
product works". What they mean precisely:

- the **pure** layers — pricing arithmetic, takeoff geometry, parsers,
  language files, SQL text — are well covered, and that coverage found real
  money defects in this work;
- the **impure** layers — a real database under real policies, a real phone
  under a real migration, a real browser with a real session — are covered by
  the 109 that did not run and by nothing at all.

Every defect found in this work was in the second group. That is not a
coincidence, and it is the single most useful sentence in this document.
