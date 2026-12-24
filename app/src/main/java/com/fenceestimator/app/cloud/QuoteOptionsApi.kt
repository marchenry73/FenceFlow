package com.fenceestimator.app.cloud

import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import io.github.jan.supabase.postgrest.query.Order
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * GOOD / BETTER / BEST, READ ON THE PHONE (plan item A4, piece 3).
 *
 * An option is a real job sharing `jobs.option_group` with the others
 * (supabase_r123_quote_options.sql); the office groups them and names them
 * (website/js/lib/job-options.mjs), the customer's quote page lists them
 * (quote-view readOptions). The phone only READS the two columns, by their own
 * request when a job opens, the way the office does: they are not in the
 * phone's database or in [CloudJob], so no push can ever send a stale label or
 * group back over the office's, and no migration is needed.
 *
 * Read-only, and it never throws. No group shows nothing, exactly as before
 * options existed; no session or a refused read changes nothing on screen.
 */
object QuoteOptionsApi {

    /** One job of a group, with what [com.fenceestimator.app.ui.jobs.QuoteOptions] needs to judge it. */
    @Serializable
    data class OptionRow(
        @SerialName("sync_id") val syncId: String,
        @SerialName("option_label") val label: String? = null,
        val status: String? = null,
        @SerialName("quote_approved_at") val approvedAt: String? = null,
        @SerialName("signed_at") val signedAt: String? = null,
        @SerialName("reapproval_required_at") val reapprovalRequiredAt: String? = null,
        @SerialName("created_at") val createdAt: String? = null,
    )

    /** This job's own row, read with its group so the cap below can never leave it out. */
    @Serializable
    internal data class OwnRow(
        @SerialName("option_group") val group: String? = null,
        @SerialName("sync_id") val syncId: String,
        @SerialName("option_label") val label: String? = null,
        val status: String? = null,
        @SerialName("quote_approved_at") val approvedAt: String? = null,
        @SerialName("signed_at") val signedAt: String? = null,
        @SerialName("reapproval_required_at") val reapprovalRequiredAt: String? = null,
        @SerialName("created_at") val createdAt: String? = null,
        @SerialName("deleted_at") val deletedAt: String? = null,
        @SerialName("cancelled_at") val cancelledAt: String? = null,
    ) {
        fun asOption() = OptionRow(syncId, label, status, approvedAt, signedAt, reapprovalRequiredAt, createdAt)
    }

    /**
     * The group as read (oldest first, at most [MAX_OPTIONS]) with this job's own
     * row put in when the cap left it out, the way quote-view lists it: not when
     * it is deleted or cancelled. The fresher own row wins over the group's copy.
     */
    internal fun withOwnRow(own: OwnRow, rows: List<OptionRow>): List<OptionRow> {
        val rest = rows.filter { it.syncId != own.syncId }
        return if (own.deletedAt != null || own.cancelledAt != null) rest else rest + own.asOption()
    }

    /** More than any real Good / Better / Best; the read is capped at this many rows. */
    const val MAX_OPTIONS = 25

    private val ROW_COLUMNS = arrayOf(
        "sync_id", "option_label", "status", "quote_approved_at", "signed_at", "reapproval_required_at", "created_at",
    )

    /**
     * Every job of this job's group the caller may read, this one included:
     * not deleted, not cancelled (quote-view's own list). Null when the job is
     * Empty when the job is in no group; null when nothing could be read
     * (the screen then keeps what it showed: a warning must not vanish with
     * the signal).
     */
    suspend fun group(companyId: String, jobSyncId: String): List<OptionRow>? = withContext(Dispatchers.IO) {
        if (companyId.isBlank() || jobSyncId.isBlank() || !SupabaseModule.hasLiveSession()) return@withContext null
        try {
            val own = SupabaseModule.client.postgrest.from("jobs")
                .select(Columns.list("option_group", *ROW_COLUMNS, "deleted_at", "cancelled_at")) {
                    filter {
                        eq("company_id", companyId)
                        eq("sync_id", jobSyncId)
                    }
                }
                .decodeList<OwnRow>().firstOrNull()
                ?: return@withContext emptyList()
            val group = own.group
            if (group.isNullOrBlank()) return@withContext emptyList()
            val rows = SupabaseModule.client.postgrest.from("jobs")
                .select(Columns.list(*ROW_COLUMNS)) {
                    filter {
                        eq("company_id", companyId)
                        eq("option_group", group)
                        exact("deleted_at", null)
                        exact("cancelled_at", null)
                    }
                    // A quote has a handful of options; the cap keeps a
                    // mis-grouped company from pulling its whole job list.
                    // Oldest first, so the same options are read every time.
                    order("created_at", Order.ASCENDING)
                    limit(MAX_OPTIONS.toLong())
                }
                .decodeList<OptionRow>()
            withOwnRow(own, rows)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }
}
