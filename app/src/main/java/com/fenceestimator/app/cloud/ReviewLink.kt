package com.fenceestimator.app.cloud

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
    private data class Row(@SerialName("review_url") val reviewUrl: String? = null)

    /** Company to link, while the app runs, so the next customer can be asked without signal. */
    @Volatile private var known: Pair<String, String>? = null

    fun remembered(companyId: String?): String = known?.takeIf { it.first == companyId }?.second.orEmpty()

    /** The office's link; "" when there is none or it could not be asked. */
    suspend fun fetch(companyId: String?): String {
        if (companyId == null || !SupabaseModule.isConfigured || !SupabaseModule.hasLiveSession()) return remembered(companyId)
        return try {
            val link = withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.from("follow_up_settings")
                    .select(Columns.list("review_url")) { filter { eq("company_id", companyId) } }
                    .decodeList<Row>()
            }.firstOrNull()?.reviewUrl.orEmpty().trim()
            known = companyId to link
            link
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            remembered(companyId)
        }
    }
}

private val WEB_ADDRESS = Regex("""https?://[^\s<>"]+""", RegexOption.IGNORE_CASE)

internal fun hasWebAddress(text: String): Boolean = WEB_ADDRESS.containsMatchIn(text)

/** The office's link first; else one somebody typed into the review wording in Settings. */
internal fun reviewLinkFor(office: String, savedWording: String): String =
    office.trim().takeIf(::hasWebAddress)
        ?: WEB_ADDRESS.find(savedWording)?.value?.trimEnd('.', ',', ')', '!', ';').orEmpty()
