package com.fenceestimator.app.cloud

import android.content.Context
import io.github.jan.supabase.exceptions.RestException
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Order
import io.github.jan.supabase.postgrest.query.filter.FilterOperator
import io.github.jan.supabase.realtime.PostgresAction
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.realtime.postgresChangeFlow
import io.github.jan.supabase.realtime.realtime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.io.File
import java.util.UUID

/** One message, as the server holds it. */
@Serializable
data class ChatMessage(
    val id: String,
    @SerialName("job_sync_id") val jobSyncId: String? = null,
    @SerialName("sender_id") val senderId: String? = null,
    @SerialName("sender_name") val senderName: String = "",
    val body: String,
    /** The server's own text, to the microsecond: it goes back unchanged in "I have read up to here". */
    @SerialName("sent_at") val sentAt: String,
    /** The people it names, as the server kept them. */
    val tagged: List<String> = emptyList()
)

/** Somebody else in a chat (crew_chat_people()). */
@Serializable
data class ChatPerson(val id: String, val name: String = "")

/** One line of the chat list (crew_chat_list()). */
@Serializable
data class ChatSummary(
    @SerialName("job_sync_id") val jobSyncId: String? = null,
    @SerialName("job_name") val jobName: String? = null,
    @SerialName("last_body") val lastBody: String? = null,
    @SerialName("last_sender") val lastSender: String? = null,
    @SerialName("last_sender_id") val lastSenderId: String? = null,
    @SerialName("last_at") val lastAt: String? = null,
    val unread: Int = 0,
    /** A private chat; [jobName] is then the other people in it. */
    @SerialName("is_group") val isGroup: Boolean = false,
    /** Something unread in it names the reader. */
    val tagged: Boolean = false
) {
    val key: String get() = jobSyncId ?: CrewChat.TEAM
}

/** Written on this phone and not yet on the server. */
@Serializable
data class OutgoingMessage(
    val id: String,
    val chat: String,
    val body: String,
    val writtenAt: Long,
    val tagged: List<String> = emptyList(),
    /** The server said no. Waiting will not fix it; the person decides. */
    val refused: Boolean = false
)

/** Everything this phone remembers of the chats, for one person in one company. */
@Serializable
data class ChatCache(
    /** The server has the chat. Remembered, so it is still there in a dead spot. */
    val available: Boolean = false,
    val chats: List<ChatSummary> = emptyList(),
    /** Oldest first, by chat. */
    val messages: Map<String, List<ChatMessage>> = emptyMap(),
    val outbox: List<OutgoingMessage> = emptyList(),
    /** Who else is in each chat, kept so somebody can be tagged in a dead spot. */
    val people: Map<String, List<ChatPerson>> = emptyMap()
) {
    val unread: Int get() = chats.sumOf { it.unread }

    /** A chat that is no longer listed is one this person is no longer in: its words leave the phone. */
    fun withList(list: List<ChatSummary>): ChatCache {
        val keys = list.mapTo(HashSet()) { it.key }
        return copy(available = true, chats = list, messages = messages.filterKeys { it in keys })
    }

    fun withChat(chat: String, newest: List<ChatMessage>): ChatCache {
        val arrived = newest.mapTo(HashSet()) { it.id }
        return copy(
            messages = messages + (chat to newest.sortedBy { CloudTime.parseMillis(it.sentAt) ?: 0L }),
            outbox = outbox.filterNot { it.id in arrived }
        )
    }

    /** The server took [sent]: it stops being outgoing and joins its chat, once. */
    fun withSent(sent: ChatMessage): ChatCache {
        val chat = sent.jobSyncId ?: CrewChat.TEAM
        return withChat(chat, messages[chat].orEmpty().filterNot { it.id == sent.id } + sent)
    }

    fun withRead(chat: String): ChatCache =
        copy(chats = chats.map { if (it.key == chat) it.copy(unread = 0, tagged = false) else it })
}

/**
 * What has been typed after an @ that is still being written, or null. The @
 * has to start a word, so an email address offers nobody.
 */
internal fun tagBeingTyped(text: String, cursor: Int): String? {
    val before = text.take(cursor)
    val at = before.lastIndexOf('@')
    if (at < 0 || (at > 0 && !before[at - 1].isWhitespace())) return null
    return before.substring(at + 1).takeIf { it.length <= 40 && '\n' !in it }
}

/** Whom [text] names. Longest name first, so "@Cal Crew" is not also a tag for Cal. */
internal fun tagsIn(text: String, people: List<ChatPerson>): List<String> {
    var left = text
    val found = mutableListOf<String>()
    people.filter { it.name.isNotBlank() }.groupBy { it.name }.entries
        .sortedByDescending { it.key.length }
        .forEach { (name, who) ->
            if ("@$name" in left) {
                // Two people with one name are both told, rather than the wrong one.
                found += who.map { it.id }
                left = left.replace("@$name", "\u0000")
            }
        }
    return found
}

/** What to do with a message the server did not take. */
internal enum class SendFailure { KEEP_TRYING, REFUSED }

internal fun classifySendFailure(error: Throwable): SendFailure =
    sendFailureForStatus(generateSequence(error) { it.cause }.firstNotNullOfOrNull { (it as? RestException)?.statusCode })

/**
 * 400 is a message the server will never take, and 403 a chat this person is
 * not in. Everything else -- no signal, an expired sign-in, a busy server,
 * "too many at once" -- is a message that is still worth sending later.
 */
internal fun sendFailureForStatus(status: Int?): SendFailure =
    if (status == 400 || status == 403) SendFailure.REFUSED else SendFailure.KEEP_TRYING

/**
 * Crew chat: the team chat, one chat per job (supabase_r90_crew_chat.sql) and
 * private chats with the people somebody picks (supabase_r91_chat_people.sql).
 *
 * Apart from the job sync on purpose. A message should not wait for a whole
 * sync pass, and nothing here touches a job. What is kept on the phone is one
 * small file per person and company under [DIR], which the account-change
 * wipe deletes (DataOwnership).
 *
 * A message is written to that file before it is sent and leaves it only when
 * the server has it, so one written in a dead spot survives the app closing.
 * It goes up when signal returns while the app is running, or the next time
 * the app is opened. Its id is made here and the server keeps one row per id,
 * so a send repeated after a lost answer is not a second message.
 */
class CrewChat(
    private val scope: CoroutineScope,
    private val session: SessionManager,
    private val context: Context,
    private val online: StateFlow<Boolean>
) {
    private data class Owner(val userId: String, val companyId: String)

    private val _cache = MutableStateFlow(ChatCache())
    val cache: StateFlow<ChatCache> = _cache

    /** Who [cache] belongs to; null while nobody is signed in to a company. */
    @Volatile private var owner: Owner? = null
    val myId: String? get() = owner?.userId

    /** The chat on screen right now. Its new messages are read, not announced. */
    val openChat = MutableStateFlow<String?>(null)

    /** A chat somebody tapped an alert for, until the app has gone to it. */
    val requestedChat = MutableStateFlow<String?>(null)

    private val sending = Mutex()
    private val saving = Mutex()
    private val markedRead = java.util.concurrent.ConcurrentHashMap<String, String>()

    fun start() {
        if (!SupabaseModule.isConfigured) return
        scope.launch {
            session.state
                .map { s ->
                    val company = s.companyId?.takeIf { s.signedIn }
                    val user = if (company == null) null else SupabaseModule.currentUserId()
                    if (company != null && user != null) Owner(user, company) else null
                }
                .distinctUntilChanged()
                .collectLatest { who ->
                    owner = null
                    markedRead.clear()
                    _cache.value = who?.let { read(it) } ?: ChatCache()
                    owner = who ?: return@collectLatest
                    coroutineScope {
                        launch { online.collect { up -> if (up) look() } }
                        launch { retryWaiting() }
                        launch { listen(who.companyId) }
                    }
                }
        }
    }

    /** Looks again at everything on show: an alert arrived, the app came forward, a row landed. */
    fun lookAgain() {
        scope.launch { look() }
    }

    /** The open chat too: an alert tapped with the app closed opens one before anybody is signed in. */
    private suspend fun look() {
        refresh()
        openChat.value?.let {
            load(it)
            if (_cache.value.people[it] == null) readPeople(it)
        }
        flush()
    }

    /** Who can be tagged in [chat]; for [TEAM], also who can be written to. */
    fun lookUpPeople(chat: String) {
        scope.launch { readPeople(chat) }
    }

    private suspend fun readPeople(chat: String) {
        val who = owner ?: return
        val people = try {
            withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.rpc("crew_chat_people", buildJsonObject {
                    if (chat == TEAM) put("p_chat", JsonNull) else put("p_chat", chat)
                }).decodeList<ChatPerson>()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return // Who was known before stays known.
        }
        change(who) { it.copy(people = it.people + (chat to people)) }
    }

    /**
     * The chat with exactly these people, made if there is none yet. Null when
     * the server could not be asked: unlike a message, this needs a connection.
     */
    suspend fun startPrivate(people: Collection<String>): String? {
        if (owner == null || people.isEmpty()) return null
        val chat = try {
            withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.rpc("start_crew_chat", buildJsonObject {
                    putJsonArray("p_people") { people.forEach { add(it) } }
                }).decodeAs<String>()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return null
        }
        refresh() // Its name.
        return keyOrNull(chat)
    }

    private suspend fun refresh() {
        val who = owner ?: return
        val list = try {
            withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.rpc("crew_chat_list").decodeList<ChatSummary>()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // "Not there" is an answer (hide the chat); anything else is not.
            if (isNotDeployedYet(e)) change(who) { it.copy(available = false) }
            return
        }
        change(who) { it.withList(list) }
    }

    /** The newest [PAGE] messages of one chat. A failed read keeps what is on screen. */
    private suspend fun load(chat: String) {
        val who = owner ?: return
        val newest = try {
            withContext(Dispatchers.IO) {
                SupabaseModule.client.postgrest.from("crew_messages").select {
                    filter {
                        eq("company_id", who.companyId)
                        if (chat == TEAM) filter("job_sync_id", FilterOperator.IS, "null") else eq("job_sync_id", chat)
                    }
                    order("sent_at", Order.DESCENDING)
                    limit(PAGE)
                }.decodeList<ChatMessage>()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return
        }
        change(who) { it.withChat(chat, newest) }
        if (openChat.value == chat) markRead(who, chat)
    }

    /** False when it was not taken -- nobody is signed in yet -- so the words must stay in the box. */
    fun send(chat: String, text: String): Boolean {
        val said = text.trim().take(MAX_LENGTH)
        val who = owner ?: return false
        if (said.isEmpty()) return false
        scope.launch {
            change(who) {
                it.copy(outbox = it.outbox + OutgoingMessage(
                    UUID.randomUUID().toString(), chat, said, System.currentTimeMillis(),
                    tagged = tagsIn(said, it.people[chat].orEmpty())))
            }
            flush()
        }
        return true
    }

    fun tryAgain(id: String) {
        val who = owner ?: return
        scope.launch {
            change(who) { c -> c.copy(outbox = c.outbox.map { if (it.id == id) it.copy(refused = false) else it }) }
            flush()
        }
    }

    fun discard(id: String) {
        val who = owner ?: return
        scope.launch { change(who) { c -> c.copy(outbox = c.outbox.filterNot { it.id == id && it.refused }) } }
    }

    /** Sends what is waiting, in the order it was written. Stops at the first one that could not go. */
    private suspend fun flush() = sending.withLock {
        val who = owner ?: return@withLock
        while (owner == who) {
            val next = _cache.value.outbox.firstOrNull { !it.refused } ?: return@withLock
            try {
                val saved = withContext(Dispatchers.IO) {
                    SupabaseModule.client.postgrest.rpc("send_crew_message", buildJsonObject {
                        put("p_id", next.id)
                        if (next.chat == TEAM) put("p_job_sync_id", JsonNull) else put("p_job_sync_id", next.chat)
                        put("p_body", next.body)
                        // Left out when empty, so a server without tags still takes the message.
                        if (next.tagged.isNotEmpty()) putJsonArray("p_tagged") { next.tagged.forEach { add(it) } }
                    }).decodeAs<ChatMessage>()
                }
                change(who) { it.withSent(saved) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (classifySendFailure(e) == SendFailure.KEEP_TRYING) return@withLock
                change(who) { c ->
                    c.copy(outbox = c.outbox.map { if (it.id == next.id) it.copy(refused = true) else it })
                }
            }
        }
    }

    private suspend fun markRead(who: Owner, chat: String) {
        val newest = _cache.value.messages[chat]?.lastOrNull()?.sentAt ?: return
        if (markedRead[chat] != newest) {
            try {
                withContext(Dispatchers.IO) {
                    SupabaseModule.client.postgrest.rpc("mark_crew_chat_read", buildJsonObject {
                        if (chat == TEAM) put("p_job_sync_id", JsonNull) else put("p_job_sync_id", chat)
                        put("p_upto", newest)
                    })
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                return // Still unread, which the next look puts right.
            }
            markedRead[chat] = newest
        }
        change(who) { it.withRead(chat) }
    }

    /** Only while something waits, and only with a connection: an empty outbox asks nobody anything. */
    private suspend fun retryWaiting() {
        while (true) {
            _cache.first { c -> c.outbox.any { !it.refused } }
            delay(RETRY_MS)
            if (online.value) flush()
        }
    }

    /**
     * New messages within a second or two while the app is open. On its own
     * channel and only once the server has the table: a channel that names a
     * table that does not exist fails to join at all (see RealtimeWatcher).
     */
    private suspend fun listen(companyId: String) {
        var wait = FIRST_WAIT_MS
        while (true) {
            _cache.first { it.available }
            val channel = SupabaseModule.client.channel("company-$companyId-chat")
            val startedAt = System.currentTimeMillis()
            try {
                coroutineScope {
                    val flow = channel.postgresChangeFlow<PostgresAction.Insert>(schema = "public") {
                        table = "crew_messages"
                        filter("company_id", FilterOperator.EQ, companyId)
                    }
                    launch { flow.collect { lookAgain() } }
                    SupabaseModule.client.realtime.connect()
                    val joined = withTimeoutOrNull(JOIN_TIMEOUT_MS) {
                        channel.subscribe(blockUntilSubscribed = true)
                        true
                    } ?: false
                    if (joined) {
                        // Whatever was said between the last look and the join.
                        lookAgain()
                        channel.status.first { it == RealtimeChannel.Status.UNSUBSCRIBED }
                    }
                    coroutineContext.cancelChildren()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.i("CrewChat", "chat feed not joined: ${e.message}")
            } finally {
                withContext(NonCancellable) {
                    withTimeoutOrNull(LEAVE_TIMEOUT_MS) {
                        runCatching { SupabaseModule.client.realtime.removeChannel(channel) }
                    }
                }
            }
            if (System.currentTimeMillis() - startedAt >= HEALTHY_MS) wait = FIRST_WAIT_MS
            delay(wait)
            wait = (wait * 2).coerceAtMost(LONGEST_WAIT_MS)
        }
    }

    /** Changes the cache and writes it down -- only while it still belongs to [who]. */
    private suspend fun change(who: Owner, edit: (ChatCache) -> ChatCache) {
        saving.withLock {
            if (owner != who) return
            val next = edit(_cache.value)
            if (next == _cache.value) return
            _cache.value = next
            withContext(Dispatchers.IO) {
                runCatching {
                    val target = file(who)
                    target.parentFile?.mkdirs()
                    val part = File(target.path + ".part")
                    part.writeText(json.encodeToString(ChatCache.serializer(), next))
                    if (!part.renameTo(target)) {
                        target.delete()
                        part.renameTo(target)
                    }
                }
            }
        }
    }

    private suspend fun read(who: Owner): ChatCache = withContext(Dispatchers.IO) {
        runCatching { json.decodeFromString(ChatCache.serializer(), file(who).readText()) }.getOrDefault(ChatCache())
    }

    private fun file(who: Owner) = File(File(context.filesDir, DIR), "${who.userId}_${who.companyId}.json")

    companion object {
        /** The team chat's key. Any other chat's is its job's sync id, or a private chat's own id. */
        const val TEAM = "team"

        /** Kept the same in supabase/functions/_shared/crew-message.ts. */
        const val PUSH_KIND = "crew_message"

        /** The longest message the server keeps (crew_messages.body). */
        const val MAX_LENGTH = 2000

        /** Under filesDir. Deleted by DataOwnership when the phone changes hands. */
        const val DIR = "crew_chat"

        private const val PAGE = 200L
        private const val RETRY_MS = 30_000L
        private const val FIRST_WAIT_MS = 5_000L
        private const val LONGEST_WAIT_MS = 5 * 60_000L
        private const val HEALTHY_MS = 60_000L
        private const val JOIN_TIMEOUT_MS = 20_000L
        private const val LEAVE_TIMEOUT_MS = 5_000L

        private val json = Json { ignoreUnknownKeys = true }

        private val UUID_SHAPE = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")

        /** A chat key from outside (an alert, an intent), or null if it is not one. */
        fun keyOrNull(raw: String?): String? = raw?.takeIf { it == TEAM || UUID_SHAPE.matches(it) }
    }
}
