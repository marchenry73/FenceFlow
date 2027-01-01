# NIGHT SHIFT, OFFICE WEBSITE HALF (branch night-shift-2027-01-01-office)

**1 Jan, day: both night halves and the phone are joined on `release-2027-01-01b` (C:/Users/march/Repos/ff-release). Start from it.** One team code panel kept (js/lib/team-code.mjs; a825 went, a820-office-team-code covers it). r147 and r148 ran clean on the local practice copy (17 of 17 checks; two writers at once cannot be tried there) and r148's anchor is in the live body once. Nothing deployed.

## START HERE (1 Jan 2027, night)

**Next free: test a829 (up to a849), SQL r149.** Nothing below is live, pushed or deployed. r147 and r148 are NOT APPLIED.

**Read before deploying last evening's fixes (782142ec): take this commit with them.** A fresh reader went through 782142ec and found nine faults; I checked each in the code. Three came in with 782142ec itself (the refund told twice, the person added again, the Square renewal); the rest are older and LIVE. For refunds, 782142ec is no worse than what is live; the person added again is a new fault in payroll.

- [x] **One refund told twice in the same moment was still booked twice** when he had also recorded it by hand: $500 back read as $1,000. Two refunds recorded by hand and told together became three. Reproduced with a test, fixed (a821).
- [x] **A Square refund told before its payment was booked was dropped for good.** Square is now asked which order the payment was for; if it does not answer, the refund is asked for again (a821).
- [x] **Two companies on one Square account:** the refund was looked for under the first one only (a821).
- [x] **A Stripe refund the customer's bank turned down stayed booked**, and she was asked for the money again. It is booked back in a row of its own (a821). Works with `refund.updated`; `refund.failed` too, if the endpoint in Stripe is subscribed to it (not checked).
- [x] **A refund that stayed pending for more than a week** no longer matched the one recorded by hand. The week is counted from the day it was made (a821).
- [x] **Somebody removed from Team and added again counts as two people on a job**, so they get two shares of the feet and the others too little. Nothing in the data says the two records are one person, so the payroll export now asks (a823, en/es/fr). r147 counts the same way.
- [x] A payment told again could put "Paid in full" back over the "Unpaid" its refund had just set (a821, Stripe and Square). Two checks of a129 now read the status the job ends with, because an unchanged status is no longer sent.
- [x] Two ledger rows in the same moment could leave one of them out of the job's total: **r148, NOT APPLIED** (a826 reads the SQL as text; try it on the copy with two windows, as the file says).
- [x] The Square renewal now trims its two settings as the connect step does (`square-token.ts`).
- [x] **Team code on the Team tab** (a825): Copy, and for the owner Replace, which asks first. A manager sees it only with the "Share the team invite code" permission. If the answer to Replace is lost, the page asks for the code again, so it never shows one that no longer works. The comment in `invite-crew-email.ts` is corrected.
- [x] **The post counts that are one too many:** written down with drawings, the exact change in both engines and what would move, in `docs/post-counts-2027-01-01/README.md`. No engine file was changed. By reading, none of the shared price examples would move. A third case was found in the same place: 16 ft with a gate at each end orders 6 posts where 4 stand.
- [x] Morning email: money a bank has taken back is marked "card payment in dispute" until it is decided (a802).
- [x] **Second fresh reader, on the commit above (a8856e10):** six findings, all in the fixes of tonight. Fixed (a821, a825): a refund he recorded on the phone that was refused while still pending now comes back too, Stripe and Square; a payment or refund that lands while another payment is being booked is no longer written over, in the total and in the status (r148 alone did not cover that); with two companies on one Square account the second one's token is tried; "Replace code" no longer says the old code works when a page refresh overtakes it. Written in r148's header: a possible deadlock with "Recalculate totals", and run it again if r19 is ever run after it.
- [x] **Print week** (new; a827): Schedule, Week, "Print week". One sheet: day by day the job, address, what to build, who goes and who is off, and in bold what is not ready (not approved yet, on hold, customer asked to cancel, no 811 ticket or one that does not cover the day). No money, phone numbers or gate codes, because it hangs on a wall. en/es/fr. Website push only, no SQL. It says so when a list behind it could not be read. A login that may not edit jobs never sees requests to cancel, so its sheet does not carry them. Strongest argument against: a job with a start time shows only its day, as everywhere in the office.
- [ ] Left: a refund recorded on the phone AFTER the processor said it failed stays on the job.
- [x] **A late "dispute opened" message reopened a dispute already decided** (LIVE; a821). Stripe is asked what the dispute is now, so a real new one still opens. Square: won, lost and accepted are final there; the same dispute (same opening moment) stays closed, and a closed inquiry may still become a dispute.
- [x] **Two disputes on one job** (LIVE; a821; found by a fresh reader): deciding the first took the open second one off the job, and its alert with it. The open one stays now. Money taken by a chargeback is booked before Stripe is asked anything.
- [ ] Left: a job has room for one dispute, so an older one still open is not shown once the newer is decided, until its next message. On Square a late message about a dispute older than the last decided one can still open it. Two messages in the same instant can still cross. The durable fix is a table of disputes (SQL, M).
- [x] **Square chargebacks probably never reached us** (LIVE; a526). Square's [reference](https://developer.squareup.com/reference/square/disputes-api/webhooks/dispute.created) asks DISPUTES_READ for these events, its [troubleshooting page](https://developer.squareup.com/docs/webhooks/troubleshooting) says an event without its permission is not delivered, and we never asked for it. (An older Square table says PAYMENTS_READ, which we have; not tried against Square.) Connecting asks for it now, read only. Square's newer event name `dispute.evidence.created` is taken too.
- [ ] Left: a Stripe "succeeded" that arrives after "failed" for a refund never booked before is booked.
- [x] **Last review of the night (05:05 to 05:25), of Print week, the statement, the team code and the dispute fixes.** One fault fixed: when the company's name could not be read, the statement ended "Please pay the balance due to ." The sentence is left off then; the balance stays (a828). Print week and the team code: read by me, nothing found.
- [ ] Left, disputes (a fresh reader, by reading only; none touches money, all are the one-dispute-per-job limit above and go away with a table of disputes): (1) certain: the NEWER of two disputes decided while the older is open closes the job's dispute, as already written above; (2) suspected: after a decided dispute's "closed" was skipped because an older one is open, a late message about the decided one with an open state puts it on the job, and the older one's messages are then skipped as older, so the job stays "in dispute" (stripe-webhook near 1465, square-webhook near 444); (3) suspected, Square: a late open message about a lost dispute reopens it when the job shows another, closed one; (4) two Stripe disputes opened in the same second count as one.

**Tests, last run on the final code (~04:25-05:02):** the offline suite, 780 files: 779 pass, 0 fail, 1 out of time (a65, on the phone's code; passes alone). 35 files need live services and were not run. Not run: a browser, Deno's type check, Stripe, Square, any SQL.

**Next for a fresh cycle:** a table of disputes (below, "Left"), then the open ideas of 2027-01-01. Nothing of the website was seen in a browser tonight.

**OWNER, after the deploy:** every company on Square has to press "Connect Square again" once (Settings, Billing), or its chargebacks stay unseen. In the Square developer console the webhook must also be subscribed to the dispute events (not checked).

**To deploy, added to the list below:** square-oauth (the new permission), stripe-webhook and square-webhook (as listed), create-payment-link (it also carries the Square renewal), morning-email. invite-crew changed in a comment only. Then the website.

**OWNER:** yes or no to the three post counts, and which post comes off the bill (the README's "What the owner has to say").

**Refused tonight:** running `docs/post-counts-2027-01-01/measure.mjs`. It checks that README on the real engine, without writing anything, and has never run.

**THE RELEASE IS LIVE since 31 Dec** (main 96689eaa; app 1.1783 for the owner's company, 1.1573 for everybody else; SQL r125 to r146 but r137; 17 functions; price engine 2026.12.31). Every older line below that says NOT APPLIED, "not live" or "needs a push" about those is out of date. What is under "Done 31 Dec, evening" is on this branch only: nothing pushed, nothing deployed.

The other half (the phone, `app/`) works in its own copy.

## Ideas 2027-01-01 (no competitor search made tonight)

- [x] Print week: a sheet of the week for the shop wall or a crew without the app (owner, crew; S-M). Built, above.
- [x] A customer's statement (a828): "All about this customer", Money, "Statement (PDF)". Every job they agreed to with its price, what was paid and what is left, then the payments (left off when they do not add up). Same rule as the invoice and the customer page. The office is told which jobs are not on it, and which are marked paid in full with payments missing. Money logins only. en/es/fr. Website push only. Strongest argument against: which jobs are one customer's is worked out from phone, email and name, so read the sheet before sending it. A fresh reader found four faults in it, fixed: a job turned down after a yes was billed, a job approved while the page was open was missing, and money in dispute or a payments list left off was not said. Left: two options of one quote that were both agreed (r125 names how) are two debts on it, as on the customer page; an invoice can still be made for a job turned down after a yes, as before.
- [ ] The week as a calendar file (.ics) for the owner's own phone calendar (S; quote.html already writes one for the customer).
- [ ] Inspection date on a job, in the calendar and the morning email (permit towns; M, SQL).
- [ ] A note on the Billing tab when a Square account was connected before the chargeback permission was asked for (S; needs the day of the deploy).

## LIVE: faults that cost money, found 31 Dec evening. All fixed on this branch, none deployed

All are older than tonight's release; the review found nothing in the release itself that breaks a quote, a payment or payroll. Until the fixes are out, by hand:

1. **LIVE. A refund made in Square's own dashboard is never recorded.** The job goes on showing the money as paid and the balance is too low. Until then: after a Square refund, press "Record refund" on the phone. (Square gives a refund an order of its own and we looked for the payment's: [PaymentRefund](https://developer.squareup.com/reference/square/objects/PaymentRefund). Not tried against a real Square refund.)
2. **LIVE. A Stripe refund is booked twice when it is also recorded on the phone**, as the phone tells him to do. $500 back reads as $1,000, and the balance link asks the customer for $500 too much. Until then: for a card paid by Stripe, refund in Stripe only and do NOT press "Record refund".
3. **LIVE. Somebody paid by the foot who was removed from Team with "Delete" loses their unpaid pay, and a colleague on the same job is paid for both halves.** Until then: use "Let them go", not "Delete".
4. **LIVE. Good/Better/Best: the pay link in the letter of an option she did not choose still takes the deposit**, on the wrong job.
5. **LIVE. Payroll is exported without per-foot pay, and noted down as made, when the crew list fails to load.** And approved hours on a job deleted since are in no file, unsaid.

**To deploy:** functions stripe-webhook and square-webhook together, create-payment-link then quote-view, and for the blank settings: payment-receipt, morning-email, send-follow-ups, attention-sweep, hoa-letter, invite-crew, invite-company, send-welcome-email, send-signup-email, square-oauth, stripe-connect, guest-trial, notify-job-change, billing-setup, create-checkout-session, admin-mail-send, mail-sync, quote-approval-email. Then the website. No order between functions and website matters. r147 waits for the phone build. Old mistakes are not repaired by themselves: a Square refund never booked, or one booked twice, has to be put right by hand.

## Done 31 Dec, evening: independent review of what went live, and the blank secrets

Three fresh readers (a customer on the quote page, an owner taking a payment, an owner exporting payroll), reading only. I checked each finding in the code before fixing it.
- [x] **Square refunds are placed by the payment they give back** (a821). Another company's row with the same id places nothing.
- [x] **A refund recorded by hand and then sent from the dashboard is one refund** (a821, Stripe and Square). Same job, same amount, a week at most, not yet matched: the webhook puts its id on that row instead of adding one. A second refund of the same amount is its own row. The other order (card first, then by hand) is the phone's to stop: see "For the phone worker".
- [x] **A chargeback he won** no longer stays "open" when Stripe's events come in the other order, and the job goes back to Paid in full, Stripe and Square (a821).
- [x] **A yes to one option closes the links of the others** (a822): at once from quote-view, and again by the hourly step. A link made after her yes stays.
- [x] **The deposit raised while her page is open** is refused like a changed price (a822). A page opened before the push sends none and is judged as before.
- [x] **A new yes by typed name** no longer stands over the drawing made for the old price; somebody else's approval no longer shows her drawing (a822).
- [x] **Somebody taken off the crew is paid, and only their share** (a823), by name and by the foot. A job nobody clocked on is theirs only when it was finished before they left. r147 (NOT APPLIED) is the same rule for the count a crew phone asks.
- [x] **No payroll file when the crew's pay could not be read**, or for a login that may not see it (a823). en/es/fr.
- [x] **Approved hours on a deleted job (or on none) are named** beside the file, never paid by themselves: a job deleted as a duplicate may have the same hours on the other one (a823).
- [x] "Early" or "Late" on the report no longer takes whole weeks out of payroll; shifts not approved yet are counted over the whole weeks of the file; the Pay tab's per-foot rows follow its person, job and dates; its sentence says the rule of today (a823).
- [x] QuickBooks: every Stripe payment had the reference "stripe-p". Each has its own now (a823).
- [x] Extra work signed after "Paid in full" is in "Finished, not paid" again (a823). The pipeline still shows such a job under Paid in Full.
- [x] **Blank secrets** (a820). A setting of only spaces or a line end is not set, in every function that guards money or mail. The one that mattered: a blank webhook key let anybody who guessed it write a "paid" event (only if it is blank on the server; not checked). A clock's own blank secret no longer hides the shared one. `GUEST_TRIAL_PEPPER` is checked and never trimmed. Left alone: SQUARE_ENVIRONMENT (a stray space reads as sandbox).
- [x] "Ideas 2026-12-31" idea 2 (post marks on the work order) was already built and live (a813, 30 Dec); its marks give as many sections as the engine orders posts for, over more than 2,000 random drawings (a824; drawings within half an inch of a whole number of sections are left out). Idea 4 is the blank secrets above.
- [x] A fourth fresh reader went through these fixes before the commit (reading only). Fixed: two refunds of the same amount told at the same moment could both take his one row, and one was lost (a821). Found sound: the deposit check, Square's lookup, payroll, the unpaid list.
- [x] Idea 3 of "Ideas 2026-12-31": the jobs search finds an option by its name, "Better" or "12 Oak St Better" (a665). Website push only.
- Limits, left: a refund given in CASH and a card refund of the same amount on the same job within a week read as one, so the job shows too much paid; the fix is the phone asking how it was given (below). If the choice of one option is withdrawn by a new drawing, a link the office made for another option before that moment can be closed by the hourly step; make it again.

**OWNER, new:** a job is assigned to somebody paid by the foot who never clocks in, and an hourly helper clocks one hour on it. Today that cancels the per-foot pay, on the phone, the office and the database alike. Should the assigned person still earn it?

## OWNER: the order for going live (every SQL file ran twice on a local copy of the live schema, 31 Dec; no fault found)

The copy was PGlite with invented data (Postgres 19; live is 17). It cannot prove two people at the same instant, real mail, the clocks firing, storage's own triggers, or the functions themselves.

1. `docs/release-2027-01-03/preflight.sql` on live (reads only). Every row true, or stop.
2. SQL r125 to r136, r138, r139, in number order, each with `set lock_timeout='5s';` in front. **r127 straight after r126**: with r126 alone, a drawing put back swallows signed extra work ($4,000 billed for $4,500). **Never run r128 again after r131** unless r131 follows. (r137 waits until every phone has the next app build.)
3. Deploy the functions: stripe-webhook and square-webhook together, then quote-view (soon after r126), payment-receipt, morning-email (JWT check off, as `supabase/config.toml` has it), guest-trial, stripe-connect, lead-intake, create-payment-link, send-follow-ups, attention-sweep, mail-send, mail-connect, invite-crew, hoa-letter, quote-map (a812), price-job (posts, engine 2026.12.31), then `node scripts/verify-deployed-engine.mjs --record` and commit its record, or a94 stops the website push. Do NOT set `STRIPE_CONNECT_WEBHOOK_SECRET`. Do not change `GUEST_TRIAL_PEPPER`.
4. SQL r140 (missed receipts) and r143 (morning email), then r141, r144, r145, r146. Both end with a list of checks: every row true.
5. `docs/release-2027-01-03/postflight.sql`: all true but r142.
6. Push the website. Reload any office tab left open. Build and publish the phone app.
7. SQL r142, LAST: the page that is live before the push stops showing "Withdrawn approvals" once it has run. Then postflight again: all true.

Undo: put the old functions and website back first, then `docs/release-2027-01-03/rollback.sql` (it deletes what the new tables hold; r137 not covered). If a file stops with "lock timeout", nothing changed: run it again.

## Done 30 Dec (18:40 cycle)

**A company outside New York gets its own clock** (LIVE by this branch's code and SQL; a817, r146 NOT APPLIED). The time zone defaults to New York and nothing asked.
- [x] A Los Angeles owner who switched follow-ups on without touching the time zone box: "no emails before 8:00" ended at 5 in the morning there. A company that never saved now starts on this computer's zone. Website push only.
- [x] The alerts (the sweep that runs with the office closed) keep a zone of their own that no screen shows and the page never sent, so quiet hours ran on New York for everybody. It goes with the alerts switch now, and follows the time zone box when that is saved. Website push only.
- [x] A company that already has a zone that is not this computer's reads so under the box (en/es/fr). Nothing is changed for it.
- [x] A company that never opened Automation: receipts and approval letters were dated by New York. The office leaves its computer's zone there once, every switch off (r146). It never touches a row that exists. This is the "receipt's date" line left open by the 16:15 cycle.
- [x] A zone the list lacks (Detroit, Boise) showed an empty box; it is added to the list.
- [x] Found beside it: when the follow-up settings could not be read, Save wrote the defaults over them (everything off). It refuses now and says why.
- Limits: a company that only uses the phone still gets New York (see "For the phone worker"). The first owner or manager to open the office decides, so one on a trip gives the wrong zone; the line under the box says so later, but a plan without the Automation tab does not show it. The right-to-cancel deadline has its own zone setting (r61) and was left alone.

## Done 30 Dec (16:15 cycle: independent review of today's three commits)

Three fresh readers (payroll record, work order, r140 to r145 with their functions) and me. Nothing that stops a file from running, no row-security hole, no way to a second receipt or letter. What was wrong, fixed with tests:
- [x] **"In no payroll file" was said about pay that a file had held** (not live; a814). A week exported, a job reopened, the week exported again as the page itself advises, the job finished again: the next export named the pay as in no file, which reads as unpaid and gets it paid twice. The page cannot know which of the two files was paid from, so it now says exactly that: "In an earlier payroll file, but not in the newest one made for its week… if you paid from the earlier file, it is paid". Same for a shift. en/es/fr.
- [x] **"Take it out if it was paid" could not be made to go away** (a814). A shift corrected to another week, its first week exported again without it: every later file of the second week still called it "a second time". An owner who obeyed left it unpaid. Only a week's newest file counts now.
- [x] **Hours corrected after the week's file was made were silent** (a814; was listed as a limit). 8 h in the file, corrected to 10 h: the next export says "Dan, 8.00 h → 10.00 h (week)". r145 keeps the hours (it was never applied, so the change costs nothing).
- [x] Pay dated by a job's last edit was asked about on the first export of its week only; the second export, the one that may be sent, was quiet (a814).
- [x] r145 refuses a file whose shifts are in another shape, instead of noting the weeks without them (which would call every shift missed). The note for the phone worker had the wrong shape; corrected below.
- [x] **Automation's tick boxes** (seen on screen by the owner's session, LIVE; a815): `#tab-automation input[type=checkbox]{width:auto;flex:none}`. By reading only, no browser here: see "See it on screen".
- [x] Work order: two sides with the same `sort_order` take the phone's tie-break, so the letters cannot differ from the phone's; letters are set where they are clear of every line (three sides along one back line had B and C drawn on the line) (a813).
- [x] Morning email: a link typed into the website's request form as a name or address no longer reaches the owner's inbox (a816). r140 and r143 check for pg_net at the end (a816).
- Looked at and left, written down:
  - The receipt's date uses Automation's time zone, which is New York until somebody changes it: a Pacific company that never opened that box still gets an evening payment dated the next day. The 12:10 line "receipts dated in the company's own day" is true only for a company that set its zone. Needs a company time zone, which does not exist.
  - Morning email: switching it off and on again forgets today's letter, so the same person can get a second one that day (their own doing, their own address).
  - A shift taken back or deleted after its file was paid is not named (the page does not hold every old shift, so it cannot tell "gone" from "not loaded"). Somebody hourly at first and per-foot later on one long job: per-foot pay missed by a file is not named.
  - guest-trial counts connections by the first `x-forwarded-for` hop; whether a caller can type that header on Supabase is not known. If so, one script uses up the 300 demos an hour. Check on the copy.
  - A gate dropped exactly on a corner can land on the other side than on the phone (the phone rounds in 32-bit). The work order prints a side's length to the half inch where the table above it has whole feet. "1 posts" for a side that is all gate.
  - r140's clock asks 12 times for a receipt whose address the function refuses ("a@b").

## Done 30 Dec (13:30 cycle)

- [x] **The payroll file knows what the files before it held** (r145 NOT APPLIED; a814). Nothing recorded it, so a shift approved after its week's file was made was in no file, unsaid (LIVE), and per-foot pay whose week moved was only a "check it was paid". Now each export notes down its weeks, shifts and per-foot pay, and the next one names: what is in it a second time, what is in no file though its week's file was made, and what has changed since. It changes nobody's pay and nothing inside the file, and never holds the file back. Before r145 the export works as it does today. en/es/fr. Needs r145 and a website push.
- A fresh reader then found eight faults in my first version, all fixed: a file made only to look at hid pay that was really owed (now the newest file of a week counts); a shift corrected to another week or person was not compared; switching somebody between hourly and per-foot named pay that was not owed; pay that had vanished was not named; and four smaller ones.
- Limits: "in a file" is not "paid"; a file made on the phone is not noted (see "For the phone worker"); a shift given to somebody else is named for the new person, but the first person's overpaid hours are not; hours corrected within the same week after the file are not named.

## Done 30 Dec (12:10 cycle)

**Independent review of r140 to r144 and their four functions**, by two fresh agents (reading only) and by me. No fault that would stop a file from running. What I confirmed in the code is fixed, with tests (a812). Nothing here has run on Postgres, Deno, Stripe, Square or a mail provider.
- [x] **r140 would have let an owner or manager login send a customer a false receipt.** The table's old rules let them write a "paid" row over REST; once r140 runs, such a row alone sends the letter. r140 now takes that right away (no screen, phone or function uses it) and leaves out rows with no amount, which could have stood in front of real ones.
- [x] **Refunding an old Square payment could email "we received your payment"** (LIVE by main's code, where that payment never had a receipt). A payment paid more than 3 days ago is not asked for again. Needs the square-webhook deploy.
- [x] **A card paid in the evening got a receipt dated the next day** (LIVE by main's code, if the server's clock is UTC). It uses the company's time zone, New York if none.
- [x] A job or company that could not be read for a moment lost the receipt without a word (LIVE). Now an error, so it is logged and asked again.
- [x] A receipt refused once and asked again could be refused as "same key, another letter" and then count as sent. It goes under a fresh key.
- [x] Stripe: the card for the balance is saved before the receipt is sent, because a slow mail provider could have cut that step off.
- [x] stripe-webhook ignores events from a connected Stripe account (27 Dec note; case added to a761). A contractor writes the details on his own account and could have named a company there to give it a plan. Only reachable if the webhook in Stripe also listens to connected accounts (not checked).
- [x] The morning email checks its time before each person, so a slow run hands the rest back. r143's undo list could not be run (one function was missing from it).
- [x] r141: a new note's time is set by the database. r140 to r144 give up after 5 seconds on a busy table instead of holding everybody up.
- [ ] Left: if booking a Square payment fails for over 10 minutes, its receipt can go before the money is on the job. A script with many addresses can still use up the 300 demos an hour, and everybody then gets the short demo. Before `STRIPE_CONNECT_WEBHOOK_SECRET` is ever set, stripe-connect must refuse a company that is on Square. r125 to r144 are not in `supabase/dev/apply-order.txt` on purpose: that list is what a script applies.

- [x] **The work order says where the posts go** (idea of 30 Dec; a813). A small plan with lettered corners, then for each side the tape marks, the gates, the short sections and how many posts it takes. Same marks as the crew's phone: the test uses the phone test's own figures. No prices. en/es/fr. Needs a website push. Not on it: the phone's "or evenly" line (which fences may be spaced evenly waits for the owner) and the estimate's own post count (the page does not work it out; the line says to compare with the materials list).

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

- [x] Per-foot pay by completion: needs a record of which credits a payroll file has paid. Built 30 Dec (r145, a814, above).
- **OWNER:** `PAY_BY_COMPLETION_SINCE` still switches on by itself on 3 Jan 2027 if this branch goes live first. The record only knows files made after r145 and the push, so the first weeks after the switch-over still need a look by hand.
- [ ] Morning email, known limit: a browser time zone Postgres does not know is refused with the plain "Not saved" line.
- Owner first: may Sales and the accountant put any payment link on a customer's quote page (gap (h); a salesperson could put their own)? the panel-width post count; the change-order price before and after acceptance.

## For the phone worker

- [x] DONE 1 Jan in the day, needs the app build AND the two webhook functions live first (the words say a Square refund records itself). Cash stays OTHER. **Money (LIVE).** `jd_refund_note` ("Records the refund only; send the money back from your Stripe dashboard") and the overpayment line near strings.xml:840 make the owner book a card refund twice. Say instead that a card refund records itself when it is sent back in Stripe or Square, and that this button is for cash, a check or a transfer. And before `recordRefund` writes, look for a `stripe-refund-…` or `square-refund-…` row on that job with the same amount from the last week, and ask. The server now catches the other order only (by hand first). Ask there how it was given back: a cash refund should be saved as CASH, not OTHER, because the server takes an OTHER row without a reference for the card refund of the same amount.
- [ ] OPEN, and r147 waits for it (so r147 is NOT in the next deploy). The phone deletes a removed person's row when the cloud says so, and their shifts then read as nobody's: it has to keep the row with a removed date first (Room migration), and hide it from every crew list. **Pay.** `PayrollFile.kt` and `CrewPay` leave out anybody removed from the crew, as the office did: their per-foot share goes to a colleague. Rule to copy: `perFootCredits` in `website/js/lib/pay.mjs` (a823). r147 goes with that build.

- When r146 is live: an owner or manager signing in could call `note_company_time_zone(p_timezone)` once with the phone's zone (`ZoneId.systemDefault().id`). It does nothing when the company has a settings row. Without it a phone-only company's receipts stay dated by New York.
- The office now notes down what each payroll file held (r145: `payroll_filed()` and `note_payroll_file(p_weeks, p_shifts, p_credits)`, both SEE_PAY). The phone's file is not noted, so the office can say "in no payroll file made here yet" about pay that a phone file had. When r145 is live, the phone should send the same after sharing its file (shape corrected 30 Dec 16:15, it is what `website/js/lib/payroll-filed.mjs` `fileHeld` sends): Sundays as dates; shifts `{k: "<shift sync id>:<employee sync id>", w: Sunday, h: true if paid by the hour, f: paid hours (hourly only)}`; per-foot pay `{k: "<employee sync id>:<job sync id>", w, f: feet share, p: pay}`, none with pay 0. A shift or pay without `k` or `w` is refused whole (22023).
- The phone's sign-up says only "Account created" when a confirmation is needed, takes 6-character passwords where the website wants 8, shows a raw database error for a mistyped team code, and its three setup buttons are not held while busy.
- The phone may show the same "Paid in full" on a manager's save until r139 is live; nothing to change in the app for it.

- The phone's payroll file has the credits in the right weeks already, but not the office's new warning about a job worked on after the week it was first marked finished (`payrollDatedEarlier`, a803).

- Posts (only after the owner's yes): `PostLayout.kt` has to close the same gaps as the engine, see `docs/post-counts-2027-01-01/README.md`.
- Pay: adding back somebody who was removed makes a second record. Offering to bring the old one back would end the double share for good, on the phone and in the office.

## See it on screen

- Statement: open a job, "All about this customer", then "Statement (PDF)" under Money. Look for the same totals as on the page. Check the button in dark mode and at 360px.
- Print week: Schedule, press Week, then "Print week". A new window opens with the sheet and the print box. Look for the days in order, two-day jobs marked "day 1 of 2", and who is off. At 360px the button should wrap under the others.
- Team code: the Team tab, under the crew list. Look for "Team code", the long code, "Copy code" and, as the owner, "Replace code". Press Replace, then Cancel: nothing changes. At 360px the code should wrap inside its box. Check dark mode.
- Payroll, added again: two per-foot people on one finished job, one of them removed and added again under the same name, both records with a shift on it. Export that week. Look under the button for "Check the shares before you pay".

- Jobs list: on a company with a Good/Better/Best quote, type an option's name ("Better") in the search box. Only jobs with that pill should stay, plus any with the word in the name, address, email or notes.
- Payroll, somebody removed: two per-foot people clock on one finished job; remove one under Team; Reports, "Payroll CSV". Look for both names, each with half.
- Payroll, a deleted job: approve a shift, put its job in the trash, export that week. Look under the button for "Not in this file: approved hours on a job that was deleted…". Check it at 360px and in dark mode.
- Pay tab (Team, Time, Pay): pick "This week", then a person. The per-foot rows should follow.
- Quote page: open a quote with a deposit, change the deposit in the office, then press Approve on the page still open. Look for "This quote was updated after you opened it."

- Time zone: the Automation tab, pick a Timezone that is not this computer's, Save. Look for the line under the box, "Quiet hours and the dates on receipts go by … but this computer is on …". Pick the right one, Save: the line goes. Check 360px and dark mode.
- Automation tick boxes: the Automation tab, "Sales follow-up emails" and "Automation rules". Each box should sit right before its words, not far to one side. Check at 360px and in dark mode; this was changed by reading the stylesheet, nobody has looked.
- Payroll, "in an earlier file" (only after r145 is on the copy): export last week; reopen a finished per-foot job; export last week again; mark the job finished; export this week. Look for "In an earlier payroll file, but not in the newest one made for its week: <name>, <job>, $…" and no "In no payroll file" for it.
- Payroll, hours corrected (after r145): export last week, then change one approved shift of that week from 8 to 10 hours and export this week. Look for "<name>, 8.00 h → 10.00 h (<Sunday>)".
- Work order letters: a job with three sides drawn end to end in one straight line, "Work order (PDF)". The letters at the joins should sit beside the line, not on it.

- Payroll record (only after r145 is on the copy): Reports, last week's dates, "Payroll CSV". Then approve one more shift of that week under Team, Time, and export this week. Look under the button for "In no payroll file made here yet: <name>, 8.00 h (<Sunday>)". Export last week again: the line is gone.
- Work order: open a job with a drawn fence and a gate, "Work order (PDF)". Look under the materials for "Where the posts go": the plan with letters and a ring at the gate, then "A to B" with the marks. Check that no letter sits on a line, and that a long job breaks cleanly over two pages.

- Payroll: Reports, "Payroll CSV", with a per-foot job finished in a week with no approved shifts. Look for the crew member's line in the file for that week. For the warning, reopen a finished job, clock a later shift on it, finish it again and export only the later weeks: look for "Not in this file, check it was paid" under the button.

- Sign-up, no connection at the last step: open the office sign-up, fill it in, go offline right after the account is made. Look for the red line with the reason and "Create my company".
- Import: Jobs, "Import their data", paste a job list with a Paid column, Preview. Look for "Date for money already collected" under the counts, on the last day of last month. Switch the kind to Customers: the box goes away.

- Morning email (only after r143 is on the copy): Settings, Your alerts, under "Your daily briefing". Look for "Morning email", the switch and the hour list; switch it on and look for "Saved. It comes in this computer's time zone…". Before r143 nothing is drawn there.
- Running costs (only after r144 is on the copy): Reports, Business report, "Job profitability". Type 6000 in "Running costs a month", Save. Look for the tile "Left after running costs" beside "Projected profit"; tap it for the sum. Pick a fence type and Apply: the tile goes and the note under the table says why. Check the box at 360px and in dark mode; before r144 nothing is drawn there.
- Alerts footnote, same panel as the morning email: it now ends "Single alerts are not emailed." instead of the line about a mail key.
- Zero build: New client, the Build step, empty the height box, Next. Look for the red "… needs a number above zero. Nothing was saved." and the box focused. Same when saving a build template.
- Gate with no width: New client, Runs, add a gate, clear its width, "Add this run". Look for the gate-width line and no run added.

## Log

**1 Jan, 05:05 to 05:25 (last review; 25 minutes were left).** Clean tree at 374c6b64. I read statement.mjs, week-sheet.mjs, their page code and the team code; a fresh agent read the dispute changes of 97fb9853 and 7c9f34d5 (reading only). Run: a828 alone, 9 pass. The whole suite was NOT run again after this one-line change (it takes over 20 minutes); it last ran 04:25 to 05:02 on 374c6b64, and only a828 reads statement.mjs. The new case was not run against the old line. Not checked: a browser, so the statement and the week sheet have still never been seen on paper, in dark mode or at 360px. Strongest argument against: a statement with no company name at all should perhaps not print; the invoice prints without one too, so it was left the same.

**1 Jan, 02:15 to 02:40 (second review, of a8856e10).** Whole suite on the final tree: 6687 tests, 6555 pass, 0 fail, 130 skipped, 2 todo. Page gates 28/28. Not checked: the same list as below. These last fixes were read by me only, not by a third fresh reader. Strongest argument against: every booked payment now reads the ledger once more.

**1 Jan, 00:05 to 02:15 (review of 782142ec, team code, post counts).** Clean tree at 782142ec.
- Whole suite under the sandbox on the final tree: 6682 tests, 6550 pass, 0 fail, 130 skipped, 2 todo (22 min). Page gates 28/28. `run-offline-tests.mjs` skips 220 files, most of the function tests among them: use `node --test --import ./scripts/sandbox/register.mjs "tests/**/*.test.mjs"`.
- Seen failing before its fix: the refund told twice. The other new cases were not run against the old code; that they fail there is by reading.
- a525 failed once beside 18 other files and passed alone: its events are built when the file loads and count as old on a slow PC.
- Not checked: no browser, phone, Postgres, Deno type check, Stripe or Square. r148 never ran.
- Strongest arguments against: a refund of a card taken at the counter now costs one question to Square, and while Square does not answer, that event is sent again and again. The "added again" note also shows for two different people with the same name.

**30 Dec, 18:40 cycle (the company's own clock).** Clean tree at 14386023.
- a817: 11 pass. Page gates 28/28 on the final page. WHOLE SUITE ON THE FINAL TREE: NOT FINISHED when this was written (19:52). If this line still stands, the work is uncommitted: run the suite first, then commit.
- Not checked: no browser, no Postgres (r146 never ran), no phone. a817 was not run against the old page.
- Strongest argument against: the office's computer is only a guess at where the company works, and r146 stores that guess without asking.
**30 Dec, 16:15 cycle (independent review).** Clean tree at 9e4f2d8c. Three fresh agents read today's three commits (reading only; two of them could not run git and read the files as they stand), I read their findings against the code and fixed what held.
- Whole suite under the sandbox, on the changed tree: 6550 tests, 6417 pass, 1 fail, 130 skipped, 2 todo (17 min). The one failure was a807's stand-in for the page's payroll function, which lacked the new `again`; the same stand-in in a250, a803, a811 got it too (no check changed), and those four plus a813 to a816 were run again: pass. Then the whole suite again on the committed tree (0fa0ff62): 6550 tests, 6418 pass, 0 fail, 130 skipped, 2 todo (23 min). Page gates 28/28. No Kotlin was touched, so Gradle was not run.
- A baseline run of `run-offline-tests.mjs` on the untouched tree was stopped after 30 minutes, unfinished, to leave time for the fixes; nothing had failed in it up to then.
- a814's one changed expectation ("looked at mid-week…": was `payrollInNoFile`, now `payrollInOlderFile`) is a reversal on purpose, see the Done section. The new cases were not run against the old code: that they fail without the fixes is by reading.
- Not checked: no browser (the tick boxes and the letters on the plan are by reading), no Postgres (r145's new lines never ran), no Deno type check, no phone.
- Strongest argument against: the new "in an earlier file, not in the newest" sentence asks the owner to remember which file he paid from. It is the truth, but it is one more sentence under a button that already has many.

**30 Dec, 13:30 cycle.** Clean tree at 7d4b3693; item 1 (r140 to r144) was already done, so the first open box: a record of what a payroll file held.
- Whole suite under the sandbox: 6541 tests, 6409 pass, 0 fail, 130 skipped, 2 todo (52 min, busy PC). Page gates 28/28. An earlier run with `run-offline-tests.mjs` was stopped after 40 minutes, unfinished; a161 and a65 had timed out in it and pass alone.
- Four older payroll tests (a250, a803, a807, a811) got stand-ins for the two new page functions; no check was changed. a814's canary runs the export without the record and shows the missed shift going unsaid; the old page itself was not run.
- Not checked: r145 never ran on Postgres; no browser, no phone.
- Strongest argument against: only the newest file of a week counts as the one that was used. If he paid from the first and exported again only to look, late hours in the second go quiet.

**30 Dec, 12:10 cycle.** Clean tree at c618a5f5. The review of r140 to r144, then the work order's post marks.
- Whole suite under the sandbox: 6524 tests, 6392 pass, 0 fail, 130 skipped, 2 todo (18 min). Page gates 28/28. The new tests (a812, a813, one case in a761) were not run against the old code: that they fail without the fixes is by reading.
- Not checked: no browser, phone, Deno type check, Postgres, Stripe, Square or mail provider. Whether the live rules on `job_payments` still let a manager write is by the repo's SQL and an old fingerprint; r140's own check says so when it runs.
- One web search: Resend answers a used key with another letter as 409 `invalid_idempotent_request` ([Resend, idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)). Whether it remembers a key from a refused letter is not known.
- Strongest arguments against: an old Square payment that never got its receipt now never gets one by itself. The paper's marks are a second copy of the phone's rule; a813 holds this copy to the phone test's figures, but a change made only on the phone would not turn it red.

**29 Dec, 12:10 cycle.** Started on a clean tree at 0f6960d0. Took the website half of the sign-up item, then the small open server and office items in order.
- Whole offline suite: 743 test files run, 743 pass, 0 fail; 36 of 779 files not run (35 need the live world, 1 needs supplier PDFs off this PC). After it, one missing space was put into an import line of stripe-webhook and its four test files were run again: pass. Only a792 to a797 are new; none was run against the old code first, so "fails without the fix" is by reading.
- Not checked: no browser, phone, Deno type check, Postgres, Stripe, Square or mail provider was used. r139 was run only as a text edit on the repo's copy of the function; the live body was not seen.
- Strongest arguments against: the import's default date is a guess, and money from the old system still lands in last month's figures unless he changes it. A salesperson whose mail switch was never set stops sending scheduled letters, which is what the gate already says for letters sent by hand.
- Two test stand-ins gained the reply-address helper the HOA letter now uses (a600, a772); no check was changed.
