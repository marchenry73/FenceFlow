package com.fenceestimator.app.cloud

import android.content.Context
import com.fenceestimator.app.R
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.statusOnceQuoteSent
import com.fenceestimator.app.notify.Notifications
import com.fenceestimator.app.ui.components.wordsIn
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

/**
 * A QUOTE EMAIL THAT WAITS FOR SIGNAL, ON THIS PHONE.
 *
 * The quote is priced in the yard, and the yard often has no bars. "Send it
 * later" queues on the server, which needs the signal this is waiting for, so
 * it could only ever say "no connection". This keeps the letter here instead
 * and sends it, through the same mail-send path as the button, the first time
 * a sync gets through -- with the app open, or from the hourly background job
 * when it is closed.
 *
 * It never sends a letter the job no longer agrees with: the job gone, the
 * customer's email changed, the job cancelled, another account signed in, or
 * more than [KEEP_FOR_MS] waited. Each of those is dropped and SAID, in a
 * notification, never silently.
 *
 * It never sends twice: only an answer that proves nothing left (no route to
 * the server at all) keeps it waiting. "Couldn't confirm" is the end of it,
 * with a note to look in Sent -- the same rule the button follows.
 *
 * No payment link, as the server-side "Send it later": a link is locked to the
 * amount owed when it is made, and that is decided at send time by a person.
 */
@Serializable
data class QueuedQuote(
    val jobId: Long,
    val jobSyncId: String,
    val to: String,
    val subject: String,
    /** The letter, with [QuoteOutboxRules.LINK] where the quote link goes. */
    val body: String,
    val queuedAt: Long,
    /** Who pressed it: a letter never goes out under somebody else's sign-in. */
    val queuedBy: String,
    val companyId: String,
)

/** What the outbox reads of the job in the cloud just before it sends. */
@Serializable
internal data class OutboxJobRow(
    @kotlinx.serialization.SerialName("quote_token") val quoteToken: String? = null,
    @kotlinx.serialization.SerialName("quote_last_sent_at") val quoteLastSentAt: String? = null,
)

/** What to do with a waiting letter. Pure, so every rule is tested. */
internal object QuoteOutboxRules {
    /** Stands in for the quote link until there is one to put there. */
    const val LINK = "{{fenceflow_quote_link}}"

    /** Two days: a quote arriving on the third day, unannounced, is a surprise, not a service. */
    const val KEEP_FOR_MS = 48 * 60 * 60 * 1000L

    enum class Why { JOB_GONE, EMAIL_CHANGED, CANCELLED, ALREADY_SENT, TOO_OLD, OTHER_ACCOUNT, MAY_HAVE_GONE, REFUSED }

    sealed interface Step {
        object Send : Step
        object Wait : Step
        data class Drop(val why: Why, val detail: String = "") : Step
        object Done : Step
    }

    fun sameAddress(a: String, b: String): Boolean = a.trim().equals(b.trim(), ignoreCase = true)

    /**
     * Before anything is asked of the network. [signedInAs] and [companyId]
     * are null while signed out: then it waits, since signing back in is the
     * ordinary end of that.
     */
    fun beforeSending(q: QueuedQuote, job: Job?, signedInAs: String?, companyId: String?, now: Long): Step = when {
        // First: somebody else on this phone hears nothing of the letter's
        // customer, and their jobs (or none) say nothing about it.
        signedInAs != null && companyId != null &&
            (!sameAddress(signedInAs, q.queuedBy) || companyId != q.companyId) -> Step.Drop(Why.OTHER_ACCOUNT)
        job == null || job.syncId != q.jobSyncId -> Step.Drop(Why.JOB_GONE)
        job.cancelledAt != null -> Step.Drop(Why.CANCELLED)
        !sameAddress(job.email, q.to) -> Step.Drop(Why.EMAIL_CHANGED)
        // Sent from somewhere else meanwhile (the office, this phone by hand).
        // Only a first send moves this stamp; a resend is caught by beforeSendingCloud.
        (job.quoteSentAt ?: Long.MIN_VALUE) >= q.queuedAt -> Step.Drop(Why.ALREADY_SENT)
        // A clock set back gives a negative age: that is not "fresh" either.
        now - q.queuedAt !in 0..KEEP_FOR_MS -> Step.Drop(Why.TOO_OLD)
        signedInAs == null || companyId == null -> Step.Wait
        else -> Step.Send
    }

    /** The notification names the customer, except to another account signed in on this phone. */
    fun mayName(step: Step): Boolean = !(step is Step.Drop && step.why == Why.OTHER_ACCOUNT)

    /**
     * Just before sending, from the cloud's own row. [lastSentAt] is
     * jobs.quote_last_sent_at (r83): the server stamps it on EVERY send, a
     * resend from the office or its "Send it later" included, which the phone's
     * first-send date never shows. Null (never sent, or not readable) sends.
     */
    fun beforeSendingCloud(q: QueuedQuote, lastSentAt: Long?): Step =
        if (lastSentAt != null && lastSentAt >= q.queuedAt) Step.Drop(Why.ALREADY_SENT) else Step.Send

    /** PostgREST's refusal of a server without r83's column, as the functions read it. */
    fun missingLastSent(message: String?): Boolean = message.orEmpty().contains("quote_last_sent_at")

    /** mail-send's answer. Only "it never left this phone" may be tried again. */
    fun afterSending(result: QuoteEmailApi.Result): Step = when (result) {
        is QuoteEmailApi.Result.Sent -> Step.Done
        is QuoteEmailApi.Result.Failed -> when {
            result.neverLeft -> Step.Wait
            result.unsure -> Step.Drop(Why.MAY_HAVE_GONE)
            else -> Step.Drop(Why.REFUSED, result.why)
        }
    }

    /** The letter with its link. A body without the stand-in is refused, not sent linkless. */
    fun withLink(body: String, url: String): String? =
        if (LINK !in body || url.isBlank()) null else body.replace(LINK, url)

    fun quoteUrl(token: String): String = "https://fenceflowapp.com/quote.html?t=$token"

    /**
     * The same page, opened by the company itself (the job screen's "Open quote
     * page"): `&office=1` keeps quote.html from telling quote-view its language,
     * so the owner checking a Spanish customer's quote in English does not turn
     * her next automatic letters English (r130, as the office's Preview it).
     * Never for a link that is shared or emailed: that one is hers.
     */
    fun officeQuoteUrl(url: String): String = url + (if ('?' in url) "&" else "?") + "office=1"
}

/**
 * The outbox and the person's own Send (or "Send it later"), one at a time.
 *
 * Signal comes back, the sync wakes the outbox, and he presses Send with the
 * "waiting" line still on screen. Without this both went: mail-send's
 * duplicate guard keys on one id per letter, and the outbox's answer clears
 * that id, so the hand press got a new one. Now the hand press waits for a
 * send already going, takes the letter back, and learns whether it went.
 */
internal class SendTurns {
    private val mutex = Mutex()
    /** jobId to (queuedAt of the letter, how the outbox settled it). */
    private val settled = java.util.concurrent.ConcurrentHashMap<Long, Pair<Long, QuoteOutboxRules.Step>>()

    suspend fun <T> outbox(block: suspend () -> T): T = mutex.withLock { block() }

    fun settled(q: QueuedQuote, step: QuoteOutboxRules.Step) {
        settled[q.jobId] = q.queuedAt to step
    }

    /**
     * [waiting] is the letter that was on screen when he pressed. Runs
     * [takeBack] inside the turn, so the outbox cannot start it afterwards.
     * True when the outbox sent that very letter (or may have): the press
     * should stop and say so. Pressing again finds nothing waiting and sends.
     */
    suspend fun byHand(waiting: QueuedQuote, takeBack: () -> Unit): Boolean = mutex.withLock {
        takeBack()
        val (at, step) = settled[waiting.jobId] ?: return@withLock false
        at == waiting.queuedAt &&
            (step == QuoteOutboxRules.Step.Done || step == QuoteOutboxRules.Step.Drop(QuoteOutboxRules.Why.MAY_HAVE_GONE))
    }
}

class QuoteOutbox(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val session: SessionManager,
    private val autoSync: () -> AutoSync,
    private val context: Context,
    private val language: suspend () -> AppLanguage,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val list = ListSerializer(QueuedQuote.serializer())
    private val prefs by lazy { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }

    private val _waiting = MutableStateFlow<List<QueuedQuote>>(emptyList())
    /** Every letter waiting for signal, for the job screen to show and take back. */
    val waiting: StateFlow<List<QueuedQuote>> = _waiting

    /** The sync loop, the background job and the buttons may arrive together; one letter goes once. */
    private val turns = SendTurns()

    fun start() {
        _waiting.value = read()
        scope.launch {
            // Every pass that got through is a chance: signal, a session, the job up there.
            autoSync().state.map { it.lastSyncedAt }.distinctUntilChanged().collect {
                if (it != null && _waiting.value.isNotEmpty()) runCatching { sendWaiting() }
            }
        }
    }

    /** Holds the letter for this job, replacing one already waiting for it. */
    fun add(q: QueuedQuote) = synchronized(this) {
        write(_waiting.value.filter { it.jobId != q.jobId } + q)
    }

    /** "Don't send it." */
    fun remove(jobId: Long) = synchronized(this) {
        write(_waiting.value.filter { it.jobId != jobId })
    }

    /**
     * Sending by hand, or scheduling on the server, while [waiting] was on
     * screen. Waits out a send already going and takes the letter back; true
     * when the outbox sent it (or may have) meanwhile, see [SendTurns.byHand].
     */
    suspend fun handOver(waiting: QueuedQuote): Boolean = turns.byHand(waiting) { remove(waiting.jobId) }

    /** From [com.fenceestimator.app.notify.AlertCheckService], with the app closed. */
    suspend fun checkOnce() {
        if (_waiting.value.isEmpty()) _waiting.value = read()
        if (_waiting.value.isEmpty()) return
        // The job may exist only on this phone: put it up there first.
        val asked = System.currentTimeMillis()
        val sync = autoSync()
        sync.requestSync()
        withTimeoutOrNull(SYNC_WAIT_MS) { sync.state.first { (it.lastSyncedAt ?: 0L) >= asked } }
        sendWaiting()
    }

    suspend fun sendWaiting() = turns.outbox {
        for (q in _waiting.value) {
            // Taken back while an earlier one was going.
            if (_waiting.value.none { it === q }) continue
            val who = session.state.value
            val job = repository.getJob(q.jobId)
            val signedIn = who.signedIn && SupabaseModule.isConfigured && SupabaseModule.hasLiveSession()
            val step = QuoteOutboxRules.beforeSending(
                q, job,
                signedInAs = if (signedIn) who.email else null,
                companyId = if (signedIn) who.companyId else null,
                now = System.currentTimeMillis(),
            )
            when (step) {
                is QuoteOutboxRules.Step.Drop -> settle(q, job, step)
                QuoteOutboxRules.Step.Send -> sendOne(q, job!!)
                else -> Unit
            }
        }
    }

    private suspend fun sendOne(q: QueuedQuote, job: Job) {
        // No token yet: the job has not landed. The next pass that gets through tries again.
        val row = readCloudRow(q.jobSyncId) ?: return
        val token = row.quoteToken?.takeIf { it.isNotBlank() } ?: return
        // Sent again from the office (or its "Send it later") while this waited.
        val cloudStep = QuoteOutboxRules.beforeSendingCloud(q, CloudTime.parseMillis(row.quoteLastSentAt))
        if (cloudStep is QuoteOutboxRules.Step.Drop) {
            settle(q, job, cloudStep)
            return
        }
        val body = QuoteOutboxRules.withLink(q.body, QuoteOutboxRules.quoteUrl(token))
        if (body == null) {
            settle(q, job, QuoteOutboxRules.Step.Drop(QuoteOutboxRules.Why.REFUSED))
            return
        }
        val result = QuoteEmailApi.send(jobSyncId = q.jobSyncId, to = q.to, subject = q.subject, body = body)
        val step = QuoteOutboxRules.afterSending(result)
        if (step == QuoteOutboxRules.Step.Done) {
            // As the button does: the first send time stands, the status moves on.
            val at = com.fenceestimator.app.ui.jobs.markQuoteSent(context, q.jobSyncId, job.quoteSentAt)
            if (at != null) {
                repository.getJob(job.id)?.let {
                    repository.updateJob(it.copy(quoteSentAt = it.quoteSentAt ?: at, status = it.statusOnceQuoteSent))
                }
            }
        }
        if (step != QuoteOutboxRules.Step.Wait) settle(q, job, step)
    }

    /**
     * The job's token and last send, or null when it cannot be read (not
     * landed, no signal). A server without r83's column still gives the token,
     * as before, rather than never sending.
     */
    private suspend fun readCloudRow(syncId: String): OutboxJobRow? {
        suspend fun read(vararg columns: String) = SupabaseModule.client.postgrest.from("jobs")
            .select(io.github.jan.supabase.postgrest.query.Columns.list(*columns)) { filter { eq("sync_id", syncId) } }
            .decodeSingleOrNull<OutboxJobRow>()
        return runCatching { read("quote_token", "quote_last_sent_at") }
            .recoverCatching {
                if (it is kotlinx.coroutines.CancellationException || !QuoteOutboxRules.missingLastSent(it.message)) throw it
                read("quote_token")
            }
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it }
            .getOrNull()
    }

    /** Out of the queue, and said: sent, or not sent and why. */
    private suspend fun settle(q: QueuedQuote, job: Job?, step: QuoteOutboxRules.Step) {
        synchronized(this) { write(_waiting.value.filter { it !== q }) }
        turns.settled(q, step)
        val words = context.wordsIn(language())
        val customer = job?.customerName.orEmpty().ifBlank { q.to }
        val (title, body) = when (step) {
            QuoteOutboxRules.Step.Done ->
                words.getString(R.string.quote_outbox_sent_title) to
                    words.getString(R.string.quote_outbox_sent_body, customer, q.to)
            is QuoteOutboxRules.Step.Drop ->
                words.getString(R.string.quote_outbox_not_sent_title) to
                    (if (QuoteOutboxRules.mayName(step)) "$customer: " else "") + when (step.why) {
                        QuoteOutboxRules.Why.JOB_GONE -> words.getString(R.string.quote_outbox_why_gone)
                        QuoteOutboxRules.Why.EMAIL_CHANGED -> words.getString(R.string.quote_outbox_why_email)
                        QuoteOutboxRules.Why.CANCELLED -> words.getString(R.string.quote_outbox_why_cancelled)
                        QuoteOutboxRules.Why.ALREADY_SENT -> words.getString(R.string.quote_outbox_why_already)
                        QuoteOutboxRules.Why.TOO_OLD -> words.getString(R.string.quote_outbox_why_old)
                        // Said alone, so it starts the sentence.
                        QuoteOutboxRules.Why.OTHER_ACCOUNT -> words.getString(R.string.quote_outbox_why_account)
                            .replaceFirstChar { it.titlecase() }
                        QuoteOutboxRules.Why.MAY_HAVE_GONE -> words.getString(R.string.quote_outbox_why_unsure)
                        QuoteOutboxRules.Why.REFUSED ->
                            words.getString(R.string.quote_outbox_why_refused) +
                                if (step.detail.isBlank()) "" else " " + step.detail.take(140)
                    }
            else -> return
        }
        Notifications.show(context, notificationId(q.jobId), title, body, Notifications.CHANNEL_JOBS)
    }

    private fun read(): List<QueuedQuote> =
        runCatching { json.decodeFromString(list, prefs.getString(KEY, null) ?: "[]") }.getOrDefault(emptyList())

    private fun write(next: List<QueuedQuote>) {
        // commit, not apply: a letter the person was told is waiting must survive the process.
        prefs.edit().putString(KEY, json.encodeToString(list, next)).commit()
        _waiting.value = next
    }

    private companion object {
        const val PREFS = "quote_outbox"
        const val KEY = "waiting"
        const val SYNC_WAIT_MS = 90_000L
        /** Clear of the other alerts' ids. */
        fun notificationId(jobId: Long): Int = 1_300_000 + (jobId % 100_000).toInt()
    }
}
