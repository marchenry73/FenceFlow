# Financial accuracy audit

25 November 2026, build **956**.

Scope: every path where a number becomes money — a quote, a deposit, an
invoice, a payment, a crew wage. Not the subscription business model, which is
`GO_LIVE_CHECKLIST.md` §0.

---

## 1. There are two pricing engines, and that is the central fact

| | where | who runs it |
|---|---|---|
| Kotlin | `EstimateEngine.kt` | the phone, offline, in the yard |
| TypeScript | `supabase/functions/_shared/pricing/` | the office, via `price-job` |

They must agree to the cent. Both carry a version stamp and **the newer one
wins**, which is why `price-job` deploys *before* any phone build — ship the
phone first and it overwrites a newer office with an older answer. On 5 Oct
the phone ran `2026.10.9` while `price-job` was still on `2026.10.8`: two days
of the office quoting a gate differently from the phone, with the parity gate
green the whole time.

### 1.1 Parity proves agreement, not correctness

This is the most important sentence in this document, and it was earned the
hard way in this work.

A joined zero-length run produced a **negative post count** that flowed into
billable quantities (`bc0f684`). The parity corpus was green, because parity
compares the two engines to **each other** — and both had the same bug.

So two new suites check the engines against **arithmetic**, not against each
other:

- **`a226` — 33 pricing invariants.** Totals, tax, discounts, minimums,
  rounding, sign.
- **`a232` — 120 material-takeoff invariants.** Including the contract
  written in `takeoff.ts` itself, which nothing had been testing: *"MUST AGREE
  WITH gateAreaEntries, post for post — POST_CAP is priced off totalPosts and
  the line concrete off totalPosts − gatePosts, so a disagreement bills caps
  and bags for posts that are not in the ground."* That file's history is a
  list of that going wrong three times.

`a232` is also the first thing ever to drive `suggestQuantities` from node.
Before it, the only behavioural coverage of the takeoff went through
`priceJob` and compared engines — which is exactly how the negative count
survived.

**Still uncovered: the Kotlin engine is not property-tested.** The 33
invariants hold for the server half, which is the half node can call. Both got
the same fix and the Kotlin compiles. That is not the same as being tested.

---

## 2. Minimums — two of them, and they are not what a summary says

Corrected during this work, because I had got it wrong first:

| | what it floors | default |
|---|---|---|
| `minimumLaborCharge` | the **labour** line only | `0.0` |
| `minimumJobCharge` | the **grand total** | `0.0` |

The "$200 floor" is a **company default** (`defaultMinimumLaborCharge`) that
*seeds* `Job.minimumLaborCharge` when a job is created. It is not a hard floor
in the engine, and a job can carry any value including zero. The website's
import defaulted `minimum_job_charge` to 0 where the app used 200; that is now
aligned.

Anyone reasoning about "the minimum" without separating those two will reach a
wrong conclusion about what a quote should total.

---

## 3. Crew pay

Three defects, all P0, all fixed, all now behind one shared predicate so the
screens cannot drift:

1. **Break time was shown as deducted and paid as if it were not.** Every
   shift with a recorded break was overpaid.
2. **The Pay tab paid rejected shifts.** A shift the owner explicitly turned
   down was still summed.
3. **The admin console printed `0`** where it could not read a figure —
   indistinguishable from "nothing owed".

```kotlin
val paidHours:    Double get() = (hours - breakHours).coerceAtLeast(0.0)
val payableHours: Double get() = if (isApproved) paidHours else 0.0
```

Two names, deliberately. `paid` is what the work was worth; `payable` is what
may leave the bank. Collapsing them is how (2) happened.

**Not verified:** none of this has been exercised against live RLS as a CREW
user. `SECURITY_AUDIT.md` §3 records that as the audit's biggest hole, and it
is precisely the audience that touches pay.

---

## 4. Payments in

| path | state |
|---|---|
| Stripe subscription checkout | **see §5 — may be collecting nothing** |
| Square payment | fixed: a customer who paid was emailed **no receipt** (`b39ff95`) |
| Deposit on re-price | the deposit is recalculated when a quote is re-priced |
| Deposit after approval | `supabase_a4_deposit_is_pinned_after_approval.sql`, **not applied** |
| `RECORD_MONEY` permission | **not enforced server-side.** `supabase_a4_record_money_is_a_write_permission.sql` is not applied — the page enforces it, the server does not |

Webhook signature verification and replay protection were checked and are
sound (`SECURITY_AUDIT.md` §4).

---

## 5. The question that decides whether any of this matters

`website/welcome.html` and `website/dashboard.html` carry the **same** price
ids, and a comment in the repo calls them "the same test-mode price ids the
dashboard uses". Two possibilities:

- the secret is **live** and those ids are test → every checkout fails with
  "No such price", and **nobody can subscribe**;
- both are **test** → checkout works and **no real money has ever been
  collected**.

Settle it by reading the prefix of `STRIPE_SECRET_KEY` in the Supabase
function secrets: `sk_live_` or `sk_test_`.

And separately: `supabase_r75_first_month_free.sql` grants **30 days**, while
`create-checkout-session/index.ts:335` sends
`subscription_data[trial_period_days]=14`. An owner who picks a plan on day 1
of his free month is charged on **day 15** — sixteen days early. Three ways
out, all yours, in `GO_LIVE_CHECKLIST.md` §0.2.

**I have not touched either.** Changing live prices, charging customers or
altering production billing is explicitly outside what I may do.

---

## 6. What this audit does not cover

- **Tax.** Rates, nexus, and whether the product's tax handling is correct for
  any jurisdiction. That is an accountant's question, not a code review's.
- **Any claim of accounting compliance.** None is made.
- **Reconciliation against real bank or Stripe statements.** Nothing here was
  compared to money that actually moved.
- **Refunds and chargebacks** as a flow.
- **The Kotlin engine under property tests** (§1.1).
- **Crew pay under live RLS** (§3).
