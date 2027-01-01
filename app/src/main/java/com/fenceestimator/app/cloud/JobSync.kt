package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.FieldChange
import com.fenceestimator.app.data.HoaApprovalStatus
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.NO_MONEY_HERE
import com.fenceestimator.app.data.PaymentStatus
import com.fenceestimator.app.data.PermitStatus
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.awaitsItsOwnUpload
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.JobMoney
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import java.time.Instant

@Serializable
data class CloudJob(
    @SerialName("sync_id") val syncId: String,
    @SerialName("company_id") val companyId: String,
    @SerialName("customer_name") val customerName: String = "",
    val address: String = "",
    val phone: String = "",
    val email: String = "",
    val notes: String = "",
    val status: String = "DRAFT",
    /**
     * MATERIALS | DIG | SET | BUILD | PUNCH | DONE, or null before production
     * starts. Never sent by the phone -- see the comment on [Job.toCloud]'s
     * omission of this field. `set_production_stage` is the only writer;
     * this class only ever decodes what it or a plain pull already put here.
     */
    @SerialName("production_stage") val productionStage: String? = null,
    @SerialName("referral_source") val referralSource: String = "",
    @SerialName("scheduled_date") val scheduledDate: String? = null,
    @SerialName("estimated_duration_hours") val estimatedDurationHours: Double = 4.0,
    @SerialName("tax_rate_percent") val taxRatePercent: Double = 0.0,
    @SerialName("markup_percent") val markupPercent: Double = 0.0,
    @SerialName("discount_percent") val discountPercent: Double = 0.0,
    @SerialName("labor_rate_per_ft") val laborRatePerFt: Double = 0.0,
    @SerialName("labor_flat_fee") val laborFlatFee: Double = 0.0,
    // Nullable so "nobody ever set this" is a different value from "this is
    // genuinely zero". The app always sends a real number, so null can only
    // mean no version of the app has ever written the column.
    @SerialName("minimum_job_charge") val minimumJobCharge: Double? = null,
    @SerialName("minimum_labor_charge") val minimumLaborCharge: Double = 0.0,
    @SerialName("blocked_reason") val blockedReason: String = "",
    @SerialName("overrun_reason") val overrunReason: String = "",
    @SerialName("grid_extent_ft") val gridExtentFt: Float = 400f,
    /**
     * Where the property is, geocoded once by whichever side (office or
     * phone) opens the satellite tool first. Nullable so "never geocoded" is
     * a different value from a genuine 0,0 -- there is dry land at 0,0.
     */
    @SerialName("site_lat") val siteLat: Double? = null,
    @SerialName("site_lon") val siteLon: Double? = null,
    @SerialName("locate_ticket_no") val locateTicketNo: String = "",
    @SerialName("locate_called_at") val locateCalledAt: String? = null,
    @SerialName("locate_dig_after") val locateDigAfter: String? = null,
    @SerialName("locate_expires_at") val locateExpiresAt: String? = null,
    @SerialName("locate_notes") val locateNotes: String = "",
    @SerialName("customer_must_clear") val customerMustClear: String = "",
    @SerialName("waste_percent") val wastePercent: Double = 0.0,
    @SerialName("teardown_enabled") val teardownEnabled: Boolean = false,
    @SerialName("teardown_flat_fee") val teardownFlatFee: Double = 0.0,
    @SerialName("teardown_rate_per_ft") val teardownRatePerFt: Double = 0.0,
    @SerialName("teardown_feet") val teardownFeet: Double = 0.0,
    @SerialName("deposit_amount") val depositAmount: Double = 0.0,
    /**
     * Whether that deposit is the app's own suggestion (see Job.depositIsAuto).
     *
     * It TRAVELS because the figure does: the office re-prices through
     * price-job, which moves an automatic deposit and must leave a typed one
     * alone, and it cannot tell them apart without this. Defaults false so a
     * row from a database that does not have the column yet reads as
     * somebody's own figure -- the cautious direction, and the same default
     * the column itself carries.
     */
    @SerialName("deposit_is_auto") val depositIsAuto: Boolean = false,
    @SerialName("amount_paid") val amountPaid: Double = 0.0,
    /**
     * What the customer is actually billed, from the estimating engine.
     *
     * The website used to add up materials and change orders and call that the
     * contract price, which left out labour, markup, tax, gates, teardown and
     * the minimum charge -- so a paid-off job read as massively overpaid. The
     * engine lives in the app, so the app sends its answer rather than having
     * a second one written in SQL to drift away from this one.
     */
    @SerialName("contract_total") val contractTotal: Double? = null,
    /**
     * Who the job is assigned to, by the employee's SYNC id. The website used
     * to write the app's local row id here, which means nothing on any other
     * device -- assignments made on the dashboard never reached a phone.
     */
    @SerialName("assigned_employee_sync_id") val assignedEmployeeSyncId: String? = null,
    @SerialName("preferred_manufacturer_sync_id") val preferredManufacturerSyncId: String? = null,
    // The fields below never travelled at all. Losing them across devices was
    // not cosmetic: gate_rate_per_ft missing is why a gate-only job priced at
    // zero on a second phone, signed_at missing is why the invoice unlocked on
    // one phone and stayed locked on another, and the calibration fields are
    // what the whole drawn takeoff measures by.
    @SerialName("gate_rate_per_ft") val gateRatePerFt: Double? = null,
    @SerialName("trash_haul_fee") val trashHaulFee: Double? = null,
    @SerialName("pricing_tier_name") val pricingTierName: String = "",
    @SerialName("tip_amount") val tipAmount: Double? = null,
    @SerialName("grid_feet_per_square") val gridFeetPerSquare: Float = 0f,
    @SerialName("calibration_pixels_per_foot") val calibrationPixelsPerFoot: Float? = null,
    @SerialName("calibration_known_feet") val calibrationKnownFeet: Float? = null,
    @SerialName("supplier_quote_reference") val supplierQuoteReference: String = "",
    @SerialName("duration_manually_set") val durationManuallySet: Boolean = false,
    @SerialName("payment_link_url") val paymentLinkUrl: String = "",
    @SerialName("payment_link_amount") val paymentLinkAmount: Double = 0.0,
    @SerialName("survey_storage_path") val surveyStoragePath: String? = null,
    @SerialName("signature_storage_path") val signatureStoragePath: String? = null,
    @SerialName("final_sign_off_storage_path") val finalSignOffStoragePath: String? = null,
    @SerialName("signed_at") val signedAt: String? = null,
    /** RESIDENTIAL | COMMERCIAL | OTHER, or blank. A label; no rule reads it. */
    @SerialName("job_type") val jobType: String? = null,
    /** Somebody said this job needs no locate. His own field; pushed. */
    @SerialName("locate_not_required") val locateNotRequired: Boolean? = null,
    /** r118. Null is a server without these columns; see [Job.siteAccess]. */
    @SerialName("site_access") val siteAccess: String? = null,
    @SerialName("second_phone") val secondPhone: String? = null,
    /** r119. The same rule: null is a server without it; see [Job.lostReason]. */
    @SerialName("lost_reason") val lostReason: String? = null,
    /**
     * When the job was first marked COMPLETED (r47's trigger), and when the
     * automatic review request went out (send-follow-ups). Read and never
     * written by the phone: both are server bookkeeping, and r48 keeps the
     * review stamp out of jobs.updated_at so writing it cannot beat an
     * offline edit of the same job.
     */
    @SerialName("completed_at") val completedAt: String? = null,
    @SerialName("review_email_sent_at") val reviewEmailSentAt: String? = null,
    /**
     * Cancellation, read and never written by the phone. See [Job.cancelledAt]
     * for why these are columns rather than a status, and why toCloud omits
     * them.
     */
    @SerialName("cancelled_at") val cancelledAt: String? = null,
    @SerialName("cancelled_by") val cancelledBy: String? = null,
    @SerialName("cancellation_reason") val cancellationReason: String? = null,
    /** Frozen by the server at the cancellation (r71). The crew door does not carry it. */
    @SerialName("cancellation_retained") val cancellationRetained: Double? = null,
    @SerialName("materials_ordered_at") val materialsOrderedAt: String? = null,
    /** Only jobs_crew sends this (r89): false is "not cancelled", null is "this view cannot say". */
    @SerialName("is_cancelled") val isCancelled: Boolean? = null,
    @SerialName("quote_approved_at") val quoteApprovedAt: String? = null,
    @SerialName("quote_approved_name") val quoteApprovedName: String = "",
    // Pull-only (docs/REAPPROVAL_RULE.md): the server sets these when a
    // material drawing change withdraws an existing approval. Never sent
    // back up -- see Job.toCloud, which does not include them.
    @SerialName("reapproval_required_at") val reapprovalRequiredAt: String? = null,
    @SerialName("reapproval_reason") val reapprovalReason: String = "",
    @SerialName("reapproval_count") val reapprovalCount: Int = 0,
    @SerialName("final_sign_off_at") val finalSignOffAt: String? = null,
    @SerialName("blocked_at") val blockedAt: String? = null,
    @SerialName("customer_notified_at") val customerNotifiedAt: String? = null,
    @SerialName("material_prices_confirmed_at") val materialPricesConfirmedAt: String? = null,
    @SerialName("refunded_amount") val refundedAmount: Double = 0.0,
    @SerialName("refunded_at") val refundedAt: String? = null,
    @SerialName("refund_reason") val refundReason: String = "",
    @SerialName("payments_from_processor") val paymentsFromProcessor: Boolean = false,
    @SerialName("signed_contract_total") val signedContractTotal: Double = 0.0,
    @SerialName("signed_linear_feet") val signedLinearFeet: Float = 0f,
    /**
     * The price the customer accepted (see Job.acceptedTotal). Pull-only, and
     * written server-side by two writers: `stamp_accepted_total` copies
     * signed_contract_total when a drawn signature arrives, and quote-view
     * writes the page total in the same UPDATE as quote_approved_at on an
     * online approval -- the trigger never stamps an approval. Nothing on the
     * phone ever sends it: Job.toCloud leaves it at this null default, which
     * explicitNulls = false drops from the JSON, and it is in MONEY_KEYS for
     * the crew door. Absent from jobs_crew, so it decodes null there and
     * mergeOnto's keepMoney holds the local value.
     */
    @SerialName("accepted_total") val acceptedTotal: Double? = null,
    @SerialName("payment_status") val paymentStatus: String = "UNPAID",
    @SerialName("is_invoiced") val isInvoiced: Boolean = false,
    @SerialName("hoa_name") val hoaName: String = "",
    @SerialName("hoa_email") val hoaEmail: String = "",
    @SerialName("hoa_approval_status") val hoaApprovalStatus: String = "NOT_REQUIRED",
    @SerialName("permit_number") val permitNumber: String = "",
    @SerialName("permit_status") val permitStatus: String = "NOT_REQUIRED",
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    /** Set when this record was deleted. The row stays so every device learns of it. */
    @SerialName("deleted_at") val deletedAt: String? = null,

    // ---- Office pricing parity (see JobSync's contract_total push block) --
    /** Which template the job's build came from, if the office wizard started it. Provenance only. */
    @SerialName("build_template_sync_id") val buildTemplateSyncId: String? = null,
    /**
     * Which engine wrote [contractTotal] last: '' | 'APP' | 'OFFICE'.
     *
     * Nullable with a null default, like [pricedAt], and that is load-bearing.
     * These two used to default to "", and SyncJson encodes defaults, so every
     * Job.toCloud() payload carried priced_by = '' and pricing_engine_version
     * = '' -- the comment on toCloud assumed explicitNulls = false dropped
     * them, but that only drops NULL defaults. Through crew_save_job that
     * blanked a real pricing record (job 10b0407f, 2026-09-21: priced_at
     * 19:00, priced_by and engine ''), after which an office price read as
     * "not office-priced" and a phone recompute was free to overwrite it. Null
     * now means "this object says nothing about it", and nothing is sent.
     */
    @SerialName("priced_by") val pricedBy: String? = null,
    @SerialName("priced_at") val pricedAt: String? = null,
    @SerialName("pricing_engine_version") val pricingEngineVersion: String? = null,
    /**
     * Set once the office has sent this quote to the customer. From then on
     * the number the customer saw is the number that stands -- the phone
     * only ever records a pricing_drift row if it disagrees, never
     * overwrites. Never sent by the phone: nothing on the phone marks a
     * quote sent, this column only ever arrives FROM the cloud.
     */
    @SerialName("quote_sent_at") val quoteSentAt: String? = null,
    /**
     * Office-only seed/demo data (e.g. "ZZ TEST" jobs), never meant to reach a
     * phone. The dashboard hides these in its own SQL/JS layer; this is the
     * matching field on the wire so the phone can do the same. Filtered at the
     * single pull choke point in [JobSync.sync] -- never stored locally, never
     * pushed back, and never used to decide a delete (a fixture already synced
     * to a phone before this field existed is removed with
     * [Repository.deleteJobLocallyOnly], the same local-only path GuestWipe
     * uses, so nothing resembling a delete is ever sent to the server for it).
     */
    @SerialName("is_test_fixture") val isTestFixture: Boolean = false
) {
    /**
     * Falls back to 0 so a genuinely absent value never beats real local work.
     *
     * It must be a real parse, though. This used to be [Instant.parse], which
     * rejects the numeric offset Postgres returns, so every cloud row read as
     * epoch 0 -- older than everything local -- and nothing was ever pulled
     * down. See [CloudTime].
     */
    fun updatedAtMillis(): Long = CloudTime.parseMillis(updatedAt) ?: 0L
}

/** A change that arrived from someone else's phone and is worth telling this user about. */
data class IncomingChange(val jobId: Long, val customerName: String, val kind: ChangeKind)

enum class ChangeKind {
    NEW_JOB,
    ASSIGNED_TO_ME,

    /** The job reached COMPLETED -- the work is done. */
    MARKED_COMPLETE,

    /**
     * The customer accepted the quote (status ACCEPTED).
     *
     * Its own kind because it used to be MARKED_COMPLETE: the check compared
     * against ACCEPTED, so every signed quote announced "Job marked complete
     * -- was finished by the crew" for a fence nobody had started. See
     * [statusChangeKind].
     */
    QUOTE_ACCEPTED,
    UPDATED,

    /**
     * Money landed on a job this phone already had.
     *
     * Its own kind because it was being reported as NEW_JOB, so every payment
     * that synced announced "New job on your list" -- for a job that was
     * already there, and alongside the webhook push that had just correctly
     * said a payment arrived. Two notifications, one of them wrong.
     */
    PAYMENT_RECEIVED
}

/**
 * What a pulled status change is worth telling somebody, from the status this
 * phone held to the one the cloud now has.
 *
 * ACCEPTED is the customer saying yes to the quote; COMPLETED is the fence
 * being finished. The pull tested ACCEPTED and announced it as completion, so
 * the owner read "was finished by the crew" the moment a quote was signed.
 * Each is now its own kind, announced once, on the way IN: a job already
 * COMPLETED that the cloud still calls ACCEPTED (a phone behind) is not a
 * new acceptance, and a reopened job is an ordinary update.
 */
internal fun statusChangeKind(local: JobStatus, cloudStatus: String): ChangeKind {
    val cloud = runCatching { JobStatus.valueOf(cloudStatus) }.getOrNull() ?: return ChangeKind.UPDATED
    return when {
        cloud == JobStatus.COMPLETED && local != JobStatus.COMPLETED -> ChangeKind.MARKED_COMPLETE
        cloud == JobStatus.ACCEPTED && local != JobStatus.ACCEPTED && local != JobStatus.COMPLETED ->
            ChangeKind.QUOTE_ACCEPTED
        else -> ChangeKind.UPDATED
    }
}

/**
 * Whether a pulled change of [kind] is this phone's to announce, rather than
 * something the server has already pushed to it.
 *
 * UPDATED is ordinary editing. PAYMENT_RECEIVED has its own push from the
 * payment webhooks, naming the amount. QUOTE_ACCEPTED has two --
 * notify-job-change's "Quote accepted / X accepted the quote." (job-push.ts)
 * and quote-view's "Quote approved" -- so announcing it again from the pull
 * that push itself triggers was the second or third notification for one
 * acceptance. A phone with no push token hears neither, and the pull is all
 * it has, so it is told there.
 */
internal fun announcedLocally(kind: ChangeKind, hasPushToken: Boolean): Boolean = when (kind) {
    ChangeKind.UPDATED, ChangeKind.PAYMENT_RECEIVED -> false
    ChangeKind.QUOTE_ACCEPTED -> !hasPushToken
    ChangeKind.NEW_JOB, ChangeKind.ASSIGNED_TO_ME, ChangeKind.MARKED_COMPLETE -> true
}

/**
 * The pulled changes to announce, from one pass's [incoming].
 *
 * One per job per pass: a job in several changes at once is still one thing
 * that happened. And each job's news once per app run -- [announced] is kept
 * by the caller for the life of the process, because several triggers fire
 * together at launch and every pass that pulled the same job announced it
 * again. Keyed by job AND kind: keyed by job alone, a job announced once (its
 * quote accepted, say) could never announce anything again that run, so the
 * crew finishing it that afternoon went unsaid.
 */
internal fun changesToAnnounce(
    incoming: List<IncomingChange>,
    announced: MutableSet<String>,
    hasPushToken: Boolean
): List<IncomingChange> =
    incoming
        .filter { announcedLocally(it.kind, hasPushToken) }
        .distinctBy { it.jobId }
        .filter { announced.add("${it.jobId}:${it.kind.name}") }

data class SyncResult(
    val uploaded: Int,
    val downloaded: Int,
    val incoming: List<IncomingChange> = emptyList(),
    /**
     * Jobs the server refused to take from this phone (a crew door that said
     * no, or [JobRefusals]). Not failures -- the work stays here and is retried -- but not
     * nothing either: "everything is backed up" must not be said while any
     * of these exist. See AutoSync's somethingHeldBack.
     */
    val heldBack: Int = 0,
    /**
     * Deletes the server refused for good ("Deleting needs the delete
     * permission") and this pass therefore dropped from the queue, so the pull
     * puts the record back here. Counted once per record per app run, for
     * AutoSync to tell the person; see [JobSync.sync]'s deletion loop.
     */
    val deleteRefused: Int = 0,
    /**
     * Jobs this pass hid because the crew door stopped returning them -- the
     * person was taken off them (see [planJobHolds]). Kept on the phone, not
     * deleted; [com.fenceestimator.app.data.Repository.observeHeldJobs] lists them.
     */
    val accessEnded: Int = 0,
    /** Held jobs that came back this pass: access granted, or put back on the crew. */
    val accessRestored: Int = 0,
    /** Totals not sent because somebody else's newer lines were still to come ([PricesSeen]). */
    val totalsWaiting: Int = 0,
    /** Why the first of [JobRefusals] was refused, for AutoSync to report. */
    val refusal: Throwable? = null
) {
    val changed: Boolean get() = uploaded > 0 || downloaded > 0
}

/**
 * How a note about crew edits the server will not take is worded, and who it
 * is from. JobSync has no Context, so AutoSync hands in the translated
 * wording; [PLAIN] is the English used where no Context is to hand.
 *
 * @param summary the note's one line, given the changed fields' labels.
 * @param label a field's name as a person reads it, given its column.
 */
class UnsentCrewEditNote(
    val summary: (List<String>) -> String,
    val label: (String) -> String,
    val by: String,
    val role: String
) {
    companion object {
        val PLAIN = UnsentCrewEditNote(
            summary = { labels -> "Changed on a crew phone, not saved: " + labels.joinToString(", ") },
            label = { column -> column.replace('_', ' ') },
            by = "",
            role = "Crew"
        )
    }
}

/**
 * How a note about two people changing the same thing is worded ([lostInClash]).
 * AutoSync hands in the translated wording, as for [UnsentCrewEditNote].
 *
 * @param value a lost value as a person reads it, given its column, or null
 *   when only the column's name is worth showing.
 */
class ClashNote(
    val summary: (List<String>) -> String,
    val label: (String) -> String,
    val value: (column: String, raw: String) -> String?,
    val by: String,
    val role: String
) {
    companion object {
        val PLAIN = ClashNote(
            summary = { labels ->
                "Two people changed the same thing and the newer change was kept. Not kept: " + labels.joinToString(", ")
            },
            label = { column -> column.replace('_', ' ') },
            value = { column, raw -> raw.takeIf { column != "assigned_employee_sync_id" } },
            by = "",
            role = ""
        )
    }
}

/**
 * Two-way job sync between local Room and Supabase.
 *
 * Rows are matched on the device-generated [Job.syncId], never on Room's
 * per-phone auto-increment id -- two phones would otherwise both claim id 1
 * and clobber each other.
 *
 * Conflicts resolve last-edit-wins on the update timestamp.
 *
 * A row missing from the cloud still means "not synced yet", never "delete the
 * other copy" -- a phone that has been offline must not wipe the team's work
 * when it reconnects. Deletion is expressed as a tombstone instead: the row
 * stays with deleted_at set, so every device can tell "not uploaded yet" apart
 * from "deleted on purpose". Reading those two as the same thing is what made
 * deleted jobs come back from any device that had not synced.
 */
object JobSync {

    /**
     * Which side's payment figure to keep.
     *
     * Deliberately not last-edit-wins. A job open on screen is always "newer",
     * so plain last-edit-wins let the phone push a stale copy over a payment
     * the webhook had just recorded, and the money vanished. A cleared payment
     * is a fact; an unsaved edit is not. The larger figure survives.
     *
     * The consequence worth naming: correcting a payment DOWNWARD has to be
     * done deliberately, and the app treats that as a refund rather than an
     * edit. Silently losing money to a sync race is the worse failure.
     */
    fun mergedAmountPaid(localPaid: Double, cloudPaid: Double): Double = maxOf(localPaid, cloudPaid)

    /**
     * Which payment figure to keep now that a ledger exists.
     *
     * The cloud value wins outright. [mergedAmountPaid] kept the larger of the
     * two, which protected a cleared payment from being erased by a race -- but
     * it also meant a figure could never come DOWN. A device holding a stale
     * $10,000 against a cloud that said $4,938.93 kept the $10,000 forever, and
     * pushed it, so two phones stayed apart with no way to converge.
     *
     * That guard is no longer what protects the money. Payments are ledger rows
     * now, the ledger is append-only and synced, and the job total is recomputed
     * from those rows -- so a payment cannot be lost by taking the cloud value,
     * because the row it came from is still there. Keeping the maximum would
     * only preserve a figure with no rows behind it.
     */
    fun ledgerBackedAmountPaid(cloudPaid: Double): Double = cloudPaid

    /**
     * Sends the ledger's answer for what a job has been paid, downward included.
     *
     * amountPaid is a cache of the payment rows, and [PaymentLedgerSync] has
     * just reconciled those rows in both directions and rebuilt every job's
     * total from them -- so at this moment the local figure is the truth.
     *
     * The ordinary job push deliberately refuses to lower amount_paid, because
     * a job sitting open on screen must never overwrite a payment the webhook
     * has just recorded. But that also meant a duplicate payment corrected on
     * this phone was restored from the cloud on the very next pull, and the two
     * sides then disagreed for ever: the figure could climb but never come back
     * down, however wrong it was. This is the one place allowed to send it down,
     * and only immediately after the ledger has been reconciled.
     *
     * Nothing is lost if a payment lands in the gap: it writes a payment row
     * too, which the next ledger pass pulls, and the total rises again.
     */
    suspend fun pushLedgerTotals(
        repository: Repository,
        companyId: String,
        scope: MoneyScope
    ): Result<Int> = withContext(Dispatchers.IO) {
        runCatching {
            // Nothing here is safe to ask about, let alone send, from a phone
            // that isn't confirmed ALLOWED -- including UNKNOWN, which is
            // "couldn't ask" rather than "no."
            if (scope != MoneyScope.ALLOWED) return@runCatching 0
            val jobs = repository.getAllJobs()
            if (jobs.isEmpty()) return@runCatching 0
            // Paged: another push-side compare, so a job past row one
            // thousand would read as "not found in the cloud" and this
            // correction pass would silently skip reconciling its ledger
            // total.
            val cloudBySyncId = pagedList<CloudJob>("jobs") {
                eq("company_id", companyId)
            }
                .associateBy { it.syncId }

            var corrected = 0
            jobs.forEach { job ->
                val row = cloudBySyncId[job.syncId] ?: return@forEach
                if (row.deletedAt != null) return@forEach
                val paidDiffers = kotlin.math.abs(row.amountPaid - job.amountPaid) > 0.005
                val refundDiffers = kotlin.math.abs(row.refundedAmount - job.refundedAmount) > 0.005
                if (!paidDiffers && !refundDiffers) return@forEach

                SupabaseModule.client.postgrest.from("jobs").update(
                    buildJsonObject {
                        put("amount_paid", job.amountPaid)
                        put("refunded_amount", job.refundedAmount)
                    }
                ) {
                    filter {
                        eq("company_id", companyId)
                        eq("sync_id", job.syncId)
                    }
                }
                corrected++
            }
            corrected
        }
    }

    /**
     * Which of [shiftSyncIds] the crew door (time_entries_crew) shows -- that
     * is, which of this phone's finished shifts the cloud already holds. The
     * door is readable by every signed-in member of the company; once the
     * crew scope is live it shows a scoped person their own shifts, on any
     * job, deleted or not, which is exactly what keptJobsToForget needs to
     * know. A shift the door does not show is treated as not sent: the job is
     * kept, never forgotten over a shift that might be somebody's pay.
     */
    private suspend fun crewDoorShiftSyncIds(companyId: String, shiftSyncIds: List<String>): Set<String> {
        val found = HashSet<String>()
        for (chunk in shiftSyncIds.distinct().chunked(100)) {
            // By sync id, a hundred at a time: at most a hundred rows back,
            // said out loud (the range), so it is never mistaken for a
            // whole-table read the 1000-row cap would cut short, and no
            // request line runs long.
            found += SupabaseModule.client.postgrest.from("time_entries_crew")
                .select(Columns.list("sync_id")) {
                    filter {
                        eq("company_id", companyId)
                        isIn("sync_id", chunk)
                    }
                    range(0L, chunk.size.toLong() - 1)
                }
                .decodeList<ShiftSyncIdRow>()
                .map { it.syncId }
        }
        return found
    }

    @Serializable
    private data class ShiftSyncIdRow(@SerialName("sync_id") val syncId: String = "")

    /**
     * The only place allowed to write priced_by, priced_at and
     * pricing_engine_version -- see the long comment on [Job.toCloud] for
     * why an ordinary row push must never touch them. A small targeted
     * patch, the same shape as [pushLedgerTotals]'s amount_paid/
     * refunded_amount write above, rather than the whole [CloudJob] object:
     * nothing else on the row is at risk from a stale local copy this way.
     * Never bumps updated_at -- all four columns it writes are on the
     * server's quiet list.
     */
    /**
     * What [pushContractTotal] stamped, so the row push later in the same pass
     * can carry it instead of the copy it read before the stamp existed.
     */
    private data class PricedStamp(val by: String, val at: String, val engine: String)

    private suspend fun pushContractTotal(
        companyId: String,
        jobSyncId: String,
        total: Double,
    ): PricedStamp? {
        val stamp = PricedStamp(
            by = "APP",
            at = Instant.now().toString(),
            engine = EstimateEngine.PRICING_ENGINE_VERSION,
        )
        return runCatching {
            SupabaseModule.client.postgrest.from("jobs").update(
                buildJsonObject {
                    put("contract_total", total)
                    put("priced_by", stamp.by)
                    put("priced_at", stamp.at)
                    put("pricing_engine_version", stamp.engine)
                }
            ) {
                filter {
                    eq("company_id", companyId)
                    eq("sync_id", jobSyncId)
                }
            }
            // Returned only on success: a failed stamp must not be re-asserted
            // over whatever the cloud still holds.
            pricesSeen.own(jobSyncId, stamp.at)
            stamp
        }.getOrNull()
    }

    /**
     * Takes the row the cloud now holds for [pushed] -- [returned], as the
     * push itself handed it back -- onto this phone, so the rest of this same
     * pass compares like with like.
     *
     * The mechanism this fixes, step by step. A job edit here stamps
     * updatedAt with the device clock (T1). The push writes the row, and the
     * server's touch_updated_at trigger sets updated_at = now() (S), later
     * than T1. The phone used to record only lastSyncedAt, so its updatedAt
     * stayed at T1. Later in the SAME pass EntitySync's collectJobChildRows
     * skips every child of a job whose cloud updated_at is newer than the
     * local one -- S > T1 -- so this job's line items were not pushed, and
     * pullAll then merged the cloud's OLDER quantities over the fresh local
     * ones. Because line-item sync ids are deterministic, even a brand-new
     * Suggest result matched a cloud row and was overwritten: the quantities
     * and the price snapped back a few seconds after the owner pressed
     * Suggest, set the waste, took a signature, or anything else that writes
     * the job row alongside its lines.
     *
     * Why the whole row and not only its clock. The old T1-behind-S gap was
     * also what made the NEXT pass pull the job back down, and that echo was
     * doing real work: the BEFORE triggers on jobs can change what was sent
     * (the money and contract holds put a refused column back,
     * protect_customer_identity puts a crew-typed name back,
     * stamp_accepted_total copies a drawn signature's figure into the
     * accepted price -- an online approval's figure is quote-view's to write,
     * never the trigger's), and pull-only columns
     * (reapproval_*, production_stage, quote_approved_at) may have moved
     * since this pass read the table. Adopting only S would have told the
     * phone "you are in step" while it still held the values the server had
     * just refused, for good. mergeOnto of the returned row is exactly what
     * that echo pull would have written, done now instead of one pass late.
     *
     * [returned] comes from the write itself where it can (the ALLOWED
     * UPDATE/INSERT with return=representation), so an edit made elsewhere a
     * moment later cannot be mistaken for ours. A crew phone's door is an RPC
     * that returns a bare boolean, so there it is read back from jobs_crew
     * straight after; an office edit landing in between is then simply part
     * of the row adopted -- merged in whole, never vouched for without its
     * content, so nothing of it is lost.
     *
     * Compare-and-set against the row as it is now, inside one Room
     * transaction (Repository.updateJobAtomically), because the job can be
     * typed into while the push is in flight: [jobAfterPush] never lets the
     * returned row overwrite that edit, nor marks it synced.
     *
     * Falls back to a stamp when there is nothing to adopt: no row came back
     * (the update matched nothing, or the read-back failed), its clock did not
     * parse, or it came back tombstoned (the next pass removes the job, as it
     * always has). The stamp is the clock of the copy that was SENT, not the
     * time now: stamping "now" marked as synced any edit typed while the
     * request was in flight, so jobHoldsUnpushedEdit read false and the
     * sign-out guard could wipe an edit that never went up.
     *
     * @param finish what to do to a row adopted whole before it is written:
     *   the cloud's employee/manufacturer references mapped to this phone's
     *   ids, and the snapshot the next crew push diffs against (crewBase).
     * @return true when the returned row was adopted whole -- the caller then
     *   keeps the pull further down off this job, because the table snapshot
     *   that pull works from was read before this write and is older than
     *   what the phone now holds.
     */
    private suspend fun adoptPushedRow(
        repository: Repository,
        pushed: Job,
        returned: CloudJob?,
        keepMoney: Boolean,
        finish: (CloudJob, Job) -> Job
    ): Boolean {
        if (returned == null || returned.deletedAt != null || returned.updatedAtMillis() <= 0L) {
            repository.updateJobSyncStamp(pushed.id, pushed.updatedAt)
            return false
        }
        var adoptedWhole = false
        repository.updateJobAtomically(pushed.id) { current ->
            val next = jobAfterPush(pushed, current, returned, keepMoney) ?: return@updateJobAtomically null
            adoptedWhole = current.updatedAt == pushed.updatedAt
            if (adoptedWhole) sentRows.remove(pushed.syncId)
            if (adoptedWhole) finish(returned, next) else next
        }
        return adoptedWhole
    }

    /**
     * Records the server refused to delete for good, already counted in a
     * [SyncResult.deleteRefused] this app run -- so the person hears about
     * each one once, not on every pass until they restart the app.
     */
    private val reportedRefusals: MutableSet<String> = java.util.Collections.synchronizedSet(HashSet<String>())

    /**
     * What this phone last sent for each job ([ownSend]), written down before
     * the request leaves, by sync id. Kept until the cloud's copy has been
     * taken whole: typing on while a push was out, or after its reply was
     * lost, left this phone's own words in the cloud looking like somebody
     * else's ([creditingOwnSend]). Lost with the process, which costs no more
     * than it did before this existed.
     */
    private val sentRows = java.util.concurrent.ConcurrentHashMap<String, Map<String, JsonElement?>>()

    /** Whose price this phone has the lines for; AutoSync reports each finished pull to it. */
    internal val pricesSeen = PricesSeen()

    /**
     * @param jobScope which jobs this person may see ([JobAccess.askJobScope]),
     *   asked once per pass by AutoSync beside [scope]. Null asks here, and
     *   only on a DENIED phone -- an ALLOWED one sees every job whatever the
     *   answer -- so a caller that predates crew scoping still hides and
     *   un-hides correctly.
     */
    suspend fun sync(
        repository: Repository,
        companyId: String,
        scope: MoneyScope,
        unsentNote: UnsentCrewEditNote = UnsentCrewEditNote.PLAIN,
        jobScope: JobScope? = null,
        clashNote: ClashNote = ClashNote.PLAIN
    ): Result<SyncResult> = withContext(Dispatchers.IO) {
        // Could not ask, so nothing here is trusted -- not a read, not a
        // write. Collapsing this into DENIED would scrub real prices off a
        // phone that was ALLOWED all along; collapsing it into ALLOWED would
        // push a crew phone's payload straight at a door that just refuses
        // money quietly and does not know it failed.
        if (scope == MoneyScope.UNKNOWN) {
            android.util.Log.i("JobSync", "money scope: UNKNOWN; skipping job sync this pass")
            return@withContext Result.success(SyncResult(0, 0))
        }
        runCatching {
            // Deletions first, always. If a pull ran before them, the rows we
            // just deleted locally would still be in the cloud and would come
            // straight back down.
            //
            // Skipped entirely on a DENIED phone: crew have no DELETE_RECORDS
            // by default, and once the base tables are gated, an UPDATE this
            // phone is not allowed to make matches zero rows, comes back a
            // quiet 200, and `removed.isSuccess` would clear the local marker
            // as though the delete had actually reached the cloud.
            var deleteRefused = 0
            if (scope == MoneyScope.ALLOWED) {
                // Through pendingDeletionsForSync: a queued line-item delete
                // whose line is alive here again is cancelled first, never
                // sent (see PendingDeletionDao.clearStaleLineItemDeletes --
                // landing one takes the live line off every device).
                repository.pendingDeletionsForSync().forEach { deletion ->
                    // Stamped, not removed.
                    //
                    // A hard delete is invisible to every other device: they read
                    // "on my phone but not in the cloud" as "not uploaded yet" and
                    // upload it again, so the record came straight back and the
                    // deleting device pulled it down as brand new. A tombstone
                    // makes the deletion itself a thing that syncs, and makes it
                    // recoverable from the trash.
                    val removed = runCatching {
                        SupabaseModule.client.postgrest.from(deletion.tableName).update(
                            buildJsonObject {
                                put("deleted_at", Instant.now().toString())
                                put("deleted_by", deletion.deletedBy)
                            }
                        ) {
                            filter {
                                eq("company_id", companyId)
                                eq("sync_id", deletion.syncId)
                            }
                        }
                    }
                    // Only clear the local marker once the cloud actually accepted
                    // it, so an offline delete retries instead of being forgotten.
                    //
                    // Or once the server has said no for good. A delete this
                    // account may not make ("Deleting needs the delete
                    // permission", enforce_delete_permission) used to stay
                    // queued and be retried for ever, while the pull honoured
                    // it (lineItemsToApply) -- so the record stayed hidden on
                    // this phone alone and was live everywhere else. For a
                    // line item that meant this phone priced the job without
                    // it and every other phone with it, and each pushed its
                    // own contract_total over the other's through the
                    // realtime feed: a price that flipped between two figures
                    // every few seconds, on the number the quote page and the
                    // payment links read. Dropped from the queue, the pull
                    // puts the record back here too, and the person is told
                    // once. Anything else (no signal, a timeout) still retries.
                    when {
                        removed.isSuccess -> repository.clearPendingDeletion(deletion.syncId)
                        isDeletePermissionRefusal(removed.exceptionOrNull()) -> {
                            repository.clearPendingDeletion(deletion.syncId)
                            if (reportedRefusals.add(deletion.syncId)) deleteRefused++
                        }
                    }
                }
            }

            // This phone may not see money, so no figure on its jobs is a real
            // one. Said on the row, for the day the answer changes.
            if (scope == MoneyScope.DENIED) repository.markJobsMoneyless()

            val jobsAsRead = repository.getAllJobs()

            // Three reads for the whole sync rather than three per job. The
            // same shape JobsViewModel uses for the home screen, and for the
            // same reason: per-job fetches turn one sync into 3xN round trips.
            val employeeSyncById = repository.getAllEmployees().associateBy({ it.id }, { it.syncId })
            val employeeIdBySync = repository.getAllEmployees().associateBy({ it.syncId }, { it.id })
            val manufacturerSyncById = repository.getAllManufacturers().associateBy({ it.id }, { it.syncId })
            val manufacturerIdBySync = repository.getAllManufacturers().associateBy({ it.syncId }, { it.id })
            val itemsByJob = repository.getAllLineItemsByJob()
            val runsByJob = repository.getAllFenceRunsByJob()
            val ordersByJob = repository.getAllChangeOrdersByJob()

            /** The engine's answer for one job, computed fresh at push time. */
            fun totalFor(job: com.fenceestimator.app.data.Job): Double {
                val runs = runsByJob[job.id].orEmpty()
                return com.fenceestimator.app.estimate.EstimateEngine.computeTotals(
                    job,
                    itemsByJob[job.id].orEmpty(),
                    com.fenceestimator.app.estimate.EstimateEngine.linearFeet(job, runs),
                    ordersByJob[job.id].orEmpty(),
                    runs
                ).grandTotal
            }

            // ALLOWED reads the real table; anything else reads the door
            // without money on it -- same filter, same shape, absent keys
            // decoding to CloudJob's own defaults.
            // Paged: this is the jobs table itself, which the arithmetic on
            // this bug names directly -- at 1:1 rows per job it truncates at
            // exactly 1000 jobs for a company, and it is both a push-side
            // compare (below) and the read that decides what gets pulled.
            val cloudJobsRaw = if (scope == MoneyScope.ALLOWED)
                pagedList<CloudJob>("jobs") {
                    eq("company_id", companyId)
                }
            else
                pagedList<CloudJob>("jobs_crew") {
                    eq("company_id", companyId)
                }

            // Office-only seed/demo rows never reach a phone. Filtered here,
            // at the single pull choke point, rather than in every downstream
            // screen/query -- see the doc comment on CloudJob.isTestFixture.
            val fixtureSyncIds = cloudJobsRaw.filter { it.isTestFixture }.mapTo(HashSet()) { it.syncId }
            val cloudJobs = if (fixtureSyncIds.isEmpty()) cloudJobsRaw
                else cloudJobsRaw.filterNot { it.isTestFixture }

            val cloudBySyncId = cloudJobs.associateBy { it.syncId }
            pricesSeen.read(cloudJobs.associate { it.syncId to it.pricedAt })
            var totalsWaiting = 0
            var uploaded = 0
            var downloaded = 0
            var heldBack = 0
            val refusals = JobRefusals()

            // Jobs whose row this pass has just written. cloudJobs was read
            // BEFORE those writes, so for these the snapshot is older than the
            // cloud -- the pull below must not take a quiet column from it
            // (see the accepted_total branch) and undo what was just sent.
            val pushedThisPass = HashSet<String>()
            // The subset whose returned row was adopted whole (adoptPushedRow):
            // the phone already holds the cloud's current copy of these, newer
            // than anything in the snapshot, so the pull skips them entirely --
            // its production_stage and payment branches compare against that
            // older snapshot and would otherwise roll the adopted values back.
            val adoptedThisPass = HashSet<String>()

            /**
             * The cloud's employee and manufacturer references, turned into
             * this phone's row ids where this phone knows them. mergeOnto
             * cannot do it (the ids are per-phone), so every path that takes a
             * cloud row -- the pull and the post-push adoption -- goes through
             * this one mapping. An id this phone has not pulled yet leaves the
             * local reference as it was.
             */
            fun withCloudRefs(cloud: CloudJob, job: Job): Job {
                val withEmployee = when (val es = cloud.assignedEmployeeSyncId) {
                    // Nobody is on it: an answer from the real table, so the
                    // office taking somebody off reaches this phone. The crew
                    // door's null is left alone, as before.
                    null -> if (scope == MoneyScope.ALLOWED) job.copy(assignedEmployeeId = null) else job
                    else -> employeeIdBySync[es]?.let { job.copy(assignedEmployeeId = it) } ?: job
                }
                return cloud.preferredManufacturerSyncId
                    ?.let { ms -> manufacturerIdBySync[ms] }
                    ?.let { withEmployee.copy(preferredManufacturerId = it) } ?: withEmployee
            }

            /**
             * What [job] serializes to as a push would send it, identity left
             * out -- with this pass's own id mappings, so a snapshot taken now
             * and one taken at the next push compare like with like (see
             * jobSyncSnapshot). The rates are in it only on a phone that may
             * see money (jobMoneySnapshot).
             */
            fun snapshotOf(job: Job): JsonObject {
                val work = jobSyncSnapshot(
                    job, companyId,
                    job.assignedEmployeeId?.let { employeeSyncById[it] },
                    job.preferredManufacturerId?.let { manufacturerSyncById[it] }
                )
                return if (scope == MoneyScope.ALLOWED) JsonObject(work + jobMoneySnapshot(job)) else work
            }

            /**
             * A row this phone has just taken from the cloud, as it will be
             * written: references mapped (withCloudRefs), and the snapshot
             * the next push diffs against recorded (Job.crewBase, moneyBase).
             * The first pull and the adoption of a pushed row go through here;
             * the newer-in-the-cloud merge does the same in pulledKeepingEdits.
             */
            fun taken(cloud: CloudJob, job: Job): Job =
                withCloudRefs(cloud, job).let { it.withSnapshot(snapshotOf(it), keepMoney = scope != MoneyScope.ALLOWED) }

            /** What an owner's phone sends for [job]; see ownerRowToPush. */
            fun ownerRow(payload: CloudJob, job: Job, cloud: CloudJob): JsonObject = ownerRowToPush(
                payload, job, current = snapshotOf(job), base = snapshotBase(job),
                ifTaken = withCloudIds(snapshotOf(withCloudRefs(cloud, cloud.mergeOnto(job))), cloud)
            )

            /** Leaves a note on the job when one person's change gave way to another's. */
            suspend fun tellOfClash(job: Job, lost: Map<String, String?>) {
                clashNoteFor(job.id, lost, clashNote)?.let { note ->
                    skipIfOrphaned { repository.recordFieldChange(note) }
                }
            }

            /** What the cloud's row says about [job], gaps filled from here as a pull would fill them. */
            fun cloudSays(cloud: CloudJob, job: Job): JsonObject =
                withCloudIds(snapshotOf(withCloudRefs(cloud, cloud.mergeOnto(job, keepMoney = scope != MoneyScope.ALLOWED))), cloud)

            /**
             * [job] with what this phone's last send put in the cloud counted
             * as its own ([creditingOwnSend]), on disk too so the pull below
             * sees it. Only the snapshots are written, onto the row as it is now.
             */
            suspend fun creditLanded(job: Job, cloud: CloudJob?): Job {
                val sent = sentRows[job.syncId] ?: return job
                if (cloud == null || cloud.deletedAt != null) return job
                val credited = job.creditingOwnSend(sent, snapshotOf(withCloudRefs(cloud, cloud.toLocalJob())))
                if (credited == job) return job
                repository.updateJobAtomically(job.id) {
                    it.copy(crewBase = credited.crewBase, moneyBase = credited.moneyBase)
                }
                return credited
            }
            val localJobs = jobsAsRead.map { creditLanded(it, cloudBySyncId[it.syncId]) }

            /**
             * [job] as it will stand at the end of this pass, for working out
             * its price. The total goes up before the row is merged, and
             * pricing the phone's own copy billed the office's new waste or
             * markup at the old one until the next pass.
             */
            fun toPrice(job: Job, cloud: CloudJob): Job = when {
                cloud.updatedAtMillis() > job.updatedAt ->
                    pulledKeepingEdits(cloud, job, keepMoney = false, ::snapshotOf, ::withCloudRefs)
                job.updatedAt > cloud.updatedAtMillis() -> jobOncePushed(
                    ownerRow(
                        job.toCloud(
                            companyId, null,
                            job.assignedEmployeeId?.let { employeeSyncById[it] },
                            job.preferredManufacturerId?.let { manufacturerSyncById[it] }
                        ), job, cloud
                    ), job, cloud
                )
                else -> job
            }

            // Whether a crew/foreman caller may send a duration
            // (CREW_SCHEDULER_JOB_KEYS). Asked at most once a pass, and only
            // if a crew push actually happens. The same has_permission the
            // server's crew_save_job consults, so the two cannot disagree. A
            // failed question reads as "no": the duration is then simply not
            // sent this pass and stays on the phone, still newer, for the next.
            var crewMayRescheduleAnswer: Boolean? = null
            suspend fun crewMayReschedule(): Boolean = crewMayRescheduleAnswer ?: runCatching {
                SupabaseModule.client.postgrest.rpc(
                    "has_permission",
                    buildJsonObject { put("perm", "SCHEDULE_AND_ASSIGN") }
                ).decodeAs<Boolean>()
            }.getOrDefault(false).also { crewMayRescheduleAnswer = it }

            // A fixture already synced to this phone before it knew the flag
            // existed. Removed locally only -- never pushed, never tombstoned,
            // the exact path GuestWipe already relies on for the same reason.
            if (fixtureSyncIds.isNotEmpty()) {
                localJobs.filter { it.syncId in fixtureSyncIds }
                    .forEach { repository.deleteJobLocallyOnly(it) }
            }

            // Guest demo rows never go up, whatever else has happened here.
            //
            // The demo seeds its sample company into the real tables, and the
            // cleanup that clears it runs the moment a real sign-in is noticed.
            // If that cleanup is interrupted -- the process dies, this pass
            // beats it, a visitor rubbed out the marker before the edit ban
            // existed -- the sample jobs are still on disk and unknown to the
            // cloud, and the branch further down reads "unknown to the cloud"
            // as "new work, push it". That is how a fake customer and a fake
            // payment become a real company's records. Refusing the push is the
            // half that does not depend on the cleanup having worked.
            //
            // Recognised by both of the demo's markers together, the same test
            // the cleanup uses, so there is one definition of a demo row rather
            // than two that can drift.
            //
            // Removed locally only, never tombstoned -- the same treatment an
            // office fixture gets just above, and for the same reason: these
            // rows were never in the cloud, so there is nothing up there to
            // mark deleted. One the cloud somehow already holds is left on disk
            // and simply never pushed; deleting that one locally would only
            // have the next pull bring it straight back, every pass, for ever.
            val guestJobs = localJobs.filter(com.fenceestimator.app.guest.GuestMarker::isGuestSeeded)
            val guestSyncIds = guestJobs.mapTo(HashSet()) { it.syncId }
            if (guestJobs.isNotEmpty()) {
                val strays = guestJobs.filter { it.syncId !in cloudBySyncId }
                strays.forEach { repository.deleteJobLocallyOnly(it) }
                android.util.Log.w(
                    "JobSync",
                    "guest demo: " + guestJobs.size + " demo job(s) refused for push, " +
                        strays.size + " removed from this phone"
                )
            }

            // Never pushed, never held, never counted as work waiting: office
            // fixtures and demo rows. Both are somebody else's idea of sample
            // data and neither is this phone's to send anywhere.
            val neverPushSyncIds =
                if (guestSyncIds.isEmpty()) fixtureSyncIds else fixtureSyncIds + guestSyncIds

            // Jobs this person is no longer on stop arriving through the crew
            // door (supabase_crew_job_scope.sql). They are HIDDEN here, never
            // deleted: a delete would cascade their shifts away and take any
            // tick or marker the cloud has not got, and nothing says which of
            // those the cloud has. A job that arrives again comes back. Before
            // anything is pushed, so the push loop and the child pushes after
            // it see this pass's answer -- a held job's rows are not sent at a
            // door that refuses them row by row (EntitySync.mayPushJobChildren).
            // Nothing is ever pushed or tombstoned for a held job.
            val access = jobScope ?: if (scope == MoneyScope.DENIED) JobAccess.askJobScope() else JobScope.Unknown
            val holds = planJobHolds(localJobs.filter { it.syncId !in neverPushSyncIds }, cloudJobs, scope, access)
            val regained = ArrayList<IncomingChange>()
            var restored = 0
            if (!holds.changesNothing) {
                repository.applyJobHolds(holds.hide, holds.unhide, holds.unhideAll, System.currentTimeMillis())
                val back = localJobs.filter { it.accessEndedAt != null && (holds.unhideAll || it.syncId in holds.unhide) }
                restored = back.size
                // "Assigned to you" only while this person is still scoped --
                // an approval, or being put back on the crew. Everything held
                // coming back at once is a promotion (or a database without
                // the scope), and none of those jobs was assigned to anyone.
                if (!holds.unhideAll) {
                    back.forEach { regained += IncomingChange(it.id, it.customerName, ChangeKind.ASSIGNED_TO_ME) }
                }
                android.util.Log.i(
                    "JobSync",
                    "crew scope: ${holds.hide.size} job(s) kept on this phone, $restored back"
                )
            }

            // Kept after this pass: held before and not back, or hidden just now.
            val keptNow = localJobs.filter { it.syncId !in neverPushSyncIds && holds.keepsHeld(it) }

            // A kept job the office has since deleted. The crew door sends a
            // tombstone only for a job this person can still see, so such a
            // job never reached the delete path below: it sat under "Kept on
            // this phone" for good, and an unsent edit on it blocked an
            // ordinary sign-out for ever. The server is asked about the kept
            // ones by id (deleted_job_sync_ids) and a deleted one takes the
            // ordinary local delete -- a deleted job's work is moot, as it is
            // for any tombstone -- but not while it still holds a shift the
            // cloud may not have (keptJobsToForget). Pay outranks tidiness:
            // that job is asked about again next pass, after this pass's
            // shift push has run.
            val forgotten = HashSet<String>()
            if (keptNow.isNotEmpty() && access is JobScope.Scoped) {
                val deletedInCloud = JobAccess.deletedAmong(keptNow.map { it.syncId }).orEmpty()
                    .mapTo(HashSet()) { it.lowercase() }
                val candidates = keptNow.filter { it.syncId.lowercase() in deletedInCloud }
                if (candidates.isNotEmpty()) {
                    val crew = repository.getAllEmployees()
                    val shiftsByJob = candidates.associate {
                        it.id to shiftsThatKeepADeletedJob(
                            repository.getTimeEntries(it.id), crew, scoped = true,
                            SupabaseModule.currentUserId(), SupabaseModule.currentUserEmail()
                        )
                    }
                    val finished = shiftsByJob.values.flatten().filter { !it.isRunning }.map { it.syncId }
                    val shiftsInCloud = if (finished.isEmpty()) emptySet()
                        else runCatching { crewDoorShiftSyncIds(companyId, finished) }.getOrNull()
                    for (job in keptJobsToForget(candidates, deletedInCloud, shiftsByJob, shiftsInCloud)) {
                        repository.deleteJobLocallyOnly(job)
                        forgotten += job.syncId
                        downloaded++
                    }
                    android.util.Log.i(
                        "JobSync",
                        "crew scope: ${candidates.size} kept job(s) deleted by the office, ${forgotten.size} forgotten here"
                    )
                }
            }

            // A kept job holding an edit the cloud has not got is work
            // waiting, whatever the reason it cannot go up yet -- so the sync
            // card must not say "everything is backed up" over it (AutoSync's
            // somethingHeldBack). It said exactly that: the push below leaves
            // a kept job alone, and "left alone" counted as nothing. Only the
            // job row can say so precisely (jobHoldsUnpushedEdit); its
            // children carry no mark of their own, and guessing from them
            // would call every kept job unsent for ever.
            heldBack += keptNow.count {
                it.syncId !in forgotten && com.fenceestimator.app.data.jobHoldsUnpushedEdit(it)
            }

            // The same rule for a job still on screen when the office deletes
            // it: deleting it here took a running clock, or a shift finished
            // with no signal, before the shift push further down this pass had
            // sent it. It stays until the cloud shows every one of its shifts,
            // normally the next pass. Asked at the moment of deleting, so a
            // clock-in made during this pass counts too.
            val stillHoldsHours = HashSet<String>()
            suspend fun removeDeletedJob(job: com.fenceestimator.app.data.Job): Boolean {
                if (job.syncId in stillHoldsHours) return false
                val shifts = shiftsThatKeepADeletedJob(
                    repository.getTimeEntries(job.id), repository.getAllEmployees(), access is JobScope.Scoped,
                    SupabaseModule.currentUserId(), SupabaseModule.currentUserEmail()
                )
                val finished = shifts.filter { !it.isRunning }.map { it.syncId }
                val inCloud = if (finished.isEmpty()) emptySet()
                    else runCatching { crewDoorShiftSyncIds(companyId, finished) }.getOrNull()
                if (keptJobsToForget(listOf(job), setOf(job.syncId), mapOf(job.id to shifts), inCloud).isEmpty()) {
                    stillHoldsHours += job.syncId
                    android.util.Log.i("JobSync", "a deleted job stays here until its hours are in the cloud")
                    return false
                }
                repository.deleteJobLocallyOnly(job)
                return true
            }

            for (job in localJobs) {
                if (job.syncId in neverPushSyncIds) continue
                // Nothing is pushed for a kept job (see keptNow): it waits on
                // this phone until the door returns it. Most passes it would
                // never get past "left alone" below anyway, but a pass whose
                // money question failed (UNKNOWN) takes the insert branch for
                // a job missing from the door -- it tried to INSERT every kept
                // job into the real table, which a crew login is refused, and
                // that one refusal failed the whole pass. Forgotten ones
                // (above) are gone from the phone already.
                if (holds.keepsHeld(job)) continue
                val cloudJob = cloudBySyncId[job.syncId]

                // Deleted elsewhere. This is the resurrection the whole
                // tombstone exists to stop: without it this branch fell through
                // to "not in the cloud, so upload it", and a device that had
                // simply not synced yet put back everything another device had
                // deleted. Nothing is pushed for a deleted row -- it is removed
                // here instead, and stays recoverable from the cloud trash.
                if (cloudJob?.deletedAt != null) {
                    if (removeDeletedJob(job)) downloaded++
                    continue
                }

                // A job nobody has touched still needs its total sent once.
                //
                // The push below only fires when this phone's copy is newer,
                // so contract_total would fill in for new and edited jobs and
                // stay blank on every existing one -- leaving the website
                // wrong on exactly the old jobs with money outstanding.
                //
                // Only the one column is written. Pushing the whole row to
                // backfill a single field would send this phone's untouched
                // copy over a cloud row that may be newer, and quietly undo an
                // edit made somewhere else.
                // Sent whenever it differs, not only when missing: change orders,
                // line-item and run edits and dashboard price edits all move the
                // price without touching the job row, and the website showed the
                // old figure until something else happened to save the job.
                // ...but only for a job this phone can actually price.
                //
                // A job with nothing on it to work from -- no line items, no
                // runs, no change orders -- computes to the bare minimum job
                // charge, which is not a price anybody quoted. An imported job
                // is exactly that shape: it carries a total from the old
                // system and none of the working behind it. Without this guard
                // a $12,400 imported job became $200 on the next background
                // sync, with nobody touching anything, and the office, the
                // ageing report and the homeowner's quote page all agreed on
                // the wrong number.
                // What the block below decided contract_total should be, if it
                // decided anything. The ordinary row push further down must
                // carry exactly this -- or, when the block chose not to push,
                // the cloud's current figure -- never its own fresh recompute.
                // It used to send totalFor(job) regardless, so an unrelated
                // edit (a phone number, opening satellite mode) quietly put the
                // phone's number over an office price the customer had already
                // been sent. The block was the only authority on paper.
                //
                // Runs only when ALLOWED. contract_total is itself one of
                // MONEY_KEYS, and cloudJob's copy of it is real only when this
                // pull came from the actual "jobs" table -- from jobs_crew it
                // is always CloudJob's bare default, which would otherwise
                // read as "nobody has priced this" on every single pass.
                var decidedTotal: Double? = null

                // The stamp this pass wrote, if it wrote one. Without it the
                // row push further down re-asserted cloudJob's pricing
                // metadata -- read from a snapshot taken BEFORE
                // pushContractTotal ran -- straight over the stamp that had
                // just been written. The total moved and the "priced on" date
                // and engine stayed frozen at whatever they were, so the
                // office's new readout said a fresh figure was worked out by
                // an old engine on an old date. Same shape as decidedTotal
                // above, and for the same reason.
                var decidedStamp: PricedStamp? = null
                // Accepted, with an accepted figure on record: the price the
                // customer agreed to (plus extra work they have signed since)
                // is the only total this phone may assert. The branches below
                // used to run regardless of acceptance -- only an OFFICE price
                // with quote_sent_at stopped them -- so the phone's fresh
                // recompute went up as contract_total after every regenerate,
                // catalog change or reverted quantity, and the quote page, the
                // payment link and the deposit cap all moved with it (Woody:
                // signed $3,620, contract_total $200; job 4598: signed $9,710,
                // contract_total $13,410). A recompute that disagrees now
                // changes nothing: the job screen shows both figures, and a
                // real change goes through a change order or re-approval
                // (anchoredTotal is null while reapproval_required_at is set,
                // so the new figure is free to reach the quote page then).
                //
                // Never from a row whose figures are not real ones: somebody
                // just allowed to see money would have priced every job at
                // zero rates. The pull below brings the real ones; the next
                // pass prices.
                val mayPrice = scope == MoneyScope.ALLOWED && job.moneyBase != NO_MONEY_HERE
                val priced = if (mayPrice && cloudJob != null) toPrice(job, cloudJob) else job
                val anchored = if (mayPrice)
                    JobMoney.anchoredTotal(priced, ordersByJob[job.id].orEmpty()) else null
                // Priced by somebody else since this phone last took the fence
                // lines and materials: those arrive later in this pass, so a
                // total worked out now would be the old one. AutoSync runs
                // another pass as soon as they are here (PricesSeen).
                val linesBehind = cloudJob != null && pricesSeen.isBehind(job.syncId, cloudJob.pricedAt)
                if (anchored != null) {
                    if (cloudJob != null && cloudJob.deletedAt == null &&
                        (cloudJob.contractTotal == null || kotlin.math.abs(cloudJob.contractTotal - anchored) > 0.005)
                    ) if (linesBehind) totalsWaiting++ else {
                        decidedStamp = pushContractTotal(companyId, job.syncId, anchored)
                        decidedTotal = anchored
                    }
                } else if (mayPrice) {
                    // A job nobody has touched still needs its total sent once.
                    //
                    // The push below only fires when this phone's copy is newer,
                    // so contract_total would fill in for new and edited jobs and
                    // stay blank on every existing one -- leaving the website
                    // wrong on exactly the old jobs with money outstanding.
                    //
                    // Only the one column is written. Pushing the whole row to
                    // backfill a single field would send this phone's untouched
                    // copy over a cloud row that may be newer, and quietly undo an
                    // edit made somewhere else.
                    // Sent whenever it differs, not only when missing: change orders,
                    // line-item and run edits and dashboard price edits all move the
                    // price without touching the job row, and the website showed the
                    // old figure until something else happened to save the job.
                    // ...but only for a job this phone can actually price.
                    //
                    // A job with nothing on it to work from -- no line items, no
                    // runs, no change orders -- computes to the bare minimum job
                    // charge, which is not a price anybody quoted. An imported job
                    // is exactly that shape: it carries a total from the old
                    // system and none of the working behind it. Without this guard
                    // a $12,400 imported job became $200 on the next background
                    // sync, with nobody touching anything, and the office, the
                    // ageing report and the homeowner's quote page all agreed on
                    // the wrong number.
                    val hasWorking = itemsByJob[job.id].orEmpty().isNotEmpty() ||
                        runsByJob[job.id].orEmpty().isNotEmpty() ||
                        ordersByJob[job.id].orEmpty().isNotEmpty()
                    val freshTotal = totalFor(priced)
                    if (hasWorking && cloudJob != null && cloudJob.deletedAt == null &&
                        (cloudJob.contractTotal == null || kotlin.math.abs(cloudJob.contractTotal - freshTotal) > 0.005)
                    ) if (linesBehind) totalsWaiting++ else {
                        // The office can price a job now too (price-job, the New
                        // Client wizard), so a phone recompute that disagrees
                        // with an OFFICE price is no longer automatically this
                        // phone's to win outright. See docs/OFFICE_SETUP_PLAN.md,
                        // open question 1, and the JobSync rules section.
                        val officePriced = cloudJob.pricedBy == "OFFICE"
                        val officeEngine = cloudJob.pricingEngineVersion.orEmpty()
                        val officeEngineIsNewer = officePriceStands(cloudJob.pricedBy.orEmpty(), officeEngine)
                        when {
                            // (a) The office priced this job on engine logic
                            // newer than the one this build carries. Overwriting
                            // would replace a price computed by rules this phone
                            // has not caught up to with one from rules that are
                            // already behind -- so the phone backs off and files
                            // a report instead of quietly winning an argument it
                            // cannot actually win. app_errors is its own table,
                            // so this never touches the job row at all.
                            officeEngineIsNewer -> runCatching {
                                SupabaseModule.client.postgrest.from("app_errors").insert(
                                    CloudError(
                                        companyId = companyId,
                                        fatal = false,
                                        whereAt = "pricing_parity",
                                        message = "job ${job.syncId}: office total ${cloudJob.contractTotal} " +
                                            "(engine $officeEngine) vs phone total $freshTotal " +
                                            "(engine ${EstimateEngine.PRICING_ENGINE_VERSION})"
                                    )
                                )
                            }
                            // (b) The office priced this job, on an engine this
                            // phone is caught up to or ahead of, and the two
                            // totals disagree. That disagreement is worth a
                            // permanent record even when the phone goes on to
                            // win it.
                            officePriced -> {
                                // recordPricingDrift already swallows its own
                                // failure -- a missed drift note must never
                                // block the rest of this sync.
                                recordPricingDrift(
                                    CloudPricingDrift(
                                        companyId = companyId,
                                        jobSyncId = job.syncId,
                                        officeTotal = cloudJob.contractTotal,
                                        phoneTotal = freshTotal,
                                        officeEngine = officeEngine,
                                        phoneEngine = EstimateEngine.PRICING_ENGINE_VERSION,
                                        detail = buildDriftDetail(companyId, job.syncId, itemsByJob[job.id].orEmpty())
                                    )
                                )
                                // Once a quote has been sent, the number the
                                // customer saw and agreed to is the number that
                                // stands -- the phone only ever records the
                                // disagreement from here on. Before that, the
                                // phone's fresher figure still wins, same as
                                // always.
                                if (cloudJob.quoteSentAt == null) {
                                    decidedStamp = pushContractTotal(companyId, job.syncId, freshTotal)
                                    decidedTotal = freshTotal
                                }
                            }
                            // (c) Nobody has priced this from the office, or the
                            // last price on it was the phone's own -- unchanged
                            // from before this feature existed.
                            else -> {
                                decidedStamp = pushContractTotal(companyId, job.syncId, freshTotal)
                                decidedTotal = freshTotal
                            }
                        }
                    }
                }

                if (cloudJob == null) {
                    // DENIED never inserts. There is no crew insert path on
                    // the server either (crew_save_job is UPDATE-only) -- a
                    // job this phone has never seen from the cloud is either
                    // one this phone created (and it will appear once ALLOWED
                    // pushes it, or once the office adds it) or one this
                    // account is not supposed to see at all. Either way,
                    // guessing by inserting a duplicate is worse than waiting.
                    // A job this person was taken off lands here too, and has
                    // just been hidden above (planJobHolds) -- kept, with its
                    // unsent work, until the door returns it again.
                    if (scope == MoneyScope.DENIED) {
                        android.util.Log.i(
                            "JobSync",
                            "job ${job.syncId} unknown to the cloud on a crew phone; left alone"
                        )
                    } else {
                        // A job signed on this phone before it ever reached the
                        // cloud goes up at the price that was signed, not at a
                        // recompute from the moment the signal came back.
                        val insertTotal = JobMoney.anchoredTotal(job, ordersByJob[job.id].orEmpty()) ?: totalFor(job)
                        snapshotOf(job).let { sentRows[job.syncId] = ownSend(it.keys, it) }
                        val inserted = refusals.sendOrHold {
                            SupabaseModule.client.postgrest.from("jobs").insert(job.toCloud(companyId, insertTotal, job.assignedEmployeeId?.let { employeeSyncById[it] }, job.preferredManufacturerId?.let { manufacturerSyncById[it] })) {
                                // The row as the insert left it, triggers and
                                // all, from the same statement -- see adoptPushedRow.
                                select(Columns.ALL)
                            }
                        } ?: continue
                        val written = runCatching { inserted.decodeList<CloudJob>().firstOrNull() }.getOrNull()
                        if (adoptPushedRow(repository, job, written, keepMoney = false, ::taken)) {
                            adoptedThisPass += job.syncId
                        }
                        pushedThisPass += job.syncId
                        uploaded++
                    }
                } else if (job.updatedAt > cloudJob.updatedAtMillis()) {
                    if (scope == MoneyScope.DENIED) {
                        // The base table refuses this phone's write outright
                        // once the policy flips, so it never lands there at
                        // all -- crew_save_job is the only door, it is
                        // UPDATE-only, and it drops every MONEY_KEYS key on
                        // the server regardless of what is sent. The filter
                        // here is belt-and-suspenders: this phone's own JSON
                        // should never assert a price in the first place.
                        val payload = job.toCloud(
                            companyId, null,
                            job.assignedEmployeeId?.let { employeeSyncById[it] },
                            job.preferredManufacturerId?.let { manufacturerSyncById[it] }
                        )
                        // Only what this phone changed since it last took the
                        // cloud's copy (Job.crewBase). Sending every
                        // allowlisted column put a stale crew copy back over
                        // the office's newer calibration, grid size, teardown
                        // feet and locate ticket -- this push runs before the
                        // pull -- and the first three move the footage
                        // price-job bills. A job with no snapshot yet (pulled
                        // before this build) sends what it always sent, so the
                        // first push after the upgrade loses nothing.
                        val current = snapshotOf(job)
                        val base = decodeSnapshot(job.crewBase)
                        val mayReschedule = crewMayReschedule()
                        // The pen raises 42501 when this account may not
                        // write jobs at all (not signed in, company
                        // suspended, RECORD_FIELD_WORK gone). Left uncaught
                        // that one refusal threw out of the loop, so every
                        // job after it was skipped and the pull never ran --
                        // and the raw policy text reached the screen, which
                        // is exactly the sentence isNotOursToSync exists to
                        // keep off it. A refusal is this job held back for
                        // retry; anything else is still a real failure.
                        // Only the crew-writable columns (CREW_WRITABLE_JOB_KEYS),
                        // never this phone's whole copy of the row -- see
                        // buildCrewSaveJobPayload for what that used to erase.
                        val rowIn = buildCrewSaveJobPayload(
                            payload, mayReschedule = mayReschedule, onlyKeys = crewChangedKeys(current, base)
                        )
                        sentRows[job.syncId] = ownSend(rowIn.keys, current)
                        val accepted = runCatching {
                            SupabaseModule.client.postgrest.rpc(
                                "crew_save_job",
                                buildJsonObject { put("row_in", rowIn) }
                            ).decodeAs<Boolean>()
                        }.getOrElse { e ->
                            if (!isNotOursToSync(e)) throw e
                            android.util.Log.i(
                                "JobSync",
                                "job ${job.syncId} refused by crew_save_job; kept on this phone for retry"
                            )
                            heldBack++
                            false
                        }
                        // false means the row didn't match (deleted, wrong
                        // company, or this account lost RECORD_FIELD_WORK) --
                        // leave the local sync stamp untouched so this job is
                        // retried rather than silently marked "sent."
                        if (accepted) {
                            val office = cloudSays(cloudJob, job)
                            tellOfClash(job, lostInClash(base, lost = office, stands = JsonObject(office + rowIn)))
                            // The door answers a bare boolean, so the row is
                            // read back through the crew's own view and
                            // adopted (adoptPushedRow). Three things this
                            // settles that a stamp alone left wrong: this
                            // job's punch list, steps and markers were held
                            // back for the rest of the pass by the same
                            // clock gate as the office's line items; a local
                            // edit to a column the server does not take from
                            // crew (anything off CREW_WRITABLE_JOB_KEYS)
                            // stayed on this phone looking saved; and because
                            // the server moved nothing, updated_at stayed put
                            // and the phone pushed the same job on every
                            // pass, never pulling the office's next change
                            // until it happened to be newer. A failed read is
                            // the old behaviour, nothing worse.
                            val readBack = runCatching {
                                SupabaseModule.client.postgrest.from("jobs_crew").select {
                                    filter {
                                        eq("company_id", companyId)
                                        eq("sync_id", job.syncId)
                                    }
                                    // One job by its sync id: one row, said
                                    // out loud, so it is never mistaken for
                                    // a whole-table read the 1000-row cap
                                    // could truncate (sync-unpaged-reads).
                                    range(0L, 0L)
                                }.decodeList<CloudJob>().firstOrNull()
                            }.getOrNull()
                            if (adoptPushedRow(repository, job, readBack, keepMoney = true, ::taken)) {
                                adoptedThisPass += job.syncId
                                // What this phone changed that the server does
                                // not take from crew -- typically a note or an
                                // HOA or permit field typed into the old,
                                // editable Customer card before this build.
                                // crew_save_job drops it and says yes, and the
                                // adoption just put the server's value over
                                // it: offline work gone without a trace. It
                                // goes to the office as a request instead,
                                // once -- the adoption moved crewBase on, so
                                // the next push no longer sees it as changed.
                                repository.getJob(job.id)?.let { now ->
                                    val unsent = unsentCrewEdits(current, base, decodeSnapshot(now.crewBase) ?: current, rowIn.keys)
                                    if (unsent.isNotEmpty()) {
                                        // The job was read a moment ago; if it
                                        // went since, so does the note (see
                                        // OrphanRows) -- never the whole pass.
                                        skipIfOrphaned { repository.recordFieldChange(
                                            FieldChange(
                                                jobId = job.id,
                                                summary = unsentNote.summary(unsent.keys.map(unsentNote.label)),
                                                detail = unsent.entries.joinToString(separator = "\n") { (k, v) -> unsentNote.label(k) + ": " + v },
                                                changedBy = unsentNote.by,
                                                changedByRole = unsentNote.role,
                                                isRequest = true
                                            )
                                        ) }
                                    }
                                }
                            }
                            pushedThisPass += job.syncId
                            uploaded++
                        }
                    } else {
                    // Money that cleared is a fact, not an opinion.
                    //
                    // Last-edit-wins on the whole row meant a job open on screen
                    // was always "newer", so the app pushed its stale copy over
                    // a payment the webhook had just recorded -- and the money
                    // disappeared. Payment fields are never pushed downward:
                    // the higher figure survives whichever side is newer.
                    val payload = job.toCloud(companyId, totalFor(job), job.assignedEmployeeId?.let { employeeSyncById[it] }, job.preferredManufacturerId?.let { manufacturerSyncById[it] }).let { local ->
                        val withPayment = if (cloudJob.amountPaid > local.amountPaid) {
                            local.copy(
                                amountPaid = cloudJob.amountPaid,
                                paymentStatus = cloudJob.paymentStatus
                            )
                        } else local
                        // Pricing-parity bookkeeping belongs to the
                        // contract_total push block above and nowhere else.
                        // job.toCloud() leaves these four at CloudJob's bare
                        // defaults on purpose (see the comment there), so an
                        // ordinary edit here -- a phone number, a note --
                        // must have them filled back in with whatever the
                        // cloud currently holds, or this update would stamp
                        // blank pricing metadata straight over a real office
                        // price the moment it serializes the whole row.
                        withPayment.copy(
                            // And the total itself: whatever the block above
                            // pushed, else whatever the cloud already holds.
                            // The office's number, once sent, survives an
                            // edit to the notes.
                            contractTotal = decidedTotal ?: cloudJob.contractTotal,
                            // Whatever this pass stamped, else whatever the
                            // cloud already holds. cloudJob was read before
                            // the stamp was written, so using it alone put the
                            // old date and engine back over the new one.
                            pricedBy = decidedStamp?.by ?: cloudJob.pricedBy,
                            pricedAt = decidedStamp?.at ?: cloudJob.pricedAt,
                            pricingEngineVersion = decidedStamp?.engine ?: cloudJob.pricingEngineVersion,
                            quoteSentAt = cloudJob.quoteSentAt,
                            status = statusToPush(withPayment.status, job.quoteApprovedAt, cloudJob.status, cloudJob.quoteApprovedAt,
                                cloudMovedOn = job.lastSyncedAt?.let { cloudJob.updatedAtMillis() > it } ?: false),
                            // An update never moves when the job was created.
                            // Pulls used to stamp createdAt with the moment of
                            // the pull (toLocalJob did not map it), and the
                            // next ordinary edit sent that back: 4598150b went
                            // from 2026-08-18 to 09-18, c1491dd4 from 08-27 to
                            // 09-11. toLocalJob maps it now; this also stops a
                            // phone already holding a drifted copy from
                            // re-asserting it over a repaired cloud value.
                            createdAt = cloudJob.createdAt ?: withPayment.createdAt
                        )
                    }
                    // Not the whole row: a column this phone never touched and
                    // somebody else has changed since stays theirs.
                    val rowOut = ownerRow(payload, job, cloudJob)
                    sentRows[job.syncId] = ownSend(rowOut.keys, snapshotOf(job))
                    val updated = refusals.sendOrHold {
                        SupabaseModule.client.postgrest.from("jobs").update(rowOut) {
                            // The row as the update left it, triggers and all,
                            // from the same statement -- see adoptPushedRow.
                            select(Columns.ALL)
                            filter {
                                eq("company_id", companyId)
                                eq("sync_id", job.syncId)
                            }
                        }
                    } ?: continue
                    val written = runCatching { updated.decodeList<CloudJob>().firstOrNull() }.getOrNull()
                    // Said whether or not the row came back: by the next pass
                    // the cloud holds this phone's value and nobody could tell.
                    val office = cloudSays(cloudJob, job)
                    tellOfClash(job, lostInClash(snapshotBase(job), lost = office, stands = JsonObject(office + rowOut)))
                    val adopted = adoptPushedRow(repository, job, written, keepMoney = false, ::taken)
                    if (adopted) adoptedThisPass += job.syncId
                    // Keep the phone in step with what we just agreed the cloud
                    // holds, or the next pass would try to undo it again. An
                    // adopted row already carries the payment; this is for the
                    // fallbacks. Written onto the row as it is NOW, not onto
                    // `job` -- the copy this push was built from -- which put
                    // the pushed copy back over anything typed while the
                    // request was in flight.
                    if (!adopted && payload.amountPaid > job.amountPaid) {
                        repository.getJob(job.id)?.let { now ->
                            if (payload.amountPaid > now.amountPaid) {
                                repository.updateJobFromCloud(now.withPaymentFrom(payload))
                            }
                        }
                    }
                    pushedThisPass += job.syncId
                    uploaded++
                    }
                }
            }

            // A job coming back is news worth a notification -- usually it is
            // an access request the office just approved. First in the list,
            // so it is what notifyIncoming announces for that job rather than
            // the ordinary "updated" the pull below may add for it.
            val incoming = mutableListOf<IncomingChange>()
            incoming += regained

            // Re-read before pulling. The push loop above writes to these same
            // rows -- it merges cleared payments back down and stamps sync
            // times -- so the snapshot taken at the top is already out of date
            // by the time we get here. Pulling against the stale copy re-applied
            // work that had just been done and could hand back an older row.
            val freshBySyncId = repository.getAllJobs().associateBy { it.syncId }

            for (cloudJob in cloudJobs) {
                // As it is now, not as it was before the first job of this
                // loop: somebody can be typing in one of the later ones.
                val known = freshBySyncId[cloudJob.syncId]
                val local = known?.let { repository.getJob(it.id) }
                // Deleted on this phone a moment ago. Not a job it is missing.
                if (known != null && local == null) continue

                // Never recreate something that was deleted. This is the other
                // half of the loop: the pull used to treat a tombstoned row as
                // simply "a job this phone is missing".
                if (cloudJob.deletedAt != null) {
                    local?.let { if (removeDeletedJob(it)) downloaded++ }
                    continue
                }

                // Already holding the row the push handed back, which is newer
                // than this snapshot -- see adoptedThisPass.
                if (cloudJob.syncId in adoptedThisPass) continue

                if (local == null) {
                    val newId = repository.createJob(taken(cloudJob, cloudJob.toLocalJob()))
                    downloaded++
                    incoming += IncomingChange(newId, cloudJob.customerName, ChangeKind.NEW_JOB)
                } else if (scope == MoneyScope.ALLOWED && local.moneyBase == NO_MONEY_HERE &&
                    cloudJob.syncId !in pushedThisPass
                ) {
                    // Allowed to see money now, and the rates here are still
                    // the defaults. Nothing on the job has changed, so its
                    // clock matches the cloud's and no branch below would ever
                    // have fetched them.
                    repository.updateJobFromCloud(
                        pulledKeepingEdits(cloudJob, local, keepMoney = false, ::snapshotOf, ::withCloudRefs)
                    )
                    downloaded++
                } else if (cloudJob.amountPaid > local.amountPaid + 0.005) {
                    // A payment cleared while this phone was editing the job.
                    // Take the money and nothing else -- overwriting the whole
                    // row here would throw away whatever they were typing.
                    repository.updateJobFromCloud(local.withPaymentFrom(cloudJob))
                    downloaded++
                    incoming += IncomingChange(local.id, cloudJob.customerName, ChangeKind.PAYMENT_RECEIVED)
                } else if (cloudJob.productionStage != local.productionStage) {
                    // set_production_stage is a quiet clock, the same shape as
                    // the payment ledger above: a crew phone moving a job to
                    // DIG must not have to wait for some unrelated field edit
                    // to bump updated_at before every OTHER phone (and the
                    // office) finds out where the job actually is.
                    repository.updateJobFromCloud(local.copy(productionStage = cloudJob.productionStage))
                    downloaded++
                    incoming += IncomingChange(local.id, cloudJob.customerName, ChangeKind.UPDATED)
                } else if (cloudJob.updatedAtMillis() > local.updatedAt) {
                    // The cloud's copy, with this phone's own unsent edits kept
                    // where nobody else changed the same thing.
                    val next = pulledKeepingEdits(
                        cloudJob, local, keepMoney = scope != MoneyScope.ALLOWED, ::snapshotOf, ::withCloudRefs
                    )
                    val statusKind = statusChangeKind(local.status, next.status.name)
                    // Merged onto the local row, never substituted for it.
                    //
                    // [CloudJob] carries 33 of the Job's 53 fields. Building a
                    // fresh Job from it and keeping only the id meant the other
                    // twenty silently reverted to their defaults -- the survey
                    // image, the calibration the whole takeoff depends on, the
                    // customer's signature, the payment link. This branch never
                    // ran while cloud timestamps were misparsed as epoch 0, so
                    // the damage was latent rather than absent; fixing the
                    // parsing without fixing this would have armed it.
                    repository.updateJobFromCloud(next)
                    sentRows.remove(local.syncId)
                    if (com.fenceestimator.app.data.jobHoldsUnpushedEdit(local)) {
                        tellOfClash(local, lostInClash(snapshotBase(local), lost = snapshotOf(local), stands = snapshotOf(next)))
                    }
                    downloaded++
                    incoming += IncomingChange(
                        jobId = local.id,
                        customerName = cloudJob.customerName,
                        kind = statusKind
                    )
                } else if (scope == MoneyScope.ALLOWED && cloudJob.syncId !in pushedThisPass &&
                    acceptedTotalToAdopt(local, cloudJob) != null
                ) {
                    // accepted_total is on touch_updated_at's quiet list -- it
                    // is server bookkeeping, and stamping it must never look
                    // like an edit that beats a phone's offline work -- so a
                    // stamp or an owner-approved backfill that moves nothing
                    // else never trips the branch above. Taken on its own,
                    // like production_stage, and without touching updatedAt.
                    // Skipped for a job pushed this pass: cloudJobs is the
                    // snapshot from BEFORE that push, and a re-signature just
                    // sent would otherwise be rolled back to the old figure.
                    repository.updateJobFromCloud(
                        local.copy(acceptedTotal = acceptedTotalToAdopt(local, cloudJob))
                    )
                    downloaded++
                } else if (cloudJob.syncId !in pushedThisPass) {
                    // Jobs cancelled before this phone knew these columns: their
                    // clock already matches, so nothing above would fetch them.
                    // And a person or supplier the office had only just added,
                    // whose row reached this phone after the job did.
                    quietFactsToAdopt(local, cloudJob, scope) { withCloudRefs(cloudJob, local) }?.let {
                        repository.updateJobFromCloud(it)
                        downloaded++
                    }
                }

                // A job pulled by an older build carries no sync stamp, because
                // only a push used to write one -- so every job the office made
                // counted as unsynced work on this phone for ever. The pull
                // stamps it now (toLocalJob, mergeOnto); this repairs the ones
                // already here, but only when the row is provably the cloud's
                // own copy, untouched since. After the branches above, so their
                // writes are not undone -- updateJobSyncStamp re-reads the row.
                if (local != null) {
                    pulledCopySyncStamp(local, cloudJob.updatedAtMillis())?.let { stamp ->
                        repository.updateJobSyncStamp(local.id, stamp)
                    }
                }
            }

            SyncResult(
                uploaded, downloaded, incoming, heldBack + refusals.count, deleteRefused,
                accessEnded = holds.hide.size, accessRestored = restored,
                totalsWaiting = totalsWaiting, refusal = refusals.first
            )
        }
    }
}

/**
 * Which pricing of each job this phone holds the fence lines and materials for.
 *
 * A pass sends totals before it pulls lines, so after the office changed a
 * fence the phone worked out the old price and sent it over the new one, and a
 * quote opened in that moment showed it. A job priced by somebody else since
 * the last pull ([isBehind]) waits for the lines instead.
 *
 * priced_at does not move the job's own clock, so the job row cannot answer
 * this. Kept in memory: after a restart every job counts as behind until the
 * first pull, which costs one extra pass and never a wrong price.
 */
internal class PricesSeen {
    private val taken = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private val reading = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /** The jobs table as this pass read it: priced_at by sync id. Lines pulled after this are at least as new. */
    fun read(pricedAt: Map<String, String?>) {
        reading.clear()
        pricedAt.forEach { (syncId, at) -> CloudTime.parseMillis(at)?.let { reading[syncId] = it } }
    }

    /** Somebody else priced this job and their lines are not here yet. */
    fun isBehind(syncId: String, pricedAt: String?): Boolean {
        val at = CloudTime.parseMillis(pricedAt) ?: return false
        return taken[syncId] != at
    }

    /** This phone priced the job itself, from the lines it holds. */
    fun own(syncId: String, pricedAt: String) {
        val at = CloudTime.parseMillis(pricedAt) ?: return
        taken[syncId] = at
        reading[syncId] = at
    }

    /** The lines of every job last [read] have been pulled. */
    fun linesPulled() = taken.putAll(reading)
}

/**
 * What one pass decided about jobs this person may no longer see: which to
 * hide ([hide]), which held ones to bring back ([unhide]), or to bring every
 * held one back ([unhideAll]). Sync ids. See [planJobHolds].
 */
internal data class JobHoldPlan(
    val hide: Set<String> = emptySet(),
    val unhide: Set<String> = emptySet(),
    val unhideAll: Boolean = false
) {
    val changesNothing: Boolean get() = hide.isEmpty() && unhide.isEmpty() && !unhideAll

    /**
     * Whether [job], as read at the top of the pass, is kept (hidden) once
     * this plan is applied: held already and not brought back, or hidden by
     * this plan. A plan that changes nothing -- an unanswered question --
     * keeps what was held held.
     */
    fun keepsHeld(job: com.fenceestimator.app.data.Job): Boolean =
        if (job.accessEndedAt != null) !(unhideAll || job.syncId in unhide)
        else job.syncId in hide
}

/**
 * Which kept jobs the office deleted ([deletedInCloud], from
 * deleted_job_sync_ids) this phone may now forget, the way it forgets any
 * tombstoned job.
 *
 * Not one that still holds a shift the cloud may not have: a shift still
 * running (someone is on the clock on it), or a finished one the crew door
 * does not show ([shiftsInCloud], the sync ids of this phone's finished
 * shifts that time_entries_crew returned; null when that read failed, which
 * keeps every job with a shift). Forgetting a job takes its shifts with it
 * (TimeEntry cascades on the job), and a shift is somebody's pay. It is kept
 * and asked about again next pass, by which time the shift push -- which
 * never leaves a kept job's shifts out -- has sent it.
 *
 * A job with no shift on this phone at all is forgotten on the server's word.
 * Pure, so JobHoldPlanTest holds it to that.
 */
internal fun keptJobsToForget(
    kept: List<com.fenceestimator.app.data.Job>,
    deletedInCloud: Set<String>,
    shiftsByJob: Map<Long, List<com.fenceestimator.app.data.TimeEntry>>,
    shiftsInCloud: Set<String>?
): List<com.fenceestimator.app.data.Job> {
    // Ids compared as uuids are: whatever case either side happens to carry.
    val deleted = deletedInCloud.mapTo(HashSet()) { it.lowercase() }
    val sent = shiftsInCloud?.mapTo(HashSet()) { it.lowercase() }
    return kept.filter { job ->
        job.syncId.lowercase() in deleted && shiftsByJob[job.id].orEmpty().all { shift ->
            !shift.isRunning && sent != null && shift.syncId.lowercase() in sent
        }
    }
}

/**
 * The shifts of a deleted job that may exist only on this phone.
 *
 * Somebody who sees only their own jobs ([scoped]) is not shown a colleague's
 * shift and may not send one, so waiting for it would keep the job for ever.
 * A colleague's is here only because the cloud once sent it. One whose worker
 * this phone cannot name still counts: the Time screen asks who worked it. So
 * does one clocked on this phone and not sent ([isColleaguesShiftToInsert]).
 */
internal fun shiftsThatKeepADeletedJob(
    shifts: List<com.fenceestimator.app.data.TimeEntry>,
    employees: List<com.fenceestimator.app.data.Employee>,
    scoped: Boolean,
    signedInProfileId: String?,
    signedInEmail: String?
): List<com.fenceestimator.app.data.TimeEntry> {
    if (!scoped) return shifts
    val known = employees.mapTo(HashSet()) { it.id }
    return shifts.filter {
        it.uploadOwed == true || it.employeeId !in known || isOwnShiftToPush(it, employees, signedInProfileId, signedInEmail)
    }
}

/**
 * Which local jobs to hide and which to bring back, given what the crew door
 * returned this pass ([cloud], test fixtures already taken out) and the two
 * scope answers.
 *
 * Hides only on a definite "you see only your jobs": money DENIED (the phone
 * read jobs_crew) AND [JobScope.Scoped]. Everything else either changes
 * nothing -- an unanswered question ([MoneyScope.UNKNOWN],
 * [JobScope.Unknown]) is never a reason to hide a crew member's work -- or
 * brings every held job back: a phone that may see money reads the real jobs
 * table and sees them all, and so does anyone [JobScope.seesEverything]
 * (a foreman, a +EDIT_JOBS crew member, or a database the crew scope has not
 * reached, where every job is visible exactly as before).
 *
 * When scoped:
 *  - hide a job the door did not return, but only one this phone provably
 *    had from the cloud (a sync stamp, or a crew snapshot). A job made here
 *    and never sent was never the cloud's to take away; it stays in the list.
 *  - bring back a held job the door returns again.
 *  - change nothing when the server says this person is on jobs
 *    ([JobScope.Scoped.visible] > 0) and the door returned no live job at
 *    all. That door also answers empty for a suspended company; hiding every
 *    job over an empty answer is the empty-answer-reads-as-good-news bug in
 *    its most expensive form. An unlinked login ([JobScope.Scoped.linked]
 *    false) is on no job, and correctly has everything hidden.
 *
 * Never plans a write it does not need: [JobHoldPlan.unhideAll] only when a
 * job is actually held, and each set only rows that would change -- a pass
 * that decides what the last one decided writes nothing, so the Room change
 * feed (Repository.observeAnyChange) does not wake another pass.
 *
 * Pure on purpose, so JobHoldPlanTest holds it to all of that.
 */
internal fun planJobHolds(
    local: List<com.fenceestimator.app.data.Job>,
    cloud: List<CloudJob>,
    moneyScope: MoneyScope,
    jobScope: JobScope
): JobHoldPlan {
    val anyHeld = local.any { it.accessEndedAt != null }
    val everything = if (anyHeld) JobHoldPlan(unhideAll = true) else JobHoldPlan()
    if (moneyScope == MoneyScope.UNKNOWN) return JobHoldPlan()
    if (moneyScope == MoneyScope.ALLOWED) return everything
    return when (jobScope) {
        JobScope.Unknown -> JobHoldPlan()
        JobScope.NotDeployed, JobScope.SeesAll -> everything
        is JobScope.Scoped -> {
            if (jobScope.visible > 0 && cloud.none { it.deletedAt == null }) return JobHoldPlan()
            val arriving = cloud.mapTo(HashSet()) { it.syncId }
            JobHoldPlan(
                hide = local.filter {
                    it.accessEndedAt == null && it.syncId !in arriving &&
                        (it.lastSyncedAt != null || it.crewBase != null)
                }.mapTo(HashSet()) { it.syncId },
                unhide = local.filter { it.accessEndedAt != null && it.syncId in arriving }
                    .mapTo(HashSet()) { it.syncId }
            )
        }
    }
}

/**
 * Whether [error] is the server refusing a delete this account may not make
 * (enforce_delete_permission's "Deleting needs the delete permission") --
 * final, unlike no signal or a timeout. Matched on the text through the
 * cause chain, the way isNotOursToSync is: the refusal arrives through
 * several layers with no common type.
 */
internal fun isDeletePermissionRefusal(error: Throwable?): Boolean =
    error != null && generateSequence(error) { it.cause }
        .any { it.message?.contains("Deleting needs the delete permission", ignoreCase = true) == true }

/**
 * The status an ordinary edit may send over the cloud's.
 *
 * A customer can approve online while this phone has no signal. Its copy then
 * still says Quote Sent, its next edit is the newer one, and the whole row went
 * up: the job was back to Quote Sent with the approval still on it, out of sales
 * and out of money owed. When the cloud holds an approval this phone has not
 * heard of, the cloud's status stands, unless the phone says the work is further on.
 *
 * The same for a customer's no: [cloudMovedOn] says the cloud's copy changed
 * after this phone last took it, so a Declined there is news to it. A phone
 * that has seen the no may still reopen the job.
 */
internal fun statusToPush(
    local: String, localApprovedAt: Long?, cloud: String, cloudApprovedAt: String?, cloudMovedOn: Boolean = false
): String = when {
    local == "ACCEPTED" || local == "COMPLETED" -> local
    cloudApprovedAt != null && localApprovedAt == null -> cloud
    cloud == "DECLINED" && cloudMovedOn -> cloud
    else -> local
}

private fun Job.toCloud(
    companyId: String,
    contractTotal: Double? = null,
    assignedEmployeeSyncId: String? = null,
    preferredManufacturerSyncId: String? = null
) = CloudJob(
    syncId = syncId,
    companyId = companyId,
    customerName = customerName,
    address = address,
    phone = phone,
    email = email,
    notes = notes,
    status = status.name,
    referralSource = referralSource,
    createdAt = CloudTime.format(createdAt),
    scheduledDate = scheduledDate?.let { CloudTime.format(it) },
    estimatedDurationHours = estimatedDurationHours,
    taxRatePercent = taxRatePercent,
    markupPercent = markupPercent,
    discountPercent = discountPercent,
    laborRatePerFt = laborRatePerFt,
    laborFlatFee = laborFlatFee,
    minimumJobCharge = minimumJobCharge,
    minimumLaborCharge = minimumLaborCharge,
    jobType = jobType,
    locateNotRequired = locateNotRequired,
    siteAccess = siteAccess,
    secondPhone = secondPhone,
    lostReason = lostReason,
    wastePercent = wastePercent,
    blockedReason = blockedReason,
    overrunReason = overrunReason,
    gridExtentFt = gridExtentFt,
    siteLat = siteLat,
    siteLon = siteLon,
    locateTicketNo = locateTicketNo,
    locateNotes = locateNotes,
    customerMustClear = customerMustClear,
    teardownEnabled = teardownEnabled,
    teardownFlatFee = teardownFlatFee,
    teardownRatePerFt = teardownRatePerFt,
    teardownFeet = teardownFeet,
    gateRatePerFt = gateRatePerFt,
    trashHaulFee = trashHaulFee,
    pricingTierName = pricingTierName,
    tipAmount = tipAmount,
    gridFeetPerSquare = gridFeetPerSquare,
    calibrationPixelsPerFoot = calibrationPixelsPerFoot,
    calibrationKnownFeet = calibrationKnownFeet,
    supplierQuoteReference = supplierQuoteReference,
    durationManuallySet = durationManuallySet,
    paymentLinkUrl = paymentLinkUrl,
    paymentLinkAmount = paymentLinkAmount,
    surveyStoragePath = surveyStoragePath,
    signatureStoragePath = signatureStoragePath,
    finalSignOffStoragePath = finalSignOffStoragePath,
    depositAmount = depositAmount,
    depositIsAuto = depositIsAuto,
    amountPaid = amountPaid,
    contractTotal = contractTotal,
    assignedEmployeeSyncId = assignedEmployeeSyncId,
    preferredManufacturerSyncId = preferredManufacturerSyncId,
    refundedAmount = refundedAmount,
    refundedAt = refundedAt?.let { CloudTime.format(it) },
    signedAt = signedAt?.let { CloudTime.format(it) },
    finalSignOffAt = finalSignOffAt?.let { CloudTime.format(it) },
    blockedAt = blockedAt?.let { CloudTime.format(it) },
    customerNotifiedAt = customerNotifiedAt?.let { CloudTime.format(it) },
    materialPricesConfirmedAt = materialPricesConfirmedAt?.let { CloudTime.format(it) },
    locateCalledAt = locateCalledAt?.let { CloudTime.format(it) },
    locateDigAfter = locateDigAfter?.let { CloudTime.format(it) },
    locateExpiresAt = locateExpiresAt?.let { CloudTime.format(it) },
    refundReason = refundReason,
    paymentsFromProcessor = paymentsFromProcessor,
    signedContractTotal = signedContractTotal,
    signedLinearFeet = signedLinearFeet,
    paymentStatus = paymentStatus.name,
    isInvoiced = isInvoiced,
    hoaName = hoaName,
    hoaEmail = hoaEmail,
    hoaApprovalStatus = hoaApprovalStatus.name,
    permitNumber = permitNumber,
    permitStatus = permitStatus.name,
    // buildTemplateSyncId is a real edit (LOUD server-side), so it travels
    // like every other field above: whichever side is newer wins.
    //
    // priced_by / priced_at / pricing_engine_version / quote_sent_at /
    // production_stage / accepted_total are deliberately NOT wired in here --
    // they stay at CloudJob's defaults on this object, and every one of those
    // defaults is null. `explicitNulls = false` (SyncJson) drops a field left
    // at a NULL default from the payload entirely rather than sending an
    // explicit null -- but it does nothing for a non-null default: priced_by
    // and pricing_engine_version defaulted to "" until 2026-09-21 and so WERE
    // sent, as blanks, on every push (see CloudJob.pricedBy). Leaving
    // production_stage off here is what keeps crew_save_job's dynamic UPDATE
    // from touching that column at all. Those are quiet-clock bookkeeping the
    // OFFICE (or, for production_stage, the set_production_stage RPC) writes;
    // this function backs every ordinary row push (a phone number, a note,
    // a new job), and if it sent this phone's cached copy of them, an
    // unrelated edit would stamp blank/APP-shaped values over a real office
    // price the moment `encodeDefaults = true` serialized this whole object.
    // The one place allowed to touch them is the contract_total push block
    // in JobSync.sync(), which either omits them (a brand new job, correctly
    // blank) or explicitly carries the cloud's own current values forward on
    // an ordinary update (see the `payload` build there). accepted_total has
    // no writer on the phone at all: the server stamps it at acceptance.
    buildTemplateSyncId = buildTemplateSyncId
)

/** This phone has a survey picture and the cloud has none. */
private fun Job.holdsAPictureOfItsOwn(cloud: CloudJob): Boolean =
    surveyImagePath != null && cloud.surveyStoragePath == null

/** The cloud's survey picture is not the one this phone's scale was set on. */
private fun CloudJob.bringsAnotherPicture(local: Job): Boolean = surveyStoragePath != null &&
    surveyStoragePath != local.surveyStoragePath &&
    (local.surveyStoragePath != null || local.surveyImagePath == null)

/**
 * Applies the cloud's copy of the shared fields onto the row this phone already
 * has, leaving everything the cloud does not carry exactly as it was.
 *
 * The distinction that matters: a field absent from [CloudJob] is not "empty in
 * the cloud", it is "not synced at all". Treating the two the same is how a
 * pull erases a signature or a calibration that was never in danger.
 *
 * Written as an explicit field list rather than `toLocalJob().copy(...)` so
 * that adding a column to [CloudJob] without adding it here is a compile error
 * in the mapper below, not a silent reset here.
 *
 * @param keepMoney True when [cloudJob][this] arrived through the money-free
 *   door (`jobs_crew`): every [MONEY_KEYS] field decoded onto it is that
 *   view's absent-column default, not a real answer, and taking it here would
 *   be the exact 25-to-0 shape of loss this whole feature exists to stop.
 *   [local]'s own value is kept instead for every one of them; everything
 *   else in the row still comes down as usual.
 */
internal fun CloudJob.mergeOnto(local: Job, keepMoney: Boolean = false): Job = local.copy(
    customerName = customerName,
    address = address,
    phone = phone,
    email = email,
    notes = notes,
    status = runCatching { JobStatus.valueOf(status) }.getOrDefault(local.status),
    referralSource = referralSource,
    createdAt = CloudTime.parseMillis(createdAt) ?: System.currentTimeMillis(),
    scheduledDate = CloudTime.parseMillis(scheduledDate),
    estimatedDurationHours = estimatedDurationHours,
    taxRatePercent = if (keepMoney) local.taxRatePercent else taxRatePercent,
    markupPercent = if (keepMoney) local.markupPercent else markupPercent,
    discountPercent = if (keepMoney) local.discountPercent else discountPercent,
    laborRatePerFt = if (keepMoney) local.laborRatePerFt else laborRatePerFt,
    laborFlatFee = if (keepMoney) local.laborFlatFee else laborFlatFee,
    minimumJobCharge = if (keepMoney) local.minimumJobCharge else (minimumJobCharge ?: local.minimumJobCharge),
    minimumLaborCharge = if (keepMoney) local.minimumLaborCharge else minimumLaborCharge,
    wastePercent = wastePercent,
    blockedReason = blockedReason,
    overrunReason = overrunReason,
    gridExtentFt = gridExtentFt,
    // Whichever side geocoded it first wins the field, same as any other
    // shared column -- but never erase a known location with a null one,
    // since "not yet geocoded on that device" must not un-place a job that
    // has already been placed.
    siteLat = siteLat ?: local.siteLat,
    siteLon = siteLon ?: local.siteLon,
    locateTicketNo = locateTicketNo,
    locateNotes = locateNotes,
    customerMustClear = customerMustClear,
    teardownEnabled = teardownEnabled,
    teardownFlatFee = if (keepMoney) local.teardownFlatFee else teardownFlatFee,
    teardownRatePerFt = if (keepMoney) local.teardownRatePerFt else teardownRatePerFt,
    teardownFeet = teardownFeet,
    gateRatePerFt = if (keepMoney) local.gateRatePerFt else (gateRatePerFt ?: local.gateRatePerFt),
    trashHaulFee = if (keepMoney) local.trashHaulFee else (trashHaulFee ?: local.trashHaulFee),
    pricingTierName = if (keepMoney) local.pricingTierName else pricingTierName.ifBlank { local.pricingTierName },
    tipAmount = if (keepMoney) local.tipAmount else (tipAmount ?: local.tipAmount),
    gridFeetPerSquare = if (gridFeetPerSquare > 0f) gridFeetPerSquare else local.gridFeetPerSquare,
    // A scale belongs to its picture: another picture without one has none yet.
    // And a picture here the cloud has not got yet keeps its own, even none:
    // a scale that comes without a picture was set on the grid.
    calibrationPixelsPerFoot = if (local.holdsAPictureOfItsOwn(this)) local.calibrationPixelsPerFoot
        else calibrationPixelsPerFoot ?: local.calibrationPixelsPerFoot.takeUnless { bringsAnotherPicture(local) },
    calibrationKnownFeet = if (local.holdsAPictureOfItsOwn(this)) local.calibrationKnownFeet
        else calibrationKnownFeet ?: local.calibrationKnownFeet.takeUnless { bringsAnotherPicture(local) },
    supplierQuoteReference = if (keepMoney) local.supplierQuoteReference else supplierQuoteReference.ifBlank { local.supplierQuoteReference },
    durationManuallySet = durationManuallySet,
    paymentLinkUrl = if (keepMoney) local.paymentLinkUrl else paymentLinkUrl.ifBlank { local.paymentLinkUrl },
    paymentLinkAmount = if (keepMoney) local.paymentLinkAmount else (if (paymentLinkAmount > 0.0) paymentLinkAmount else local.paymentLinkAmount),
    surveyStoragePath = surveyStoragePath ?: local.surveyStoragePath,
    // A drawing signed here and not up yet keeps waiting for its own upload:
    // the cloud's path for the same signature is the earlier drawing's.
    signatureStoragePath = if (local.awaitsItsOwnUpload(CloudTime.parseMillis(signedAt))) null
        else signatureStoragePath ?: local.signatureStoragePath,
    finalSignOffStoragePath = finalSignOffStoragePath ?: local.finalSignOffStoragePath,
    depositAmount = if (keepMoney) local.depositAmount else depositAmount,
    // Follows the figure it describes. Taking the cloud's deposit but
    // keeping the local flag would let a typed deposit read as automatic,
    // and the next re-price would overwrite the number somebody chose.
    depositIsAuto = if (keepMoney) local.depositIsAuto else depositIsAuto,
    // Money that cleared is still never allowed to go backwards, even on a
    // branch where the cloud row is unambiguously newer.
    // Both are caches of the ledger, so the cloud value is taken as-is and
    // then recomputed from the rows after the ledger syncs. Keeping the larger
    // of the two is what pinned a stale figure permanently high.
    //
    // Through the money-free door these two decode to CloudJob's bare zero,
    // which is not "the ledger says zero" -- it is "this door carries no
    // ledger figure at all" -- so keepMoney holds the phone's own cache
    // instead of letting a real paid amount read as refunded to nothing.
    amountPaid = if (keepMoney) local.amountPaid else JobSync.ledgerBackedAmountPaid(amountPaid),
    refundedAmount = if (keepMoney) local.refundedAmount else JobSync.ledgerBackedAmountPaid(refundedAmount),
    refundedAt = if (keepMoney) local.refundedAt else (CloudTime.parseMillis(refundedAt) ?: local.refundedAt),
    signedAt = CloudTime.parseMillis(signedAt) ?: local.signedAt,
    // A cancellation only ever arrives from the cloud, and it never un-happens:
    // once a date is here it stays, so a pull that answers null (an older
    // server, a narrowed select) cannot quietly bring a cancelled job back to
    // life on this phone.
    // His own field, so the cloud's copy wins when it has one and the local
    // value stands when the row has no such column (null). Blank is an answer:
    // "Not set", picked in the office, used to come back as the old type.
    jobType = jobType ?: local.jobType,
    // A safety decision somebody made, so the cloud's answer stands when it
    // has one and the local value stands when it does not -- the same shape
    // as every other typed field here.
    locateNotRequired = locateNotRequired ?: local.locateNotRequired,
    // Blank is an answer here too; only a server without the columns says null.
    siteAccess = siteAccess ?: local.siteAccess,
    secondPhone = secondPhone ?: local.secondPhone,
    lostReason = lostReason ?: local.lostReason,
    // Never-un-happens: a row that arrives
    // without these keeps whatever the phone already knew, so an older
    // build's reply (or a partial select) cannot un-complete a finished job
    // or make a sent review request look unsent.
    completedAt = CloudTime.parseMillis(completedAt) ?: local.completedAt,
    reviewEmailSentAt = CloudTime.parseMillis(reviewEmailSentAt) ?: local.reviewEmailSentAt,
    // A cancellation can be undone (r89), so the office's answer stands even
    // when it is "not cancelled". Before r89 jobs_crew lacks these columns: a null
    // from there is no answer, and the phone keeps what it knew.
    cancelledAt = if (keepMoney && isCancelled == null) CloudTime.parseMillis(cancelledAt) ?: local.cancelledAt
        else CloudTime.parseMillis(cancelledAt),
    cancelledBy = if (keepMoney) (cancelledBy ?: "").ifBlank { local.cancelledBy } else cancelledBy ?: "",
    cancellationReason = if (keepMoney && isCancelled == null) (cancellationReason ?: "").ifBlank { local.cancellationReason }
        else cancellationReason ?: "",
    // Both can go back to nothing: a cancellation undone, an order taken back.
    cancellationRetained = if (keepMoney) local.cancellationRetained else cancellationRetained,
    materialsOrderedAt = if (keepMoney) local.materialsOrderedAt else CloudTime.parseMillis(materialsOrderedAt),
    // The server's alone: only it writes an approval, and it takes one away when
    // the approved drawing changes. Keeping the old one here left the phone
    // saying "approved online" for a design nobody had agreed to.
    quoteApprovedAt = CloudTime.parseMillis(quoteApprovedAt),
    quoteApprovedName = quoteApprovedName,
    reapprovalRequiredAt = CloudTime.parseMillis(reapprovalRequiredAt),
    reapprovalReason = reapprovalReason,
    reapprovalCount = reapprovalCount,
    finalSignOffAt = CloudTime.parseMillis(finalSignOffAt) ?: local.finalSignOffAt,
    // No reason and no date there is an answer: somebody cleared it.
    blockedAt = CloudTime.parseMillis(blockedAt) ?: local.blockedAt.takeIf { blockedReason.isNotBlank() },
    // With no reason there is nothing anybody was told about: a stamp the
    // cloud still holds from an earlier stop is not taken back.
    customerNotifiedAt = if (blockedReason.isBlank()) null
        else CloudTime.parseMillis(customerNotifiedAt) ?: local.customerNotifiedAt,
    materialPricesConfirmedAt = CloudTime.parseMillis(materialPricesConfirmedAt) ?: local.materialPricesConfirmedAt,
    locateCalledAt = CloudTime.parseMillis(locateCalledAt) ?: local.locateCalledAt,
    // Taken even when empty, like the ticket number above: the office can clear
    // them, and a new ticket kept the old one's expiry here and read as
    // expired to the crew. Both doors (jobs, jobs_crew) carry these columns.
    locateDigAfter = CloudTime.parseMillis(locateDigAfter),
    locateExpiresAt = CloudTime.parseMillis(locateExpiresAt),
    refundReason = if (keepMoney) local.refundReason else refundReason.ifBlank { local.refundReason },
    // Latches on. Once a processor has reported money, hand-editing the figure
    // stays shut off even if an older row says otherwise. keepMoney holds the
    // local value too -- the door carrying no answer must not silently
    // unlatch something a real payment already locked.
    paymentsFromProcessor = if (keepMoney) local.paymentsFromProcessor else (paymentsFromProcessor || local.paymentsFromProcessor),
    signedContractTotal = if (keepMoney) local.signedContractTotal else signedContractTotal,
    signedLinearFeet = signedLinearFeet,
    // The server is its only writer, so a real figure is taken as-is; a null
    // is "not stamped yet" (see acceptedTotalToAdopt), never a reason to drop
    // a figure a drawn signature froze here before its push landed. Through
    // the money-free door it is always null, so keepMoney holds it too.
    acceptedTotal = if (keepMoney) local.acceptedTotal else (acceptedTotal ?: local.acceptedTotal),
    paymentStatus = if (keepMoney) local.paymentStatus else runCatching { PaymentStatus.valueOf(paymentStatus) }.getOrDefault(local.paymentStatus),
    isInvoiced = if (keepMoney) local.isInvoiced else isInvoiced,
    hoaName = hoaName,
    hoaEmail = hoaEmail,
    hoaApprovalStatus = runCatching { HoaApprovalStatus.valueOf(hoaApprovalStatus) }
        .getOrDefault(local.hoaApprovalStatus),
    permitNumber = permitNumber,
    permitStatus = runCatching { PermitStatus.valueOf(permitStatus) }.getOrDefault(local.permitStatus),
    // buildTemplateSyncId is LOUD, so it takes the cloud's value outright,
    // the same as every other field in this merge -- this branch only runs
    // when the cloud row is already established as newer.
    buildTemplateSyncId = buildTemplateSyncId ?: local.buildTemplateSyncId,
    // These four are quiet-clock bookkeeping (see the comment on Job.toCloud
    // for why they are never pushed from here). On the way DOWN there is no
    // such danger -- the cloud is the only writer of a real value, so taking
    // it is always at least as correct as whatever this phone is holding.
    // Not dropped, so a job pulled fresh after the office prices it actually
    // shows that on this phone instead of resetting to blank forever.
    pricedBy = pricedBy?.ifBlank { null } ?: local.pricedBy,
    pricedAt = CloudTime.parseMillis(pricedAt) ?: local.pricedAt,
    pricingEngineVersion = pricingEngineVersion?.ifBlank { null } ?: local.pricingEngineVersion,
    quoteSentAt = CloudTime.parseMillis(quoteSentAt) ?: local.quoteSentAt,
    // The server is the only writer of a real value here, so take it as-is --
    // same as the amountPaid bypass branch in JobSync.sync(), this is a quiet
    // clock the RPC can move without bumping updated_at, so a merge that only
    // ran because some OTHER field changed must still carry the current
    // stage down rather than leaving the phone on whatever it had cached.
    productionStage = productionStage,
    updatedAt = updatedAtMillis(),
    // The row now IS the cloud's copy as of that clock, so this phone and the
    // cloud agree on it -- see [jobHoldsUnpushedEdit]. Only reached when the
    // cloud row is newer than the local one, i.e. when any local edit has just
    // lost to it anyway, so this never vouches for an edit still owed.
    lastSyncedAt = updatedAtMillis()
)

/**
 * The lastSyncedAt a job already on this phone should now carry, when its row
 * is provably the cloud's own copy, untouched since it was pulled -- or null
 * when there is nothing to repair or nothing can be vouched for.
 *
 * "Provably": [local]'s updatedAt equals the cloud's updated_at to the
 * millisecond. A pull writes exactly that value (toLocalJob, mergeOnto), and
 * every local edit replaces it with the device clock at the moment of the edit
 * (Repository.updateJob), so a job anyone has touched here fails the test --
 * and stays counted as unsynced, which is the point of the count.
 *
 * Exists for the jobs pulled before the pull stamped anything, which carry no
 * stamp at all and so counted as unsynced work on every phone for ever.
 */
internal fun pulledCopySyncStamp(local: Job, cloudUpdatedAt: Long): Long? {
    // 0 is updatedAtMillis()'s "could not read the cloud's clock" -- never a
    // basis for saying two copies agree.
    if (cloudUpdatedAt <= 0L) return null
    if (local.updatedAt != cloudUpdatedAt) return null
    val stamped = local.lastSyncedAt
    return if (stamped == null || stamped < local.updatedAt) local.updatedAt else null
}

/**
 * A job the cloud has and this phone does not, as this phone will hold it.
 *
 * Stamped as in step with the cloud ([Job.lastSyncedAt] = the cloud's
 * updated_at, which is also its updatedAt), because it is: nothing on this
 * phone has touched it yet. Without the stamp a job the office created counted
 * as unsynced work here for ever -- see [jobHoldsUnpushedEdit].
 *
 * Internal, not private, so a test can hold the stamp to that.
 */
internal fun CloudJob.toLocalJob(): Job = Job(
    syncId = syncId,
    customerName = customerName,
    address = address,
    phone = phone,
    email = email,
    notes = notes,
    status = runCatching { JobStatus.valueOf(status) }.getOrDefault(JobStatus.DRAFT),
    // Missing from this list, a freshly pulled job took Job's default -- the
    // moment of the pull -- and the phone's next ordinary edit sent that back
    // as created_at, so creation dates drifted forward to whenever a phone
    // first saw the job (4598150b: 2026-08-18 became 09-18). mergeOnto always
    // mapped it; only the first-pull path did not.
    createdAt = CloudTime.parseMillis(createdAt) ?: System.currentTimeMillis(),
    productionStage = productionStage,
    referralSource = referralSource,
    scheduledDate = CloudTime.parseMillis(scheduledDate),
    estimatedDurationHours = estimatedDurationHours,
    taxRatePercent = taxRatePercent,
    markupPercent = markupPercent,
    discountPercent = discountPercent,
    laborRatePerFt = laborRatePerFt,
    laborFlatFee = laborFlatFee,
    minimumJobCharge = minimumJobCharge ?: 0.0,
    minimumLaborCharge = minimumLaborCharge,
    wastePercent = wastePercent,
    blockedReason = blockedReason,
    overrunReason = overrunReason,
    gridExtentFt = gridExtentFt,
    siteLat = siteLat,
    siteLon = siteLon,
    locateTicketNo = locateTicketNo,
    locateNotes = locateNotes,
    customerMustClear = customerMustClear,
    teardownEnabled = teardownEnabled,
    teardownFlatFee = teardownFlatFee,
    teardownRatePerFt = teardownRatePerFt,
    teardownFeet = teardownFeet,
    gateRatePerFt = gateRatePerFt ?: 20.0,
    trashHaulFee = trashHaulFee ?: 0.0,
    pricingTierName = pricingTierName,
    tipAmount = tipAmount ?: 0.0,
    gridFeetPerSquare = gridFeetPerSquare,
    calibrationPixelsPerFoot = calibrationPixelsPerFoot,
    calibrationKnownFeet = calibrationKnownFeet,
    supplierQuoteReference = supplierQuoteReference,
    durationManuallySet = durationManuallySet,
    paymentLinkUrl = paymentLinkUrl,
    paymentLinkAmount = paymentLinkAmount,
    surveyStoragePath = surveyStoragePath,
    signatureStoragePath = signatureStoragePath,
    finalSignOffStoragePath = finalSignOffStoragePath,
    depositAmount = depositAmount,
    depositIsAuto = depositIsAuto,
    amountPaid = amountPaid,
    refundedAmount = refundedAmount,
    refundedAt = CloudTime.parseMillis(refundedAt),
    signedAt = CloudTime.parseMillis(signedAt),
    jobType = jobType ?: "",
    locateNotRequired = locateNotRequired ?: false,
    siteAccess = siteAccess,
    secondPhone = secondPhone,
    lostReason = lostReason,
    completedAt = CloudTime.parseMillis(completedAt),
    reviewEmailSentAt = CloudTime.parseMillis(reviewEmailSentAt),
    cancelledAt = CloudTime.parseMillis(cancelledAt),
    cancelledBy = cancelledBy ?: "",
    cancellationReason = cancellationReason ?: "",
    cancellationRetained = cancellationRetained,
    materialsOrderedAt = CloudTime.parseMillis(materialsOrderedAt),
    quoteApprovedAt = CloudTime.parseMillis(quoteApprovedAt),
    quoteApprovedName = quoteApprovedName,
    reapprovalRequiredAt = CloudTime.parseMillis(reapprovalRequiredAt),
    reapprovalReason = reapprovalReason,
    reapprovalCount = reapprovalCount,
    finalSignOffAt = CloudTime.parseMillis(finalSignOffAt),
    blockedAt = CloudTime.parseMillis(blockedAt),
    customerNotifiedAt = CloudTime.parseMillis(customerNotifiedAt),
    materialPricesConfirmedAt = CloudTime.parseMillis(materialPricesConfirmedAt),
    locateCalledAt = CloudTime.parseMillis(locateCalledAt),
    locateDigAfter = CloudTime.parseMillis(locateDigAfter),
    locateExpiresAt = CloudTime.parseMillis(locateExpiresAt),
    refundReason = refundReason,
    paymentsFromProcessor = paymentsFromProcessor,
    signedContractTotal = signedContractTotal,
    signedLinearFeet = signedLinearFeet,
    acceptedTotal = acceptedTotal,
    paymentStatus = runCatching { PaymentStatus.valueOf(paymentStatus) }.getOrDefault(PaymentStatus.UNPAID),
    isInvoiced = isInvoiced,
    hoaName = hoaName,
    hoaEmail = hoaEmail,
    hoaApprovalStatus = runCatching { HoaApprovalStatus.valueOf(hoaApprovalStatus) }.getOrDefault(HoaApprovalStatus.NOT_REQUIRED),
    permitNumber = permitNumber,
    permitStatus = runCatching { PermitStatus.valueOf(permitStatus) }.getOrDefault(PermitStatus.NOT_REQUIRED),
    buildTemplateSyncId = buildTemplateSyncId,
    pricedBy = pricedBy.orEmpty(),
    pricedAt = CloudTime.parseMillis(pricedAt),
    pricingEngineVersion = pricingEngineVersion.orEmpty(),
    quoteSentAt = CloudTime.parseMillis(quoteSentAt),
    updatedAt = updatedAtMillis(),
    lastSyncedAt = updatedAtMillis()
)

/**
 * What `crew_save_job`'s `row_in` should carry: `sync_id` plus the
 * [CREW_WRITABLE_JOB_KEYS] present on [cloudJob] -- and the
 * [CREW_SCHEDULER_JOB_KEYS] too when [mayReschedule] -- and nothing else.
 *
 * It used to be "every field minus [MONEY_KEYS]", which sent this phone's
 * whole copy of the row. crew_save_job wrote every key it was given, so a
 * crew phone blanked the office's notes, HOA and permit details with its older
 * copy, and stamped priced_by = '' over a real pricing record; and a customer
 * name typed into the crew phone's (then editable) Customer card went up too,
 * was quietly put back by protect_customer_identity, but still moved
 * updated_at -- so the next pull wrote the server's blank name over the phone
 * while the job was open. The server now applies the same allowlist
 * (crew_writable_job_columns()); this keeps the phone from asserting anything
 * the server would drop, which is also what keeps an unsent field from ever
 * being mistaken for a change.
 *
 * `status` travels only as COMPLETED, the one move crew may make: a stale
 * local DRAFT or ACCEPTED must never roll a job back, and the server drops
 * any other value anyway.
 *
 * @param onlyKeys the columns this phone changed since it last took the
 *   cloud's copy ([crewChangedKeys]); only those travel. Null when there is
 *   no snapshot to tell from (a job pulled before snapshots existed), and
 *   then every allowlisted column goes, as it did before. A changed column
 *   whose value is now null is sent as an explicit null -- SyncJson drops a
 *   Kotlin null, so clearing a locate date or a blocked time never reached
 *   the office otherwise.
 *
 * Pure on purpose, so JobSyncCrewDoorTest can hold it to all of that without
 * a Supabase client or a coroutine in sight.
 */
internal fun buildCrewSaveJobPayload(
    cloudJob: CloudJob,
    mayReschedule: Boolean = false,
    onlyKeys: Set<String>? = null
): JsonObject {
    val full = SyncJson.encodeToJsonElement(CloudJob.serializer(), cloudJob).jsonObject
    val writable = if (mayReschedule) CREW_WRITABLE_JOB_KEYS + CREW_SCHEDULER_JOB_KEYS else CREW_WRITABLE_JOB_KEYS
    val sent = full.filter { (key, value) ->
        when {
            key == "sync_id" -> true
            key !in writable || key in MONEY_KEYS -> false
            onlyKeys != null && key !in onlyKeys -> false
            key == "status" -> (value as? JsonPrimitive)?.content == JobStatus.COMPLETED.name
            else -> true
        }
    }
    val cleared = onlyKeys.orEmpty()
        .filter { it in writable && it !in MONEY_KEYS && it != "status" && it !in full }
        .associateWith { JsonNull }
    return JsonObject(sent + cleared)
}

/**
 * Keys a job snapshot never carries: identity and the server's own clocks,
 * which say nothing about what anybody edited.
 */
private val SNAPSHOT_SKIPPED_KEYS = setOf("sync_id", "company_id", "created_at", "updated_at", "deleted_at")

/**
 * What [job] serializes to as a push would send it -- [Job.toCloud] through
 * SyncJson -- with the money keys and [SNAPSHOT_SKIPPED_KEYS] left out.
 *
 * Built from the phone's own row, never from the cloud's JSON, so a snapshot
 * recorded when the cloud's copy was taken (Job.crewBase) and one taken at the
 * next push differ only where this phone changed something: timestamps come
 * out formatted the same way both times, and a field the merge keeps from the
 * local row (a location, a calibration) is the same value on both sides.
 */
internal fun jobSyncSnapshot(
    job: Job,
    companyId: String,
    assignedEmployeeSyncId: String?,
    preferredManufacturerSyncId: String?
): JsonObject {
    val full = SyncJson.encodeToJsonElement(
        CloudJob.serializer(),
        job.toCloud(companyId, null, assignedEmployeeSyncId, preferredManufacturerSyncId)
    ).jsonObject
    return JsonObject(full.filterKeys { it !in MONEY_KEYS && it !in SNAPSHOT_SKIPPED_KEYS })
}

/**
 * The money columns two people can each set on a job, and so the ones a phone
 * must not send back unchanged. Not here: what has been paid and refunded
 * (the payment ledger decides), contract_total (the pricing block in sync
 * does), and what only the server writes.
 */
internal val SHARED_MONEY_KEYS: Set<String> = setOf(
    "tax_rate_percent", "markup_percent", "discount_percent",
    "labor_rate_per_ft", "labor_flat_fee", "minimum_job_charge", "minimum_labor_charge",
    "teardown_flat_fee", "teardown_rate_per_ft", "gate_rate_per_ft", "trash_haul_fee",
    "deposit_amount", "deposit_is_auto", "tip_amount", "is_invoiced", "payment_status",
    "payment_link_url", "payment_link_amount", "pricing_tier_name", "supplier_quote_reference",
    "signed_contract_total", "refunded_at", "refund_reason", "payments_from_processor"
)

/** The [SHARED_MONEY_KEYS] of [job], as a push would send them. Only for a phone that may see money. */
internal fun jobMoneySnapshot(job: Job): JsonObject = JsonObject(
    SyncJson.encodeToJsonElement(CloudJob.serializer(), job.toCloud("")).jsonObject.filterKeys { it in SHARED_MONEY_KEYS }
)

/**
 * This row with [snapshot] recorded as what the cloud holds: the field work in
 * crewBase, the money apart in moneyBase so that it can be wiped on its own.
 *
 * @param keepMoney the row came through the money-free door, so its figures
 *   are not real ones ([NO_MONEY_HERE]).
 */
internal fun Job.withSnapshot(snapshot: JsonObject, keepMoney: Boolean): Job {
    val money = snapshot.filterKeys { it in SHARED_MONEY_KEYS }
    return copy(
        crewBase = encodeSnapshot(JsonObject(snapshot.filterKeys { it !in SHARED_MONEY_KEYS })),
        moneyBase = when {
            keepMoney -> NO_MONEY_HERE
            money.isEmpty() -> null
            else -> encodeSnapshot(JsonObject(money))
        }
    )
}

/**
 * A payment the cloud knows about and this row did not, and nothing else. The
 * status goes into the snapshot too, where there is one: left at the old one,
 * a status picked here right after read as the office's and was dropped, or
 * the old one here read as picked and went over the office's.
 */
internal fun Job.withPaymentFrom(cloud: CloudJob): Job {
    val status = runCatching { PaymentStatus.valueOf(cloud.paymentStatus) }.getOrDefault(paymentStatus)
    val money = if (moneyBase == NO_MONEY_HERE) null else decodeSnapshot(moneyBase)
    return copy(
        amountPaid = cloud.amountPaid,
        paymentStatus = status,
        moneyBase = money?.let { encodeSnapshot(JsonObject(it + ("payment_status" to JsonPrimitive(status.name)))) } ?: moneyBase
    )
}

/** Both halves of what [job] looked like when this phone last took the cloud's copy; null when not known. */
internal fun snapshotBase(job: Job): JsonObject? =
    decodeSnapshot(job.crewBase)?.let { JsonObject(it + decodeSnapshot(job.moneyBase).orEmpty()) }

/**
 * What a push of [keys] puts in the cloud, as column to the value
 * [current] (the row's snapshot) gives it. Null is a column sent empty.
 */
internal fun ownSend(keys: Set<String>, current: JsonObject): Map<String, JsonElement?> =
    keys.filterTo(HashSet()) { it !in SNAPSHOT_SKIPPED_KEYS }.associateWith { current[it] }

/**
 * This row with the columns of [sent] that the cloud now holds ([cloudSays])
 * recorded in its snapshot, so they read as this phone's own and not as a
 * change somebody else made. The edit clock does not move.
 *
 * Without it, carrying on typing while a push was out left a note saying two
 * people had changed the job, and after a lost reply this phone's own earlier
 * words came back over the newer ones. Anything the cloud holds differently is
 * left out: that is somebody else's, or never landed.
 *
 * A job with no snapshot is left alone unless it was never in step with the
 * cloud, which makes it one this phone made and whose first reply was lost.
 */
internal fun Job.creditingOwnSend(sent: Map<String, JsonElement?>, cloudSays: JsonObject): Job {
    val base = snapshotBase(this) ?: if (lastSyncedAt == null) JsonObject(emptyMap()) else return this
    val moneyKnown = crewBase == null || SHARED_MONEY_KEYS.any { it in base }
    val landed = sent.filter { (key, value) ->
        cloudSays[key] == value && base[key] != value && (moneyKnown || key !in SHARED_MONEY_KEYS)
    }
    if (landed.isEmpty()) return this
    val next = LinkedHashMap<String, JsonElement>(base)
    landed.forEach { (key, value) -> if (value == null) next.remove(key) else next[key] = value }
    return withSnapshot(JsonObject(next), keepMoney = moneyBase == NO_MONEY_HERE)
}

/** [snapshot] without the money when [base] has none: then nobody can tell who changed it. */
private fun comparableWith(base: JsonObject, snapshot: JsonObject): JsonObject =
    if (SHARED_MONEY_KEYS.any { it in base }) snapshot
    else JsonObject(snapshot.filterKeys { it !in SHARED_MONEY_KEYS })

internal fun encodeSnapshot(snapshot: JsonObject): String = SyncJson.encodeToString(JsonObject.serializer(), snapshot)

/** Null for no snapshot, or one that does not parse -- both mean "cannot tell what changed". */
internal fun decodeSnapshot(stored: String?): JsonObject? =
    stored?.let { runCatching { SyncJson.parseToJsonElement(it).jsonObject }.getOrNull() }

/**
 * The columns [current] differs from [base] in -- what this phone changed
 * since it last took the cloud's copy. A column present on one side only
 * (a value cleared to null, or set from null) counts. Null when there is no
 * [base] to compare with.
 */
internal fun crewChangedKeys(current: JsonObject, base: JsonObject?): Set<String>? =
    base?.let { b -> (current.keys + b.keys).filterTo(HashSet<String>()) { current[it] != b[it] } }

/**
 * Columns that only make sense from one hand: somebody's photo with somebody
 * else's scale is a wrong price. One of them changed counts as all of them.
 */
private val COLUMNS_THAT_GO_TOGETHER: List<Set<String>> = listOf(
    setOf("survey_storage_path", "calibration_pixels_per_foot", "calibration_known_feet", "grid_extent_ft", "grid_feet_per_square"),
    setOf("signed_at", "signature_storage_path", "signed_linear_feet", "signed_contract_total"),
    setOf("deposit_amount", "deposit_is_auto"),
    setOf("payment_link_url", "payment_link_amount"),
    setOf("refunded_at", "refund_reason"),
    setOf("final_sign_off_at", "final_sign_off_storage_path"),
    setOf("blocked_at", "blocked_reason", "customer_must_clear"),
    setOf("locate_ticket_no", "locate_called_at", "locate_dig_after", "locate_expires_at"),
    setOf("estimated_duration_hours", "duration_manually_set")
)

/**
 * What choosing a price list writes (JobDetailViewModel.applyTier). A new list
 * brings all of them, even one that happens to match the old figure. Changing
 * one rate by hand brings only itself.
 */
private val COLUMNS_A_TIER_SETS: Set<String> =
    setOf("labor_rate_per_ft", "labor_flat_fee", "markup_percent", "discount_percent")

private fun withTheirGroups(keys: Set<String>): Set<String> =
    keys + COLUMNS_THAT_GO_TOGETHER.filter { group -> group.any { it in keys } }.flatten() +
        (if ("pricing_tier_name" in keys) COLUMNS_A_TIER_SETS else emptySet())

/**
 * Columns a person can empty on the phone. SyncJson leaves a null out, so the
 * server kept the old value and handed it straight back: a drawing's scale
 * stayed on the photo that replaced it, and priced it.
 */
private val COLUMNS_THAT_CAN_BE_CLEARED: Set<String> = setOf(
    "calibration_pixels_per_foot", "calibration_known_feet", "blocked_at", "scheduled_date",
    "locate_called_at", "locate_dig_after", "locate_expires_at",
    // Emptied with the reason: left in the cloud, "customer told" came back
    // with the next pull and stood on the next stop of the same job.
    "customer_notified_at"
)

/**
 * The row an owner's or manager's phone sends for an ordinary edit.
 *
 * It used to be this phone's whole copy, so correcting a phone number put last
 * week's notes, date and crew back over the ones the office had set since. The
 * columns this phone has not touched since it last took the cloud's copy
 * ([base], [snapshotBase]), and which the cloud now holds differently, are left
 * out, so the cloud keeps them. Everything else goes as it always did.
 *
 * Where both changed the same column, the newer edit (this phone's) still
 * wins. A row with no money snapshot yet sends its money as before, unless its
 * figures are known not to be real ([NO_MONEY_HERE]): then none of it goes.
 *
 * @param current this phone's row ([jobSyncSnapshot], [jobMoneySnapshot]).
 * @param ifTaken the row this phone would hold if it took the cloud's copy now.
 *   A gap in the cloud that the merge would fill from here is no difference,
 *   so a signature or a scale the cloud has never had is still sent.
 */
internal fun ownerRowToPush(
    payload: CloudJob,
    job: Job,
    current: JsonObject,
    base: JsonObject?,
    ifTaken: JsonObject
): JsonObject {
    val whole = SyncJson.encodeToJsonElement(CloudJob.serializer(), payload).jsonObject
    val full = if (job.moneyBase == NO_MONEY_HERE) JsonObject(whole.filterKeys { it !in MONEY_KEYS }) else whole
    if (base == null) return full
    val ours = comparableWith(base, current)
    val mine = withTheirGroups(crewChangedKeys(ours, base).orEmpty())
    val theirs = ours.keys.filterTo(HashSet()) { it !in mine && ifTaken[it] != ours[it] }
    // "Unassigned" is a null, and SyncJson drops those: the crew member came
    // straight back with the server's answer.
    val unassigned = if (job.assignedEmployeeId == null && "assigned_employee_sync_id" in base)
        mapOf("assigned_employee_sync_id" to JsonNull) else emptyMap()
    // A picture going up without a scale has none, whatever the cloud holds.
    val newPicture = "survey_storage_path" in crewChangedKeys(ours, base).orEmpty() && "survey_storage_path" in ours
    val cleared = COLUMNS_THAT_CAN_BE_CLEARED
        .filter { it !in ours && (it in base || (newPicture && it.startsWith("calibration_"))) }
        .associateWith { JsonNull }
    // Signed again here, the new drawing not up yet (Job.signedWith): the
    // cloud's drawing is the earlier signature's, and left in place stood
    // under the new date and price on every other phone.
    val signedAgain = if ("signed_at" in crewChangedKeys(ours, base).orEmpty() && "signed_at" in ours &&
        "signature_storage_path" !in ours && "signature_storage_path" in base
    ) mapOf("signature_storage_path" to JsonNull) else emptyMap()
    return JsonObject(full.filterKeys { it !in theirs } + unassigned + cleared + signedAgain)
}

/**
 * [job] as it will read once [row] ([ownerRowToPush]) has landed on [cloud],
 * to work its price out from. A signature taken here that the cloud has not
 * seen brings its own accepted price; the cloud's would be the one before it.
 */
internal fun jobOncePushed(row: JsonObject, job: Job, cloud: CloudJob): Job {
    val landed = SyncJson.decodeFromJsonElement(
        CloudJob.serializer(),
        JsonObject((SyncJson.encodeToJsonElement(CloudJob.serializer(), cloud).jsonObject + row).filterValues { it != JsonNull })
    ).mergeOnto(job)
    val signedHere = job.signedAt != null && landed.signedAt == job.signedAt &&
        CloudTime.parseMillis(cloud.signedAt) != job.signedAt
    return if (signedHere) landed.copy(acceptedTotal = job.acceptedTotal) else landed
}

/**
 * The row this phone holds after pulling a [cloud] copy newer than its own.
 *
 * The cloud's copy used to replace everything, so a note typed or a job
 * finished with no signal was gone if anybody touched any other part of that
 * job before the phone was back online. What was edited here and not sent
 * ([jobHoldsUnpushedEdit], compared with [snapshotBase]) is kept, unless the
 * cloud's value of the same column has changed too: then the newer one, the
 * cloud's, stands. The kept edits leave with the next push: updatedAt is put
 * just past the cloud's clock and the snapshot records what the cloud holds.
 *
 * @param snapshotOf [jobSyncSnapshot] with this pass's id mappings.
 * @param withRefs the cloud's employee and manufacturer as this phone's ids.
 */
internal fun pulledKeepingEdits(
    cloud: CloudJob,
    local: Job,
    keepMoney: Boolean,
    snapshotOf: (Job) -> JsonObject,
    withRefs: (CloudJob, Job) -> Job
): Job {
    val taken = withRefs(cloud, cloud.mergeOnto(local, keepMoney))
    val takenSnapshot = snapshotOf(taken)
    val adopted = taken.withSnapshot(takenSnapshot, keepMoney)
    val base = snapshotBase(local) ?: return adopted
    if (!com.fenceestimator.app.data.jobHoldsUnpushedEdit(local)) return adopted

    val ours = comparableWith(base, snapshotOf(local))
    // What the cloud itself says, with no gap filled from this phone. A gap
    // the merge fills from here is not a change somebody made there.
    val theirs = comparableWith(base, snapshotOf(withRefs(cloud, cloud.toLocalJob())))
    val changedThere = withTheirGroups(
        crewChangedKeys(theirs, base).orEmpty().filterTo(HashSet()) { takenSnapshot[it] == theirs[it] }
    )
    val kept = withTheirGroups(crewChangedKeys(ours, base).orEmpty())
        .filterTo(HashSet()) { it !in changedThere && ours[it] != theirs[it] }
    if (kept.isEmpty()) return adopted

    val row = SyncJson.encodeToJsonElement(CloudJob.serializer(), cloud).jsonObject
    val merged = SyncJson.decodeFromJsonElement(
        CloudJob.serializer(), JsonObject(row.filterKeys { it !in kept } + ours.filterKeys { it in kept })
    )
    val job = withRefs(merged, merged.mergeOnto(local, keepMoney))
    val cloudHolds = JsonObject(takenSnapshot.filterKeys { it !in kept } + theirs.filterKeys { it in kept })
    return job.withSnapshot(cloudHolds, keepMoney).copy(
        // The price that was signed goes with the signature.
        signedContractTotal = if ("signed_at" in kept) local.signedContractTotal else job.signedContractTotal,
        acceptedTotal = if ("signed_at" in kept) local.acceptedTotal ?: job.acceptedTotal else job.acceptedTotal,
        updatedAt = cloud.updatedAtMillis() + 1,
        lastSyncedAt = cloud.updatedAtMillis()
    )
}

/**
 * What a crew phone changed on a job without an earlier snapshot to compare
 * with -- a job pulled before this build -- is judged on these alone: the
 * text fields the old, editable Customer card and HOA and permit section let
 * crew type into, which crew_save_job now drops. Anything else a phone that
 * old changed went up with the allowlist.
 */
internal val CREW_UPGRADE_TEXT_KEYS: Set<String> = setOf(
    "customer_name", "address", "phone", "email", "notes", "referral_source",
    "hoa_name", "hoa_email", "hoa_approval_status", "permit_number", "permit_status"
)

/**
 * The edits a crew push could not carry, as column to the value this phone
 * had, for a note to the office ([FieldChange], isRequest).
 *
 * @param current this phone's row as pushed ([jobSyncSnapshot]).
 * @param base the snapshot it was diffed against, or null (see [CREW_UPGRADE_TEXT_KEYS]).
 * @param returned the row as the server holds it now, as adopted.
 * @param sent the keys crew_save_job was given.
 * @return only columns the server does not already hold at this phone's
 *   value -- the office typing the same thing is not news -- in column order.
 */
internal fun unsentCrewEdits(
    current: JsonObject,
    base: JsonObject?,
    returned: JsonObject,
    sent: Set<String>
): Map<String, String> {
    val candidates = if (base != null) crewChangedKeys(current, base).orEmpty() else CREW_UPGRADE_TEXT_KEYS
    return candidates
        .filter { it !in sent && it !in SNAPSHOT_SKIPPED_KEYS && current[it] != returned[it] }
        .sorted()
        .associateWith { key -> displayValue(current[key]) }
}

/**
 * The columns worth telling somebody about when two people set them
 * differently: what a person typed or decided. A photo path or a coordinate
 * would say nothing to the reader.
 */
internal val CLASH_COLUMNS: List<String> = listOf(
    "customer_name", "address", "phone", "second_phone", "email", "site_access", "notes", "referral_source",
    "status", "lost_reason", "scheduled_date", "assigned_employee_sync_id", "estimated_duration_hours",
    "hoa_name", "hoa_email", "hoa_approval_status", "permit_number", "permit_status",
    "markup_percent", "discount_percent", "tax_rate_percent",
    "labor_rate_per_ft", "labor_flat_fee", "minimum_job_charge", "gate_rate_per_ft", "deposit_amount"
)

/**
 * What one side changed that did not survive because the other side changed it
 * too, as column to the value that was lost.
 *
 * A money column is named and its value is null: the note this becomes is
 * readable by the whole crew (field_changes_select).
 *
 * @param base what both started from ([snapshotBase]); null means nobody can tell.
 * @param lost the row of the side that gave way.
 * @param stands the row as it is afterwards.
 */
internal fun lostInClash(base: JsonObject?, lost: JsonObject, stands: JsonObject): Map<String, String?> {
    if (base == null) return emptyMap()
    fun JsonObject.at(key: String): JsonElement? = this[key].takeIf { it != JsonNull }
    fun JsonObject.word(key: String): String? = (at(key) as? JsonPrimitive)?.content
    // Nobody's decision: the app worked the figure out, or the job simply got further.
    fun nobodysChoice(key: String): Boolean = when (key) {
        "deposit_amount" -> lost.word("deposit_is_auto") == "true"
        "estimated_duration_hours" -> lost.word("duration_manually_set") == "false"
        "status" -> STATUS_STEPS.indexOf(lost.word("status")) in 0..STATUS_STEPS.indexOf(stands.word("status"))
        else -> false
    }
    return CLASH_COLUMNS.filter { key ->
        // A rate missing from a row was not looked at, which is no change.
        val known = key !in MONEY_KEYS || (key in base && key in lost && key in stands)
        known && lost.at(key) != base.at(key) && stands.at(key) != lost.at(key) && !nobodysChoice(key)
    }.associateWith { key -> if (key in MONEY_KEYS) null else displayValue(lost[key]) }
}

/** The order a job moves through. A refusal is not a step on the way. */
private val STATUS_STEPS = listOf("DRAFT", "SENT", "ACCEPTED", "COMPLETED")

/** The note for [lost] ([lostInClash]) on job [jobId], or null when nothing was lost. A report, not a request: nobody is waiting. */
internal fun clashNoteFor(jobId: Long, lost: Map<String, String?>, note: ClashNote): FieldChange? {
    if (lost.isEmpty()) return null
    return FieldChange(
        jobId = jobId,
        summary = note.summary(lost.keys.map(note.label)),
        detail = lost.entries.mapNotNull { (column, raw) ->
            raw?.let { note.value(column, it) }?.let { note.label(column) + ": " + it }
        }.joinToString(" · "),
        changedBy = note.by,
        changedByRole = note.role
    )
}

/** A JSON value as a person reads it: the text of a string, a dash for nothing at all. */
private fun displayValue(value: JsonElement?): String = when (value) {
    null, JsonNull -> "—"
    is JsonPrimitive -> value.content.ifBlank { "—" }
    else -> value.toString()
}

/**
 * What the job row on this phone should become once [pushed] has been written
 * to the cloud and the cloud has handed back [returned] -- or null when the
 * returned row carries no readable clock and nothing can be vouched for.
 *
 * @param pushed the copy that was serialized and sent.
 * @param current the row as it is now, re-read inside the same transaction.
 *
 * Nothing edited since the push was built ([current]'s updatedAt still equals
 * [pushed]'s): the returned row is merged on, exactly as a pull would merge it
 * (mergeOnto), so both clocks take the server's updated_at and every value a
 * trigger changed comes down with it. That is what lets collectJobChildRows see
 * "not newer in the cloud" and push this job's line items in the same pass,
 * instead of pulling older ones over them. See JobSync.adoptPushedRow.
 *
 * Edited while the push was in flight: that edit has not been sent, so it must
 * neither be overwritten nor vouched for. Nothing from [returned] is taken;
 * lastSyncedAt records only what was actually pushed (jobHoldsUnpushedEdit
 * stays true), and updatedAt is kept strictly newer than the server's clock,
 * so the next pass pushes the edit rather than pulling the cloud's copy over
 * it -- a device clock running behind the server would otherwise let the pull
 * win.
 *
 * Pure, so the rule is held to a test without Room or a network.
 */
internal fun jobAfterPush(pushed: Job, current: Job, returned: CloudJob, keepMoney: Boolean): Job? {
    val serverClock = returned.updatedAtMillis()
    if (serverClock <= 0L) return null
    return if (current.updatedAt == pushed.updatedAt) {
        returned.mergeOnto(current, keepMoney)
    } else {
        current.copy(
            updatedAt = maxOf(current.updatedAt, serverClock + 1),
            lastSyncedAt = pushed.updatedAt
        )
    }
}

/**
 * The accepted_total the pull should write onto the phone, or null to leave
 * it alone. Only a real figure from the cloud that differs from the phone's:
 * a null there means "not stamped" (or a database without the column yet),
 * never "the customer un-accepted", and must not erase a figure a drawn
 * signature froze on this phone before its push has landed.
 */
internal fun acceptedTotalToAdopt(local: Double?, cloud: Double?): Double? {
    if (cloud == null) return null
    if (local != null && kotlin.math.abs(local - cloud) <= 0.005) return null
    return cloud
}

/**
 * The same for a whole job, and null while [local] holds an edit the cloud has
 * not got: a price just signed here, on a job the server refused this pass
 * ([JobRefusals]) or signed while the pass ran, must not go back to the old one.
 */
internal fun acceptedTotalToAdopt(local: Job, cloud: CloudJob): Double? =
    if (com.fenceestimator.app.data.jobHoldsUnpushedEdit(local)) null
    else acceptedTotalToAdopt(local.acceptedTotal, cloud.acceptedTotal)

/**
 * [says] with the person and supplier the cloud itself names. One this phone
 * has not pulled yet maps to nobody here, so the row read as if the office had
 * changed nothing, and the next edit put the old person back on the job.
 */
internal fun withCloudIds(says: JsonObject, cloud: CloudJob): JsonObject = JsonObject(
    says + listOfNotNull(
        cloud.assignedEmployeeSyncId?.let { "assigned_employee_sync_id" to JsonPrimitive(it) },
        cloud.preferredManufacturerSyncId?.let { "preferred_manufacturer_sync_id" to JsonPrimitive(it) }
    )
)

/**
 * [local] with the person and supplier of [mapped], once this phone knows them,
 * or null when nothing differs or something here is still unsent.
 */
internal fun refsToAdopt(local: Job, mapped: Job, cloud: CloudJob): Job? {
    if (com.fenceestimator.app.data.jobHoldsUnpushedEdit(local)) return null
    val person = if (cloud.assignedEmployeeSyncId == null) local.assignedEmployeeId else mapped.assignedEmployeeId
    val supplier = if (cloud.preferredManufacturerSyncId == null) local.preferredManufacturerId else mapped.preferredManufacturerId
    if (local.assignedEmployeeId == person && local.preferredManufacturerId == supplier) return null
    return local.copy(
        assignedEmployeeId = person,
        preferredManufacturerId = supplier,
        crewBase = decodeSnapshot(local.crewBase)?.let { encodeSnapshot(withCloudIds(it, cloud)) }
    )
}

/**
 * [local] with the cloud's figure for what a cancellation kept and its date
 * for the materials order, or null when the phone already has both. No edit
 * clock moves: only the server writes these.
 *
 * And the first word of a server that keeps [Job.siteAccess] (r118) or
 * [Job.lostReason] (r119): adding the columns moved no job's clock, so nothing else would fetch them.
 */
internal fun officeFactsToAdopt(local: Job, cloud: CloudJob): Job? {
    val ordered = CloudTime.parseMillis(cloud.materialsOrderedAt)
    val heard = withFirstWord(local, cloud)
    if (heard == local && local.cancellationRetained == cloud.cancellationRetained && local.materialsOrderedAt == ordered) return null
    return heard.copy(cancellationRetained = cloud.cancellationRetained, materialsOrderedAt = ordered)
}

/**
 * What the cloud says about [local] that moved no clock, or null for nothing new.
 *
 * A phone that may not see money reads the crew's view, which has neither what
 * a cancellation kept nor everybody's references, so from there only the gate
 * code and second phone are taken. Without that, a code typed in the office
 * before the crew's phone had this version never reached the people at the gate.
 * Who priced the job is money too, and stays with [withPricedBy].
 *
 * @param named [local] with the cloud's person and supplier as this phone's ids.
 */
internal fun quietFactsToAdopt(local: Job, cloud: CloudJob, scope: MoneyScope, named: () -> Job): Job? {
    if (scope != MoneyScope.ALLOWED) return withFirstWord(local, cloud).takeIf { it != local }
    val priced = withPricedBy(local, cloud)
    val facts = officeFactsToAdopt(priced, cloud) ?: priced.takeIf { it != local }
    return refsToAdopt(facts ?: local, named(), cloud) ?: facts
}

/**
 * [local] with who priced the job last, as the cloud has it. priced_by is on
 * touch_updated_at's quiet list: without this a job the office priced again,
 * or this phone did, kept the old answer here and [officePriceHold] spoke, or
 * kept silent, by it. A blank is "nobody noted", as in mergeOnto.
 */
private fun withPricedBy(local: Job, cloud: CloudJob): Job = local.copy(
    pricedBy = cloud.pricedBy?.ifBlank { null } ?: local.pricedBy,
    pricedAt = CloudTime.parseMillis(cloud.pricedAt) ?: local.pricedAt,
    pricingEngineVersion = cloud.pricingEngineVersion?.ifBlank { null } ?: local.pricingEngineVersion,
)

/**
 * [local] with the cloud's newer texts (r118, r119) where this phone has never
 * had them. They go into the snapshot too, or what is typed next would read as
 * changed on both sides and the cloud's blank would win.
 */
private fun withFirstWord(local: Job, cloud: CloudJob): Job {
    val news = buildMap {
        if (local.siteAccess == null) cloud.siteAccess?.let { put("site_access", JsonPrimitive(it)) }
        if (local.secondPhone == null) cloud.secondPhone?.let { put("second_phone", JsonPrimitive(it)) }
        if (local.lostReason == null) cloud.lostReason?.let { put("lost_reason", JsonPrimitive(it)) }
    }
    if (news.isEmpty()) return local
    return local.copy(
        siteAccess = local.siteAccess ?: cloud.siteAccess,
        secondPhone = local.secondPhone ?: cloud.secondPhone,
        lostReason = local.lostReason ?: cloud.lostReason,
        crewBase = decodeSnapshot(local.crewBase)?.let { encodeSnapshot(JsonObject(it + news)) } ?: local.crewBase
    )
}

/**
 * The office priced the job with an engine newer than this app's, so the sync
 * sends no total worked out here.
 */
internal fun officePriceStands(
    pricedBy: String, engine: String, ours: String = EstimateEngine.PRICING_ENGINE_VERSION
): Boolean = pricedBy == "OFFICE" && engine.isNotBlank() && engineVersionIsNewer(engine, ours)

/** Why a total worked out on this phone does not become the customer's price. */
internal enum class OfficePriceHold { NONE, QUOTE_SENT, NEWER_APP }

/**
 * The two cases in which the sync above keeps the office's total on a job the
 * customer has not accepted, for the estimate screen to say: an edit that
 * never reached the customer's quote used to go unsaid. A sent quote comes
 * first, because updating the app does not change that one.
 */
internal fun officePriceHold(
    pricedBy: String, engine: String, quoteSent: Boolean, ours: String = EstimateEngine.PRICING_ENGINE_VERSION
): OfficePriceHold = when {
    pricedBy != "OFFICE" -> OfficePriceHold.NONE
    quoteSent -> OfficePriceHold.QUOTE_SENT
    officePriceStands(pricedBy, engine, ours) -> OfficePriceHold.NEWER_APP
    else -> OfficePriceHold.NONE
}

/**
 * "2026.09.10" is newer than "2026.09.9", which a string comparison denies
 * the moment a patch number reaches two digits. Compared component by
 * component as integers; a missing component counts as zero, and anything
 * that is not a number sorts as zero rather than throwing on a phone.
 */
internal fun engineVersionIsNewer(candidate: String, baseline: String): Boolean {
    val a = candidate.trim().split('.').map { it.toIntOrNull() ?: 0 }
    val b = baseline.trim().split('.').map { it.toIntOrNull() ?: 0 }
    for (i in 0 until maxOf(a.size, b.size)) {
        val x = a.getOrElse(i) { 0 }
        val y = b.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    return false
}
