package com.fenceestimator.app.cloud

import com.fenceestimator.app.R
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * CANCELLING A JOB FROM THE PHONE, and what it costs to do so.
 *
 * The rule is supabase_r45_job_cancellation.sql and it lives in the database:
 * $1 a foot on every cancellation for the work that will not happen, plus the
 * material when it was ordered, and a refund that is never negative. NOTHING
 * HERE COMPUTES ANY OF IT. The figures are read from
 * `job_cancellation_terms`, the same function the office reads, so the two
 * halves cannot come to different answers about what a cancellation costs.
 *
 * THROUGH THE SERVER, NOT THE ENTITY PUSH. [Job.cancelledAt] and its two
 * companions are read-only on the phone -- `toCloud` leaves them out on
 * purpose -- so a handset that has only ever read them cannot send a stale
 * copy back over a cancellation made in the office. That means the phone's own
 * cancel has to write where the office writes, which is here, and then let the
 * next pull bring the result home.
 *
 * Every call is the caller's OWN session: RLS and company_allowed hold exactly
 * as they do for any other request this app makes, and
 * `job_cancellation_terms` is additionally scoped by money_scope_company_id(),
 * so a crew account gets NO ROW rather than a row of zeroes. That distinction
 * is kept all the way to the screen: [Terms] is null for "you cannot see this
 * job's money", which is not the same answer as "nothing is kept", and showing
 * a zero would be a lie that costs the owner.
 */
object CancellationApi {

    @Serializable
    private data class Touched(@SerialName("sync_id") val syncId: String = "")

    /** What a cancellation keeps and what goes back, straight from r45. */
    @Serializable
    data class Terms(
        @SerialName("materials_ordered") val materialsOrdered: Boolean = false,
        @SerialName("material_quoted") val materialQuoted: Double = 0.0,
        @SerialName("material_cost") val materialCost: Double = 0.0,
        val feet: Double = 0.0,
        val inconvenience: Double = 0.0,
        val retained: Double = 0.0,
        val paid: Double = 0.0,
        @SerialName("refund_due") val refundDue: Double = 0.0,
        /**
         * True while the customer is still inside the three business days the
         * contract gives them, in which case r61 has already set [retained] and
         * [inconvenience] to zero and [refundDue] to the whole of [paid].
         *
         * Read ONLY to explain those figures on screen. The window is computed
         * server-side (`cooling_off_deadline`), like every other number here --
         * a phone that worked out its own three days would disagree with the
         * office the first time a holiday fell in between.
         *
         * Defaulted false, so a server that has not had r61 applied decodes
         * exactly as before and the dialog says nothing extra.
         */
        @SerialName("within_cooling_off") val withinCoolingOff: Boolean = false,
        /**
         * When that window shuts, as the server computed it. Null before r61,
         * and null for a job with no signature on record -- there is nothing to
         * be within three days OF.
         */
        @SerialName("cooling_off_ends_at") val coolingOffEndsAt: String? = null,
    )

    sealed interface TermsResult {
        data class Ok(val terms: Terms) : TermsResult

        /**
         * The function answered, with no row. That is the SEE_MONEY gate, not
         * an error and not a zero: this account may not see this job's money.
         */
        data object NotVisible : TermsResult

        /** Could not ask at all -- no signal, refused, or the server is unwell. */
        data class Failed(val message: String?) : TermsResult
    }

    /**
     * What cancelling this job would keep and refund, or why that cannot be
     * said. Reads only; nothing is written and nothing is cancelled.
     */
    suspend fun terms(jobSyncId: String): TermsResult = withContext(Dispatchers.IO) {
        if (jobSyncId.isBlank()) return@withContext TermsResult.Failed(null)
        runCatching {
            SupabaseModule.client.postgrest
                .rpc("job_cancellation_terms", buildJsonObject { put("jsync", jobSyncId) })
                .decodeList<Terms>()
        }.fold(
            onSuccess = { rows ->
                // A set-returning function answers a LIST. Empty is the gate,
                // and it must not be read as a Terms() full of zeroes.
                rows.firstOrNull()?.let { TermsResult.Ok(it) } ?: TermsResult.NotVisible
            },
            onFailure = { TermsResult.Failed(shownError(it, "")) },
        )
    }

    /** A customer's own request to cancel, made on their quote page and still waiting (r84). */
    @Serializable
    data class CustomerRequest(
        @SerialName("asked_at") val askedAt: String,
        val reason: String? = null,
        @SerialName("phone_checked") val phoneChecked: Boolean = false,
    )

    /**
     * The request waiting on this job, or null. Null also when it could not be
     * asked, or this account may not see it (EDIT_JOBS): the screen then says
     * nothing, and never that nobody asked.
     */
    suspend fun customerRequest(companyId: String, jobSyncId: String): CustomerRequest? = withContext(Dispatchers.IO) {
        if (companyId.isBlank() || jobSyncId.isBlank() || !SupabaseModule.hasLiveSession()) return@withContext null
        try {
            SupabaseModule.client.postgrest.from("job_cancel_requests")
                .select(Columns.list("asked_at", "reason", "phone_checked")) {
                    filter {
                        eq("company_id", companyId)
                        eq("job_sync_id", jobSyncId)
                        exact("resolved_at", null)
                    }
                }
                .decodeList<CustomerRequest>().firstOrNull()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    /** The reasons to pick from, the office's own list (dashboard.html CANCEL_CODES); r89 checks them. */
    val CODES: List<Pair<String, Int>> = listOf(
        "PRICE" to R.string.jd_cancel_why_price,
        "CANT_AFFORD" to R.string.jd_cancel_why_cant_afford,
        "CHOSE_OTHER" to R.string.jd_cancel_why_chose_other,
        "CHANGED_MIND" to R.string.jd_cancel_why_changed_mind,
        "HOA_PERMIT" to R.string.jd_cancel_why_hoa_permit,
        "TIMING" to R.string.jd_cancel_why_timing,
        "MOVING" to R.string.jd_cancel_why_moving,
        "WE_CANNOT" to R.string.jd_cancel_why_we_cannot,
        "DUPLICATE" to R.string.jd_cancel_why_duplicate,
        "OTHER" to R.string.jd_cancel_why_other,
    )

    sealed interface CancelResult {
        data object Ok : CancelResult

        /** The server refused, or could not be reached. */
        data class Failed(val message: String?) : CancelResult
    }

    /**
     * Marks the job cancelled, now.
     *
     * The STATUS IS NOT TOUCHED, which is r45's decision and the reason these
     * are columns at all: an older build reads an unknown status as DRAFT and
     * would push that back, undoing the cancellation. A date cannot be undone
     * by a build that has never heard of it.
     *
     * cancelled_by is left to the server's own `auth.uid()` default rather
     * than sent from here, so the record names whoever's session actually made
     * the request and cannot be dressed up as somebody else.
     */
    suspend fun cancel(companyId: String, jobSyncId: String, code: String, reason: String): CancelResult =
        withContext(Dispatchers.IO) {
            if (companyId.isBlank() || jobSyncId.isBlank()) return@withContext CancelResult.Failed(null)
            runCatching {
                SupabaseModule.client.postgrest.from("jobs").update(
                    buildJsonObject {
                        put("cancelled_at", CloudTime.format(System.currentTimeMillis()))
                        // Blank means "none given", stored as a blank rather
                        // than a null so the column reads the same way the
                        // phone's own String does.
                        put("cancellation_reason", reason.trim())
                        put("cancellation_code", code)
                    }
                ) {
                    select(Columns.list("sync_id"))
                    filter {
                        eq("company_id", companyId)
                        eq("sync_id", jobSyncId)
                    }
                }.decodeList<Touched>()
            }.fold(
                // No row and no error is how the server says "not yours to
                // change" or "never heard of it". The customer was about to be
                // written to on the strength of it.
                onSuccess = { if (it.isEmpty()) CancelResult.Failed(null) else CancelResult.Ok },
                onFailure = { CancelResult.Failed(shownError(it, "")) },
            )
        }

    /**
     * Brings a cancelled job back: supabase_r89's uncancel_job, the same call
     * the office makes. It checks EDIT_JOBS and SEE_MONEY itself, moves no
     * money and changes no status or price. Like [cancel], the next pull is
     * what brings the result home.
     */
    suspend fun uncancel(jobSyncId: String): CancelResult = withContext(Dispatchers.IO) {
        if (jobSyncId.isBlank()) return@withContext CancelResult.Failed(null)
        runCatching {
            SupabaseModule.client.postgrest
                .rpc("uncancel_job", buildJsonObject { put("jsync", jobSyncId) })
        }.fold(
            onSuccess = { CancelResult.Ok },
            onFailure = { CancelResult.Failed(shownError(it, "")) },
        )
    }
}
