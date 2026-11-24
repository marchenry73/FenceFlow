# FenceFlowApp vs the market — feature matrix and what to build next

**Research and code audit date: 2026-11-24.** Repo at
`C:\Users\march\AndroidProjects\FenceEstimator`. Sources, prices and competitor
complaints are in `COMPETITOR_RESEARCH.md` — this document does not repeat them.

**How every FenceFlowApp rating below was earned.** No feature is rated present because a
screen, table or function exists. Each row cites the file (and line where it matters) that
proves a user action reaches a stored or displayed result. Where I could trace the pieces
but not the link between them, the row says **Needs improvement** or **Cannot verify** and
names the link I could not find. Four rows changed rating during this audit because of
exactly that test.

**One caveat on citations.** Line numbers were read on 2026-11-24 against a working tree
with uncommitted changes, and `website/index.html`, `website/quote.html` and
`website/dashboard.html` were being edited by other work at the same time. If a cited line
does not match, the file and the quoted text will still find it — grep the text, not the
number.

---

## Part A — the matrix

Ratings: **Better** / **Comparable** / **Missing** / **Needs improvement** / **Cannot verify**.

### Estimating and measurement — this is the moat

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **Fence-specific takeoff from a drawing** | **Better** | `estimate/EstimateEngine.kt`; `estimate/TakeoffRefresher.kt` — and the part nobody else has: the takeoff **re-prices when the drawing moves** (`TakeoffRefresher.kt:13-45`), with four guard rules (only a pricing phone, only a drawing change, only runs with an existing takeoff, only auto-generated lines). The bug it fixed — 300 ft of labour against 200 ft of material — is the exact failure mode a competitor's "press Suggest Quantities" flow still has. | Fence Cloud and FenceTracer match the maths. Nobody verifiably keeps the BOM live against the drawing. |
| **Satellite / aerial measurement** | **Comparable** | `cloud/Satellite.kt` (Web Mercator ported byte-for-byte from the dashboard, pinned by `SatelliteMathTest`); traced end-to-end in `ui/survey/SurveyDrawScreen.kt:483-504` (toggle → `ensureSatelliteCalibration()` → tiles) and `:1224-1236` (anchor → survey-pixel space). Imagery proxied through `supabase/functions/quote-map`, keyless. | Table stakes now: QuoteIQ, Visual Fence Pro, Bolster, Fence Forger, ArcSite, JobNimbus, mySalesman all have it. **Stop marketing this as a differentiator — it is 2023's feature.** |
| **Fence drawing on site** | **Better** | `geometry/` — 10 files including `CurvedRun.kt`, `GateSpan.kt`, `RunSplit.kt`, `SegmentErase.kt`, `SideLength.kt`, `WholeDrawingMove.kt`, plus undo history (`DrawHistory.kt`, `data/DrawingHistoryStore.kt`). On an **Android phone**. | ArcSite is deeper CAD but **Android tablets only, specific Samsung models** — not a phone. The cheap takeoff apps are all iOS. This is a genuinely defended position. |
| **Supplier catalogs out of the box** | **Missing** | `ui/estimate/SupplierPricesScreen.kt:48` — "Entering what the supplier actually quoted". `supabase_r20_seed_new_company_catalog.sql` seeds a starting catalog, but prices are the contractor's own typing. | **Fence Cloud claims 100+ supplier catalogs with live pricing since 2026-02-01.** The single most credible reason a prospect picks a $220/mo web-only tool over this one. |
| **Two pricing engines kept in agreement** | **Better** | `estimate/EstimateEngine.kt` + `supabase/functions/price-job/`, version-stamped, `scripts/check-parity.mjs`, disagreements written down rather than overwritten (`cloud/PricingDrift.kt`). No competitor documents anything like it. | Not a sales feature. It is why the numbers are right, which is the thing the sales feature rests on. |
| **Slope / grade handling** | **Cannot verify** | I found no slope term in `geometry/` or `EstimateEngine.kt`. `SiteMarkerKind` has a `SLOPE` marker (`data/Entities.kt:1109-1111`), which flags a slope for a human — it does not price one. | **FenceTracer sets slope per run. Bolster has adders for slope and rock.** If the engine does not price grade, two competitors beat it on a Florida-irrelevant but nationally-relevant case. Check this yourself. |

### The customer-facing quote — the second moat

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **3D fence preview for the customer** | **Better** | `website/quote.html:42-74, 660-662, 1171` — a real 3D stage with view buttons and a map-anchored mode, on the page the homeowner opens from an email. | Only Visual Fence Pro has a 3D viewer. No generalist has one. **This is the strongest thing to lead a sales conversation with.** |
| **E-signature** | **Comparable** | `website/quote.html:174-183` (typed name *or* drawn canvas signature), `:354-360` (empty/rejected/unavailable states all distinct — the "empty answer reads as good news" rule applied), stored via `supabase_quote_signature_patch.sql`. | Everyone has it. **But Jobber's signature is stored as an internal note and is destroyed if you edit the total or the deposit** (help centre, see research doc). FenceFlowApp instead re-opens approval deliberately (`reapproval/`, `supabase_reapproval_on_drawing_change.sql`). That is a better answer and worth saying out loud. |
| **Quote-approval contract email** | **Comparable** | `supabase/functions/quote-approval-email/` — agreement, total, deposit required, how to pay, the moment they approve. | Standard. |
| **Deposit on approval** | **Comparable** | `website/quote.html:292-318`; `supabase/functions/create-payment-link/`. The deposit copy explains *what the deposit is for* (`quote.html:295-301`), which is unusually good and reduces the "why am I paying before you start" call. | Jobber has "Approve & Pay Deposit"; Housecall Pro has flat-or-percentage deposits required before approval; Bolster takes a deposit at signing. Parity. |
| **Multilingual customer documents** | **Better** | `website/quote.html` carries full EN / ES / FR string tables (`:265-630`); `estimate/PdfExporter.kt` is documented as "every word printed on a document, in the language its reader speaks". | No competitor advertises Spanish customer-facing quotes. In Tampa that is not a nice-to-have. |
| **Ongoing customer portal (job status, photos, schedule)** | **Missing** | `website/quote.html` is a quote view / approve / sign / pay page. Grepping it for job progress, photos or schedule found only the 3D stage's own CSS — there is no "where is my fence" view. `supabase/functions/payment-receipt/` sends a receipt and stops. | **Jobber Client Hub, Housecall Pro's portal, JobNimbus "job share", Buildertrend's portal all do this.** Buildertrend's only fence case study claims a "90% decrease in calls and emails" from exactly this. See improvement #1. |
| **Homeowner self-serve estimator** | **Missing** | `website/lead.html:180-230` + `supabase/functions/lead-intake/` capture name/phone/address/notes against a per-company token. No measuring, no price. | **mySalesman ($175/mo) sells only this**: the homeowner draws their own fence on an aerial map and gets a budget range. Fence Forger embeds a "Fence Estimator" on the contractor's site. See improvement #4. |

### Operations — where the generalists are strong

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **Offline capability** | **Better** | Offline-first by architecture: Room v59 local SQLite, `cloud/AutoSync.kt`, `cloud/ConnectivityWatcher.kt` (syncs the moment the network returns), `cloud/EntitySync.kt`, conflict rules in `supabase_conflict_version_patch.sql`, and a hard rule that bookkeeping writes must not bump `updated_at`. | **The most under-defended position in the market.** Housecall Pro's offline is explicitly **view-only with a data cap**; Jobber's is partial and undocumented; Fence Cloud is **web-only**; ArcSite, JobNimbus and Visual Fence Pro are all unverified. A back yard with no signal is where fence work happens. |
| **Scheduling / calendar** | **Needs improvement** | `ui/schedule/ScheduleScreen.kt` (206 lines) + `MonthCalendar.kt` (215) + `ScheduleViewModel.kt` (**16 lines**). It renders a month and a list. Multi-day installs are handled (`estimate/JobSchedule.kt`), which is genuinely fence-shaped. | But there is no dispatch board, no drag-to-reschedule and no crew-row view. Jobber, Housecall Pro and JobNimbus all have real dispatch. 437 lines of calendar against their dedicated products is the thinnest major area in the app. |
| **Crew management and roles** | **Comparable** | `cloud/Permissions.kt`, `supabase_r13_permission_aware_policies.sql`, `supabase_crew_job_scope.sql`, `ui/crew/` (CrewJobScreen, CrewFencePlanScreen, PullSheet*), `set_job_crew`, `supabase_r53_more_than_one_crew_on_a_job.sql`. Crew genuinely cannot see money — enforced in RLS, not in the UI. | **Jobber gates crew scheduling to Plus ($399+/mo). QuoteIQ gates crew management to its $699.99 tier.** FenceFlowApp includes it at $199. That is a real, quotable advantage. |
| **Time tracking** | **Comparable** | `data/Entities.kt:1328-1370` — rate snapshotted at the time worked, approval required before hours become pay, corrections stored as additions with the original preserved, break audit. `supabase_p3_approve_time_entry.sql`, `ui/employees/TimeApprovalScreen`. The design is better than the competitors'. | |
| **GPS-verified clock-in** | **Missing** | `app/src/main/AndroidManifest.xml:8-15` declares **only** INTERNET, REQUEST_INSTALL_PACKAGES, ACCESS_NETWORK_STATE and POST_NOTIFICATIONS. **There is no location permission, so there can be no GPS time tracking.** No `FusedLocation` or `LocationManager` anywhere outside the satellite code. | Jobber logs GPS waypoints at clock-in/out; Housecall Pro has employee GPS on Essentials; QuoteIQ on Elite. See improvement #6. |
| **Material pull sheet for the crew** | **Better** | `ui/crew/PullSheetScreen.kt` + `PullSheetLogic.kt` + `PullSheetTickStore.kt` — the crew ticks off material as it is loaded, and the ticks persist. | No competitor has a fence pull sheet. Fence Cloud has packing lists, but web-only. |
| **Stock / warehouse inventory** | **Missing** | **This row changed during the audit.** `InventoryScreen` and `InventoryChecklistItem` exist, but `data/Entities.kt:1095-1103` shows it is a **per-job site-condition checklist** (`jobId`, `kind`, `description`, `checked`, `photoPath`) — the house, a pool, an easement, a tree. It is not stock. The screen name misleads; 265 lines of UI, 136 of view model. | QuoteIQ has inventory + POs on Elite. Housecall Pro's is partial. Honestly: see the rejected list — I do not think this should be built. |
| **Purchase orders to suppliers** | **Missing** | `docs/SUPPLIER_PRICE_REQUEST.html` is a price-request page, not a PO. No PO entity in `data/Entities.kt`. | JobNimbus has material orders from estimates and real supplier integrations (Beacon PRO+, SRS — roofing, not fence). |
| **Production stages** | **Comparable** | `estimate/ProductionStage.kt` — "Materials, dig, set, build, punch, done", pure ordering only, moved through the single server door `set_production_stage` (`supabase_production_stages.sql`). The one-funnel design is right. | JobNimbus has project boards (capped per tier). Parity in effect, better in discipline. |
| **Pipeline board** | **Comparable** | `ui/pipeline/PipelineScreen.kt` (171) + `PipelineStage.kt` (47). Gated out of Solo (`cloud/ServiceGate.kt:98-101`). | Jobber sells Pipeline as a **$49/mo add-on** below Plus. Including it at $199 is a win worth stating. |

### Money

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **Card payments** | **Comparable** | Stripe + Square + Cash App as a method: `supabase/functions/create-payment-link/`, `stripe-connect`, `square-oauth`, `stripe-webhook`, `square-webhook`, `payment-receipt`. Contractor connects **their own** Stripe/Square account, so FenceFlowApp takes no cut. | Jobber charges 2.9%+30¢, Housecall Pro "as low as 2.59%" — on top of subscription. **Taking no processing margin is a concrete, quotable saving.** But see the Solo problem below. |
| **Deposit logic** | **Better** | `estimate/JobMoney.kt` (one place decides paid vs owed), `supabase_r28_deposit_follows_price_again.sql`, `supabase_r65_deposit_trigger_respects_typed.sql`, `supabase_r67_deposit_follows_the_materials.sql`, `supabase_a47_deposit_stops_following_price.sql`, `supabase_a4_deposit_is_pinned_after_approval.sql`. Re-pricing a job with a deposit **re-opens the deposit question** rather than silently changing what the customer owes. | No competitor documents anything at this level. This is the invisible work that stops a contractor eating a loss. Not marketable; load-bearing. |
| **Change orders** | **Better** | `data/Entities.kt:1187-1199` — `additionalFeet`, `additionalCost`, **and `additionalMaterialCost` tracked separately so the suggested deposit covers the extra work's material**. Reachable from `ui/estimate/EstimateScreen.kt` and `ui/jobs/JobDetailScreen.kt`; latched on acceptance (`supabase_r10_restore_change_order_latch.sql`). | Nobody else models "who fronts the material for the extra 40 ft". Marketing site already says so (`website/index.html:459`). |
| **Minimum charges** | **Better** | Two separate per-job minimums, both off by default: `Job.minimumLaborCharge` lifts the labour subtotal, `Job.minimumJobCharge` lifts the grand total; company default $200 seeds the labour one, settable in Settings, syncs as `min_labor_charge` (`supabase_r7_minimum_labour_charge.sql`, `supabase_r66_both_minimum_floors.sql`). | Nobody else has a labour floor. It is how a one-gate job stops being a loss. |
| **Job costing / profitability** | **Needs improvement** | The function is real (`supabase_job_costing_v2.sql`, `supabase_job_costing_material_budget.sql`, `supabase_r43_job_labor_cost.sql`) and the web dashboard reads it (`website/dashboard.html:13182`). **But `website/dashboard.html:19198-19199` says plainly: "a job with no `job_costing` row (Solo/Crew plans, which don't fetch `job_costing`)". So job costing is Pro-only ($349) and, as far as I can trace, web-only — I found no `job_costing` reader anywhere in `app/src/main/java`.** | **Housecall Pro puts job costing on its $59 Basic tier. Jobber on Grow ($149).** FenceFlowApp puts it on $349, on the desktop only. This is the worst-positioned feature in the product. See improvement #2. |
| **Financial reporting** | **Comparable** | `ui/reports/ReportsScreen.kt` (1,527 lines — charts, trends, splits, donuts, funnel, hero band, AR). Gated: `ReportsScreen.kt:214, 238` check `ent.advancedReports`. `business_report`, `ar_aging` server-side. | Reporting is the recurring complaint against *both* big generalists ("reports options are extremely limited", "Reporting is a joke"). FenceFlowApp's reporting is better than theirs. Gating it is the problem, not the quality. |
| **QuickBooks** | **Needs improvement** | `website/dashboard.html:15841-15866, 34090` — `exportQuickBooks()` downloads three CSVs (customers, invoices, payments) for QuickBooks Online's native importer, with a comment showing the author worried about silently truncating payments. It is an honest export, and **not a sync**. `data/CsvExporter.kt:10` exports expenses only. | **Jobber (Connect+), Housecall Pro (Essentials+), JobNimbus (all tiers) and ArcSite all have real QuickBooks Online sync.** This is the most common integration question a prospect will ask, and the answer is currently "three CSVs you import by hand". See improvement #5. |
| **Accounting beyond QuickBooks** | **Missing** | No Xero, no payroll integration, no Gusto. | Jobber has Gusto. Minor. |

### Communication and follow-up

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **Email from the product** | **Better** | A full mail stack: `supabase/functions/mail-send` (company's own SMTP on 465, or Resend under the company's name), `mail-sync`, `mail-message`, `resend-inbound`, `mail_threads`/`mail_messages` tables, `cloud/JobMail.kt`, threads linked to jobs (`mail_thread_jobs`), scheduled sending (`ScheduledMailApi.kt`, `.github/workflows/mail-scheduled.yml`). | **No competitor in this research has a two-way job-linked mailbox.** Jobber and Housecall Pro do notifications and SMS, not inbound mail threading. Genuinely ahead. |
| **Automated follow-ups** | **Comparable, with one thing to check** | `supabase/functions/send-follow-ups/` fires on `quote_sent_at`, `quote_viewed_at`, `quote_approved_at`, `first_contact_at`, with quiet hours, a per-company daily cap counted from `follow_up_log` itself, opt-out, no test fixtures, no suspended companies, and the log row claimed **before** the send. Scheduled hourly by `.github/workflows/follow-ups.yml:46-49` (cron `0 * * * *`). **The function's own RUNBOOK comment still says "this is NOT wired to any schedule yet" and `AUDIT_2026-09-18_PHASE1.md:83` says "scheduled by nothing" — both are stale.** | Jobber has these from Connect ($99). Parity. **But:** the workflow only sends if the GitHub repository secret `FOLLOWUPS_TRIGGER_SECRET` exists; without it the hourly run "exits 0" doing nothing (`follow-ups.yml:35-42`). **I cannot read GitHub secrets, so I cannot verify this feature is live.** Check the Actions tab. |
| **Automated review requests** | **Comparable** | `supabase/functions/send-follow-ups/index.ts:469, 579` writes `review_email_sent_at`; templates in `data/ReviewTemplates.kt`; `supabase_r47_job_done_and_review.sql`, `supabase_r49_review_is_a_known_kind.sql`. | **Jobber locks review requests behind a ~$180/mo plan and gets complained about for it** (Trustpilot, Oct 2026). Including this at $199 is worth saying. Same secret caveat as above. |
| **Two-way SMS** | **Missing** | `ui/components/IntentHelpers.kt:191-197` opens `ACTION_SENDTO` / `smsto:` — it hands a pre-filled draft to the phone's own messaging app. Nothing sends, receives or logs SMS. The dashboard has SMS *templates* (`dashboard.html:5489, 5571`) for the owner to copy. No Twilio anywhere. | **Jobber has two-way SMS on Grow; Housecall Pro has confirmation/arrival texts and SMS campaigns; JobNimbus sells Engage texting.** Homeowners answer texts and ignore email. See improvement #3. |
| **Appointment reminders to the customer** | **Cannot verify** | `supabase_notification_prefs.sql` and `notify-job-change` exist; I could not trace a customer-facing "your crew arrives Tuesday" reminder from a scheduled date through to a send. Named here rather than guessed. | Jobber (Connect), Housecall Pro, Fence Cloud (text + email) all have it. |
| **Monday business digest** | **Needs improvement** | **This row changed during the audit.** `notify/WeeklySummary.kt:61` reads `Entitlements.of(status.plan).digest`, checks mute prefs, Monday after 07:00, and de-duplicates on week start — the logic is sound. **But it runs in an hourly in-process loop started from `FenceEstimatorApp.kt:249` (`WeeklySummary.start()`, `CHECK_INTERVAL_MS` = 1 hour), and there is no `WorkManager` or `AlarmManager` anywhere in the app.** Android kills the process; the loop stops. So the digest fires only if the app happens to be running on a Monday morning. | This is one of only **two** things a contractor gets for paying $349 instead of $199. See improvement #8. |

### Platform and fence-specific features nobody else has

| Feature | FenceFlowApp | Evidence | Market |
|---|---|---|---|
| **811 / utility locate tracking** | **Better — unique** | `estimate/LocateTicket.kt` (three dates: called in, earliest dig, expiry; periods **recorded from what the locate service said**, not calculated from a rule the app invented). Reachable: `ui/jobs/LocateSection.kt`, `ui/crew/CrewJobScreen.kt`, `ui/crew/CrewAttention.kt`, `ui/jobs/HomeAttention.kt`, `website/dashboard.html`. Server: `supabase_locate_ticket_patch.sql`, `supabase_r57_no_locate_must_be_said.sql`, `supabase_r58_crew_sees_the_locate_answer.sql`, `locate_state`. | **Not one competitor in this entire research has anything for 811.** A struck gas line is an evacuation and a struck fibre is a five-figure invoice, both landing on the contractor. This is the best single feature in the product and it is not on the front page of the marketing site. |
| **HOA architectural-review packet** | **Better — unique** | `supabase/functions/hoa-letter/` emails the packet **to the homeowner to forward**, because the review request must come from the lot owner. Figures come from `price-job` in `dry_run` mode rather than a second copy of the engine. Reachable: `cloud/HoaLetterApi.kt`, `ui/jobs/JobDetailScreen.kt`, dashboard. | Nobody else has it. In Florida, where HOAs gate a large share of residential fence work, this is a week of a contractor's year. |
| **Android phone** | **Comparable** | Kotlin/Compose, Room, offline-first. | Jobber, Housecall Pro and JobNimbus all have Android. ArcSite's takeoff does not run on an Android phone at all; the cheap fence apps are iOS-only. |
| **iOS** | **Missing** | No Swift, no Xcode, no iOS target anywhere in the tree. Android + web only. | Every generalist has iOS. **In US residential construction a large share of owners carry iPhones.** This is the biggest reachable-market limit in the product, and also the one I would not fix — see the rejected list. |
| **Web office** | **Comparable** | `website/dashboard.html` is 34,383 lines — the office half, and in places (job costing) the *only* half. | Parity. |
| **Platform admin console** | n/a | `website/admin.html`, `cloud/AdminRepository.kt`, 30+ `admin_*` functions. Not a customer feature. | n/a |
| **Self-serve cancellation** | **Cannot verify** | `supabase_r32_remove_and_restore_company.sql`, `admin_remove_company`, billing tab in the dashboard. I could not trace an owner-initiated "cancel my subscription" path that does not require the platform admin. | **This is a marketing asset waiting to be claimed.** Cancellation is the #1 complaint theme against Housecall Pro, Jobber's annual plan, and JobNimbus. If an owner can cancel from his own dashboard in two clicks, say so on the pricing page. If he cannot, build it — it is cheap and it answers the loudest objection in the market. |
| **Guest demo / trial without a card** | **Better** | `supabase/functions/guest-trial/`, `cloud/GuestTrialApi.kt`, `supabase_r73_guest_device_trial.sql` (one demo per device), plus 30 days free with no card at signup (`supabase_r75_first_month_free.sql`, `website/index.html:566-570`). | QuoteIQ requires a card for its trial. ArcSite's trial is Draw Basic only; Takeoff and Estimates are "Book Demo". **"Look at it before you tell me anything" beats both.** |

---

## Part B — the 20 most valuable improvements

Ranked by value to a working fencing contractor. Each one says what it is, the competitor
gap or review complaint it answers, roughly what it takes **in this architecture**, and the
risk of building it.

### 1. A "where is my fence" customer page
**What:** extend `website/quote.html`, or add one sibling page on the same tokenised link,
showing: approved, deposit received, materials ordered, scheduled for *this week*, crew on
site, photos, done. Read-only, driven by `ProductionStage` and `job_photos`.

**Why commercially:** the only fence case study Buildertrend publishes claims a **"90%
decrease in calls and emails"** from exactly this. Jobber, Housecall Pro, JobNimbus and
Buildertrend all have a portal; FenceFlowApp stops at the signature. Every "when are you
coming?" call is unpaid admin, and in fencing those calls cluster in the 2–6 week gap
between deposit and install, which is precisely when a customer gets nervous and reads
Google reviews.

**To build:** the stages already exist (`estimate/ProductionStage.kt`,
`set_production_stage`), photos already sync (`supabase_r51_job_photos_sync.sql`), and
`quote-view` already serves a customer by token. This is mostly a second view over data
that is already there, plus a careful RLS/edge-function read that exposes stage and photos
and **nothing** about money or crew pay.

**Risk: medium.** The whole risk is over-exposure. `JobDocument.kt` already encodes "what a
document is for, and therefore who may see what is in it" — extend that, do not bypass it.
Canary the new reader against a crew-pay column and a cost column and prove it is refused.

### 2. Move job costing off the Pro tier and onto the phone
**What:** surface `job_costing` in `ui/reports/` for Crew as well as Pro, at least for
"this job: quoted vs actual material, actual labour, margin".

**Why commercially:** **Housecall Pro gives job costing away on its $59 Basic plan.**
FenceFlowApp charges $349 and, as far as I can trace, only shows it in a browser
(`website/dashboard.html:19198-19199`; no `job_costing` reader in `app/src/main/java`). A
contractor who loses money on a job finds out at the end of the month, from a laptop, if he
bought the top tier. He should find out on the drive home. This is also the single best
retention feature in the product: a tool that has shown you where you were losing $600 a
job is a tool you do not cancel.

**To build:** the server function exists and is tested. It is an entitlement change
(`cloud/ServiceGate.kt:97`), a repository call, and a card on the job detail screen.

**Risk: low technically, medium commercially** — it takes value out of Pro, so pair it with
improvement #8 before doing it. Also beware the project's signature bug: a job with no
costing row must read "not calculated", never **$0 margin**.

### 3. Two-way SMS on the customer's thread
**What:** add SMS alongside the existing mail stack — send from the company's number,
receive back into the same `mail_threads` view, logged against the job.

**Why commercially:** homeowners answer texts and ignore email. Jobber has two-way SMS on
Grow, Housecall Pro has arrival texts and campaigns, JobNimbus sells Engage. Today
FenceFlowApp hands a draft to the phone's own messaging app
(`ui/components/IntentHelpers.kt:191-197`), so the reply lands in the owner's personal
messages and the job never knows it happened. The follow-up engine
(`send-follow-ups`) can already decide *when* to nudge; it just cannot nudge by the channel
people actually read.

**To build:** a Twilio or Telnyx number, one `sms-send` edge function in the same shape as
`mail-send`, an inbound webhook in the shape of `resend-inbound`, and a message kind on
`mail_messages`. The threading model already exists and is the hard part — it is done.

**Risk: medium-high, and the risk is legal, not technical.** US A2P 10DLC registration,
carrier filtering, TCPA consent and opt-out handling (STOP). Automated texts to homeowners
without recorded consent is a real liability. Capture consent at lead-intake and on the
quote page, store it, and have `send-follow-ups` refuse without it — same pattern as
`jobs.opted_out_at`.

### 4. A homeowner self-serve estimator for the contractor's own website
**What:** a page the contractor embeds or links from his site: the homeowner finds their
address, traces their fence line on satellite imagery, picks a style, and sees **a budget
range** — then that becomes a lead with the drawing already attached.

**Why commercially:** **mySalesman charges $175/mo for only this**, and Fence Forger
embeds a "Fence Estimator" on the contractor's site. A lead that arrives with a traced fence
line and a style is worth several times a lead that arrives as "need a fence, call me" —
and it pre-qualifies people out of the price bracket, which saves the site visits that cost
a fence contractor his actual working day.

**To build:** **this is the cheapest big win in the list, because every piece already
exists.** `quote-map` serves keyless satellite tiles. The dashboard already traces fence
over imagery (the Web Mercator maths that `cloud/Satellite.kt` was ported from). `price-job`
already has a `dry_run` mode that writes nothing (used by `hoa-letter`). `lead-intake`
already takes a tokenised per-company lead (`website/lead.html:180`). This is assembling
four shipped parts into one public page.

**Risk: medium.** Two real hazards. First, a *range* must never read as a quote — it becomes
what the customer believes they were promised. Make the range wide, label it, and put the
"final price after a site visit" sentence where it cannot be missed. Second, `price-job` in
`dry_run` against an anonymous caller must not leak the contractor's catalog or margins;
return a range computed server-side and nothing else.

### 5. Real QuickBooks Online sync
**What:** OAuth to QuickBooks Online; push customers, invoices and payments; pull nothing.

**Why commercially:** it is the first integration question every prospect with a bookkeeper
asks, and four competitors have it (Jobber Connect+, Housecall Pro Essentials+, JobNimbus
all tiers, ArcSite). Today the answer is "three CSVs you import by hand"
(`website/dashboard.html:15841-15866`). That answer loses deals at the evaluation stage, in
front of the bookkeeper, where the contractor cannot defend it.

**To build:** an edge function holding the QBO OAuth tokens (the `mail_account_secrets`
vault pattern already exists for exactly this), plus a push-on-change hook. **Note the
counter-evidence:** Housecall Pro's QuickBooks sync is itself called "bad" by reviewers
(Trustpilot, Aug 2026), and a half-working sync that double-posts an invoice is worse for
this product's reputation than an honest export.

**Risk: high.** QBO's API is unforgiving, tokens expire (the Cadence refresh-token lesson
applies directly), and the failure mode is wrong numbers in somebody's books at tax time.
**Do the CSV export properly first** — fix the truncation worry the author already wrote
into that comment, and add expenses — and treat the full sync as a Pro feature later.

### 6. GPS stamp on clock-in
**What:** record a coarse location at clock-in and clock-out, shown to the owner on the
shift, next to the job address.

**Why commercially:** Jobber logs GPS waypoints, Housecall Pro has employee GPS on
Essentials, QuoteIQ on Elite. A contractor paying four men hourly and asking "were they
actually on site at 7?" is the most common reason this feature gets bought. The app
currently **cannot** answer it — `AndroidManifest.xml:8-15` has no location permission at
all.

**To build:** `ACCESS_COARSE_LOCATION`, a capture in `ClockInIdentity`/the clock-in funnel,
two nullable columns on `time_entries`, display in `TimeApprovalScreen`. Half a day of work.

**Risk: medium, and it is a people risk.** Crews resent tracking, and this product's crew
experience is one of its quiet strengths. Make it a **stamp at the two clock events, not a
trail**, say so plainly in the crew app, and make it a company setting the owner turns on.
Never continuous background location — that is a Play Store review problem and a trust
problem at once.

### 7. Publish the cancellation promise, and make sure it is true
**What:** verify an owner can cancel his own subscription from the dashboard's billing tab
without contacting anyone, build it if he cannot, and then say so on the pricing page.

**Why commercially:** **cancellation is the loudest complaint theme in the entire research.**
Housecall Pro: "unable to cancel directly through my account", two months and five calls,
64 BBB complaints. Jobber: "They still refuse to allow the annual plan to be cancelled".
JobNimbus: "must cancel your subscription TWO weeks prior" plus charges after the request.
A contractor who has been through that reads "cancel yourself, any time, from your own
screen" as the whole sales pitch. It costs almost nothing and it is the only competitive
advantage in this document that needs no engineering to *market*.

**To build:** I could not trace a self-serve cancel path (see the matrix row). If it is
missing: a billing-tab action, a Stripe subscription cancel at period end, and a
confirmation email. The free-month signup already creates companies with no subscription at
all, so there is less to unwind than there looks.

**Risk: low.** The only care needed is that cancelling must not destroy data — the
contractor's jobs and photos should stay readable for a grace period. `restore_deleted`,
`supabase_r74_restore_deleted.sql` and `TrashBin.kt` already set that precedent.

### 8. Make the Monday digest fire, or stop selling it
**What:** either move `WeeklySummary` to a server-side send (it is a `send-follow-ups`-shaped
job, and `.github/workflows/` already runs two hourly cron callers), or remove it from the
Pro feature list.

**Why commercially:** it is one of only two things separating Pro ($349) from Crew ($199),
and it is advertised on the pricing card (`website/index.html:616`, `liPro6` "Monday morning
business digest"). As built it runs in an
in-process hourly loop from `FenceEstimatorApp.kt:249` with no `WorkManager` and no
`AlarmManager`, so Android's process killer decides whether a paying Pro customer gets it.
A paid feature that silently does not arrive is the exact shape of a cancellation.

**To build:** a `weekly-digest` edge function computing the same figures server-side, a
third GitHub Actions cron, and a push through the existing `device_tokens` /
`register_device_token` path. The figures already exist in `business_report`.

**Risk: low.** Same safe-by-default pattern as `send-follow-ups`. Keep the client version as
a fallback rather than deleting it.

### 9. Price the slope
**What:** establish whether the engine prices grade at all, and if not, add a per-run grade
input that affects post length, concrete and labour hours.

**Why commercially:** **FenceTracer sets slope per run; Bolster has adders for slope and
rock.** They are the two competitors whose estimating reads like it was written by somebody
who has actually set a post on a hill. A quote that ignores grade is a quote the contractor
eats, and `DurationEstimator`'s benchmark (125 ft in 8 hours) is a *flat-ground* benchmark.

**To build:** unknown until the first question is answered — I found a `SLOPE` site marker
(`data/Entities.kt:1109-1111`) that flags a slope for a human but does not price one.
**Both engines, server first** (`EstimateEngine.kt` and `supabase/functions/price-job/`), and
parity re-proved.

**Risk: high, and it is the two-engine risk.** Any pricing change is the most dangerous
change in this codebase. Also: parity proves the engines *agree*, not that either is right —
this project has already shipped a mistake that both engines shared.

### 10. One or two real supplier catalogs
**What:** import a real price list for the two or three suppliers a Tampa fence contractor
actually buys from, as seedable catalogs a new company can start from.

**Why commercially:** **Fence Cloud claims 100+ supplier catalogs with live pricing** and is
the one competitor that beats FenceFlowApp on something a prospect can feel in the first ten
minutes. Typing a catalog is the single biggest thing standing between "signed up" and
"used it on a job", and a trial that dies at catalog entry is a trial that cancels.

**To build:** `supabase_r20_seed_new_company_catalog.sql` already seeds a starting catalog,
`InvoiceParser.kt` already parses FloriFence-style invoice PDFs, and
`supabase_a44_supplier_prices.sql` / `a45` / `a87` show prices already being loaded by hand.
This is data entry with a maintenance tail, not engineering.

**Risk: low technically, real operationally.** A stale catalog prices jobs wrong, which is
worse than no catalog. Stamp every catalog with the date it was quoted and surface that date
in the UI. Do not promise "live supplier pricing" — promise a dated starting point the
contractor confirms.

### 11. A dispatch view for the week
**What:** a crew-by-day grid for the current and next week, with drag-to-move.

**Why commercially:** scheduling is the thinnest major area in the product (437 lines
total, a 16-line view model) against three competitors with real dispatch. A contractor with
two crews and eleven jobs in the pipeline schedules on a whiteboard today, and the
whiteboard is the thing the software was supposed to replace.

**To build:** `job_assignments`, `set_job_crew`, `supabase_r53_more_than_one_crew_on_a_job.sql`
and `estimate/JobSchedule.kt` (multi-day installs) already exist. This is a UI over shipped
data. Probably better on the **web dashboard first** — a week-by-crew grid is a desktop
shape, and the dashboard is where the owner plans.

**Risk: low-medium.** Drag-to-reschedule writes dates, and dates drive the deposit and
material timing. Route the writes through the existing single funnel, not a new one.

### 12. Appointment reminder to the customer
**What:** "Your crew arrives Tuesday between 8 and 10" by email, and by SMS once #3 lands.

**Why commercially:** Jobber (Connect), Housecall Pro and even web-only Fence Cloud all have
it. A no-show homeowner costs a crew a morning. This is also the cheapest customer-satisfaction
win in the list.

**To build:** `send-follow-ups` already walks jobs on timestamps with quiet hours and a daily
cap. Add a rule keyed on `scheduledDate`. Most of the work is deciding the window text.

**Risk: low.** Watch quiet hours and time zones — `approximateUtcOffsetHours` is already in
the shared follow-up logic, so use it rather than inventing a second clock.

### 13. Finish the entitlement story for Solo: let Solo take cards
**What:** include card payments in the Solo plan.

**Why commercially:** card payments are currently refused for Solo **server-side**
(`supabase/functions/create-payment-link/index.ts:824`, "Card payments are part of the Crew
plan"). Jobber's $29–49 Core includes invoices with online pay; Housecall Pro's $59 Basic
includes payments; Visual Fence Pro's **free** tier has e-signed quotes. A one-man fence
contractor who cannot take a card is a contractor driving to collect a check — which is the
exact admin the product promises to remove. Worse, FenceFlowApp takes **no** processing
margin, so this gate earns nothing; it only blocks adoption. See the tier discussion below.

**To build:** a one-line entitlement change plus the server gate. Trivial.

**Risk: low technically; it is a pricing decision, not an engineering one, and it is the
owner's to make.** Note also that the gate's own code comments show a blank plan passes it
(`:761-763, 822-824`), so hand-granted companies already have cards — the gate is narrower in
practice than the pricing page implies.

### 14. Put 811 and HOA on the front page
**What:** marketing, not code. Lead with locate-ticket tracking and the HOA packet.

**Why commercially:** these are the only two features in this entire research that **no
competitor has at all**, and they are both answers to things that cost a fence contractor
real money and real days. `website/index.html`'s comparison block currently leads with
"drive to the property before you can price it" (`:410`) — satellite measurement, which
seven competitors also have. The unique features are buried.

**To build:** a page edit. Hours.

**Risk: none.** Both features are verified reachable end-to-end (see the matrix).

### 15. A one-page profit card per job, on the phone
**What:** on `JobDetailScreen`, after a job is done: quoted vs actual material, labour hours
vs estimate, margin in dollars and percent.

**Why commercially:** this is #2's feature made usable. "Weak job costing" is a recurring
complaint against Jobber. A contractor who sees "you quoted 32 hours, you spent 51" learns
his own business, and `DurationEstimator`'s benchmark (125 ft in 8 hours) is what makes that
comparison possible here and nowhere else.

**To build:** on top of #2. One composable.

**Risk: low.** The honesty rule applies hardest here: an unapproved shift is not zero hours.
Distinguish "no data" from "no cost" or the card will tell him he made money he did not make.

### 16. Export everything, on demand, without asking
**What:** one button producing a complete, readable archive of a company's own data — jobs,
customers, line items, payments, photos, drawings.

**Why commercially:** the thing stopping contractors leaving Jobber is that **their data is
in Jobber** (Trustpilot, Aug 2026), and a third-party guide claims Buildertrend charges a
fee to extract data after you leave. "Your data leaves whenever you want, free, in one
click" is a direct answer to the fear that stops a prospect signing up at all. It also makes
the free-month offer credible.

**To build:** `data/DataExporter.kt`, `CsvExporter.kt`, `BackupManager.kt` and
`scripts/backup-db.mjs` + `verify-backup.mjs` already exist. This is mostly joining them up
into one owner-facing action — and heed the lesson already recorded here: a hardcoded table
list goes stale, so **discover the tables and read back what was written**.

**Risk: low-medium.** An export that silently omits a table is worse than none. Verify the
archive, do not trust the writer.

### 17. Deposit and balance reminders that chase themselves
**What:** extend `send-follow-ups` to chase an unpaid deposit and an outstanding balance on a
schedule, with the payment link in the mail.

**Why commercially:** `ar_aging` already tells the owner who owes him; the dashboard already
has an SMS template for chasing (`dashboard.html:5489`) that he has to copy and send by hand.
Jobber automates invoice follow-ups from Connect. Unpaid balances are a fence contractor's
cash-flow problem, and the single highest-value thing a computer can do unattended.

**To build:** a rule in the existing engine, and the existing `create-payment-link`.
`supabase_r40_auto_charge_balance.sql` suggests some of this is already considered.

**Risk: medium, and it is a tone risk.** An automated dunning email to a customer who paid in
cash yesterday is a trust-destroying mistake. `JobMoney.kt` is the one place that decides what
is paid and what is owed — read it there, authoritative server value only, never a stale
local figure.

### 18. Photo-based before/after, bundled for the customer
**What:** when a job is signed off, send the customer a tidy before/after set from
`job_photos` with the review request.

**Why commercially:** fence work is visual and referral-driven, and the review request is
already being sent (`send-follow-ups:579`). A review request with the customer's own
finished fence attached converts far better than a bare link. JobNimbus reviewers complain
their photos **fail to save** (Nov 2026) — reliable photo handling is an easy beat.

**To build:** `job_photos` sync, `ImageCompressor.kt`, `FileSync.kt` and the mail stack all
exist. This is assembly.

**Risk: low.** Make sure no internal photo (a receipt, a damaged part, a pay note) can slip
into a customer-facing bundle — `JobDocument.kt`'s "who may see what" is the right gate.

### 19. A real onboarding path that ends in a priced job
**What:** turn the existing setup progress into a guided first-run that finishes with one
real job drawn, priced and quoted — not a checklist of settings.

**Why commercially:** ArcSite's most frequent complaint is price versus value for a small
company; Buildertrend's is complexity and learning curve. A $99–$349/mo product with a free
month gets exactly one month to produce a felt win. The scaffolding exists
(`my_setup_progress`, `supabase_setup_progress_v2.sql`, `website/welcome.html`,
`ui/onboarding/`) — what I cannot see is that it ends in a *job*, rather than in a filled-in
settings page.

**To build:** sequencing and copy over existing screens, plus #10's seed catalog so step one
does not start with typing prices.

**Risk: low.** Beware the lesson already learned here: a wizard step that only advances
verifies nothing. Each step should be satisfied by a real artifact existing, not by a flag.

### 20. Pick the two numbers that go on the home screen and defend them
**What:** decide what the owner sees in the first two seconds — collected this week, and
what is owed — and make both distinguish "nothing" from "could not tell".

**Why commercially:** "reporting is a joke" and "impossible to get insights" are the
loudest product complaints against Housecall Pro and Jobber. FenceFlowApp's reporting is
already better than theirs (`ui/reports/ReportsScreen.kt`, 1,527 lines; `HeroBand` at
`:1178`). The win is not more charts, it is the glance.

**To build:** mostly done — `data/HomeFigures.kt`, `HomeCard.kt`, `HomeAttention.kt`,
`ReportsScreen.HeroBand`. This is an audit, not a build.

**Risk: low, but this is where this project's signature bug lives.** A silent zero on the
home screen is the most expensive lie the app can tell. Audit every figure for the
"nothing vs could not tell" distinction and canary each one.

---

## Part C — features competitors have that this product should NOT build

A single-operator product that carries everything carries nothing well. Each of these is a
deliberate no, with the reason.

**1. An iOS app.** It is the biggest reachable-market limit in the product and it is still
the wrong thing to build. It doubles the surface area of a codebase where the hard parts —
offline conflict resolution, two-engine pricing parity, RLS — are exactly the parts that
break quietly, maintained by one person who also runs a fence company. **Instead:** make the
web dashboard genuinely usable on an iPhone browser. The crew half needs the native app; the
*owner* half mostly does not. Sell to Android-carrying crews and let iPhone owners use the
web. Revisit only when a lost deal is traceable to iOS more than twice in a month.

**2. Stock and warehouse inventory.** QuoteIQ gates it to a $299 tier; Housecall Pro's is
partial and unloved. Fence contractors do not run warehouses — they buy per job and have a
pile behind the shop. The existing per-job checklist (`data/Entities.kt:1095-1103`) plus the
pull sheet covers the real need: did the right material get on the truck. Perpetual
inventory means counting, and nobody counts, so the numbers go wrong and then the feature is
a liability. **Rename the screen** so it stops implying a feature that is not there.

**3. Route optimization.** Jobber and Housecall Pro sell it, and it exists for trades doing
eight to fifteen stops a day. A fence crew does **one job for two or three days**.
Optimising a route of one is theatre.

**4. Recurring jobs and service plans / maintenance contracts.** Core to Housecall Pro and
Jobber because HVAC and pest control are recurring businesses. Fencing is not. A fence is
installed once and repaired in five years. Building a recurrence engine for a non-recurring
trade is pure cost.

**5. An AI receptionist / answering service.** Jobber charges $99/mo for one. Attractive and
wrong here: a homeowner who rings a fence company wants to know when somebody can look at
the yard, and a bot that gets that wrong loses a job worth thousands. The existing
`lead-intake` plus a fast human callback is better and already built.

**6. A full accounting ledger.** Buildertrend and the generalists all reach toward it. No.
The contractor has a bookkeeper or has QuickBooks. **Export well** (improvement #16) and
sync eventually (#5). Owning the books means owning tax correctness for fifty states, which
is an unbounded liability for one developer.

**7. Consumer financing.** Housecall Pro has Wisetack, ArcSite lists Wisetack, QuoteIQ has
financing. This is a partnership, not a feature, and partnering means a sales relationship, a
revenue share and a support path for somebody else's credit decisions. Park it. If demand
appears, it is a link on the quote page, not a build.

**8. A marketing suite / review-gating / campaign tooling.** Jobber charges $99/mo for the
Marketing Suite. This is a different business with different expertise. The automated review
request (#18) is the 10% of it that matters for a referral trade.

**9. CAD depth to match ArcSite.** ArcSite is a CAD company with layers, symbol libraries
and Leica/Bosch/Moasure hardware integration. Competing on CAD depth means becoming a CAD
company. The drawing here needs to be good enough to produce a correct takeoff and a picture
the homeowner recognises — and it already is. Chasing layers and shop drawings is chasing a
different product's customers.

**10. Multi-trade expansion (decks, pools, landscaping).** The temptation grows with every
quiet month. Every feature in this matrix rated **Better** is better *because* it is
fence-shaped: the 811 ticket, the HOA packet, the labour floor, the material-aware change
order, the post-and-gate takeoff. The instant this product serves two trades, it becomes a
worse Jobber. **The narrowness is the asset.**

---

## Part D — the three questions

### Are the Solo / Crew / Pro tiers priced and divided sensibly?

Prices read from `website/index.html:573-621` on 2026-11-24: **Solo $99 (1 login), Crew $199
(you + 5), Pro $349 (unlimited logins)**, first month free with no card. Entitlements are
`cloud/ServiceGate.kt:92-105`.

**Crew at $199 is right, and it is the best-positioned plan in the market for a fence crew.**
Six logins, time clock, crew permissions, pipeline and card payments. The honest comparison:
Jobber Grow with 5 users is **$299 month-to-month / $229 annual** and *still* puts crew
scheduling on Plus ($399+). Housecall Pro Essentials with 5 is $149 annual / $189 monthly but
has no fence maths at all. QuoteIQ puts crew management on a **$699.99** tier. Fence Cloud
Professional (4–10 users) is **$345** and web-only. Crew is competitively priced against all
four, and "add a crew member and the bill does not move" (`website/index.html:556-557`) is a
genuinely strong line against Jobber's $29-per-extra-user.

**Solo at $99 is the problem, and the division is worse than the price.** Solo removes
pipeline, reports, time/crew, card payments, advanced reports and digest — leaving drawing
takeoff, scheduling, PDF quotes and cash/check. Against the market that is hard to defend:

| Competitor | Entry price | What the entry tier includes |
|---|---|---|
| Visual Fence Pro Free | **$0** | auto-BOM, satellite, e-signed quotes (10 estimates/mo) |
| QuoteIQ Essentials | $29.99 | 1 user, general CRM |
| FenceTracer Solo | **CA$45** | 2 seats, the deepest fence post/slope logic found |
| Visual Fence Pro Starter (founder) | **$47** | 2 users, locked for life, + Stripe on Pro |
| Jobber Core | $29 annual / $49 monthly | quotes, invoices, **online pay**, scheduling |
| Housecall Pro Basic | $59 annual / $79 monthly | estimates, invoicing, payments, **job costing** |
| Fence Pro (iOS) | **$69.99 once** | satellite measure, per-foot estimates, invoices, BOM |
| **FenceFlowApp Solo** | **$99** | takeoff, calendar, PDF quotes, **cash and check only** |

Two specific judgements (mine, grounded in that table):

- **Card payments should not be the Solo/Crew line.** It is enforced server-side
  (`create-payment-link/index.ts:824`) and FenceFlowApp takes **no** processing margin, so the
  gate earns nothing and costs adoption. Every competitor at or below $99 includes online
  payment. A solo contractor who cannot take a card is doing the admin this product sells
  itself on removing. Improvement #13.
- **$99 for a crippled single seat is a worse offer than $129 for a complete one.** Solo's job
  is to be the plan a one-man operator stays on for two years and tells his friends about,
  not a nag screen. Giving Solo cards, reports and the pipeline, and letting the seat count
  alone separate Solo from Crew, would be a simpler story and a better one.

**Pro at $349 is the weakest-justified tier.** Over Crew it adds exactly two things
(`ServiceGate.kt:97`): `advancedReports` and `digest`. And:
- job costing, the substance of `advancedReports`, is **web-only** as far as I can trace
  (`website/dashboard.html:19198-19199`; no `job_costing` reader in `app/src/main/java`) —
  and Housecall Pro gives it away on a $59 plan;
- the digest **may not reliably fire at all** (`notify/WeeklySummary.kt:61` driven by an
  in-process hourly loop from `FenceEstimatorApp.kt:249`, no `WorkManager`, no `AlarmManager`).

So the honest reading of Pro today is **$150/month for a web report and a notification that
depends on Android not killing the process.** That is a cancellation waiting for a slow month.
The defensible version of Pro is "unlimited logins" (which it already is, and which genuinely
beats Jobber's $29/seat at eight or more people) plus something that only Pro gets and that
visibly works — profit per job on the phone, the customer portal, or priority support with a
stated response time. Fix the digest (#8) before defending the price.

**Not an action.** The task says not to recommend changing live prices, and I am not. This is
the read, for the owner to decide.

### What would make a contractor choose this over Jobber?

Five things, in the order I would actually say them:

1. **"Does Jobber count your posts?"** Jobber quotes from line items you type. FenceFlowApp
   draws the fence — on an Android phone, over satellite imagery — and produces posts,
   panels, rails, concrete and gate hardware priced from the contractor's own catalog
   (`EstimateEngine.kt`), **and keeps that material list correct when the drawing changes**
   (`TakeoffRefresher.kt:13-45`). That last clause is the one no competitor can match. *(Stated
   carefully: Jobber's fence page was down during this research, so this is positioning, not a
   verified absence — see `COMPETITOR_RESEARCH.md` §12.1, and confirm it before using it in
   writing.)*
2. **811 and HOA.** Jobber has no locate-ticket tracking and no HOA packet. Nobody does.
   `estimate/LocateTicket.kt` tracks called-in, earliest-dig and expiry from what the locate
   service actually said, and shows it to the crew before they dig
   (`ui/crew/CrewJobScreen.kt`, `supabase_r58_crew_sees_the_locate_answer.sql`). One struck gas
   line pays for a decade of subscription.
3. **It works in a back yard with no signal.** Offline-first by architecture, not a sync queue
   bolted on (`cloud/AutoSync.kt`, `ConnectivityWatcher.kt`, Room v59). Jobber's offline support
   is partial and undocumented; Housecall Pro's is explicitly view-only.
4. **The bill does not grow with the crew, and there is no processing cut.** Jobber is
   $29/extra user, 2.9% + 30¢ on cards, crew scheduling on a $399 plan and job costing on a
   $149 one. Crew at $199 includes all three, and the contractor's Stripe or Square account is
   his own.
5. **The customer sees their fence in 3D, in their own language, and signs on their phone.**
   `website/quote.html` — EN/ES/FR, 3D preview, drawn or typed signature, deposit on approval.
   Jobber's Client Hub shows a document; and **Jobber's signature is destroyed if you edit the
   total or the deposit**, while this product re-opens approval deliberately and tells the
   customer why (`quote.html:343-345`).

And one honest counterweight the owner should have ready, because a good prospect will find
it: Jobber has a support department, a 100+ integration marketplace, real QuickBooks sync and
twelve years of track record. FenceFlowApp has one developer. The answer is not to pretend
otherwise — it is "I answer the phone myself, and I use this on my own jobs every week."

### What would most likely cause a paying contractor to cancel?

In order of likelihood, each tied to something in the code or the research:

1. **A wrong number in front of a customer.** A quote that prices 300 ft of labour against
   200 ft of material, a balance due on a paid-in-full job, a tax figure he cannot explain
   standing in someone's driveway. This is the top risk because it is the one that costs him
   money and credibility in the same minute, and because it is the failure class this repo
   keeps catching (`MONEY_DISAGREEMENTS.md`, `PricingDrift.kt`, the two-engine rule). It is
   also why improvement #9 is rated high risk.
2. **A silent zero.** The repo's own first hard-won rule. A home screen that says $0
   collected when the truth is "could not reach the server" destroys trust in every other
   number on the screen. Improvement #20.
3. **Paying for Pro and not feeling it.** $150/month over Crew for a web report and a digest
   that may not fire (`WeeklySummary.kt`). The slow season arrives, he looks at the bill,
   and there is nothing he can point at. Improvements #2, #8, #15.
4. **One developer, one bad week.** A bug he hits on a Friday with a customer waiting and
   nobody to call. Jobber's and Housecall Pro's support complaints show this hurts them too —
   but they have a phone number. Mitigation is not engineering: it is a stated response
   commitment he can actually keep, and the honesty rule when he cannot.
5. **The trial dying at catalog entry.** The free month ends with nothing to show because
   step one was typing a price list. Improvements #10 and #19. This is cancellation before
   the first invoice, which is the cheapest kind to prevent and the easiest to miss.
6. **"My bookkeeper needs QuickBooks."** Three CSVs imported by hand is a defensible answer
   once and an irritation every month. Improvement #5.
7. **Customers phoning him instead of looking it up.** The product took over quoting and
   signing and then stopped, so he is still answering "when are you coming?" by phone. The
   software was supposed to end that. Improvement #1.
8. **A crew that will not use it.** If the crew app feels like surveillance, the owner stops
   fighting them and the hours stop flowing, and then the job costing is empty and the whole
   value chain collapses. This is the thing improvement #6 could break, and why it is
   deliberately a stamp and not a trail.

---

## Appendix — what I could not verify in FenceFlowApp, for the owner to check

1. **Is `FOLLOWUPS_TRIGGER_SECRET` set in GitHub?** Without it, `follow-ups.yml` runs hourly
   and does nothing, exiting 0 (`.github/workflows/follow-ups.yml:35-42`). So automated
   follow-ups **and** automated review requests may both be silently off. Same for
   `attention-sweep.yml`. GitHub secrets are not readable from here. **Check the Actions tab
   and the run summaries.**
2. **Does the pricing engine price slope/grade?** I found a `SLOPE` site marker that flags one
   for a human (`data/Entities.kt:1109-1111`) and no grade term in `EstimateEngine.kt` or
   `geometry/`. Two competitors price it.
3. **Can an owner cancel his own subscription without contacting the platform admin?** I could
   not trace that path. It is both a feature and the best marketing line available.
4. **Is job costing reachable anywhere on the phone?** I found no `job_costing` reader in
   `app/src/main/java`. If that is right, the Pro tier's main feature is desktop-only.
5. **Does the Monday digest actually arrive?** The logic is correct and the delivery mechanism
   is an in-process loop with no `WorkManager` or `AlarmManager`. Ask a Pro customer whether
   they got last Monday's.
6. **Is there a customer-facing appointment reminder?** `notify-job-change` and
   `notification_prefs` exist; I could not trace a scheduled-date reminder to a send.
7. **Two stale documents found while auditing, both asserting the opposite of the truth:**
   `supabase/functions/send-follow-ups/index.ts` (its RUNBOOK comment says "NOT wired to any
   schedule yet") and `AUDIT_2026-09-18_PHASE1.md:83` ("scheduled by nothing") — both were
   superseded by `.github/workflows/follow-ups.yml`. Also
   `docs/overnight-2026-10-24/COMPETITORS.md` records the trial as "14 days, card up front",
   which the live site and `supabase_r75_first_month_free.sql` contradict. Docs rot in one
   direction.
