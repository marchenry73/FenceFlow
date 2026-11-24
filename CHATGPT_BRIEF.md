# FenceFlowApp — complete briefing for an AI assistant

You are being briefed on a real, live commercial product. Everything below was
extracted from the source tree on Sun Nov 22 2026 at commit `208f0f8`
(build 927, app version 1.$gitVersionCode). Treat it as current fact.
If you need something that is not here, ask for it rather than guessing — the
owner can run one command and paste more.

---

## 1. What the product is

FenceFlowApp is an Android app plus a web portal that runs a **fencing
contracting business end to end**: the first phone call from a homeowner,
the site visit, the measurement, the price, the quote the customer signs, the
crew's hours on site, the payment, and the books afterwards.

It is built and owned by one person, March Henry, who runs a fencing company
(Fence Solutions, Tampa area, Florida) and uses the app on his own jobs. It is
also sold to other fencing contractors as a subscription. So every change has
two audiences at once: his own crews in a yard today, and paying customers.

**Why this matters when you advise on it.** This is not a demo or a portfolio
project. Real money moves through it — deposits, card payments, crew wages —
and real customers see its output. A wrong number in an estimate is a loss the
owner eats. Favour correctness and reversibility over cleverness, and say
plainly when you are unsure rather than producing confident code.

### Who uses it, and what each one can do
- **OWNER** — the contractor. Sees everything: money, margins, crew pay, the
  whole pipeline. Approves hours, sends quotes, takes payments.
- **CREW** — a worker on site. Clocks in and out, sees their own shifts and the
  job they are on. Deliberately cannot see money, cannot delete a drawing, and
  cannot see other people's pay.
- **CUSTOMER** — never installs anything. Receives a link by email: sees their
  quote, approves it, signs it, pays it.
- **ADMIN** (the owner of the whole platform, i.e. March) — a separate web
  portal that manages every company subscribed to the product.

---

## 2. Shape of the codebase

| | |
|---|---|
| Repo root | `C:\Users\march\AndroidProjects\FenceEstimator` |
| Branch / HEAD | `main` @ `208f0f8` — "B2: the reason-reporting chain verified link by link, and what to do when it fires" (2026-11-23) |
| Build number | **927** (= `git rev-list --count HEAD`; every commit is a build) |
| App version | 1.$gitVersionCode |
| Uncommitted files right now | 7 |
| First commit | 2026-08-13 |
| Commits in the last 30 days | 118 |
| Kotlin files | 409 (235 main, 173 test) |
| Kotlin lines | ~0 |
| Node/JS test files | 322 |
| SQL files in repo | 372 |
| Room database version | **59** |

**Stack**
- **App**: Kotlin, Jetpack Compose, Room (local SQLite), DataStore, Coroutines/Flow.
  Offline-first: the phone is the source of truth for the work in front of it and
  syncs when it can.
- **Backend**: Supabase — Postgres with Row Level Security, Auth, Storage, Realtime,
  and Deno edge functions. Project ref `newcrgafcptspmapacrx`.
- **Web**: hand-written HTML/CSS/JS, no framework, deployed by GitHub Pages
  (`.github/workflows/pages.yml`) to **fenceflowapp.com**.
- **Payments**: Stripe (cards, Connect) and Square. Cash App handled as a method.
- **Mail**: transactional mail through edge functions; customer-facing mail comes
  from **marc@fenceflowapp.com**.

**Main source packages** (`app/src/main/java/com/fenceestimator/app/`)
- `ui/` — 125 files
- `cloud/` — 44 files
- `data/` — 23 files
- `estimate/` — 14 files
- `geometry/` — 10 files
- `guest/` — 7 files
- `notify/` — 6 files
- `(root)/` — 3 files
- `reapproval/` — 2 files
- `widget/` — 1 files

---

## 3. The screens (30)

- `AccessRequestsScreen`
- `AccessScreen`
- `AccountScreen`
- `AdminScreen`
- `CatalogScreen`
- `CrewFencePlanScreen`
- `CrewJobScreen`
- `CustomersScreen`
- `EmployeesScreen`
- `EnquiryCaptureScreen`
- `EstimateScreen`
- `FeedbackScreen`
- `HelpScreen`
- `InventoryScreen`
- `JobDetailScreen`
- `JobsListScreen`
- `ManufacturersScreen`
- `PersonalSettingsScreen`
- `PipelineScreen`
- `PullSheetScreen`
- `ReportsScreen`
- `RequestAccessScreen`
- `RunEditScreen`
- `ScheduleScreen`
- `SettingsScreen`
- `SupplierPricesScreen`
- `SurveyDrawScreen`
- `TimeApprovalScreen`
- `TrashScreen`
- `WelcomeScreen`

**ViewModels** (28): `AccessRequestsViewModel`, `AccessViewModel`, `AccountViewModel`, `CatalogViewModel`, `CrewAttentionViewModel`, `CrewJobViewModel`, `CustomersViewModel`, `EmployeesViewModel`, `EnquiryCaptureViewModel`, `EstimateViewModel`, `FenceRunListViewModel`, `InventoryViewModel`, `JobCrewViewModel`, `JobDetailViewModel`, `JobsViewModel`, `ManufacturersViewModel`, `PaymentMethodsViewModel`, `PersonalSettingsViewModel`, `PullSheetViewModel`, `ReportsViewModel`, `RequestAccessViewModel`, `RunEditViewModel`, `ScheduleViewModel`, `SettingsViewModel`, `SideTypesViewModel`, `SurveyViewModel`, `TimeApprovalViewModel`, `TrashViewModel`

---

## 4. The data model

Room database **version 59**, entities in `data/Entities.kt`:

- `FieldChange`
- `PendingDeletion`
- `PendingResurrection`
- `Job`
- `FenceRun`
- `BuildTemplate`
- `Manufacturer`
- `PricingTier`
- `MaterialItem`
- `EstimateLineItem`
- `JobPhoto`
- `InventoryChecklistItem`
- `SiteMarker`
- `ChangeOrder`
- `JobStep`
- `TimeEntry`
- `Employee`
- `Expense`
- `PunchListItem`
- `PaymentRecord`
- `JobPayShare`
- `EnquiryCapture`
- `EnquiryCapturePhoto`

Supporting data-layer files: `AddressSearch.kt`, `AppDatabase.kt`, `BackupManager.kt`, `CashApp.kt`, `ContractTemplate.kt`, `Converters.kt`, `CsvExporter.kt`, `Daos.kt`, `DataExporter.kt`, `DefaultJobSteps.kt`, `DrawTimelineStore.kt`, `DrawingHistoryStore.kt`, `Entities.kt`, `HomeCard.kt`, `HomeFigures.kt`, `LineItemResurrections.kt`, `PaymentMethods.kt`, `Repository.kt`, `ReviewTemplates.kt`, `RunJoin.kt`, `SeedData.kt`, `SettingsStore.kt`, `TakeoffLineMerge.kt`

### Tables created by SQL in this repo (72)
`admin_client_emails`, `app_errors`, `app_release_audience`, `app_releases`, `attention_findings`, `attention_sweep_settings`, `audit_log`, `auth_events`, `auth_events_suppressed`, `automation_flags`, `automation_rules`, `automation_runs`, `build_template_uses`, `build_templates`, `change_orders`, `companies`, `company_join_codes`, `company_settings`, `company_setup_codes`, `crew_enquiries`, `customers`, `device_keys`, `device_tokens`, `employees`, `estimate_line_items`, `expenses`, `fence_runs`, `field_changes`, `follow_up_log`, `follow_up_settings`, `guest_device_trials`, `if`, `invite_sends`, `job_access_requests`, `job_assignments`, `job_payments`, `job_photos`, `job_stage_events`, `job_steps`, `jobs`, `mail_access`, `mail_account_access`, `mail_account_secrets`, `mail_accounts`, `mail_drafts`, `mail_events`, `mail_folder_state`, `mail_inbound_events`, `mail_labels`, `mail_messages`, `mail_platform_settings`, `mail_templates`, `mail_thread_jobs`, `mail_thread_labels`, `mail_thread_notes`, `mail_threads`, `manufacturers`, `material_items`, `notification_prefs`, `p4rt_probe_tmp`, `payment_connections`, `payment_records`, `pricing_drift`, `pricing_tiers`, `profiles`, `punch_list_items`, `quote_approval_emails`, `quote_reapprovals`, `schema_migrations`, `site_markers`, `sync_signals`, `time_entries`

**Caveat you must respect:** that list is only what the repo's `.sql` files
create. The live schema is larger — plenty was applied by hand or through the
Supabase dashboard, and eight `.sql` files in the repo are written but
deliberately *not* applied, each waiting on a decision. **Never assume a table,
column, policy or function exists because you saw it in a file here.** Ask for a
live schema dump if you need certainty.

### Postgres functions defined in repo SQL (249)
`acknowledge_my_shift`, `admin_claim_client_email`, `admin_client_email_log`, `admin_client_email_thread`, `admin_client_email_threads`, `admin_companies`, `admin_companies_count`, `admin_create_company`, `admin_create_test_company`, `admin_demote_release`, `admin_email_recipients`, `admin_error_summary`, `admin_extend_trial`, `admin_finish_client_email`, `admin_grant_access`, `admin_mail_sender`, `admin_mark_errors_seen`, `admin_mark_invited`, `admin_mint_setup_code`, `admin_promote_release`, `admin_releases`, `admin_remove_company`, `admin_removed_companies`, `admin_restore_company`, `admin_second_factor_ok`, `admin_set_mail_fallback`, `admin_set_mail_sender`, `admin_sign_in_attempt_groups`, `admin_start_trial`, `admin_suspend`, `admin_unsuspend`, `advanced_reports_company_id`, `allow_rejoin`, `approve_time_entry`, `ar_aging`, `attention_sweep_candidates`, `audit_changes`, `auth_events_before_insert`, `auth_events_clean_text`, `auth_events_hmac`, `auth_events_normalise_identifier`, `auth_events_request_source`, `bump_edit_version`, `business_report`, `can_see_employee_pay`, `can_see_job`, `can_see_pay`, `can_use_company_mail`, `can_use_mailbox`, `cancellation_retained_raw`, `choose_payment_processor`, `claim_company_setup`, `claim_device`, `claim_invited_company`, `claim_payment_receipt`, `clear_attention_finding`, `clear_automation_flag`, `companies_seed_catalog_trigger`, `company_allowed`, `company_allowed_unchecked`, `company_is_sandbox`, `company_is_suspended`, `company_members`, `complete_company_details`, `cooling_off_deadline`, `correct_time_entry`, `create_company_with_owner`, `create_run_from_template`, `crew_capture_enquiry`, `crew_job_guard`, `crew_join_code`, `crew_join_code_for_invite`, `crew_push_change_orders`, `crew_push_line_items`, `crew_roster`, `crew_save_job`, `crew_settings`, `crew_strip_assignment`, `crew_writable_job_columns`, `current_company_id`, `current_user_role`, `decide_job_access`, `deleted_job_sync_ids`, `deposit_follows_price`, `device_still_mine`, `displaced_push_ok`, `dispute_my_shift`, `end_job_assignment`, `enforce_delete_permission`, `first_contact_is_first`, `freeze_cancellation_retained`, `guard_expense_amount`, `guard_job_assignment`, `guard_time_entry_approval`, `guard_time_entry_write_permission`, `has_permission`, `hold_company_test_fixture`, `hold_contract_columns`, `hold_deposit_after_approval`, `hold_first_contact_by`, `hold_is_sandbox`, `hold_job_test_fixture`, `hold_line_item_takeoff_identity`, `hold_money_columns`, `hold_quote_gate_columns`, `hold_reapproval_columns`, `is_cooling_off_business_day`, `is_fixture_company`, `is_my_shift`, `is_platform_admin`, `is_service_role`, `job_anchored_total`, `job_cancellation_terms`, `job_contract_columns`, `job_costing`, `job_money_columns`, `job_received_money_columns`, `job_status_is_requestable`, `jobs_set_completed_at`, `jobs_set_completed_at_insert`, `join_company`, `latch_change_order_acceptance`, `list_device_keys`, `list_requestable_jobs`, `locate_state`, `looks_like_email`, `mail_account_secrets_forget_vault`, `mail_accounts_guard`, `mail_cap_bytes`, `mail_claim_sync`, `mail_event_count`, `mail_fenceflow_account`, `mail_for_job`, `mail_ingest`, `mail_is_backend`, `mail_jarray`, `mail_link_thread`, `mail_list_threads`, `mail_list_threads2`, `mail_mark_gone`, `mail_messages_clean`, `mail_messages_refresh_threads`, `mail_refresh_threads`, `mail_refresh_threads_core`, `mail_search_query`, `mail_secret_forget`, `mail_secret_get`, `mail_secret_put`, `mail_set_assignee`, `mail_set_filed`, `mail_set_flags`, `mail_set_snooze`, `mail_set_starred`, `mail_try_ts`, `mail_unlink_thread`, `mail_unread_count`, `mark_alert_seen`, `mark_change_orders_accepted`, `mint_device_key`, `mirror_company_identity`, `money_caller_trusted`, `money_scope_company_id`, `my_auth_attempt_key`, `my_billing_status`, `my_build_templates`, `my_employee_sync_ids`, `my_job_scope`, `my_leads_token`, `my_mail_allowance`, `my_onboarding`, `my_payment_connection`, `my_role`, `my_service_status`, `my_setup_progress`, `my_shift_answer`, `my_visible_job_sync_ids`, `note_invite_send`, `note_mail_event`, `payment_records_recompute`, `per_foot_crew_count`, `pg_temp`, `preserve_original_shift`, `protect_billing_columns`, `protect_customer_identity`, `protect_platform_admin_flag`, `protect_signup_sent_at`, `protect_welcome_sent_at`, `purge_job`, `queue_displaced_device_push`, `queue_signup_email`, `queue_welcome_email`, `quote_phone_clear`, `quote_phone_try`, `reapp_is_empty`, `reapp_job_takeoff`, `reapp_on_run_change`, `reapp_resolve_on_approval`, `reapp_restore_approval`, `reapp_restores_approved_state`, `reapp_row_takeoff`, `reapp_run_snapshot`, `reapp_run_takeoff`, `reapp_withdraw_approval`, `recalculate_my_job_totals`, `recompute_job_totals`, `record_app_version`, `record_auth_event`, `record_money_trusted`, `record_sign_in_failure`, `refuse_sandbox_real_world`, `register_device_install`, `register_device_token`, `release_for_payment`, `release_seat`, `release_visible_to_caller`, `removed_people`, `request_job_access`, `restore_deleted`, `retire_build_template`, `revoke_device_key`, `rotate_join_code`, `rule_deposit`, `run_automation_rule`, `sandbox_refresh_from`, `save_build_template`, `save_company_settings`, `search_office`, `seed_starting_catalog`, `sees_all_jobs`, `set_attention_sweep_enabled`, `set_automation_rule_enabled`, `set_follow_up_settings`, `set_job_crew`, `set_mail_access`, `set_member_role`, `set_production_stage`, `sign_service_agreement`, `signal_sync`, `signup_email_trigger_ok`, `stamp_accepted_total`, `stamp_app_error_owner`, `stamp_line_item_price`, `stamp_materials_dates`, `stamp_time_entry_rate`, `time_entry_needs_a_person`, `touch_updated_at`, `trial_conversion_grace_ends`, `welcome_email_trigger_ok`, `withdraw_job_access_request`

---

## 5. The money and estimating engine

This is the part to be most careful with. Files in `estimate/`:

- **CrewPay** — Overtime rule shared with office payroll.
- **DrawingScale** — The scale a job's drawing is measured at, worked out in ONE place.
- **DurationEstimator** — Works out how long a job should take, anchored to the contractor's own benchmark: 125 ft of standard fence in 8 hours.
- **EstimateEngine** — One suggested catalog role + quantity, optionally preferring an item covering a specific width/height.
- **InvoiceParser** — Best-effort text extraction and line-item parsing for FloriFence-style invoice/estimate PDFs (DESCRIPTION ...
- **JobDocument** — What a document is for, and therefore who may see what is in it.
- **JobMoney** — One place that decides what a customer has paid and what they still owe.
- **JobSchedule** — How many days a job takes, and whether today is meant to be the last one.
- **LocateTicket** — Whether it is safe, and legal, to put a post hole in the ground.
- **PaymentLinkGate** — MAY THIS PHONE MINT A NEW PAYMENT LINK? ONE PREDICATE, BECAUSE THERE IS NOW MORE THAN ONE PLACE THAT MINTS.
- **PdfExporter** — Every word printed on a document, in the language its reader speaks.
- **PlanExtent** — How much room a plan takes up, for the two places that shrink one to fit: the customer's PDF (PdfExporter) and the crew's read-only plan (CrewFencePlanScreen).
- **ProductionStage** — Where a SOLD job sits between approval and invoice, in the owner's own words: "Materials, dig, set, build, punch, done." Pure ordering only -- moving a job is [set_production_stage] on the server, the one door onto `j...
- **TakeoffRefresher** — Keeps the material takeoff in step with the drawing.
- **EstimateScreen** — The run whose post count is being explained, if somebody asked.
- **EstimateViewModel** — Who is holding the phone, so every write funnel below can refuse a guest in the read-only demo.
- **SupplierPricesScreen** — Entering what the supplier actually quoted.

**There are two pricing engines and they must agree.** The phone prices a job in
Kotlin (`EstimateEngine`), and the server prices it in the `price-job` edge
function. Both carry a version stamp, and the newer one wins — so **deploy order
matters: ship `price-job` BEFORE the phone**, or a new phone overwrites an older
office. A test harness checks the two engines for parity. Note the trap the
project has already hit once: parity proves the two engines *agree*, not that
either is *right* — they once shared the same mistake.

**Money rules that are settled (do not re-derive these):**
- **Two different minimums, both per-job and both off by default.**
  `Job.minimumLaborCharge` lifts the labour subtotal only
  (`maxOf(rawLabor, minimumLaborCharge)`, applied only when > 0); `Job.minimumJobCharge`
  lifts the grand total after discount. Both default to `0.0` on the entity.
  A **company-level default of $200** seeds the labour one
  (`defaultMinimumLaborCharge`, settable in Settings and syncable as
  `min_labor_charge`). So $200 is a default an owner can change, **not** a
  hard floor in the engine — do not tell him the app enforces $200
  unconditionally, and do not confuse the two minimums: a stored total that
  looks like a round minimum may be the job floor, not a priced job.
- Re-pricing a job that already has a deposit re-opens the deposit question
  rather than silently changing what the customer owes.
- Tax is computed on a specific base, and the estimate now states what the tax
  was charged *on* whenever that differs from materials — the missing line that
  hid a real tax bug through three audit passes.
- A paid-in-full job must not show a balance due. One meaning of "balance",
  the server's, is authoritative.

---

## 6. Sync, identity and the cloud layer

`cloud/` is the largest and most subtle package (44 files). Offline-first
sync, Row Level Security, device identity and crash reporting all live here.

- **AdminRepository** — THE PLATFORM CONSOLE'S POWERS, FROM THE PHONE.
- **ApkUpdater** — Downloads an update and hands it to Android to install.
- **AutoSync** — Cannot reach the server.
- **CachedIdentity** — Who this phone belongs to, remembered between launches.
- **CancellationApi** — CANCELLING A JOB FROM THE PHONE, and what it costs to do so.
- **ClockInIdentity** — Who a clock-in actually belongs to.
- **CloudTime** — Parses the timestamps Postgres actually sends us.
- **CompanyLogo** — THE COMPANY'S LOGO, ON THE PHONE, FOR THE PDF.
- **ConnectivityWatcher** — Watches for the network coming back, and syncs the moment it does.
- **CrashReporter** — Field 9 of the pending record: when it happened on the phone.
- **DataOwnership** — Makes the data on this phone belong to an account rather than to the phone.
- **DeviceCipher** — AES/GCM against a key held in the Android Keystore, for the few things on this phone that are credentials rather than data.
- **EncryptedSessionManager** — Where this phone keeps the signed-in session, encrypted.
- **EntitySync** — Excludes rows that were deleted somewhere else.
- **FileSync** — Puts the files that matter into the cloud, not just the rows.
- **GuestTrialApi** — ONE GUEST DEMO PER DEVICE -- the phone's half.
- **HoaLetterApi** — SENDING THE HOA PACKET FROM FENCEFLOW, rather than through the phone's own mail app.
- **ImageCompressor** — Shrinks a job photo to something worth storing.
- **JobAccess** — Which jobs this signed-in person may see, as the server answers it (`my_job_scope()`, supabase_crew_job_scope.sql).
- **JobFileUploader** — Gets the files that matter off the phone and into the cloud.
- **JobMail** — THE EMAILS SENT AND RECEIVED ABOUT ONE JOB, ON THE PHONE.
- **JobSync** — MATERIALS | DIG | SET | BUILD | PUNCH | DONE, or null before production starts.
- **OrphanRows** — A pulled row whose job left this phone while the pass was running.
- **OwnWork** — Whether a piece of work belongs to the person looking at it.
- **PaymentsApi** — True when this link will charge a real card.
- **Permissions** — The individual things a person can be allowed to do.
- **PricingDrift** — A disagreement between the two pricing engines, written down instead of overwritten.
- **QuoteEmailApi** — SENDS THE QUOTE FROM FENCEFLOW ITSELF, RATHER THAN HANDING IT TO A MAIL APP.
- **RealtimeWatcher** — Keeps the phone live on the money, with nothing to press.
- **Satellite** — Web Mercator, the projection every slippy map (and the satellite tiles quote-map proxies) is drawn in.
- **ScheduledMailApi** — SENDING THE QUOTE LATER.
- **ServiceGate** — Whether this company is entitled to use the app.
- **SessionManager** — What this phone can honestly say about its own sign-in.
- **SettingsSync** — The company-level slice of settings -- everything that should follow the business rather than the handset.
- **ShownError** — WHAT A PERSON IS SHOWN WHEN A CALL FAILS -- AND WHAT THEY ARE NEVER SHOWN.
- **SignedInProfiles** — The faces on the sign-in screen: who has signed in on this handset before.
- **SupabaseModule** — Access level for a signed-in user.
- **SyncFailure** — Whether a failure is the phone losing its connection, rather than anything being wrong.
- **SyncScope** — Whether this phone's signed-in user may be handed money this pass.
- **TimeApproval** — What `approve_time_entry` returns.
- **TimeCorrection** — What `correct_time_entry` returns.
- **TimeEntrySyncRejection** — Why a shift is being held back from [EntitySync.pushTimeEntries] rather than retried.
- **TrashBin** — Something that was deleted and can be put back.
- **UpdateChecker** — A build that is available, and what changed in it.

---

## 7. Supabase edge functions (31)

- **admin-mail-send** — admin-mail-send -- emails YOUR CLIENTS from the admin console, as FenceFlowApp.
- **admin-special** — What Stripe charges this subscription a month, in cents.
- **apk-proxy**
- **attention-sweep** — Constant-time compare -- same reasoning as notify-job-change/index.ts and send-follow-ups/index.ts: `a === b` on a secret leaks timing.
- **billing-setup** — Constant-time string compare, matching the same guard on every other secret-gated function here (notify-job-change, the two payment webhooks).
- **create-checkout-session** — A Stripe failure that still knows WHICH failure it was.
- **create-payment-link** — Read beside a job's money whenever it is billed.
- **guest-trial** — The full demo, and the most the app may award itself with no signal.
- **hoa-letter** — Emails the HOA details to the CUSTOMER, for them to forward.
- **invite-company** — FenceFlowApp's own invitation.
- **invite-crew** — The sender line: the company's name on the platform's own address, e.g.
- **lead-intake** — A homeowner asking for a fence, straight into the pipeline.
- **mail-connect** — Session ceiling for each of the two test sign-ins.
- **mail-message** — mail-message -- opens one email, marks it read or unread, and hands out a 60-second link to one of its attachments.
- **mail-send** — mail-send -- sends one email from the office: through a company mailbox's own SMTP server (port 465, implicit TLS), or as "FenceFlowApp mail" through Resend under the company's name.
- **mail-sync** — mail-sync -- brings new mail from each connected mailbox into FenceFlowApp.
- **notify-device-displaced** — The one field the phone reads.
- **notify-job-change** — Constant-time string compare.
- **payment-receipt** — THE RECEIPT, SENT.
- **price-job** — Prices a job on the server, with the same engine and the same rules the phone uses (supabase/functions/_shared/pricing).
- **quote-approval-email** — quote-approval-email -- emails the customer their contract the moment they approve their quote: the agreement, the total price, the deposit required to start, and how to pay it.
- **quote-map** — The ground under the 3D fence: where the house actually is, and what it actually looks like from above.
- **quote-view** — The homeowner's view of a quote.
- **resend-inbound** — resend-inbound -- Resend's email.received webhook.
- **send-follow-ups** — Constant-time compare -- same reasoning as notify-job-change/index.ts: `a === b` on a secret leaks timing on the first mismatched character.
- **send-signup-email** — "FenceFlowApp <x@y>" -- the bare address when MAIL_FROM already has a name.
- **send-welcome-email** — "FenceFlowApp <x@y>" -- the same sanitising as invite-crew's senderWithName: the bare address when MAIL_FROM already carries a display name.
- **square-oauth** — Connecting a contractor's own Square account.
- **square-webhook** — Square telling us a customer paid one of our contractors.
- **stripe-connect** — Connecting a contractor's own Stripe account.
- **stripe-webhook** — A money write that is allowed to fail loudly.

---

## 8. The web side

- `docs/SUPPLIER_PRICE_REQUEST.html` — "Price Request — Vinyl Fence"
- `website/admin.html` — "FenceFlowApp Admin"
- `website/dashboard.html` — "FenceFlowApp — Office"
- `website/fence-solutions/index.html` — "Fence Solutions | Fence Installation in Tampa Bay"
- `website/index.html` — "FenceFlowApp — Fence Estimating &amp; Job Management"
- `website/lead.html` — "Get a Fence Quote"
- `website/legacy/index.html` — "Legacy Solutions | Software for the Trades"
- `website/privacy.html` — "Privacy Policy — FenceFlowApp"
- `website/quote.html` — "Your Fence Quote"
- `website/terms.html` — "Terms of Service — FenceFlowApp"
- `website/welcome.html` — "Welcome to FenceFlowApp"

- `website/index.html` — the public marketing site at fenceflowapp.com
- `website/admin.html` — the platform admin portal (every subscribed company,
  errors, subscriptions). Browser-only MFA.
- `website/quote.html` — what a **customer** opens from an email link: their
  quote, approval, signature, payment.
- `website/dashboard.html`, `website/lead.html`, `website/welcome.html` — owner
  dashboard, inbound lead capture, onboarding.

The site is deployed by GitHub Pages. One hard-won detail: a GitHub Actions
`permissions:` block is a **whitelist** — any scope it does not name becomes
`none`. The deploy silently stopped updating the live site for a day because
the job could not read the Actions API to find its own uploaded artifact. It
needs `actions: read` as well as `contents: read`, `pages: write`,
`id-token: write`.

---

## 9. Plans and entitlements

Three paid tiers: **Solo**, **Crew**, **Pro**. The *server* enforces what
matters (seats in `join_company`, card payments in `create-payment-link`);
the app's `Entitlements` only shapes the UI so an owner is never shown a door
the server will slam.

Entitlement flags: `pipeline`, `reports`, `timeAndCrew`, `cardPayments`, `advancedReports`, `digest`

```kotlin
val FULL = Entitlements(
            pipeline = true, reports = true, timeAndCrew = true,
            cardPayments = true, advancedReports = true, digest = true,
        )
        /** Crew runs the whole operation; Pro reads the business. */
        val CREW = FULL.copy(advancedReports = false, digest = false)
        val SOLO = Entitlements(
            pipeline = false, reports = false, timeAndCrew = false,
            cardPayments = false, advancedReports = false, digest = false,
        )
        fun of(plan: String): Entitlements = when (plan.lowercase()) {
            "solo" -> SOLO
            "crew" -> CREW
            else -> FULL   // Pro, and hand-granted companies with no plan label
        }
```

The access gate **fails open when it cannot tell**: a company is blocked only
when the server said to block it, never because the phone could not ask. That is
deliberate — Row Level Security still refuses every read and write server-side,
so an unpaid company with no signal keeps only what is already on the phone.
Bricking a working crew over a dead zone costs more than it saves.

---

## 10. How it is built and shipped

```bash
# JDK 17 must be exported by hand; Android Studio's bundled JDK 25 fails
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.9-hotspot"

./gradlew assembleLink            # -> app/build/outputs/apk/link/app-link.apk
node scripts/publish-release.mjs "release note"
```

**Commit BEFORE building, and never commit between the build and the publish** —
the build stamps `versionCode` from the commit count, so a commit in between
makes the APK and the release disagree. A publish has silently shipped a stale
APK before, when an upload failed and the script fell back without saying so.

Other scripts worth knowing: `scripts/run-website-tests.mjs` (the JS suite),
`scripts/whats-wrong.mjs` (diagnostics), `scripts/check-parity.mjs` (the two
pricing engines), `scripts/backup-db.mjs` + `verify-backup.mjs`,
`scripts/schema-diff.mjs`, `scripts/deploy-functions.mjs`.

Kotlin tests: `./gradlew testDebugUnitTest`. JS tests: `node scripts/run-website-tests.mjs`.

---

## 11. Hard-won rules (violate these and you will break something real)

These are not style preferences. Each one is a bug that actually shipped.

1. **An empty answer reads as good news.** The signature bug class in this
   project: a list with no rows, a query that failed, and a permission refusal
   all render identically to the reader. Every count, list and total must
   distinguish "nothing" from "could not tell". Never let a silent zero stand in
   for success.
2. **Verify the built artifact, never a summary.** Check an APK's own
   `output-metadata.json` and its mtime. A truncated log tail reads as
   "finished"; read the summary line and the exit code.
3. **A passing test is not proof — prove the test can fail.** Several whole
   audits here were void because a fixture no longer contained the condition
   under test. Write the canary first, watch it fail with the real error, and
   only then fix the bug.
4. **A doc or a code comment claiming something is done is a claim, not
   evidence.** Comments in this repo have lied and fooled whole survey passes.
   Read the code that would have to exist.
5. **New Supabase tables are granted to `anon` by default.** Revoke, then
   canary the revocation.
6. **`auth.uid()` is null for `anon` too**, so a "service role" guard written
   as "uid is null" opens the door to everyone.
7. **PostgREST caps an unpaged read at 1000 rows, silently.** Any sync or report
   that could exceed it must page, and the paging must be proved.
8. **Stage explicit paths when committing.** A bare `git add -A` has swept
   half-finished work into a pushed commit here.
9. **Offline bookkeeping writes must not bump `updated_at`**, or sync treats a
   local housekeeping touch as a real user edit and wins conflicts it should lose.
10. **Local absence is not deletion.** A half-loaded client once tombstoned 64
    items cloud-wide because it read "not here" as "deleted".
11. **The signing key IS the app's identity** (`C:/keys/fenceflow-release.jks`).
    Lose it and no existing install can ever update again.
12. **Never deploy to production, apply live SQL, change prices, or charge a
    customer without the owner saying so explicitly.**

---

## 12. Where the project stands

The owner keeps a numbered list of everything he has asked for, in
`OWNER_LIST_2026-09-25.md` — **24 items marked done**, 1 still open.

- B2. MECHANISM FOUND 21-11 without a second phone; the CAUSE still

Known waiting-on-a-human items: a trademark refusal document from the USPTO
(there is a live conflicting application in the same classes), supplier prices
for tan corner posts, and two crew managers who need to open the app so a
sync bug can be caught on a second phone.

### Project documents you can ask for by name
- `ADMIN_PHONE_PARITY_2026-10-22.md`
- `ADMIN_REVIEW_2026-10-21.md`
- `AI_DECISION.md`
- `ANSWERS_2026-11-06.md`
- `APPLIED_2026-11-05.md`
- `APPLIED_2026-11-06.md`
- `APP_REVIEW_2026-10-21.md`
- `AUDIT_2026-09-17.md`
- `AUDIT_2026-09-18_PHASE1.md`
- `BACKUP.md`
- `CHECK_LIST_2026-10-05.md`
- `CHECK_LIST_2026-10-21.md`
- `CHECK_LIST_2026-10-22.md`
- `CHECK_LIST_2026-10-23.md`
- `CHECK_LIST_FROM_1.578.md`
- `CHECK_LIST_FROM_1.664.md`
- `DEFECTS_clock_and_deleted_hours.md`
- `DEV_ENVIRONMENT.md`
- `FIELD_CHECK_2026-10-22.md`
- `FIELD_FEEDBACK_2026-10-01.md`
- `FINDING_admin_mfa_is_browser_only.md`
- `GO_LIVE.md`
- `LAUNCH_PLAN.md`
- `MFA_DECISION.md`
- `MONEY_DISAGREEMENTS.md`
- `OVERNIGHT_2026-10-01.md`
- `OVERNIGHT_2026-10-20.md`
- `OVERNIGHT_2026-10-24.md`
- `OVERNIGHT_2026-10-30.md`
- `OVERNIGHT_2026-10-31.md`
- `OVERNIGHT_2026-11-19.md`
- `OWNER_LIST_2026-09-25.md`
- `OWNER_LIST_FINDINGS_2026-09-25.md`
- `PAYMENTS_DECISION_2026-10-22.md`
- `PERFORMANCE_AT_VOLUME.md`
- `PLAN_AND_BILLING_2026-10-05.md`
- `RELEASE_SETUP.md`
- `ROOM_MIGRATIONS_defects_1_and_2.md`
- `SESSION-2026-08-17.md`
- `SUPABASE_EDGE_FUNCTION_AUDIT.md`
- `SUPPLIER_QUOTES_2026-10-01.md`

---

## 13. How to be useful here

- **Ask before assuming schema.** The repo's SQL is not the live schema.
- **Give whole files or exact patches**, not "add something like this". The owner
  applies what you give him.
- **Name your uncertainty.** "I believe X, confirm by running Y" is worth far
  more here than a confident guess, because a confident wrong answer about money
  costs real money.
- **Respect the two-engine rule.** Any pricing change must land in BOTH
  `EstimateEngine.kt` and the `price-job` edge function, server first.
- **Assume the owner is the only developer.** Advice that needs a team, a
  staging cluster or a CI budget is not advice he can use.

_Generated by `scripts/chatgpt-brief.mjs`. Re-run it to refresh._
