package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Where a customer is sent to leave a review.
 *
 * The office keeps it (Automation, "Review link"), and the automatic request
 * has always used it. The one written on the phone looked for it in the review
 * wording in Settings, where nobody had reason to put it, and went out asking
 * for a review with nowhere to leave one.
 */
object ReviewLink {
    @Serializable
    private data class Row(
        @SerialName("review_url") val reviewUrl: String? = null,
        val enabled: Boolean? = null,
        @SerialName("job_done_review_enabled") val reviewEnabled: Boolean? = null,
        @SerialName("job_done_review_days") val reviewDays: Int? = null,
    )

    /** Company to settings, while the app runs, so the next customer can be asked without signal. */
    @Volatile private var known: Pair<String, ReviewSettings>? = null

    fun remembered(companyId: String?): String = rememberedSettings(companyId)?.link.orEmpty()

    /** What the office last said about review requests; null if never asked this run. */
    fun rememberedSettings(companyId: String?): ReviewSettings? =
        known?.takeIf { it.first == companyId }?.second

    /** The office's link; "" when there is none or it could not be asked. */
    suspend fun fetch(companyId: String?): String = fetchSettings(companyId)?.link.orEmpty()

    /**
     * The office's review settings (the same follow_up_settings row every
     * member may read), or what was remembered when it could not be asked.
     * Null when nothing is known: signed out, the guest demo, or never read.
     */
    suspend fun fetchSettings(companyId: String?): ReviewSettings? {
        if (companyId == null || !SupabaseModule.isConfigured || !SupabaseModule.hasLiveSession()) {
            return rememberedSettings(companyId)
        }
        return try {
            val row = withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.from("follow_up_settings")
                    .select(Columns.list("review_url", "enabled", "job_done_review_enabled", "job_done_review_days")) {
                        filter { eq("company_id", companyId) }
                    }
                    .decodeList<Row>()
            }.firstOrNull()
            val settings = ReviewSettings(
                link = row?.reviewUrl.orEmpty().trim(),
                autoOn = row?.enabled == true && row.reviewEnabled == true,
                afterDays = row?.reviewDays ?: DEFAULT_REVIEW_DAYS,
            )
            known = companyId to settings
            settings
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            rememberedSettings(companyId)
        }
    }

    /** send-follow-ups' own default (follow-up-logic.ts DEFAULT_SETTINGS). */
    const val DEFAULT_REVIEW_DAYS = 3
}

/**
 * The office's automatic review request, as far as the phone can see it.
 * [autoOn] is the master switch AND the review switch; the link is checked
 * separately, as send-follow-ups does.
 */
data class ReviewSettings(val link: String, val autoOn: Boolean, val afterDays: Int)

/**
 * What the job's review card should say (product plan R1).
 *
 * [Sent]: the automatic request went (the server's stamp). [GoesOn]: it will
 * go by itself on or after [GoesOn.at]. [AfterFinish]: it will go by itself
 * once the job has been finished [AfterFinish.days] days. [ByHand]: nothing
 * will go by itself, so the hand-written request is the way to ask.
 */
sealed interface ReviewAsk {
    data class Sent(val at: Long) : ReviewAsk
    data class GoesOn(val at: Long) : ReviewAsk
    data class AfterFinish(val days: Int) : ReviewAsk
    object ByHand : ReviewAsk
}

private const val DAY_MS = 86_400_000L

/**
 * send-follow-ups' REVIEW_MAX_AGE_DAYS: a job finished longer ago than this is
 * never asked automatically.
 */
internal const val REVIEW_MAX_AGE_DAYS = 30

/**
 * Whether the automatic review request will ask this customer, read the way
 * send-follow-ups' dueFollowUp() decides it, from what the phone holds.
 *
 * Says ByHand whenever the server would not send: switches off, no link, no
 * email on the job, cancelled or declined, finished too long ago, a wait
 * longer than that window, or a finished job with no completion stamp (jobs
 * finished before r47; one finished here carries this phone's stamp until the
 * sync brings the server's, see finishStamp). What the phone cannot see (the customer opted out,
 * the daily cap, quiet hours) can only make it later or not at all, which is
 * why the card keeps the hand-written request one tap away.
 */
internal fun reviewAsk(job: Job, settings: ReviewSettings?, now: Long): ReviewAsk {
    job.reviewEmailSentAt?.let { return ReviewAsk.Sent(it) }
    if (settings == null || !settings.autoOn || settings.link.isBlank()) return ReviewAsk.ByHand
    if (settings.afterDays !in 0..REVIEW_MAX_AGE_DAYS) return ReviewAsk.ByHand
    if (job.email.isBlank() || job.cancelledAt != null || job.status == JobStatus.DECLINED) return ReviewAsk.ByHand
    // Asked before the status: a job reopened keeps its FIRST finish (r47), so
    // one first finished outside the window is never asked, finished again or not.
    val done = job.completedAt
    if (done != null && now - done > REVIEW_MAX_AGE_DAYS * DAY_MS) return ReviewAsk.ByHand
    if (job.status != JobStatus.COMPLETED) return ReviewAsk.AfterFinish(settings.afterDays)
    if (done == null) return ReviewAsk.ByHand
    return ReviewAsk.GoesOn(done + settings.afterDays * DAY_MS)
}

private val WEB_ADDRESS = Regex("""https?://[^\s<>"]+""", RegexOption.IGNORE_CASE)

internal fun hasWebAddress(text: String): Boolean = WEB_ADDRESS.containsMatchIn(text)

/** The office's link first; else one somebody typed into the review wording in Settings. */
internal fun reviewLinkFor(office: String, savedWording: String): String =
    office.trim().takeIf(::hasWebAddress)
        ?: WEB_ADDRESS.find(savedWording)?.value?.trimEnd('.', ',', ')', '!', ';').orEmpty()
