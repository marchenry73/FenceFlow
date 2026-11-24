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

## Not started — later cycles

| # | Task | Phase |
|---|---|---|
| 37 | No instrumented tests exist; no Room migration past V46 is tested at all, at DB version 59 | 8 — and it is the widest gap found |
| 38 | Dark checks: PaymentLinkGateTest, EstimateEngineTest self-comparison, CachedIdentityContractTest tautology, SignOutDecisionTest, LogoCropTest NaN, RealRowsParityCheck permanently skipped | 8 |
| 39 | Correct the two wrong documents (card fee "DONE"; the runner's "red on purpose" note naming a file that does not exist) | 1 |
| 40 | `website/dashboard.html` — 34k lines, the largest unaudited surface; the silent-emptiness class almost certainly lives in it | 6 |
| 41 | Brand and design recommendation; design system; Android and web visual work | 3, 5 |
| 42 | Security audit: cross-company, anonymous, suspended, webhook replay, storage grants | 7 |
| 43 | Financial accuracy: independent vectors with known answers, not engine-vs-engine | 6 |
| 44 | Offline and sync audit against the real device scenarios | 8 |
| 45 | Performance at volume; PostgREST 1000-row paging proofs | 11 |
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
