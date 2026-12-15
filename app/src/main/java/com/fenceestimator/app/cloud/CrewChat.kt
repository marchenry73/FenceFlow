package com.fenceestimator.app.cloud

import android.content.Context
import io.github.jan.supabase.exceptions.RestException
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Order
import io.github.jan.supabase.postgrest.query.filter.FilterOperator
import io.github.jan.supabase.postgrest.query.filter.PostgrestFilterBuilder
import io.github.jan.supabase.realtime.PostgresAction
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcast
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.realtime.postgresChangeFlow
import io.github.jan.supabase.realtime.realtime
import io.github.jan.supabase.storage.storage
import io.ktor.http.ContentType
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
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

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
    val tagged: List<String> = emptyList(),
    val files: List<ChatFile> = emptyList(),
    /** One emoji each, by person. */
    val reactions: Map<String, String> = emptyMap(),
    @SerialName("reply_to") val replyTo: String? = null,
    @SerialName("edited_at") val editedAt: String? = null,
    /** Set, the words and files are gone everywhere. */
    @SerialName("deleted_at") val deletedAt: String? = null
)

/** How far somebody else has read a chat (crew_chat_seen()). */
@Serializable
data class ChatSeen(val id: String, @SerialName("read_at") val readAt: String)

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
    val tagged: Boolean = false,
    /** This person asked not to be rung for it. */
    val muted: Boolean = false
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
    val refused: Boolean = false,
    val files: List<OutgoingFile> = emptyList(),
    val replyTo: String? = null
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
    /** A muted chat keeps its own count and stays out of the total, unless it names the reader. */
    val unread: Int get() = chats.sumOf { if (it.muted && !it.tagged) 0 else it.unread }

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

    /**
     * A page that came back full says nothing about what is older than its
     * last line, so whatever was already loaded from further back stays.
     */
    fun withFullPage(chat: String, page: List<ChatMessage>): ChatCache {
        val oldest = page.minOfOrNull { CloudTime.parseMillis(it.sentAt) ?: 0L } ?: return this
        val ids = page.mapTo(HashSet()) { it.id }
        val further = messages[chat].orEmpty()
            .filter { it.id !in ids && (CloudTime.parseMillis(it.sentAt) ?: 0L) <= oldest }
        return withChat(chat, further + page)
    }

    /** The server took [sent]: it stops being outgoing and joins its chat, once. */
    fun withSent(sent: ChatMessage): ChatCache {
        val chat = sent.jobSyncId ?: CrewChat.TEAM
        return withChat(chat, messages[chat].orEmpty().filterNot { it.id == sent.id } + sent)
    }

    /** A message that was reacted to, changed or deleted, in its place. */
    fun withChanged(m: ChatMessage): ChatCache = copy(messages = messages.mapValues { (_, list) ->
        if (list.none { it.id == m.id }) list else list.map { if (it.id == m.id) m else it }
    })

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

private const val EDIT_MS = 15 * 60_000L

/** The server's own limit (edit_crew_message). */
internal fun canEdit(m: ChatMessage, myId: String?, now: Long = System.currentTimeMillis()): Boolean =
    myId != null && m.senderId == myId && m.deletedAt == null &&
        now - (CloudTime.parseMillis(m.sentAt) ?: 0L) < EDIT_MS

/** Who has read [last], when it is mine. */
internal fun seenBy(last: ChatMessage?, myId: String?, seen: List<ChatSeen>): List<String> {
    if (last == null || myId == null || last.senderId != myId || last.deletedAt != null) return emptyList()
    val sent = CloudTime.parseMillis(last.sentAt) ?: return emptyList()
    return seen.filter { (CloudTime.parseMillis(it.readAt) ?: 0L) >= sent }.map { it.id }
}

/** What to do with a message the server did not take. */
internal enum class SendFailure { KEEP_TRYING, REFUSED }

internal fun classifySendFailure(error: Throwable): SendFailure {
    // A file that is no longer on the phone will not come back by waiting.
    if (error is FileNotFoundException) return SendFailure.REFUSED
    val said = generateSequence(error) { it.cause }.firstNotNullOfOrNull { it as? RestException }
    // File storage answers 400 to a sign-in that ran out, which the next try has renewed.
    if (said != null && Regex("jwt|\"exp\"", RegexOption.IGNORE_CASE).containsMatchIn(said.message.orEmpty())) {
        return SendFailure.KEEP_TRYING
    }
    return sendFailureForStatus(said?.statusCode)
}

/**
 * 400 is a message the server will never take, 403 a chat this person is not
 * in, 413 and 415 a file it finds too big or of the wrong kind. Everything
 * else -- no signal, an expired sign-in, a busy server, "too many at once" --
 * is a message that is still worth sending later.
 */
internal fun sendFailureForStatus(status: Int?): SendFailure =
    if (status in setOf(400, 403, 413, 415)) SendFailure.REFUSED else SendFailure.KEEP_TRYING

/** The oldest message still to try in this pass; [tried] are the ones that already failed in it. */
internal fun nextToSend(outbox: List<OutgoingMessage>, tried: Set<String>): OutgoingMessage? =
    outbox.firstOrNull { !it.refused && it.id !in tried }

/**
 * Whether the rest of the outbox still gets its turn after [failed] could not
 * go. A big file can fail on a connection that carries words perfectly well;
 * when plain words fail, nothing else will go either.
 */
internal fun othersMayStillGo(failed: OutgoingMessage): Boolean = failed.files.isNotEmpty()

/**
 * Crew chat: the team chat, one chat per job (supabase_r90_crew_chat.sql) and
 * private chats with the people somebody picks (supabase_r91_chat_people.sql).
 * Files, reactions, replies, edits, deletes, "seen" and "typing" are
 * supabase_r110_chat_like_texting.sql; the files themselves are [ChatFiles].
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

    /** Picked for a chat and not sent yet, by chat. */
    val drafts = MutableStateFlow<Map<String, List<OutgoingFile>>>(emptyMap())

    /** Typed and not sent yet, by chat, so leaving a chat does not lose it. */
    private val words = ConcurrentHashMap<String, String>()
    fun wordsFor(chat: String): String = words[chat].orEmpty()
    fun keepWords(chat: String, text: String) {
        if (text.isBlank()) words.remove(chat) else words[chat] = text
    }

    /** In the open chat: how far the others have read, and until when each counts as typing. */
    val seen = MutableStateFlow<List<ChatSeen>>(emptyList())
    val typing = MutableStateFlow<Map<String, Long>>(emptyMap())
    @Volatile private var live: RealtimeChannel? = null
    private var saidTyping = 0L

    /** How far back a chat was opened up, while it is open; otherwise the newest [PAGE]. */
    private val since = ConcurrentHashMap<String, String>()
    private val fetching = ConcurrentHashMap<String, Mutex>()

    private val sending = Mutex()
    private val saving = Mutex()
    private val markedRead = ConcurrentHashMap<String, String>()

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
                    since.clear()
                    drafts.value = emptyMap()
                    words.clear()
                    _cache.value = who?.let { read(it) } ?: ChatCache()
                    if (who != null) withContext(Dispatchers.IO) {
                        runCatching { ChatFiles.tidy(context, waitingAnywhere()) }
                    }
                    owner = who ?: return@collectLatest
                    coroutineScope {
                        launch { online.collect { up -> if (up) look() } }
                        launch { retryWaiting() }
                        launch { listen(who.companyId) }
                        launch {
                            openChat.collectLatest { chat ->
                                since.clear()
                                while (chat != null) {
                                    online.first { it }
                                    passBy(who, chat)
                                    delay(RETRY_MS) // Only reached when it could not join.
                                }
                            }
                        }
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
        val left = _cache.value.messages.keys - list.map { it.key }.toSet()
        change(who) { it.withList(list) }
        if (left.isNotEmpty()) withContext(Dispatchers.IO) {
            left.forEach { chat -> ChatFiles.got(context, "${who.companyId}/$chat")?.deleteRecursively() }
        }
    }

    /** The newest [PAGE] messages of one chat. A failed read keeps what is on screen. */
    private suspend fun load(chat: String) {
        val who = owner ?: return
        val from = since[chat]
        val newest = rows(who, chat, if (from == null) PAGE else LONGEST_PAGE) {
            if (from != null) filter("sent_at", FilterOperator.GTE, from)
        } ?: return
        change(who) {
            if (from != null && newest.size >= LONGEST_PAGE) it.withFullPage(chat, newest) else it.withChat(chat, newest)
        }
        // Deleted is deleted: the files leave this phone too.
        withContext(Dispatchers.IO) {
            newest.filter { it.deletedAt != null }.forEach { forgetFiles(who, chat, it) }
        }
        readSeen(chat)
        if (openChat.value == chat) markRead(who, chat)
    }

    /** Messages of one chat, newest first. Null when the server could not be asked. */
    private suspend fun rows(
        who: Owner,
        chat: String,
        most: Long,
        also: PostgrestFilterBuilder.() -> Unit = {}
    ): List<ChatMessage>? = asked {
        SupabaseModule.client.postgrest.from("crew_messages").select {
            filter {
                eq("company_id", who.companyId)
                if (chat == TEAM) filter("job_sync_id", FilterOperator.IS, "null") else eq("job_sync_id", chat)
                also()
            }
            order("sent_at", Order.DESCENDING)
            limit(most)
        }.decodeList<ChatMessage>()
    }

    /** The server's answer, or null when there was none. */
    private suspend fun <T : Any> asked(ask: suspend () -> T): T? = try {
        withContext(Dispatchers.IO) { ask() }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    private fun store() = SupabaseModule.client.storage.from(ChatFiles.BUCKET)

    /** Goes one page further back. How many were found, or null when the server could not be asked. */
    suspend fun older(chat: String): Int? {
        val who = owner ?: return null
        val first = _cache.value.messages[chat]?.firstOrNull() ?: return null
        val more = rows(who, chat, PAGE) { filter("sent_at", FilterOperator.LT, first.sentAt) } ?: return null
        if (more.isNotEmpty()) {
            since[chat] = more.last().sentAt
            change(who) { c ->
                val here = c.messages[chat].orEmpty()
                val ids = here.mapTo(HashSet()) { it.id }
                c.withChat(chat, here + more.filterNot { it.id in ids })
            }
        }
        return more.size
    }

    /** Makes sure message [id] of [chat] is among what is loaded. False when it could not be found. */
    suspend fun reach(chat: String, id: String): Boolean {
        fun here() = _cache.value.messages[chat].orEmpty().any { it.id == id }
        if (here()) return true
        val who = owner ?: return false
        since[chat] = rows(who, chat, 1) { eq("id", id) }?.firstOrNull()?.sentAt ?: return false
        load(chat)
        return here()
    }

    /** The newest messages of [chat] with [words] in them, or null when the server could not be asked. */
    suspend fun search(chat: String, words: String): List<ChatMessage>? {
        val who = owner ?: return null
        val plain = words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        return rows(who, chat, 50) { ilike("body", "%$plain%") }
    }

    /** Asks the server to change [m] and shows what it made of it. */
    private suspend fun changed(name: String, m: ChatMessage, also: JsonObject): Boolean {
        val who = owner ?: return false
        val next = asked {
            SupabaseModule.client.postgrest
                .rpc(name, JsonObject(also + ("p_id" to JsonPrimitive(m.id)))).decodeAs<ChatMessage>()
        } ?: return false
        change(who) { it.withChanged(next) }
        return true
    }

    /** The same emoji again takes it back. */
    suspend fun react(m: ChatMessage, emoji: String): Boolean = changed("react_to_crew_message", m, buildJsonObject {
        put("p_emoji", if (m.reactions[myId] == emoji) JsonNull else JsonPrimitive(emoji))
    })

    suspend fun edit(chat: String, m: ChatMessage, text: String): Boolean {
        val done = changed("edit_crew_message", m, buildJsonObject {
            put("p_body", text.trim().take(MAX_LENGTH))
            putJsonArray("p_tagged") { tagsIn(text, _cache.value.people[chat].orEmpty()).forEach { add(it) } }
        })
        if (done) refresh()
        return done
    }

    /** For everybody, files and all. */
    suspend fun delete(chat: String, m: ChatMessage): Boolean {
        val who = owner ?: return false
        if (!changed("delete_crew_message", m, JsonObject(emptyMap()))) return false
        withContext(Dispatchers.IO) { forgetFiles(who, chat, m) }
        // Nobody can open them from here on; this frees the room they took.
        if (m.files.isNotEmpty()) asked { store().delete(m.files.map { it.path }) }
        refresh()
        return true
    }

    /** The same words and files, said by this person in [to]. Files are copied, so deleting one leaves the other. */
    suspend fun forward(m: ChatMessage, to: String): Boolean {
        val who = owner ?: return false
        val id = UUID.randomUUID().toString()
        val files = m.files.mapIndexed { i, f -> f to f.copy(path = serverPath(who, to, id, i, f.name)) }
        val done = asked {
            files.forEach { (old, new) -> store().copy(old.path, new.path) }
            post(id, to, m.body, emptyList(), files.map { it.second }, null)
        }
        if (done == null) {
            if (files.isNotEmpty()) asked { store().delete(files.map { it.second.path }) }
            return false
        }
        change(who) { if (to in it.messages) it.withSent(done) else it }
        refresh()
        return true
    }

    suspend fun mute(chat: String, muted: Boolean): Boolean {
        asked {
            SupabaseModule.client.postgrest.rpc("mute_crew_chat", buildJsonObject {
                put("p_chat", keyJson(chat))
                put("p_muted", muted)
            })
        } ?: return false
        refresh()
        return true
    }

    /** The file itself, from this phone or fetched now. Null when it cannot be had yet. */
    suspend fun fetch(path: String): File? {
        val place = withContext(Dispatchers.IO) { ChatFiles.got(context, path) } ?: return null
        return fetching.getOrPut(path) { Mutex() }.withLock {
            asked {
                if (!place.exists()) {
                    val bytes = store().downloadAuthenticated(path)
                    place.parentFile?.mkdirs()
                    val part = File(place.path + ".part")
                    part.writeBytes(bytes)
                    check(part.renameTo(place)) { "not kept" }
                }
                place
            }
        }
    }

    private fun forgetFiles(who: Owner, chat: String, m: ChatMessage) {
        ChatFiles.got(context, "${who.companyId}/$chat/${m.senderId}/${m.id}")?.deleteRecursively()
    }

    /** Where the server looks for a file of [message] (can_add_chat_file). */
    private fun serverPath(who: Owner, chat: String, message: String, n: Int, name: String) =
        listOf(who.companyId, chat, who.userId, message, ChatFiles.pathName(n, name)).joinToString("/")

    private suspend fun upload(path: String, file: OutgoingFile): ChatFile {
        val local = File(file.local)
        if (!local.exists()) throw FileNotFoundException(local.name)
        val bytes = local.readBytes()
        try {
            store().upload(path, bytes) {
                upsert = false
                contentType = runCatching { ContentType.parse(file.type) }.getOrDefault(ContentType.Application.OctetStream)
            }
        } catch (e: RestException) {
            // Already there: an earlier try put it there and lost the answer. Nobody
            // else can write under this person's own folder.
            if (!Regex("exists|duplicate", RegexOption.IGNORE_CASE).containsMatchIn(e.message.orEmpty())) throw e
        }
        return ChatFile(path, file.name, file.type, bytes.size.toLong(), file.w, file.h, file.ms)
    }

    private suspend fun post(
        id: String, chat: String, body: String, tagged: List<String>, files: List<ChatFile>, replyTo: String?
    ): ChatMessage = SupabaseModule.client.postgrest.rpc("send_crew_message", buildJsonObject {
        put("p_id", id)
        put("p_job_sync_id", keyJson(chat))
        put("p_body", body)
        // Left out when empty, so a server without them still takes the message.
        if (tagged.isNotEmpty()) putJsonArray("p_tagged") { tagged.forEach { add(it) } }
        if (files.isNotEmpty()) putJsonArray("p_files") {
            files.forEach { f ->
                addJsonObject {
                    put("path", f.path)
                    put("name", f.name)
                    f.w?.let { put("w", it) }
                    f.h?.let { put("h", it) }
                    f.ms?.let { put("ms", it) }
                }
            }
        }
        if (replyTo != null) put("p_reply_to", replyTo)
    }).decodeAs<ChatMessage>()

    /** Adds to what is picked for [chat]. False when that would be more than one message may carry. */
    fun addDraft(chat: String, file: OutgoingFile): Boolean {
        val now = drafts.value[chat].orEmpty()
        if (now.size >= ChatFiles.MAX_FILES) {
            File(file.local).delete()
            return false
        }
        drafts.value += chat to now + file
        return true
    }

    fun dropDraft(chat: String, file: OutgoingFile) {
        drafts.value += chat to drafts.value[chat].orEmpty() - file
        File(file.local).delete()
    }

    private suspend fun readSeen(chat: String) {
        if (openChat.value != chat) return
        val read = asked {
            SupabaseModule.client.postgrest
                .rpc("crew_chat_seen", buildJsonObject { put("p_chat", keyJson(chat)) }).decodeList<ChatSeen>()
        } ?: return
        if (openChat.value == chat) seen.value = read
    }

    /** Says "typing" to whoever has this chat open, every few seconds at most. */
    fun sayTyping() {
        val now = System.currentTimeMillis()
        if (now - saidTyping < 3_000) return
        saidTyping = now
        tell("typing")
    }

    private fun tell(event: String) {
        val channel = live ?: return
        val me = myId ?: return
        scope.launch { runCatching { channel.broadcast(event, buildJsonObject { put("id", me) }) } }
    }

    /**
     * What only passes by in the open chat: who is typing, and that somebody
     * has just read it. Nothing here is kept, and without it the chat works.
     */
    private suspend fun passBy(who: Owner, chat: String) {
        val channel = SupabaseModule.client.channel("crewchat:${who.companyId}:$chat") { isPrivate = true }
        try {
            coroutineScope {
                launch {
                    channel.broadcastFlow<JsonObject>("typing").collect { said ->
                        val id = (said["id"] as? JsonPrimitive)?.content ?: return@collect
                        // Only somebody who is in this chat.
                        if (id != who.userId && _cache.value.people[chat].orEmpty().any { it.id == id }) {
                            typing.value += id to System.currentTimeMillis() + 6_000
                        }
                    }
                }
                launch { channel.broadcastFlow<JsonObject>("seen").collect { readSeen(chat) } }
                SupabaseModule.client.realtime.connect()
                channel.subscribe(blockUntilSubscribed = true)
                live = channel
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.i("CrewChat", "live chat not joined: ${e.message}")
        } finally {
            live = null
            typing.value = emptyMap()
            seen.value = emptyList()
            withContext(NonCancellable) {
                withTimeoutOrNull(LEAVE_TIMEOUT_MS) {
                    runCatching { SupabaseModule.client.realtime.removeChannel(channel) }
                }
            }
        }
    }

    /** False when it was not taken -- nobody is signed in yet -- so the words must stay in the box. */
    fun send(chat: String, text: String, replyTo: String? = null): Boolean {
        val said = text.trim().take(MAX_LENGTH)
        val who = owner ?: return false
        val picked = drafts.value[chat].orEmpty()
        if (said.isEmpty() && picked.isEmpty()) return false
        drafts.value -= chat
        words.remove(chat)
        val id = UUID.randomUUID().toString()
        scope.launch {
            val files = if (picked.isEmpty()) picked else withContext(Dispatchers.IO) {
                val folder = ChatFiles.out(context, id).apply { mkdirs() }
                picked.mapIndexed { i, f ->
                    val to = File(folder, ChatFiles.pathName(i, f.name))
                    if (File(f.local).renameTo(to)) f.copy(local = to.path) else f
                }
            }
            change(who) {
                it.copy(outbox = it.outbox + OutgoingMessage(
                    id, chat, said, System.currentTimeMillis(),
                    tagged = tagsIn(said, it.people[chat].orEmpty()), files = files, replyTo = replyTo))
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
        scope.launch {
            val gone = _cache.value.outbox.firstOrNull { it.id == id && it.refused } ?: return@launch
            change(who) { c -> c.copy(outbox = c.outbox.filterNot { it.id == id }) }
            if (gone.files.isEmpty()) return@launch
            withContext(Dispatchers.IO) { ChatFiles.out(context, id).deleteRecursively() }
            // Some may have gone up before the server said no.
            asked { store().delete(gone.files.mapIndexed { i, f -> serverPath(who, gone.chat, id, i, f.name) }) }
        }
    }

    /**
     * Sends what is waiting, in the order it was written. A message with files
     * that could not go waits for the next pass and lets the others past;
     * plain words that could not go end this one.
     */
    private suspend fun flush() = sending.withLock {
        val who = owner ?: return@withLock
        val tried = mutableSetOf<String>()
        while (owner == who) {
            val next = nextToSend(_cache.value.outbox, tried) ?: return@withLock
            try {
                val saved = withContext(Dispatchers.IO) {
                    val files = next.files.mapIndexed { i, f -> upload(serverPath(who, next.chat, next.id, i, f.name), f) }
                    post(next.id, next.chat, next.body, next.tagged, files, next.replyTo)
                }
                // What was sent from here opens from here, without fetching it back.
                if (next.files.isNotEmpty()) withContext(Dispatchers.IO) {
                    next.files.zip(saved.files).forEach { (f, sent) ->
                        val place = ChatFiles.got(context, sent.path) ?: return@forEach
                        place.parentFile?.mkdirs()
                        File(f.local).renameTo(place)
                    }
                    ChatFiles.out(context, next.id).deleteRecursively()
                }
                change(who) { it.withSent(saved) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (classifySendFailure(e) == SendFailure.KEEP_TRYING) {
                    if (!othersMayStillGo(next)) return@withLock
                    tried += next.id
                    continue
                }
                change(who) { c ->
                    c.copy(outbox = c.outbox.map { if (it.id == next.id) it.copy(refused = true) else it })
                }
            }
        }
    }

    private suspend fun markRead(who: Owner, chat: String) {
        val last = _cache.value.messages[chat]?.lastOrNull() ?: return
        val newest = last.sentAt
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
            if (last.senderId != who.userId) tell("seen")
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
     * New and changed messages within a second or two while the app is open. On its own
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
                    val flow = channel.postgresChangeFlow<PostgresAction>(schema = "public") {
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

    /** Messages waiting on this phone, whoever wrote them: somebody else who signs in here may have some too. */
    private fun waitingAnywhere(): Set<String> =
        File(context.filesDir, DIR).listFiles { f -> f.name.endsWith(".json") }.orEmpty().flatMap { f ->
            json.decodeFromString(ChatCache.serializer(), f.readText()).outbox.map { it.id }
        }.toSet()

    private fun keyJson(chat: String) = if (chat == TEAM) JsonNull else JsonPrimitive(chat)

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

        const val PAGE = 200L
        private const val LONGEST_PAGE = 1000L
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
