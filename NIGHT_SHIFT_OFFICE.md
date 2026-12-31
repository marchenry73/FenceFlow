# NIGHT SHIFT, OFFICE WEBSITE HALF (branch night-shift-2026-12-29-office)

The other half (the phone, `app/`) works in its own copy. What is open for both is in NIGHT_SHIFT.md; this file says what this half did with it. Nothing here is live.

**Next free: test a813 (up to a849), SQL r145.** (a812 used 31 Dec: a job's place follows its address; quote-map joins the deploy list below.) (a807 used 30 Dec: an edited job is not paid per-foot twice; see "Inventory 2026-12-30" in NIGHT_SHIFT.md, which also lists a reader's notes on the morning email and the running costs.)

**Waits for the owner, after the order in NIGHT_SHIFT.md (r125 to r138):** r139 on the copy, then live. Deploy: quote-map (a812, any time), stripe-webhook and square-webhook together (they share a file), payment-receipt, mail-send, mail-connect, invite-crew, hoa-letter, guest-trial, stripe-connect, and the new morning-email. Then the website push. Then, each on the copy first: r140 (after the payment-receipt deploy), r141 (any time), r142 (only AFTER the website push, or the live page's "Withdrawn approvals" list fails), r143 (after the morning-email deploy; the switch shows only once it is run), r144 (any time; the running-costs box shows only once it is run). r140 and r143 need pg_cron, pg_net and Vault, as r85 and r97.

## Done 29 Dec (22:00 cycle)

- [x] **What is left after rent and the rest** (new; r144 NOT APPLIED; a806). The 20:00 cycle left the SQL, the sums and the test; the page half was missing and is built now. Reports, Business report, Job profitability: an owner or manager who sees money types what the business costs a month, and a tile takes this period's share off the profit of the jobs installed in it. Not shown when the report is filtered to some jobs (a line says why). Advanced-reports plans only, like the panel it sits in. en/es/fr.
- [x] **The morning email lists a job on every day it runs** (not live yet; a802). It named a three-day job on its first morning only, so the letter could say "no jobs today" with a crew on site. Now it follows the calendar's rule (a day per 8 hours of estimate, Sundays skipped) and says "day 2 of 3"; a job finished early drops off.

## Done 29 Dec (20:00 cycle)

- [x] **"Connect my Stripe account" could switch a company's working card payments off** (by main's code; only reachable where the STRIPE_CONNECT_* settings exist, not checked; a805). Finishing it stored the account id that create-payment-link refuses. It now refuses before anything is written, until a webhook for connected accounts exists (`STRIPE_CONNECT_WEBHOOK_SECRET`; do not set it before that is built). Needs a stripe-connect deploy.
- [x] r136 and photo INSERT: decided, not built. A crew login may add a photo to any job of its company on purpose (r51, r111), and refusing one would strand an honest phone's photo taken on a job it has since left. A row that names another file shows only what storage already lets that reader open.

## Done 29 Dec (18:00 cycle)

- [x] **Per-foot pay could be in no payroll file** (LIVE; a803). The office's file took its weeks from approved shifts only: a per-foot job finished in a week nobody clocked in was left out, and a crew that never clocks in got "nothing to pay". The phone's file had both. Now per-foot pay inside the report's dates opens its own week.
- [x] **The two known holes of pay by completion are no longer silent** (a803). When somebody worked on a job after the week it was first marked finished, the export names the person, job, amount and week, and says to check it was paid. A warning, not the durable fix (see Open).
- [x] **Every payment receipt went out in English** (LIVE; a804). It now uses the language she approved in, else the one she last read the quote in (r130), else English. A lookup that fails never holds the receipt back. Goes with the payment-receipt deploy already listed.
- Looked at and left: access gap (h). The pay-link box is offered to Sales on the phone on purpose today, so closing it takes away a working feature. Moved to "Owner first".

## Done 29 Dec (afternoon cycle, finished and reviewed in the 16:00 review cycle)

The afternoon cycle was cut off before it committed or wrote anything here. The 16:00 cycle read all of it line by line as a reviewer and changed three things (marked "review"), but was cut off too, and so was the 18:00 cycle, before its commit. The 20:00 cycle read it all again; what it ran is in the log.

- [x] **A script could fill the guest demo table** (LIVE; a798). guest-trial now takes 20 new devices an hour from one connection and 300 an hour over everybody; a known device is always answered. A refused phone gets the short offline demo, not "your demo is used" (checked against GuestTrialApi.kt by reading). The per-connection count lives in the function's memory, so it is best effort; the 300 is counted in the table.
- [x] **A build or a gate could be saved at zero or with "6ft" in a box** (LIVE; a799). The New client wizard's Build and Runs steps, the Setup wizard's Standard build, the template window and the satellite tool now refuse text in a number box, a negative, and an empty height or width that pricing counts by (en/es/fr). A zero that means something (gap, bags) still saves.
- [x] **A receipt whose one request was lost is asked for again** (LIVE; r140 NOT APPLIED; a800). A database clock looks every 15 minutes for a cleared card payment 10 minutes to 3 hours old with no receipt and asks payment-receipt through a second door with its own Vault secret. Review: the clock leaves out test jobs and suspended or sandbox companies, which the function skips every time and which could have stood in front of a real one.
- [x] **Access gaps (e) and (g)** (LIVE; r141 and r142 NOT APPLIED; a801). A mail note keeps its author and only its author changes its words. Marking a customer "told" needs company email. The price agreed before a drawing changed is no longer readable by crew over REST; the office asks a function that answers only to who may see money. The office page works before and after r142.
- [x] **The owner's morning email** (product plan; r143 NOT APPLIED; a802). Settings, Your alerts: "Email me every morning" and an hour (4 to 11). Off until switched on, one a day to the login address, in the browser's time zone and the office's language at the time of saving, nothing on a day with nothing to say. Today's jobs and crew lead, website requests unanswered, agreed jobs with no day, quotes waiting 3 days or more, money owed on finished jobs (only for who may see money). Review: **a manager kept to their own jobs (SEE_MONEY, EDIT_JOBS and SCHEDULE_AND_ASSIGN all taken away) would have been sent every job's customer and address**; the function, the switch and the save now ask what sees_all_jobs() asks, and switching it off is refused to nobody.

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

- [ ] Per-foot pay by completion: needs a record of which credits a payroll file has paid. Do not use `PAY_BY_COMPLETION_SINCE` before that. It switches on by itself on 3 Jan 2027 if this branch goes live first.
- [ ] Morning email, known limits: money owed does not take a card dispute off; a browser time zone Postgres does not know is refused with the plain "Not saved" line.
- Owner first: may Sales and the accountant put any payment link on a customer's quote page (gap (h); a salesperson could put their own)? the panel-width post count; the change-order price before and after acceptance.

## For the phone worker

- The phone's sign-up says only "Account created" when a confirmation is needed, takes 6-character passwords where the website wants 8, shows a raw database error for a mistyped team code, and its three setup buttons are not held while busy.
- The phone may show the same "Paid in full" on a manager's save until r139 is live; nothing to change in the app for it.

- The phone's payroll file has the credits in the right weeks already, but not the office's new warning about a job worked on after the week it was first marked finished (`payrollDatedEarlier`, a803).

## See it on screen

- Payroll: Reports, "Payroll CSV", with a per-foot job finished in a week with no approved shifts. Look for the crew member's line in the file for that week. For the warning, reopen a finished job, clock a later shift on it, finish it again and export only the later weeks: look for "Not in this file, check it was paid" under the button.

- Sign-up, no connection at the last step: open the office sign-up, fill it in, go offline right after the account is made. Look for the red line with the reason and "Create my company".
- Import: Jobs, "Import their data", paste a job list with a Paid column, Preview. Look for "Date for money already collected" under the counts, on the last day of last month. Switch the kind to Customers: the box goes away.

- Morning email (only after r143 is on the copy): Settings, Your alerts, under "Your daily briefing". Look for "Morning email", the switch and the hour list; switch it on and look for "Saved. It comes in this computer's time zone…". Before r143 nothing is drawn there.
- Running costs (only after r144 is on the copy): Reports, Business report, "Job profitability". Type 6000 in "Running costs a month", Save. Look for the tile "Left after running costs" beside "Projected profit"; tap it for the sum. Pick a fence type and Apply: the tile goes and the note under the table says why. Check the box at 360px and in dark mode; before r144 nothing is drawn there.
- Alerts footnote, same panel as the morning email: it now ends "Single alerts are not emailed." instead of the line about a mail key.
- Zero build: New client, the Build step, empty the height box, Next. Look for the red "… needs a number above zero. Nothing was saved." and the box focused. Same when saving a build template.
- Gate with no width: New client, Runs, add a gate, clear its width, "Add this run". Look for the gate-width line and no run added.

## Log

**29 Dec, 12:10 cycle.** Started on a clean tree at 0f6960d0. Took the website half of the sign-up item, then the small open server and office items in order.
- Whole offline suite: 743 test files run, 743 pass, 0 fail; 36 of 779 files not run (35 need the live world, 1 needs supplier PDFs off this PC). After it, one missing space was put into an import line of stripe-webhook and its four test files were run again: pass. Only a792 to a797 are new; none was run against the old code first, so "fails without the fix" is by reading.
- Not checked: no browser, phone, Deno type check, Postgres, Stripe, Square or mail provider was used. r139 was run only as a text edit on the repo's copy of the function; the live body was not seen.
- Strongest arguments against: the import's default date is a guess, and money from the old system still lands in last month's figures unless he changes it. A salesperson whose mail switch was never set stops sending scheduled letters, which is what the gate already says for letters sent by hand.
- Two test stand-ins gained the reply-address helper the HOA letter now uses (a600, a772); no check was changed.
