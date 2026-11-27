# Final launch report

25 November 2026 · 30 commits, starting from build **927**

**Nothing has been pushed. Nothing has been deployed. No SQL has been applied.
No APK has been built or published. No price, customer or credential has been
touched.** The live site and the live database are exactly as you left them.

---

## Verdict

# NOT READY FOR LAUNCH

**And not because of the code.** The code is in materially better shape than
it was: five P0 money-or-access defects fixed, each with a test that was
watched failing first; CI coverage up from 19 test files to 316; the two
deploy gates that ran *after* the deploy now run before it.

It is not ready because of four things, **all of which are yours and none of
which is a programming task**:

1. **Nobody knows whether Stripe is in live mode or test mode.** Either
   nobody can subscribe, or no real money has ever been collected. One of
   those is true today and nothing in the repository can tell you which.
2. **The Terms of Service has `[STATE]` and `[COUNTY, STATE]` in the
   governing-law clause**, in all three languages, and other companies are
   already subscribed against it.
3. **The shipped contract template still contains**
   `[REPLACE THIS BLOCK BEFORE USING THIS CONTRACT]`.
4. **Three written security fixes are not applied**, including `TRUNCATE`
   granted to `anon` on 48 of 69 tables.

Fix those four and the verdict becomes **READY FOR CONTROLLED LAUNCH** —
a small number of contractors you can call, not a public push. None of the
four is large. Items 1–3 are decisions; item 4 is four commands.

There is also a fifth thing that is not a launch blocker but is a business
risk you should price before spending on the name: **USPTO application
50012622 is live in your classes, claiming first use in 2023.**

---

## 1. What was wrong

Five P0 defects where money or access was actually wrong:

- **Three company gates failed open.** `quote-view`, `invite-crew` and
  `price-job` each called `company_allowed` and ignored the error path — so a
  **suspended company's quote could still be approved**, crew still invited,
  jobs still priced.
- **The phone paid for the unpaid break.** Break time was deducted from the
  hours shown and not from the hours paid. Every shift with a break was
  overpaid.
- **The Pay tab paid shifts you had turned down.** A rejected shift was still
  summed into what was owed.
- **`RECORD_MONEY` reported success and wrote nothing.** A payment was
  recorded, confirmed on screen, and silently reverted.
- **A quote carried a negative post count.** A joined zero-length run produced
  a negative number that flowed into billable quantities — and the parity gate
  between the two pricing engines was **green throughout**, because both
  engines had the same bug.

Five P1 defects a customer or a crew member could see: the quote page spoke
English regardless of language and hid what it could not read; the signup page
contradicted the pricing page; **a customer who paid by Square was emailed no
receipt**; roster sync overwrote real pay rates with zeros and reset
`can_clock_in`; and **curved fences were unreachable** — built, tested, and
never added to the mode list.

And the machinery that should have caught all of it: **CI ran 19 of 333 test
files**; two deploy gates sat *below* `deploy-pages`, so a red one meant the
site was already live; the "rebuild from scratch" path was 143 files short and
exited 0; `exportSchema` was off, making all 55 Room migrations untestable.

Full list with commits: `FULL_BUG_AUDIT.md`.

---

## 2. What was fixed

All ten product defects above, each with a canary watched failing first.
Plus:

| | before | after |
|---|---|---|
| test files run by CI per push | 19 | **316** |
| gates on the deploy path | 20, two below the deploy | **22**, all above it |
| Room migrations with an exported schema | 0 of 55 | v59 onward |
| third-party code on the three session pages | the whole auth client | **none** |

**The third-party client is worth its own paragraph.** `dashboard.html`,
`admin.html` and `welcome.html` each fetched `@supabase/supabase-js` from a
public CDN **at run time** — the code that holds your session token and runs
every database read. Measured in a real browser: that one line issued
seventeen further requests, and the packages underneath were resolved from
semver *ranges*, so the version pinned in your source was not the version
running (`2.39.0` asked for, `gotrue-js 2.119.2` served). It could change with
no commit and no deploy, and if that host were down **nobody could sign in,
be paid, or subscribe**. Now vendored, frozen to exactly the versions that
were already running, with a deploy gate so it cannot come back.

---

## 3. What was redesigned

**Nothing, deliberately — and this is a recommendation, not an omission.**

The app and the website already agree to the **exact hex** on both accents
(`#FF5A1F`, `#0E8C7B`), share Barlow Condensed as the display family, and
differ only on three neutrals by a few points. `Color.kt` carries the
reasoning for every choice, and the font is bundled rather than downloaded for
a stated reason: *the first cold start in a yard with no signal would render
fallback, and the first cold start in a yard is exactly this app's job.*

Replacing that would be churn and would discard better reasoning than I could
substitute. Evidence: `BRAND_AND_DESIGN_RECOMMENDATION.md`.

One real thing was found by opening the site rather than reading it, and
**fixed**: on a phone the header hid every section link with no menu button,
so the one link that converts — Pricing — was in the DOM and painted
nothing. Most visitors are on a phone. It is now one 64px row at 375px, with
`a234` as a deploy gate. The live wordmark also still reads FENCEFLOW, fixed
in the tree and not yet pushed.

**And one finding I withdrew.** I reported the hero showing `Concrete bags 0`
and `$0` and put it first on the list. It was my own instrument: those are
count-up animations driven by `requestAnimationFrame`, and the Claude browser
pane was hidden — a hidden pane is not composited, so rAF never runs, while
`document.visibilityState` still reports `"visible"`. Measured 0 frames in a
second hidden, 26 in four seconds shown; shown, every counter lands on 31, 2,
2, 2, 34, 37 and **$9,840**. The hero is fine. The correction is recorded in
`BRAND_AND_DESIGN_RECOMMENDATION.md` §2.1 rather than quietly removed.

---

## 4. What new improvements were implemented

- **`a226` — 33 pricing invariants** checked against *arithmetic*, not against
  the other engine.
- **`a232` — 120 material-takeoff invariants**, and the first thing ever to
  drive `suggestQuantities` from node. It enforces the contract written in
  `takeoff.ts` itself, which nothing had been testing.
- **`a233`** — no session-holding page may run unverified third-party code,
  now a deploy gate.
- **`.github/workflows/tests.yml`** — the whole offline suite on every push,
  deliberately outside the deploy path.
- **`scripts/build-vendor-supabase.mjs`** — reproducible vendoring.
- **`scripts/measure-policy-cost.mjs`** — compares only the calls made between
  two snapshots, because comparing cumulative means would show nothing.
- **`CHATGPT_BRIEF.md`** — a 32 KB pasteable brief generated from live repo
  facts, which you asked for.
- **Three security migrations written** (r76, r77, r78), each with positive
  controls in both directions, each in one transaction that raises rather than
  half-applies.

---

## 5. What competitors do better

From `COMPETITOR_RESEARCH.md` and `COMPETITIVE_FEATURE_MATRIX.md`:

- **Polish and onboarding.** The established field-service products have had
  years of designers on them. A contractor who has seen one will find yours
  rougher in the first ten minutes.
- **Integrations.** QuickBooks, payroll, supplier catalogues, calendars — they
  connect to things you do not.
- **Trust signals.** Case studies, reviews, named customers, support SLAs,
  SOC 2. You have none of these, and **I have not invented any.**
- **Scale.** Crews of fifty, multi-branch, franchise structures.

---

## 6. What FenceFlowApp does better

- **It is a fencing product, not a generic field-service product with fencing
  bolted on.** Post counts, panel coverage, concrete per post, gate posts,
  curved runs, join adjustments — competitors make you type these as line
  items.
- **It works in a yard with no signal.** Offline-first, with a real sync
  engine. The font is bundled for this reason. Most competitors are web apps
  that go blank.
- **The takeoff *is* the quote.** You draw the fence and the price falls out
  of the drawing.
- **The price comes from your catalog**, not a generic rate card.
- **Price is honest for a one-person crew.** The competition prices for firms
  with an office manager.
- **It was built by a fence contractor on his own jobs**, and that is the
  strongest line on your homepage because it is true.

---

## 7. What tests passed

| | result | read from |
|---|---|---|
| Kotlin unit tests | **1,716 tests, 0 failures, 0 errors, 1 skipped** | all 176 result XMLs, written within 0.08 s of each other by the run being reported. Was 1,672 before cycle 5 and 1,703 before cycle 6; every addition is accounted for individually in `TEST_RESULTS.md` §1 |
| Node offline suite | **317 of 317, 0 fail, 0 timeout** | the runner's summary line, both stages (240 direct + 77 sandboxed; 35 of 352 need the world) |
| `a221` (the suite's own honesty) | 28 of 28 | in the suite now — it had only ever been run by hand, because it was skipped by the classifier it tests |

Never from an exit code. A Gradle run in this work returned **127** — a shell
error, nothing ran — and anything reading `$?` would have recorded it as a
pass.

---

## 8. What tests failed

**None, at the end.** During the work, deliberately: every canary was watched
failing with its real error before its fix, and eleven of my own tests were
wrong first — one asserted the literal `true`, one could not match the string
it was searching for, one went red on its own fix, one accused an innocent
file. All eleven are listed in `FULL_BUG_AUDIT.md` §5.

One failure matters beyond the list: commit `bc0f684` broke the `a61` tests.
**Targeted runs were green.** Only the full suite caught it.

---

## 9. What remains unverified

Read these as *unknown*, not as fine.

- **35 live-database tests did not run.** They need credentials or the
  Supabase CLI. The **CREW audience** is among them — the one that touches
  pay, and what `SECURITY_AUDIT.md` calls the audit's biggest hole. That
  figure was 109 until it was measured rather than read off the files: 74 of
  those tests run perfectly well with the network blocked and had been skipped
  on a guess about their text. See §6 of `TEST_RESULTS.md`.
- **Nothing has ever executed a Room migration**, at database version 59 with
  55 migrations. `app/src/androidTest` has zero files.
- **The phone's Kotlin pricing engine is not property-tested.** The 33
  invariants hold for the server half, which is the half node can call.
- **No screen has been seen on a handset.** The curved-fence tool is reachable
  for the first time and **has never been used by anyone**.
- **No load testing.** Every performance number comes from a database holding
  13 companies and 45 jobs.
- **Where the 45–105 ms per call actually goes.** Five causes eliminated by
  measurement; the query itself runs in 0.75 ms. The answer is in the Supabase
  dashboard — CPU, connections, compute tier — which I cannot reach.
- **`SECURITY_AUDIT.md` A2 and A7** are the audit's claims, not my
  measurements. A1, A3, A4, A5, A6 were verified; two were worse than
  reported.
- **No dependency review** on either the Gradle tree or the web client.
- **B2** — the empty money list on a second phone — still needs one
  occurrence. When it happens: close and reopen the app once, and **do not**
  clear data or reinstall.

And one honest correction: the first draft of `PERFORMANCE_AUDIT.md` named
per-row RLS as the cause of the slow queries, with two correct measurements
behind it. `EXPLAIN` refuted it in one line. The withdrawal is left visible in
that document's §7.

---

## 10. What requires your approval

### Decisions only you can make

1. **Is `STRIPE_SECRET_KEY` `sk_live_` or `sk_test_`?** Everything commercial
   hangs on this.
2. **The free month and Stripe's trial collide.** r75 grants 30 days;
   `create-checkout-session:335` sends `trial_period_days=14`. An owner who
   picks a plan on day 1 is charged on **day 15**.
3. **Terms clause 14** — the governing-law state and county.
4. **The contract template** — the block that says to replace itself.
5. **Does `support@fenceflowapp.com` actually receive mail?** It is the only
   contact on the homepage, in the privacy policy, in the terms, in every crew
   invitation and in four billing refusals — and Pro at $349 advertises
   "Priority support". Send one line to it from outside and confirm a reply
   gets out.
6. **The USPTO refusal.** Read it, then buy fifteen minutes of a trademark
   attorney's time. Changing the name is cheap today and expensive once quote
   links are bookmarked and an APK is signed under it.
7. **Should a manager be able to send as `billing@`?** Today they can. The read
   policy on `mail_accounts` has no per-account clause, so anyone who passes
   `can_use_company_mail()` — every manager by default — can open and send from
   every mailbox the company has. Written up as `SECURITY_AUDIT.md` **A13
   (P1)**; it is a product decision before it is a code change, and it is not a
   cross-company leak. **If the answer is no, the order matters more than the
   fix:** the function it needs (`can_use_mailbox`) exists only in an unapplied
   migration, and `_shared/mail/caller.ts` refuses on an RPC error, so shipping
   the caller first takes company mail down for everybody.
   `tests/a236-a-caller-never-precedes-its-function.test.mjs` fails if that
   happens by accident.
8. **Place and apply `supabase_r21_mail_fallback.sql`, and then decide whether a
   mail fallback should be configurable at all.** r21 is not in
   `apply-order.txt`, and until 25 Nov both send paths asked for its column
   beside `sender_provider` — so on a database without it, the sender you chose
   was silently replaced by resend while the admin panel kept showing your
   choice (`FULL_BUG_AUDIT.md` B-40). The reads are separated in source now,
   **which needs deploying**, and deploying it changes which service carries
   real customer mail: if r21 is applied nothing changes, and if it is not,
   behaviour goes from "always resend" to "whatever you configured". That is
   yours to deploy. `admin_set_mail_fallback` also still has no caller, so
   nothing can configure a fallback even once r21 is in.

### SQL to apply, in this order

```powershell
node scripts/apply-migrations.mjs --apply --only supabase_r76_revoke_truncate.sql --yes
```
```powershell
node scripts/apply-migrations.mjs --apply --only supabase_r77_anon_column_grants.sql --yes
```
```powershell
node scripts/apply-migrations.mjs --apply --only supabase_r78_trusted_backend_not_null_uid.sql --yes
```

Then the three `a4` files from before this work — the first is what makes
`RECORD_MONEY` real server-side. Details and evidence: `GO_LIVE_CHECKLIST.md`
§2. (`r79` is deliberately **not** in that list; `PERFORMANCE_AUDIT.md` §1.3
explains why.)

### Then, and only in this order

1. Deploy the edge functions — **`price-job` first.** Both engines carry a
   version stamp and the newer wins, so shipping the phone first lets it
   overwrite a newer office with an older answer.
2. Commit, then build, then publish. **Never commit between the build and the
   publish** — `versionCode` is the commit count, so a commit in between makes
   the APK and the release disagree.
3. **Verify the APK you published is the one you built** — its own
   `output-metadata.json` and its mtime, not the publish script's summary. A
   publish has silently shipped a stale APK here before.
4. A push to `main` **is** a production deploy of the website.

---

## 11. Is the product actually ready to launch?

**No — today. Yes — plausibly this week, to a controlled group.**

The honest summary in four sentences:

**The engine is good.** The pricing, the takeoff, the offline sync, the
domain modelling — that is a real product built by someone who knows the
trade, and the tests added in this work found its remaining money bugs rather
than discovering it was rotten.

**The scaffolding around it was thin, and is now less thin.** Nineteen test
files in CI, gates below the deploy, a rebuild path that lied, a dependency
fetched live from a stranger's server. Those are fixed.

**The commercial layer is unfinished, and it is unfinished in ways only you
can finish.** A payment system nobody can confirm is collecting money, a
contract that tells you to replace it, a Terms with a placeholder where the
jurisdiction goes.

**And the riskiest ground is the ground nobody has walked.** 35 live tests
unrun, no migration ever executed at version 59, the crew path untested
against live policies, and no screen seen on a real handset. Every defect
found in this work was in the impure layer — the real database, the real
browser, the real phone. That is not a coincidence, and it is the best reason
to launch to five contractors you can telephone before launching to the
public.

---

### Documents from this work

`PRE_LAUNCH_BASELINE.md` · `LAUNCH_TASKS.md` · `SECURITY_AUDIT.md` ·
`COMPETITOR_RESEARCH.md` · `COMPETITIVE_FEATURE_MATRIX.md` ·
`GO_LIVE_CHECKLIST.md` · `BRAND_AND_DESIGN_RECOMMENDATION.md` ·
`PERFORMANCE_AUDIT.md` · `TEST_RESULTS.md` · `FULL_BUG_AUDIT.md` ·
`FINANCIAL_ACCURACY_AUDIT.md` · `UX_AND_PRODUCT_IMPROVEMENTS.md` ·
`CHATGPT_BRIEF.md`

### Constraints held throughout

No production deploy. No live SQL. No price change. No customer charged. No
customer email sent. No production payment configuration touched. No customer
data deleted. No credential replaced. No APK published. The signing key at
`C:/keys/fenceflow-release.jks` was never read, moved or overwritten. Nothing
staged with `git add -A`. No testimonial, customer count, revenue figure or
capability invented. No claim of legal compliance or security certification.
No passing result fabricated — every figure in this report was read from an
artefact.

Your own uncommitted files were left untouched: `RATE_SHEET_2026-10-16.txt`,
`docs/MAKAYLA_EMAIL_DRAFT.md`, `docs/MAKAYLA_QUOTE_READY.md`, and the
generated `supabase/.temp/cli-latest`. They are still untracked and still
exactly as they were. The brief said there were seven pre-existing files;
there were five, and four remain in the tree now.
