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

## 4. Investigated and found clean — do not re-audit these

Each of these looked like a bug and was not. They are listed so the next pass
does not spend the same hours.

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

1. **Three security fixes written and not applied** — r76, r77, r78, in that
   order. `GO_LIVE_CHECKLIST.md` §2 has the commands.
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
