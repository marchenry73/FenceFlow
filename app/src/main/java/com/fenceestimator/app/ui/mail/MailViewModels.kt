package com.fenceestimator.app.ui.mail

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.FenceEstimatorApp
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.MailApi
import com.fenceestimator.app.cloud.MailApi.Folder
import com.fenceestimator.app.cloud.MailDraft
import com.fenceestimator.app.cloud.MailMessage
import com.fenceestimator.app.cloud.MailOpened
import com.fenceestimator.app.cloud.MailPerson
import com.fenceestimator.app.cloud.MailResult
import com.fenceestimator.app.cloud.MailSenders
import com.fenceestimator.app.cloud.MailTemplate
import com.fenceestimator.app.cloud.MailTemplates
import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.cloud.MailThread
import com.fenceestimator.app.cloud.MailThreadMeta
import com.fenceestimator.app.cloud.FileSync
import com.fenceestimator.app.cloud.ImageCompressor
import com.fenceestimator.app.cloud.PhotosEmail
import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.statusOnceQuoteSent
import com.fenceestimator.app.estimate.WarrantyCertificate
import com.fenceestimator.app.estimate.WarrantyCertificatePdf
import com.fenceestimator.app.ui.components.asMoney
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** The list: one folder, or a search in it. Kept while a conversation is open. */
class MailListViewModel : ViewModel() {
    var folder by mutableStateOf(Folder.INBOX); private set
    var query by mutableStateOf(""); private set
    var threads by mutableStateOf<List<MailThread>>(emptyList()); private set
    var drafts by mutableStateOf<List<MailDraft>>(emptyList()); private set
    var loading by mutableStateOf(false); private set
    var checking by mutableStateOf(false); private set
    var more by mutableStateOf(false); private set
    var problem by mutableStateOf<String?>(null); private set
    private var reading: Job? = null

    fun show(next: Folder) {
        if (next == folder) return
        folder = next
        threads = emptyList(); drafts = emptyList(); more = false
        reload()
    }

    fun search(words: String) {
        query = words
        reload(waitMillis = 400)
    }

    /** Reads the list again, leaving what is on screen until the answer is in. */
    fun reload(waitMillis: Long = 0) {
        reading?.cancel()
        reading = viewModelScope.launch {
            delay(waitMillis)
            loading = true
            problem = null
            if (folder == Folder.DRAFTS) when (val r = MailApi.drafts()) {
                is MailResult.Ok -> drafts = r.value
                is MailResult.Failed -> problem = r.why
            } else {
                // As many as were on screen, so coming back from an email does
                // not shorten the list under the place that was being read.
                val limit = threads.size.coerceIn(MailApi.PAGE, 100)
                when (val r = MailApi.threads(folder, query, limit = limit)) {
                    is MailResult.Ok -> { threads = r.value; more = r.value.size == limit }
                    is MailResult.Failed -> problem = r.why
                }
            }
            loading = false
            MailApi.refreshAccess()
        }
    }

    fun older() {
        val last = threads.lastOrNull() ?: return
        if (loading) return
        reading = viewModelScope.launch {
            loading = true
            when (val r = MailApi.threads(folder, query, after = last)) {
                is MailResult.Ok -> {
                    threads = (threads + r.value).distinctBy { it.id }
                    more = r.value.size == MailApi.PAGE
                }
                is MailResult.Failed -> problem = r.why
            }
            loading = false
        }
    }

    /** Pulled down: asks the mailboxes themselves, then reads the list. */
    fun check() {
        if (checking) return
        checking = true
        viewModelScope.launch {
            val r = MailApi.checkNow()
            checking = false
            reload()
            reading?.join()
            if (r is MailResult.Failed && problem == null) problem = r.why
        }
    }
}

/** One conversation, and the letters in it that have been opened. */
class MailThreadViewModel(val threadId: String) : ViewModel() {
    var meta by mutableStateOf<MailThreadMeta?>(null); private set
    var messages by mutableStateOf<List<MailMessage>>(emptyList()); private set
    var jobs by mutableStateOf<List<String>>(emptyList()); private set
    var senders by mutableStateOf(MailSenders()); private set
    var loading by mutableStateOf(true); private set
    var problem by mutableStateOf<String?>(null)
    val expanded = mutableStateListOf<String>()
    /** What each opened letter said, by message id. Absent while it is being fetched. */
    val opened = mutableStateMapOf<String, MailResult<MailOpened>>()
    private val opening = HashSet<String>()

    init { load() }

    fun load() {
        viewModelScope.launch {
            loading = true
            problem = null
            (MailApi.senders() as? MailResult.Ok)?.let { senders = it.value }
            (MailApi.thread(threadId) as? MailResult.Ok)?.let { meta = it.value }
            when (val r = MailApi.messages(threadId)) {
                is MailResult.Ok -> {
                    messages = r.value
                    val latest = r.value.lastOrNull { it.serverGoneAt == null } ?: r.value.lastOrNull()
                    if (latest != null && expanded.isEmpty()) toggle(latest)
                }
                is MailResult.Failed -> problem = r.why
            }
            loading = false
            jobs = MailApi.jobsOn(threadId)
        }
    }

    fun toggle(m: MailMessage) {
        if (m.id in expanded) { expanded.remove(m.id); return }
        expanded.add(m.id)
        if (opened[m.id] !is MailResult.Ok) open(m)
    }

    fun open(m: MailMessage) {
        if (!opening.add(m.id)) return
        opened.remove(m.id)
        viewModelScope.launch {
            val answer = MailApi.open(m.id)
            opening.remove(m.id)
            opened[m.id] = answer
            if (answer is MailResult.Ok && answer.value.isSeen && !m.isSeen) {
                messages = messages.map { if (it.id == m.id) it.copy(isSeen = true) else it }
                MailApi.refreshAccess()
            }
        }
    }

    fun star() {
        val now = meta ?: return
        change({ meta = it.copy(isStarred = !now.isStarred) }) { MailApi.setStarred(threadId, !now.isStarred) }
    }

    /** Archives, throws away, or with neither puts it back in the inbox. */
    fun file(archived: Boolean, trashed: Boolean, done: () -> Unit) {
        viewModelScope.launch {
            when (val r = MailApi.setFiled(threadId, archived, trashed)) {
                is MailResult.Ok -> { MailApi.refreshAccess(); done() }
                is MailResult.Failed -> problem = r.why
            }
        }
    }

    fun markUnread(m: MailMessage, done: () -> Unit) {
        viewModelScope.launch {
            when (val r = MailApi.markUnread(m.id)) {
                is MailResult.Ok -> { MailApi.refreshAccess(); done() }
                is MailResult.Failed -> problem = r.why
            }
        }
    }

    private fun change(shown: (MailThreadMeta) -> Unit, ask: suspend () -> MailResult<Unit>) {
        val before = meta ?: return
        shown(before)
        viewModelScope.launch {
            val r = ask()
            if (r is MailResult.Failed) { meta = before; problem = r.why }
        }
    }
}

/** How a letter was started. Blank fields simply were not asked for. */
data class ComposeStart(
    val draftId: String = "",
    val messageId: String = "",
    /** "reply", "replyall" or "forward", with [messageId]. */
    val kind: String = "",
    val to: String = "",
    val jobSyncId: String = "",
    /** The job's photos to attach, by sync id (PhotosEmail.encode), with [jobSyncId]. */
    val photos: String = ""
)

/** What to say under the letter. The screen owns the words. */
enum class ComposeNote {
    DRAFT_SAVED, DRAFT_UNSCHEDULED, DRAFT_GONE, DRAFT_NO_FILES, IS_SCHEDULED, EARLIER_WENT,
    LATER_NO_REPLY, LATER_NO_FILES, LATER_PAST, LATER_NO_ANSWER,
    NO_SENDER, NEEDS_COMPANY_EMAIL, BAD_ADDRESS, NEED_RECIPIENT, TOO_MANY, TOO_LONG,
    FILES_LIMIT, FILE_FAILED, UNFILLED, MAYBE_SENT, NOT_SENT, FAILED,
    PHOTOS_GONE, PHOTOS_UNREADABLE, PHOTOS_NO_COMPANY, PHOTOS_NO_CERTIFICATE
}

/** [words] goes into the note's sentence, when it has a place for them. */
data class ComposeSays(val note: ComposeNote, val words: String = "", val bad: Boolean = false)

class OutgoingFile(val name: String, val type: String, val bytes: ByteArray) {
    /** Where it was put for mail-send, once it was. */
    @Volatile var path: String? = null
}

/** A file on the letter being forwarded. It is already on the server. */
data class ForwardedFile(val idx: Int, val name: String, val size: Long)

/**
 * A letter being written. The rules are the office's (saveComposeDraft,
 * scheduleCompose and sendCompose in website/dashboard.html), because both write
 * the same rows: a draft started here is finished there and the other way round.
 *
 * Three of them carry the weight. The send id stays the same until the server
 * says for certain what became of the letter, so pressing Send again after a
 * lost answer can never send two. Touching a scheduled letter takes its time off
 * first, so half a sentence never leaves by itself. And what is on screen is in
 * the row before the row gets a time.
 */
class MailComposeViewModel(
    private val app: FenceEstimatorApp,
    private val start: ComposeStart,
    /** Builds what goes below a reply or a forward, in the person's language. */
    private val original: (MailMessage, String, Boolean) -> String,
    /** The photos letter's words, in the person's language. Only read with [ComposeStart.photos]. */
    private val photosWords: PhotosEmail.Words? = null
) : ViewModel() {
    var to by mutableStateOf(start.to)
    var cc by mutableStateOf("")
    var bcc by mutableStateOf("")
    var subject by mutableStateOf("")
    var body by mutableStateOf("")
    var from by mutableStateOf("")
    val files = mutableStateListOf<OutgoingFile>()
    val forwarded = mutableStateListOf<ForwardedFile>()

    var senders by mutableStateOf<MailSenders?>(null); private set
    var people by mutableStateOf<List<MailText.Known>>(emptyList()); private set
    var loading by mutableStateOf(true); private set
    /** Why the letter could not be opened at all. Nothing can be written over it. */
    var cannotOpen by mutableStateOf<String?>(null); private set
    var says by mutableStateOf<ComposeSays?>(null); private set
    /** True from the press until the server has answered. Nothing can change meanwhile. */
    var sending by mutableStateOf(false); private set
    var isReply by mutableStateOf(start.kind.startsWith("reply")); private set
    var isForward by mutableStateOf(start.kind == "forward"); private set
    var jobSyncId by mutableStateOf(start.jobSyncId); private set
    /** The office's templates. Empty means no picker. */
    var templates by mutableStateOf<List<MailTemplate>>(emptyList()); private set
    /** Null before any template; after one, the placeholders still standing (empty: all filled). */
    var templateMissing by mutableStateOf<List<String>?>(null); private set
    /** A template is being filled in (the job's total is asked for). */
    var templating by mutableStateOf(false); private set
    /** Sends left today, as the office's Mail page shows it. Null: no line. Never waited on by a send. */
    var allowance by mutableStateOf<com.fenceestimator.app.cloud.MailAllowance?>(null); private set

    private var replyTo: String? = null
    private var forwardOf: String? = null
    private var threadId: String? = null
    private var quoteSendFor: String? = null
    private var sendId = UUID.randomUUID().toString()
    private val folder = UUID.randomUUID().toString()

    /** The row this letter lives in, once the server has it. */
    private var draftId: String? = null
    /** Minted before the first save, so a lost reply cannot make a second draft. */
    private var firstId: String? = null
    /** The row has a time on it. The next save takes it off. */
    private var armed = false
    private var unsure = false
    private var warnedAbout = ""
    private var kept = listOf<String>()
    private val saving = Mutex()

    private fun now() = listOf(from, to, cc, bcc, subject, body)

    /** Something was written that Drafts does not have. */
    val changed: Boolean get() = !loading && cannotOpen == null && now() != kept

    init {
        viewModelScope.launch { open() }
        viewModelScope.launch { allowance = MailApi.allowance() }
    }

    private suspend fun open() {
        val s = (MailApi.senders() as? MailResult.Ok)?.value
        senders = s
        var prefer: String? = null
        when {
            start.draftId.isNotBlank() -> when (val r = MailApi.draft(start.draftId)) {
                is MailResult.Failed -> cannotOpen = r.why
                is MailResult.Ok -> {
                    val d = r.value
                    if (d == null || d.sendState == "sent") says = ComposeSays(ComposeNote.DRAFT_GONE, bad = true).also { cannotOpen = "" }
                    else prefer = fill(d)
                }
            }
            start.messageId.isNotBlank() -> {
                val m = (MailApi.message(start.messageId) as? MailResult.Ok)?.value
                val words = MailApi.open(start.messageId)
                if (m == null) cannotOpen = (words as? MailResult.Failed)?.why ?: MailApi.NO_WORDS
                else { answer(m, (words as? MailResult.Ok)?.value, s ?: MailSenders()); prefer = s?.answering(m) }
            }
        }
        val usable = s?.usable.orEmpty()
        from = prefer?.takeIf { it in usable } ?: usable.firstOrNull().orEmpty()
        if (from.isBlank() && cannotOpen == null) {
            says = ComposeSays(if (s?.fenceflow?.needsCompanyEmail == true) ComposeNote.NEEDS_COMPANY_EMAIL else ComposeNote.NO_SENDER, bad = true)
        } else if (cannotOpen == null && start.draftId.isBlank() && start.messageId.isBlank()) {
            takePhotos()
        }
        kept = now()
        loading = false
        val customers = app.repository.observeJobs().first().map { MailPerson(it.customerName, it.email) }
        people = MailText.addressBook(MailApi.written(), customers, s?.own.orEmpty(), s?.replyDomain)
        if (cannotOpen == null) templates = MailApi.templates()
    }

    /**
     * Puts [t] on the letter, filled from the letter's job and the company.
     * [dateText] writes the job's day as the person reads dates.
     */
    fun useTemplate(t: MailTemplate, dateText: (Long) -> String) {
        if (sending || loading || templating) return
        templating = true
        viewModelScope.launch {
            try {
                val job = jobSyncId.takeIf { it.isNotBlank() }
                    ?.let { id -> app.repository.getAllJobs().firstOrNull { it.syncId == id } }
                val total = job?.let { MailApi.jobTotal(it.syncId) }
                val profile = app.settingsStore.profile.first()
                val facts = MailTemplates.Facts(
                    customerName = job?.customerName,
                    companyName = profile.businessName,
                    companyPhone = profile.phone,
                    jobAddress = job?.address,
                    jobDate = job?.scheduledDate?.let(dateText),
                    quoteTotal = total?.asMoney()
                )
                // Send was pressed meanwhile: the letter on its way is the one on screen.
                if (sending) return@launch
                // What is on screen now, not at the press: words typed meanwhile stay.
                val done = MailTemplates.apply(t, facts, subject, body)
                subject = done.subject
                body = done.body
                templateMissing = done.missing
            } finally {
                templating = false
            }
        }
    }

    /** Puts a saved letter back on screen. Answers the sender it was started with. */
    private suspend fun fill(d: MailDraft): String? {
        if (d.kind.startsWith("reply") && d.threadId != null) {
            // The draft keeps its conversation, not the message. Any message of
            // it keeps the answer inside; opened as a new letter it would leave.
            when (val r = MailApi.messages(d.threadId)) {
                is MailResult.Failed -> { cannotOpen = r.why; return null }
                is MailResult.Ok -> {
                    val started = CloudTime.parseMillis(d.createdAt) ?: Long.MAX_VALUE
                    val before = r.value.filter { (CloudTime.parseMillis(it.receivedAt) ?: 0) <= started }.asReversed()
                    val writingTo = MailText.addresses(d.toText).ok
                    val parent = before.firstOrNull { m ->
                        (m.replyToList.map { it.address } + m.fromAddress).any { it.lowercase() in writingTo }
                    } ?: before.firstOrNull()
                    replyTo = parent?.id
                    threadId = d.threadId.takeIf { parent != null }
                }
            }
        }
        isReply = replyTo != null
        to = d.toText; cc = d.ccText; bcc = d.bccText; subject = d.subject; body = d.body
        jobSyncId = d.jobSyncId.orEmpty()
        quoteSendFor = d.quoteSendFor
        draftId = d.id
        armed = d.sendAt != null && d.sendState != "failed"
        // A letter that is waiting keeps its send id: if the timer takes it while
        // it is being sent by hand, the second copy is refused. A failed one needs
        // a new id, because the old one only answers "already tried" from now on.
        if (armed) d.clientSendId?.let { sendId = it }
        says = when {
            armed -> ComposeSays(ComposeNote.IS_SCHEDULED, d.sendAt.orEmpty())
            d.sendState == "failed" -> ComposeSays(ComposeNote.FAILED, d.sendError.orEmpty(), bad = true)
            d.kind == "forward" -> ComposeSays(ComposeNote.DRAFT_NO_FILES)
            else -> null
        }
        return d.accountId ?: MailApi.FENCEFLOW
    }

    private fun answer(m: MailMessage, letter: MailOpened?, s: MailSenders) {
        val words = letter?.takeIf { it.state == "ok" }?.words ?: MailText.oneLine(m.snippet)
        subject = MailText.replySubject(m.subject, forward = isForward)
        body = original(m, words, isForward)
        if (isForward) {
            forwardOf = m.id
            forwarded += letter?.attachments.orEmpty()
                .filter { it.state == "stored" && it.disposition != "inline" }
                .map { ForwardedFile(it.idx, MailText.oneLine(it.filename), it.size) }
        } else {
            replyTo = m.id
            threadId = m.threadId
            val who = MailText.replyTo(
                m.sentByUs, m.fromAddress, m.replyToList, m.toList, m.ccList,
                all = start.kind == "replyall", own = s.own, replyDomain = s.replyDomain
            )
            to = who.to.joinToString(", ")
            cc = who.cc.joinToString(", ")
        }
    }

    /**
     * The job's ticked photos on a new letter to the customer, with the office's
     * words. All of them or none: a letter saying "attached" never goes with
     * one photo missing, so on any trouble the letter stays blank and says why.
     */
    private suspend fun takePhotos() {
        val ids = PhotosEmail.decode(start.photos)
        val words = photosWords
        if (ids.isEmpty() || words == null || jobSyncId.isBlank()) return
        val job = app.repository.getAllJobs().firstOrNull { it.syncId == jobSyncId }
        if (job == null) { says = ComposeSays(ComposeNote.PHOTOS_GONE, bad = true); return }
        val profile = app.settingsStore.profile.first()
        val photos = PhotosEmail.gather(ids, app.repository.getPhotos(job.id), profile.businessName) { readPhoto(it) }
        // Ticked on the job screen; asked again here, because the job may have
        // been reopened (or its terms changed) since.
        val certificate = PhotosEmail.wantsCertificate(start.photos)
        val ready = if (!certificate) photos else {
            val sheet = if (WarrantyCertificate.offered(job, profile)) WarrantyCertificate.sheet(job, profile) else null
            val pdf = sheet?.let {
                withContext(Dispatchers.Default) {
                    try { WarrantyCertificatePdf.render(it) } catch (e: Exception) { null }
                }
            }
            PhotosEmail.withCertificate(photos, sheet?.fileName.orEmpty(), pdf)
        }
        says = when (ready) {
            is PhotosEmail.Ready.Ok -> {
                files += ready.files.map { OutgoingFile(it.name, it.type, it.bytes) }
                val letter = PhotosEmail.letter(
                    words, PhotosEmail.Facts(profile.businessName, profile.phone, job.customerName, job.address),
                    certificate = certificate
                )
                if (subject.isBlank()) subject = letter.subject
                if (body.isBlank()) body = letter.body
                null
            }
            PhotosEmail.Ready.Gone -> ComposeSays(ComposeNote.PHOTOS_GONE, bad = true)
            PhotosEmail.Ready.Unreadable -> ComposeSays(ComposeNote.PHOTOS_UNREADABLE, bad = true)
            PhotosEmail.Ready.TooBig -> ComposeSays(ComposeNote.FILES_LIMIT, bad = true)
            PhotosEmail.Ready.NoCompany -> ComposeSays(ComposeNote.PHOTOS_NO_COMPANY, bad = true)
            PhotosEmail.Ready.NoCertificate -> ComposeSays(ComposeNote.PHOTOS_NO_CERTIFICATE, bad = true)
        }
    }

    /** The photo as the cloud keeps it (ImageCompressor), fetched first when only the cloud has it. */
    private suspend fun readPhoto(p: JobPhoto): PhotosEmail.Picture? = withContext(Dispatchers.IO) {
        val here = p.filePath.takeIf { it.isNotBlank() && File(it).length() > 0L }
            ?: p.storagePath?.let { FileSync.ensureLocal(app, it, "photos") }
            ?: return@withContext null
        // Its own folder: the uploader writes and deletes the same names in cacheDir.
        val folder = File(app.cacheDir, "photos-email").apply { mkdirs() }
        val small = ImageCompressor.compressForUpload(here, folder)
        try {
            PhotosEmail.Picture(File(small).readBytes(), small)
        } catch (e: java.io.IOException) {
            null
        } finally {
            if (small != here) File(small).delete()
        }
    }

    fun clearSays() { says = null }

    /** False when it would pass the limit; nothing is added then. */
    fun attach(file: OutgoingFile): Boolean {
        val count = files.size + forwarded.size + 1
        val bytes = files.sumOf { it.bytes.size.toLong() } + forwarded.sumOf { it.size } + file.bytes.size
        if (count > MailText.MAX_FILES || bytes > MailText.MAX_FILES_BYTES) {
            says = ComposeSays(ComposeNote.FILES_LIMIT, bad = true)
            return false
        }
        // Two photos can share a name, and the second would be taken for the first.
        val names = files.map { it.name }
        var name = file.name
        var n = 2
        while (name in names) name = "${n++}-${file.name}"
        files += if (name == file.name) file else OutgoingFile(name, file.type, file.bytes)
        return true
    }

    /** Keeps the letter in Drafts. True when what is on screen is there. */
    suspend fun save(always: Boolean = false): Boolean = saving.withLock {
        if (loading || cannotOpen != null) return@withLock false
        val onScreen = now()
        if (!always && onScreen == kept) return@withLock true
        val company = app.session.state.value.companyId
        val me = MailApi.myId
        if (company == null || me == null) { says = ComposeSays(ComposeNote.FAILED, MailApi.SIGNED_OUT, bad = true); return@withLock false }
        val row = buildJsonObject {
            put("company_id", company)
            put("author_id", me)
            // Null means FenceFlowApp, for the office and for the timer alike.
            put("account_id", if (from.isBlank() || from == MailApi.FENCEFLOW) JsonNull else JsonPrimitive(from))
            put("thread_id", threadId)
            put("kind", if (forwardOf != null) "forward" else if (replyTo != null) "reply" else "new")
            put("to_text", to.take(2000))
            put("cc_text", cc.take(2000))
            put("bcc_text", bcc.take(2000))
            put("subject", subject.take(MailText.MAX_SUBJECT))
            put("body", body.take(100_000))
            put("job_sync_id", jobSyncId.ifBlank { null })
            put("updated_at", CloudTime.format(System.currentTimeMillis()))
            if (quoteSendFor != null) put("quote_send_for", quoteSendFor)
            if (armed) put("send_at", JsonNull)
        }
        var went = false
        val existing = draftId
        var r = if (existing == null) addDraft(row)
            else MailApi.saveDraft(existing, row, isNew = false, onlyIfWaiting = armed)
        if (armed && existing != null && r is MailResult.Ok && !r.value) {
            // Not waiting any more. Either it is leaving now, or it is gone.
            val state = (MailApi.draft(existing) as? MailResult.Ok)?.value?.sendState
            if (state == "sending" || state == "sent") {
                went = true
                earlierWent()
                r = addDraft(row)
            }
        }
        when (r) {
            is MailResult.Failed -> { says = ComposeSays(ComposeNote.FAILED, r.why, bad = true); false }
            is MailResult.Ok -> if (!r.value) { says = ComposeSays(ComposeNote.DRAFT_GONE, bad = true); false } else {
                if (draftId == null) draftId = firstId
                kept = onScreen
                says = when {
                    went -> ComposeSays(ComposeNote.EARLIER_WENT, bad = true)
                    armed -> ComposeSays(ComposeNote.DRAFT_UNSCHEDULED)
                    files.isNotEmpty() -> ComposeSays(ComposeNote.DRAFT_NO_FILES)
                    else -> says?.takeIf { it.note == ComposeNote.DRAFT_UNSCHEDULED || it.note == ComposeNote.EARLIER_WENT }
                        ?: ComposeSays(ComposeNote.DRAFT_SAVED)
                }
                armed = false
                !went
            }
        }
    }

    private suspend fun addDraft(row: JsonObject): MailResult<Boolean> {
        val id = firstId ?: UUID.randomUUID().toString().also { firstId = it }
        return MailApi.saveDraft(id, row, isNew = true)
    }

    /** The scheduled letter left while it was being changed. This is another letter from here on. */
    private fun earlierWent() {
        armed = false
        draftId = null
        firstId = null
        sendId = UUID.randomUUID().toString()
    }

    /** Throws the letter away. A waiting one is cancelled by the same stroke. */
    fun discard(done: () -> Unit) {
        viewModelScope.launch {
            saving.withLock {
                val id = draftId ?: firstId
                if (id != null) when (val r = MailApi.deleteDraft(id)) {
                    is MailResult.Failed -> { says = ComposeSays(ComposeNote.FAILED, r.why, bad = true); return@withLock }
                    is MailResult.Ok -> Unit
                }
                kept = now()
                done()
            }
        }
    }

    /** Who it goes to, or null with the reason on screen. */
    private fun recipients(): Triple<List<String>, List<String>, List<String>>? {
        val (t, c, b) = listOf(to, cc, bcc).map { MailText.addresses(it) }
        val bad = t.bad + c.bad + b.bad
        val most = if (from == MailApi.FENCEFLOW) MailText.MAX_PEOPLE_FENCEFLOW else MailText.MAX_PEOPLE_MAILBOX
        val wrong = when {
            from.isBlank() -> ComposeSays(ComposeNote.NO_SENDER, bad = true)
            bad.isNotEmpty() -> ComposeSays(ComposeNote.BAD_ADDRESS, bad.take(3).joinToString(", ") { MailText.oneLine(it) }, bad = true)
            t.ok.isEmpty() -> ComposeSays(ComposeNote.NEED_RECIPIENT, bad = true)
            (t.ok + c.ok + b.ok).distinct().size > most -> ComposeSays(ComposeNote.TOO_MANY, most.toString(), bad = true)
            body.toByteArray().size > MailText.MAX_TEXT_BYTES -> ComposeSays(ComposeNote.TOO_LONG, bad = true)
            else -> null
        }
        if (wrong != null) { says = wrong; return null }
        // Once, then the person is taken at their word.
        val blanks = MailText.unfilled(subject, body).joinToString(", ") { "{{$it}}" }
        if (blanks.isNotEmpty() && blanks != warnedAbout) {
            warnedAbout = blanks
            says = ComposeSays(ComposeNote.UNFILLED, blanks, bad = true)
            return null
        }
        return Triple(t.ok, c.ok, b.ok)
    }

    val canWait: Boolean get() = replyTo == null && forwardOf == null

    /** Queues the letter for [at]. [done] gets the moment it is due. */
    fun sendLater(at: Long, done: (Long) -> Unit) {
        if (sending || loading) return
        if (!canWait) { says = ComposeSays(ComposeNote.LATER_NO_REPLY, bad = true); return }
        if (files.isNotEmpty()) { says = ComposeSays(ComposeNote.LATER_NO_FILES, bad = true); return }
        if (at < System.currentTimeMillis() + 60_000L) { says = ComposeSays(ComposeNote.LATER_PAST, bad = true); return }
        recipients() ?: return
        MailText.withoutPayLinks(body)?.let { body = it }
        sending = true
        app.applicationScope.launch {
            try {
                if (!save(always = true)) return@launch
                val id = draftId ?: return@launch
                val r = MailApi.saveDraft(id, buildJsonObject {
                    put("send_at", CloudTime.format(at))
                    put("send_state", JsonNull)
                    put("send_error", JsonNull)
                    put("client_send_id", sendId)
                    put("hide_cta_url", quoteSendFor != null)
                    put("quote_send_for", quoteSendFor)
                }, isNew = false)
                when {
                    r is MailResult.Ok && r.value -> { armed = true; done(at) }
                    r is MailResult.Ok -> says = ComposeSays(ComposeNote.DRAFT_GONE, bad = true)
                    // The time may be on the row. Treated as if it is, so the
                    // next change takes it off.
                    r is MailResult.Failed && !r.answered -> { armed = true; says = ComposeSays(ComposeNote.LATER_NO_ANSWER, bad = true) }
                    r is MailResult.Failed -> says = ComposeSays(ComposeNote.FAILED, r.why, bad = true)
                }
            } finally {
                sending = false
            }
        }
    }

    /** Sends it now. [done] only when the server says it went. */
    fun send(done: () -> Unit) {
        if (sending || loading) return
        val (t, c, b) = recipients() ?: return
        sending = true
        // Not this screen's scope: leaving must not cut a letter off half way.
        app.applicationScope.launch {
            try {
                val company = app.session.state.value.companyId
                for (f in files) {
                    if (f.path != null) continue
                    val path = "$company/outgoing/${MailApi.myId}/$folder/${f.name}"
                    val put = MailApi.upload(path, f.type, f.bytes)
                    if (put is MailResult.Failed) {
                        says = ComposeSays(ComposeNote.FILE_FAILED, f.name, bad = true)
                        return@launch
                    }
                    f.path = path
                }
                val onScreen = now()
                val r = MailApi.send(buildJsonObject {
                    put("client_send_id", sendId)
                    put("from_account_id", from)
                    putJsonArray("to") { t.forEach { add(it) } }
                    putJsonArray("cc") { c.forEach { add(it) } }
                    putJsonArray("bcc") { b.forEach { add(it) } }
                    put("subject", MailText.oneLine(subject).take(MailText.MAX_SUBJECT))
                    put("text", body)
                    replyTo?.let { put("reply_to_message_id", it) }
                    forwardOf?.let { of ->
                        put("forward_of_message_id", of)
                        putJsonArray("forward_attachment_idx") { forwarded.forEach { add(it.idx) } }
                    }
                    if (files.isNotEmpty()) putJsonArray("attachment_paths") { files.mapNotNull { it.path }.forEach { add(it) } }
                    if (jobSyncId.isNotBlank()) put("job_sync_id", jobSyncId)
                    if (quoteSendFor != null) put("hide_cta_url", true)
                })
                val happened = r.state == MailApi.SendState.SENT || r.state == MailApi.SendState.UNSURE
                // "Already sent" on the first press of a scheduled letter means the
                // timer sent it: the version that was waiting, not this one.
                if (r.duplicate && armed && !unsure && onScreen != kept && happened) {
                    earlierWent()
                    says = ComposeSays(ComposeNote.EARLIER_WENT, bad = true)
                    return@launch
                }
                when (r.state) {
                    MailApi.SendState.SENT -> {
                        saving.withLock {
                            (draftId ?: firstId)?.let { MailApi.deleteDraft(it) }
                            draftId = null
                            kept = now()
                        }
                        quoteSendFor?.let { stampQuote(it) }
                        MailApi.refreshAccess()
                        done()
                    }
                    MailApi.SendState.UNSURE -> { unsure = true; says = ComposeSays(ComposeNote.MAYBE_SENT, bad = true) }
                    MailApi.SendState.FAILED -> {
                        sendId = UUID.randomUUID().toString()
                        says = ComposeSays(ComposeNote.NOT_SENT, r.why, bad = true)
                    }
                    MailApi.SendState.REFUSED -> says = ComposeSays(ComposeNote.NOT_SENT, r.why, bad = true)
                }
                // Still on this screen: the line follows what the server now counts
                // (a refusal for the limit is then explained by the line itself).
                if (r.state != MailApi.SendState.SENT) viewModelScope.launch { allowance = MailApi.allowance() }
            } finally {
                sending = false
            }
        }
    }

    /** A quote that was waiting, sent by hand instead: the job says so, as it would have. */
    private suspend fun stampQuote(syncId: String) {
        val job = app.repository.getAllJobs().firstOrNull { it.syncId == syncId } ?: return
        val at = com.fenceestimator.app.ui.jobs.markQuoteSent(app, syncId, job.quoteSentAt) ?: return
        app.repository.getJob(job.id)?.let {
            app.repository.updateJob(it.copy(quoteSentAt = it.quoteSentAt ?: at, status = it.statusOnceQuoteSent))
        }
    }
}
