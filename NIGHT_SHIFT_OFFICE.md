# NIGHT SHIFT, OFFICE WEBSITE HALF (branch night-shift-2026-12-29-office)

The other half (the phone, `app/`) works in its own copy. What is open for both is in NIGHT_SHIFT.md; this file says what this half did with it. Nothing here is live.

**Next free: test a798 (up to a849), SQL r140.**

**Waits for the owner, after the order in NIGHT_SHIFT.md (r125 to r138):** r139 on the copy, then live. Deploy: stripe-webhook and square-webhook together (they share a file), payment-receipt, mail-send, mail-connect, invite-crew, hoa-letter. Then the website push.

## Done 29 Dec (12:10 cycle)

- [x] **A business that could not be created at sign-up said nothing** (LIVE; a792). The form came back under "Creating your account…" that never ended. Now it says the account is ready, why the business was not made, and which button tries again (en/es/fr), with the name still typed in. If an earlier try had worked and only its answer was lost, the office opens. A browser that refuses storage no longer turns a made account into an error.
- [x] **A Stripe refund moved to a new day when Stripe wrote about it again** (LIVE; a793). `refund.updated` comes days after `refund.created`, and each one stamped "now" and wiped the office's note. Same for a retried payment and a won chargeback (Stripe and Square). One rule now, `firstTelling` in `_shared/record-payment.ts`. Rows already moved keep the wrong day.
- [x] **A scheduled email went out after its author lost company email** (LIVE; a794). The sweep now asks the database gate's own questions for the author: SEE_MONEY, then the owner's switch. A switch that cannot be read waits for the next sweep.
- [x] **A receipt the mail provider was too busy for was lost, and the row said "sent"** (LIVE; a795). Asked again twice; an outright refusal gives the claim back; an answer that may have gone out keeps it, so nobody gets two.
- [x] **A company email that is not an address failed every crew invitation and HOA letter** (LIVE; cases added to a145 and a772). It is left off as the reply address.
- [x] The Email tab said FenceFlowApp mail was unavailable when only the Brevo key is set (LIVE; case added to mail-connect).
- [x] **"Import their data"** (LIVE; a796): "12,50" came in as 1250; "Unpaid", "Unsigned" and "Not approved yet" came in as finished or won jobs; old deposits were dated today, so they counted as this month's money and went into this month's QuickBooks file. A date box now asks, starting at the last day of last month.
- [x] The profit and money-owed reports stopped at 1,000 jobs without saying so (LIVE; a796). Read in pages now.
- [x] **A manager's ordinary save could turn a deposit into "Paid in full"** where the job's live total had drifted below the agreed price (LIVE by the repo's SQL; `supabase_r139_paid_in_full_by_the_agreed_price.sql`, NOT APPLIED; a797). One expression, edited in the live body. The file ends with a list of jobs already wrong.
- [x] A payment no longer waits on reading change orders when no accepted price stands (record-payment.ts).

## Open, website and server (carried, in order)

- [ ] guest-trial takes unlimited unauthenticated inserts (needs a per-connection limit in SQL).
- [ ] Access gaps (e), (g), (h) in NIGHT_SHIFT.md; r136 guards photo UPDATE only, not INSERT.
- [ ] Per-foot pay by completion: needs a record of which credits a payroll file has paid. Do not use `PAY_BY_COMPLETION_SINCE` before that. It switches on by itself on 3 Jan 2027 if this branch goes live first.
- [ ] Setup wizard's Standard build boxes and the New client wizard's Build boxes do not ask about a number the browser cannot read.
- [ ] A receipt whose one request never reaches payment-receipt is still not asked for again.
- Owner first: Connect Stripe can switch card payments off; the panel-width post count; the change-order price before and after acceptance.

## For the phone worker

- The phone's sign-up says only "Account created" when a confirmation is needed, takes 6-character passwords where the website wants 8, shows a raw database error for a mistyped team code, and its three setup buttons are not held while busy.
- The phone may show the same "Paid in full" on a manager's save until r139 is live; nothing to change in the app for it.

## See it on screen

- Sign-up, no connection at the last step: open the office sign-up, fill it in, go offline right after the account is made. Look for the red line with the reason and "Create my company".
- Import: Jobs, "Import their data", paste a job list with a Paid column, Preview. Look for "Date for money already collected" under the counts, on the last day of last month. Switch the kind to Customers: the box goes away.

## Log

**29 Dec, 12:10 cycle.** Started on a clean tree at 0f6960d0. Took the website half of the sign-up item, then the small open server and office items in order.
- Whole offline suite: 743 test files run, 743 pass, 0 fail; 36 of 779 files not run (35 need the live world, 1 needs supplier PDFs off this PC). After it, one missing space was put into an import line of stripe-webhook and its four test files were run again: pass. Only a792 to a797 are new; none was run against the old code first, so "fails without the fix" is by reading.
- Not checked: no browser, phone, Deno type check, Postgres, Stripe, Square or mail provider was used. r139 was run only as a text edit on the repo's copy of the function; the live body was not seen.
- Strongest arguments against: the import's default date is a guess, and money from the old system still lands in last month's figures unless he changes it. A salesperson whose mail switch was never set stops sending scheduled letters, which is what the gate already says for letters sent by hand.
- Two test stand-ins gained the reply-address helper the HOA letter now uses (a600, a772); no check was changed.
