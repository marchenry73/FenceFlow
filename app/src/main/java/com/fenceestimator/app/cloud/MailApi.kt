package com.fenceestimator.app.cloud

import com.fenceestimator.app.BuildConfig
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.exceptions.RestException
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import io.github.jan.supabase.postgrest.query.Order
import io.github.jan.supabase.storage.storage
import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** One conversation, as mail_list_threads2 returns it. */
@Serializable
data class MailThread(
    val id: String = "",
    val subject: String = "",
    @SerialName("last_message_at") val lastMessageAt: String = "",
    @SerialName("message_count") val messageCount: Int = 0,
    @SerialName("unread_count") val unreadCount: Int = 0,
    @SerialName("has_attachments") val hasAttachments: Boolean = false,
    val snippet: String = "",
    val participants: List<String> = emptyList(),
    @SerialName("latest_from_name") val fromName: String = "",
    @SerialName("latest_from_address") val fromAddress: String = "",
    @SerialName("is_starred") val isStarred: Boolean = false,
    @SerialName("archived_at") val archivedAt: String? = null,
    @SerialName("trashed_at") val trashedAt: String? = null
)

/** What the reader needs about the conversation itself. */
@Serializable
data class MailThreadMeta(
    val id: String = "",
    val subject: String = "",
    @SerialName("is_starred") val isStarred: Boolean = false,
    @SerialName("archived_at") val archivedAt: String? = null,
    @SerialName("trashed_at") val trashedAt: String? = null
)

@Serializable
data class MailThreadJob(@SerialName("job_sync_id") val jobSyncId: String = "")

/** One email. Its words are not here: they come from [MailApi.open]. */
@Serializable
data class MailMessage(
    val id: String = "",
    @SerialName("account_id") val accountId: String = "",
    @SerialName("thread_id") val threadId: String = "",
    @SerialName("folder_role") val folderRole: String = "",
    val source: String = "",
    @SerialName("from_address") val fromAddress: String = "",
    @SerialName("from_name") val fromName: String = "",
    @SerialName("to_list") val toList: List<MailPerson> = emptyList(),
    @SerialName("cc_list") val ccList: List<MailPerson> = emptyList(),
    @SerialName("reply_to_list") val replyToList: List<MailPerson> = emptyList(),
    val subject: String = "",
    @SerialName("sent_at") val sentAt: String? = null,
    @SerialName("received_at") val receivedAt: String? = null,
    @SerialName("is_seen") val isSeen: Boolean = false,
    val snippet: String = "",
    @SerialName("send_state") val sendState: String? = null,
    @SerialName("send_error") val sendError: String? = null,
    @SerialName("server_gone_at") val serverGoneAt: String? = null
) {
    val sentByUs: Boolean get() = folderRole == "sent"
    val at: String? get() = receivedAt ?: sentAt
    val from: MailPerson get() = MailPerson(fromName, fromAddress)
}

/** A letter not sent yet: being written, waiting for its time, or refused. */
@Serializable
data class MailDraft(
    val id: String = "",
    @SerialName("account_id") val accountId: String? = null,
    @SerialName("thread_id") val threadId: String? = null,
    val kind: String = "new",
    @SerialName("to_text") val toText: String = "",
    @SerialName("cc_text") val ccText: String = "",
    @SerialName("bcc_text") val bccText: String = "",
    val subject: String = "",
    val body: String = "",
    @SerialName("job_sync_id") val jobSyncId: String? = null,
    @SerialName("send_at") val sendAt: String? = null,
    @SerialName("send_state") val sendState: String? = null,
    @SerialName("send_error") val sendError: String? = null,
    @SerialName("client_send_id") val clientSendId: String? = null,
    @SerialName("quote_send_for") val quoteSendFor: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null
)

@Serializable
data class MailAttachment(
    val idx: Int = -1,
    val filename: String = "",
    val size: Long = 0,
    /** "stored", "pending" (fetched when asked for) or "too_large" (never kept). */
    val state: String = "",
    val disposition: String = ""
)

/** An opened email. [state] is mail-message's own word; only "ok" carries a letter. */
@Serializable
data class MailOpened(
    val state: String = "",
    val html: String = "",
    val text: String = "",
    val truncated: Boolean = false,
    val size: Long = 0,
    val reason: String = "",
    val attachments: List<MailAttachment> = emptyList(),
    @SerialName("inline_images") val inlineImages: Map<String, String> = emptyMap(),
    @SerialName("is_seen") val isSeen: Boolean = false
) {
    /** The words, whichever form the letter came in. */
    val words: String get() = text.ifBlank { MailText.fromHtml(html) }
}

@Serializable
data class MailAccount(
    val id: String = "",
    @SerialName("email_address") val emailAddress: String = "",
    @SerialName("display_name") val displayName: String = "",
    val status: String = ""
) {
    /** The mailbox refused its password: nothing can leave through it until the owner enters a new one. */
    val refused: Boolean get() = status == "auth_failed"
}

@Serializable
data class MailFenceFlow(
    @SerialName("send_available") val sendAvailable: Boolean = false,
    @SerialName("from_name") val fromName: String = "",
    @SerialName("from_address") val fromAddress: String = "",
    @SerialName("account_id") val accountId: String? = null,
    @SerialName("reply_mode") val replyMode: String = "",
    @SerialName("reply_to_preview") val replyToPreview: String = "",
    @SerialName("needs_company_email") val needsCompanyEmail: Boolean = false
)

/** What the company can send from. */
@Serializable
data class MailSenders(
    val accounts: List<MailAccount> = emptyList(),
    val fenceflow: MailFenceFlow = MailFenceFlow()
) {
    /** Every address the company sends from. None of them is ever a reply's recipient. */
    val own: List<String>
        get() = (accounts.map { it.emailAddress } + fenceflow.fromAddress + fenceflow.replyToPreview)
            .map { it.lowercase() }.filter { it.isNotBlank() }

    /** The domain customers' answers are routed through, while they come back into FenceFlowApp. */
    val replyDomain: String?
        get() = fenceflow.replyToPreview.substringAfter("@", "").lowercase()
            .takeIf { fenceflow.replyMode == "inbound" && it.isNotBlank() }

    /** The ids a letter can leave from now, a company's own mailboxes first. */
    val usable: List<String>
        get() = accounts.filterNot { it.refused }.map { it.id } +
            listOfNotNull(MailApi.FENCEFLOW.takeIf { fenceflow.sendAvailable && !fenceflow.needsCompanyEmail })

    /** The sender for answering [m]: the mailbox it came to, when that can still send. */
    fun answering(m: MailMessage): String? = when {
        m.accountId in usable -> m.accountId
        m.accountId.isNotBlank() && m.accountId == fenceflow.accountId && MailApi.FENCEFLOW in usable -> MailApi.FENCEFLOW
        else -> null
    }
}

/** An answer, or why there is none in words fit for a person. */
sealed interface MailResult<out T> {
    data class Ok<T>(val value: T) : MailResult<T>

    /** [answered] is false when nothing came back, so what was asked may have happened anyway. */
    data class Failed(val why: String, val answered: Boolean) : MailResult<Nothing>
}

/**
 * COMPANY EMAIL ON THE PHONE.
 *
 * The office's Email tab through the same doors: the same lists, the same
 * functions, the same drafts. Nothing is kept on the phone. Who may read or
 * send is the server's answer every time (can_use_company_mail, which never
 * says yes to crew); the app only decides whether to show the way in.
 */
object MailApi {
    /** The "from" that means FenceFlowApp itself rather than a connected mailbox. */
    const val FENCEFLOW = "fenceflow"
    const val PAGE = 50
    private const val BUCKET = "mail-files"
    private const val MESSAGE_COLUMNS = "id, account_id, thread_id, folder_role, source, from_address, from_name, " +
        "to_list, cc_list, reply_to_list, subject, sent_at, received_at, is_seen, snippet, send_state, send_error, server_gone_at"

    enum class Folder(val key: String) {
        INBOX("inbox"), SENT("sent"), DRAFTS("drafts"), STARRED("starred"),
        ARCHIVED("archived"), TRASH("trash"), ALL("all")
    }

    /** [allowed] null until the server has said. [who] is the login it was said about. */
    data class Access(val who: String? = null, val allowed: Boolean? = null, val unread: Int = 0)

    private val accessNow = MutableStateFlow(Access())
    val access: StateFlow<Access> = accessNow

    private class Kept(val who: String, val at: Long, val senders: MailSenders)
    @Volatile private var kept: Kept? = null

    val myId: String?
        get() = if (!SupabaseModule.isConfigured) null
        else SupabaseModule.client.auth.currentSessionOrNull()?.user?.id

    /** Asks whether this login may use company mail, and how many are unread. */
    suspend fun refreshAccess() {
        val who = myId
        if (who == null) { accessNow.value = Access(); return }
        if (accessNow.value.who != who) accessNow.value = Access(who)
        val allowed = (ask { SupabaseModule.client.postgrest.rpc("can_use_company_mail").decodeAs<Boolean>() }
            as? MailResult.Ok)?.value ?: return
        val unread = if (!allowed) 0 else
            (ask { SupabaseModule.client.postgrest.rpc("mail_unread_count", buildJsonObject { }).decodeAs<Int>() }
                as? MailResult.Ok)?.value ?: accessNow.value.unread
        if (myId == who) accessNow.value = Access(who, allowed, unread)
    }

    suspend fun threads(
        folder: Folder, query: String, after: MailThread? = null, limit: Int = PAGE
    ): MailResult<List<MailThread>> = ask {
        SupabaseModule.client.postgrest.rpc("mail_list_threads2", buildJsonObject {
            put("p_folder", folder.key)
            put("p_limit", limit)
            if (query.isNotBlank()) put("p_query", query.trim())
            if (after != null) {
                put("p_before", after.lastMessageAt)
                put("p_before_id", after.id)
            }
        }).decodeList<MailThread>()
    }

    /** This person's own unsent letters. The server shows nobody else's. */
    suspend fun drafts(): MailResult<List<MailDraft>> = ask {
        SupabaseModule.client.postgrest.from("mail_drafts").select {
            // A letter that was sent from here can still be listed for a while.
            filter { or { exact("send_state", null); neq("send_state", "sent") } }
            order("updated_at", Order.DESCENDING)
            limit(PAGE.toLong())
        }.decodeList<MailDraft>()
    }

    suspend fun draft(id: String): MailResult<MailDraft?> = ask {
        SupabaseModule.client.postgrest.from("mail_drafts").select { filter { eq("id", id) } }
            .decodeList<MailDraft>().firstOrNull()
    }

    suspend fun thread(id: String): MailResult<MailThreadMeta?> = ask {
        SupabaseModule.client.postgrest.from("mail_threads")
            .select(Columns.raw("id, subject, is_starred, archived_at, trashed_at")) { filter { eq("id", id) } }
            .decodeList<MailThreadMeta>().firstOrNull()
    }

    /** The newest 200 of a conversation, oldest first. */
    suspend fun messages(thread: String): MailResult<List<MailMessage>> = ask {
        SupabaseModule.client.postgrest.from("mail_messages").select(Columns.raw(MESSAGE_COLUMNS)) {
            filter { eq("thread_id", thread) }
            order("received_at", Order.DESCENDING)
            limit(200)
        }.decodeList<MailMessage>().asReversed()
    }

    suspend fun message(id: String): MailResult<MailMessage?> = ask {
        SupabaseModule.client.postgrest.from("mail_messages").select(Columns.raw(MESSAGE_COLUMNS)) {
            filter { eq("id", id) }
        }.decodeList<MailMessage>().firstOrNull()
    }

    suspend fun jobsOn(thread: String): List<String> = (ask {
        SupabaseModule.client.postgrest.from("mail_thread_jobs").select(Columns.raw("job_sync_id")) {
            filter { eq("thread_id", thread) }
        }.decodeList<MailThreadJob>().map { it.jobSyncId }.distinct()
    } as? MailResult.Ok)?.value.orEmpty()

    /** Who this company has written to lately, for the To box. */
    suspend fun written(): List<MailText.Written> = (ask {
        SupabaseModule.client.postgrest.from("mail_messages")
            .select(Columns.raw("to_list, cc_list, sent_at, send_state")) {
                filter { eq("folder_role", "sent") }
                order("sent_at", Order.DESCENDING, nullsFirst = false)
                limit(400)
            }.decodeList<MailMessage>().filter { it.sendState != "failed" }
            .map { MailText.Written(it.toList + it.ccList, it.sentAt.orEmpty()) }
    } as? MailResult.Ok)?.value.orEmpty()

    /**
     * The company's templates, read fresh for each letter: one edited in the
     * office is the one the next letter uses. None, or no answer, is no picker.
     */
    suspend fun templates(): List<MailTemplate> = (ask {
        SupabaseModule.client.postgrest.from("mail_templates").select(Columns.raw("id, name, subject, body")) {
            order("name", Order.ASCENDING)
        }.decodeList<MailTemplate>()
    } as? MailResult.Ok)?.value.orEmpty()

    /**
     * How many sends are left today (and this hour). Null when the server
     * does not answer or refuses: the line is then simply not shown, and
     * nothing that sends ever waits on it. A signed-out phone (the demo)
     * does not ask at all.
     */
    suspend fun allowance(): MailAllowance? = if (myId == null) null else (ask {
        SupabaseModule.client.postgrest.rpc("my_mail_allowance").decodeAs<JsonElement>()
    } as? MailResult.Ok)?.value?.let { MailAllowance.from(it) }

    @Serializable
    private data class JobTotal(@SerialName("contract_total") val contractTotal: Double? = null)

    /** The job's total as the office shows it ({{quote_total}}). Null when there is none or no answer. */
    suspend fun jobTotal(syncId: String): Double? = (ask {
        SupabaseModule.client.postgrest.from("jobs").select(Columns.raw("contract_total")) {
            filter { eq("sync_id", syncId) }
        }.decodeList<JobTotal>().firstOrNull()?.contractTotal
    } as? MailResult.Ok)?.value

    suspend fun setStarred(thread: String, on: Boolean): MailResult<Unit> = ask {
        SupabaseModule.client.postgrest.rpc("mail_set_starred", buildJsonObject {
            put("p_thread", thread); put("p_starred", on)
        })
        Unit
    }

    /** Files a conversation inside FenceFlowApp. The mailbox itself is never touched. */
    suspend fun setFiled(thread: String, archived: Boolean, trashed: Boolean): MailResult<Unit> = ask {
        SupabaseModule.client.postgrest.rpc("mail_set_filed", buildJsonObject {
            put("p_thread", thread); put("p_archived", archived); put("p_trashed", trashed)
        })
        Unit
    }

    /** What the company can send from. Kept five minutes, per login. */
    suspend fun senders(fresh: Boolean = false): MailResult<MailSenders> {
        val who = myId ?: return MailResult.Failed(SIGNED_OUT, answered = true)
        kept?.let {
            if (!fresh && it.who == who && System.currentTimeMillis() - it.at in 0 until 5 * 60_000L) return MailResult.Ok(it.senders)
        }
        return function("mail-connect", buildJsonObject { put("action", "status") }).decoded<MailSenders>().also {
            if (it is MailResult.Ok) kept = Kept(who, System.currentTimeMillis(), it.value)
        }
    }

    /** Opens one email, and marks it read in the mailbox it lives in. */
    suspend fun open(message: String): MailResult<MailOpened> =
        function("mail-message", buildJsonObject { put("action", "open"); put("message_id", message) }).decoded<MailOpened>()

    suspend fun markUnread(message: String): MailResult<MailOpened> =
        function("mail-message", buildJsonObject {
            put("action", "mark"); put("message_id", message); put("seen", false)
        }).decoded<MailOpened>()

    /** A one-minute link to a file that came with an email. */
    suspend fun fileLink(message: String, idx: Int): MailResult<String> {
        val answer = function("mail-message", buildJsonObject {
            put("action", "attachment"); put("message_id", message); put("idx", idx)
        })
        if (answer.status != 200) return answer.failed()
        // Only ever this project's own storage, whatever came back.
        val url = answer.word("url").orEmpty()
        return if (url.startsWith("${BuildConfig.SUPABASE_URL}/storage/v1/")) MailResult.Ok(url)
        else MailResult.Failed(NO_WORDS, answered = true)
    }

    /** Asks the company's mailboxes for anything new. "Checked a moment ago" is not a failure. */
    suspend fun checkNow(): MailResult<Unit> {
        val answer = function("mail-sync", buildJsonObject { put("action", "sync") })
        return if (answer.status == 200) MailResult.Ok(Unit) else answer.failed()
    }

    // ---- writing ----

    /** What became of a letter. UNSURE is never "failed": it may be in their inbox. */
    enum class SendState { SENT, UNSURE, FAILED, REFUSED }

    data class Sent(val state: SendState, val why: String = "", val duplicate: Boolean = false)

    suspend fun send(letter: JsonObject): Sent = judge(function("mail-send", letter))

    /** mail-send's answer, by its `state` and never by the HTTP code, as its own header asks. */
    internal fun judge(answer: Answer): Sent {
        val duplicate = answer.word("duplicate") == "true"
        val state = answer.word("state")
        return when {
            state == "sent" -> Sent(SendState.SENT, duplicate = duplicate)
            // Nothing came back, or the server lost sight of it half way.
            answer.status == 0 || state == "sending" -> Sent(SendState.UNSURE, duplicate = duplicate)
            state == "failed" -> Sent(SendState.FAILED, answer.why().ifBlank { answer.word("send_error").orEmpty() }, duplicate)
            else -> Sent(SendState.REFUSED, answer.why().ifBlank { NO_WORDS })
        }
    }

    /** Puts a file where mail-send will look for it: the one folder this login may write to. */
    suspend fun upload(path: String, type: String, bytes: ByteArray): MailResult<Unit> {
        val put = ask {
            SupabaseModule.client.storage.from(BUCKET).upload(path, bytes) {
                upsert = false
                contentType = runCatching { ContentType.parse(type) }.getOrDefault(ContentType.Application.OctetStream)
            }
            Unit
        }
        // Already there: an earlier try put it there and lost the answer. Nobody
        // else can write into this folder.
        return if (put is MailResult.Failed && Regex("exists|duplicate", RegexOption.IGNORE_CASE).containsMatchIn(put.why)) {
            MailResult.Ok(Unit)
        } else put
    }

    /**
     * Writes a letter to Drafts: [row] over draft [id], or as a new one when
     * [isNew]. Ok(false) when the row is not there any more, or with
     * [onlyIfWaiting] when it has already been taken to be sent.
     */
    suspend fun saveDraft(id: String, row: JsonObject, isNew: Boolean, onlyIfWaiting: Boolean = false): MailResult<Boolean> = ask {
        val table = SupabaseModule.client.postgrest.from("mail_drafts")
        if (isNew) {
            // Upsert, so pressing on after a lost reply writes over the same row.
            table.upsert(JsonObject(row + buildJsonObject { put("id", id) })) { onConflict = "id" }
            true
        } else {
            table.update(row) {
                select(Columns.raw("id"))
                filter {
                    eq("id", id)
                    if (onlyIfWaiting) exact("send_state", null)
                }
            }.decodeList<MailDraft>().isNotEmpty()
        }
    }

    suspend fun deleteDraft(id: String): MailResult<Unit> = ask {
        SupabaseModule.client.postgrest.from("mail_drafts").delete { filter { eq("id", id) } }
        Unit
    }

    // ---- the one way to ask ----

    /** A mail function's answer. [status] 0 means none came. */
    internal class Answer(val status: Int, val body: JsonObject, val text: String) {
        fun word(key: String): String? = runCatching { body[key]?.jsonPrimitive?.content }.getOrNull()?.takeIf { it != "null" }
        fun why(): String = listOfNotNull(word("message") ?: word("error_code"), word("detail"))
            .map { MailText.oneLine(it).take(300) }.filter { it.isNotBlank() }.distinct().joinToString(" ")
        fun failed(): MailResult.Failed =
            if (status == 0) MailResult.Failed(NO_ANSWER, answered = false)
            else MailResult.Failed(why().ifBlank { NO_WORDS }, answered = true)
        inline fun <reified T> decoded(): MailResult<T> =
            if (status != 200) failed()
            else runCatching { cloudJson.decodeFromString<T>(text) }.fold({ MailResult.Ok(it) }, { MailResult.Failed(NO_WORDS, true) })
    }

    private suspend fun function(name: String, payload: JsonObject): Answer = withContext(Dispatchers.IO) {
        val none = JsonObject(emptyMap())
        val token = (if (SupabaseModule.isConfigured) SupabaseModule.client.auth.currentSessionOrNull()?.accessToken else null)
            ?: return@withContext Answer(401, buildJsonObject { put("message", SIGNED_OUT) }, "")
        val client = HttpClient(CIO) {
            install(HttpTimeout) {
                // Checking a slow mailbox, or sending files, takes the server a while.
                requestTimeoutMillis = 90_000
                connectTimeoutMillis = 15_000
                socketTimeoutMillis = 90_000
            }
        }
        try {
            val response = client.post("${BuildConfig.SUPABASE_URL}/functions/v1/$name") {
                header("Authorization", "Bearer $token")
                header("apikey", BuildConfig.SUPABASE_KEY)
                contentType(ContentType.Application.Json)
                setBody(payload.toString())
            }
            val text = response.bodyAsText()
            Answer(response.status.value, runCatching { cloudJson.parseToJsonElement(text) as JsonObject }.getOrDefault(none), text)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Answer(0, none, "")
        } finally {
            client.close()
        }
    }

    private suspend fun <T> ask(what: suspend () -> T): MailResult<T> = withContext(Dispatchers.IO) {
        try {
            if (!SupabaseModule.isConfigured) MailResult.Failed(SIGNED_OUT, answered = true) else MailResult.Ok(what())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val answered = generateSequence<Throwable>(e) { it.cause }.any { it is RestException }
            MailResult.Failed(if (answered) shownError(e, NO_WORDS) else NO_ANSWER, answered)
        }
    }

    // The screens replace these three with words in the person's own language.
    const val NO_ANSWER = "no_answer"
    const val NO_WORDS = "no_words"
    const val SIGNED_OUT = "signed_out"
}
