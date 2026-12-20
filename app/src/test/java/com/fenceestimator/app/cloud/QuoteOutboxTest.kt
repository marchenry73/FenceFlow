package com.fenceestimator.app.cloud

import com.fenceestimator.app.cloud.QuoteOutboxRules.Step
import com.fenceestimator.app.cloud.QuoteOutboxRules.Why
import com.fenceestimator.app.data.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A quote email that waits on the phone for signal (owner's ideas list, phone drawing 16). */
class QuoteOutboxTest {

    private fun source(p: String) = listOf(File(p), File("../$p")).first { it.exists() }.readText()

    private val now = 1_800_000_000_000L
    private val q = QueuedQuote(
        jobId = 7, jobSyncId = "s-7", to = "ann@example.com", subject = "Your quote",
        body = "Open it: ${QuoteOutboxRules.LINK}", queuedAt = now - 60_000,
        queuedBy = "Owner@Example.com", companyId = "c1",
    )
    private val job = Job(id = 7, syncId = "s-7", customerName = "Ann", email = " Ann@Example.com ")

    private fun before(j: Job? = job, who: String? = "owner@example.com", company: String? = "c1", at: Long = now) =
        QuoteOutboxRules.beforeSending(q, j, who, company, at)

    @Test
    fun `a letter the job still agrees with goes, under the account that queued it`() {
        assertEquals(Step.Send, before())
    }

    @Test
    fun `signed out it waits, signing back in is the ordinary end of that`() {
        assertEquals(Step.Wait, before(who = null))
        assertEquals(Step.Wait, before(company = null))
    }

    @Test
    fun `a letter the job no longer agrees with is dropped, never sent`() {
        assertEquals(Step.Drop(Why.JOB_GONE), before(j = null))
        assertEquals(Step.Drop(Why.JOB_GONE), before(j = job.copy(syncId = "other")))
        assertEquals(Step.Drop(Why.CANCELLED), before(j = job.copy(cancelledAt = now)))
        assertEquals(Step.Drop(Why.EMAIL_CHANGED), before(j = job.copy(email = "bob@example.com")))
        assertEquals(Step.Drop(Why.EMAIL_CHANGED), before(j = job.copy(email = "")))
        assertEquals(Step.Drop(Why.OTHER_ACCOUNT), before(who = "crew@example.com"))
        assertEquals(Step.Drop(Why.OTHER_ACCOUNT), before(company = "c2"))
    }

    @Test
    fun `another account signed in is told nothing of the letter's customer, whatever its jobs say`() {
        // Another company's login usually has none of these jobs: that must
        // not read as "job gone" with the old customer's address in it.
        assertEquals(Step.Drop(Why.OTHER_ACCOUNT), before(j = null, who = "crew@example.com"))
        assertEquals(Step.Drop(Why.OTHER_ACCOUNT), before(j = job.copy(cancelledAt = now), company = "c2"))
        assertEquals(Step.Drop(Why.OTHER_ACCOUNT), before(j = job, at = now + 10 * QuoteOutboxRules.KEEP_FOR_MS, who = "crew@example.com"))
        assertFalse(QuoteOutboxRules.mayName(Step.Drop(Why.OTHER_ACCOUNT)))
        assertTrue(QuoteOutboxRules.mayName(Step.Drop(Why.JOB_GONE)))
        assertTrue(QuoteOutboxRules.mayName(Step.Done))
        val settle = source("app/src/main/java/com/fenceestimator/app/cloud/QuoteOutbox.kt")
            .substringAfter("private suspend fun settle(").substringBefore("Notifications.show(")
        assertTrue(settle.contains("""(if (QuoteOutboxRules.mayName(step)) "${'$'}customer: " else "")"""))
    }

    @Test
    fun `a quote first sent another way while it waited is not sent again, an older send is a resend and goes`() {
        assertEquals(Step.Drop(Why.ALREADY_SENT), before(j = job.copy(quoteSentAt = q.queuedAt + 5_000)))
        assertEquals(Step.Send, before(j = job.copy(quoteSentAt = q.queuedAt - 86_400_000)))
    }

    @Test
    fun `a resend from the office while it waited is seen in the cloud's last-sent stamp, and not sent twice`() {
        // The first-send date stays put on a resend; only quote_last_sent_at (r83) moves.
        assertEquals(Step.Send, before(j = job.copy(quoteSentAt = q.queuedAt - 86_400_000)))
        assertEquals(Step.Drop(Why.ALREADY_SENT), QuoteOutboxRules.beforeSendingCloud(q, q.queuedAt + 1_000))
        assertEquals(Step.Drop(Why.ALREADY_SENT), QuoteOutboxRules.beforeSendingCloud(q, q.queuedAt))
        // Sent before the letter was queued, never sent, or unreadable: it goes.
        assertEquals(Step.Send, QuoteOutboxRules.beforeSendingCloud(q, q.queuedAt - 1))
        assertEquals(Step.Send, QuoteOutboxRules.beforeSendingCloud(q, null))
        assertEquals(q.queuedAt + 1_000, CloudTime.parseMillis(CloudTime.format(q.queuedAt + 1_000).replace("Z", "+00:00")))
    }

    @Test
    fun `the cloud read comes before mail-send, and a server without the column still sends`() {
        val src = source("app/src/main/java/com/fenceestimator/app/cloud/QuoteOutbox.kt").replace("\r", "")
        val sendOne = src.substringAfter("private suspend fun sendOne(").substringBefore("/** Out of the queue")
        val read = sendOne.indexOf("QuoteOutboxRules.beforeSendingCloud(q, CloudTime.parseMillis(row.quoteLastSentAt))")
        assertTrue(read > 0)
        assertTrue(read < sendOne.indexOf("QuoteEmailApi.send("))
        assertTrue(sendOne.contains("""read("quote_token", "quote_last_sent_at")"""))
        assertTrue(sendOne.contains("""read("quote_token")"""))
        assertTrue(QuoteOutboxRules.missingLastSent("column jobs.quote_last_sent_at does not exist"))
        assertFalse(QuoteOutboxRules.missingLastSent("JWT expired"))
        assertFalse(QuoteOutboxRules.missingLastSent(null))
    }

    @Test
    fun `sending by hand or scheduling on the server takes the waiting letter back`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt")
        assertTrue(Regex("""QuoteEmailApi\.Result\.Sent -> \{\s+//[^\n]*\n\s+//[^\n]*\n\s+app\.quoteOutbox\.remove\(j\.id\)""").containsMatchIn(screen.replace("\r", "")))
        assertTrue(screen.contains("scheduledOkMsg.also { app.quoteOutbox.remove(j.id) }"))
    }

    @Test
    fun `a press while the outbox is sending waits for it, and is told the letter went`() = kotlinx.coroutines.runBlocking {
        val turns = SendTurns()
        val inSend = kotlinx.coroutines.CompletableDeferred<Unit>()
        val release = kotlinx.coroutines.CompletableDeferred<Unit>()
        val order = java.util.Collections.synchronizedList(mutableListOf<String>())
        val outbox = launch(kotlinx.coroutines.Dispatchers.Default) {
            turns.outbox {
                inSend.complete(Unit)
                release.await()
                order += "outbox sent"
                turns.settled(q, Step.Done)
            }
        }
        inSend.await()
        val hand = async(kotlinx.coroutines.Dispatchers.Default) { turns.byHand(q) { order += "taken back" } }
        kotlinx.coroutines.delay(50)
        assertTrue("the press must wait for the send in flight", order.isEmpty())
        release.complete(Unit)
        assertTrue(hand.await())
        outbox.join()
        assertEquals(listOf("outbox sent", "taken back"), order)
    }

    @Test
    fun `a press finds the letter still waiting, takes it back and sends, and a may-have-gone stops it too`() = kotlinx.coroutines.runBlocking {
        val turns = SendTurns()
        var taken = false
        assertFalse(turns.byHand(q) { taken = true })
        assertTrue(taken)
        // An older letter for the same job went: this one did not.
        turns.settled(q.copy(queuedAt = q.queuedAt - 1), Step.Done)
        assertFalse(turns.byHand(q) {})
        // Dropped for a reason that sent nothing: the press goes ahead.
        turns.settled(q, Step.Drop(Why.EMAIL_CHANGED))
        assertFalse(turns.byHand(q) {})
        turns.settled(q, Step.Drop(Why.MAY_HAVE_GONE))
        assertTrue(turns.byHand(q) {})
    }

    @Test
    fun `send and send-it-later hand over a waiting letter before anything goes`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt").replace("\r", "")
        val takes = Regex("""waitingAtPress != null && app\.quoteOutbox\.handOver\(waitingAtPress\)""").findAll(screen).toList()
        assertEquals(2, takes.size)
        assertTrue(takes[0].range.first < screen.indexOf("QuoteEmailApi.send("))
        assertTrue(takes[1].range.first < screen.indexOf("ScheduledMailApi.scheduleQuote("))
        val outbox = source("app/src/main/java/com/fenceestimator/app/cloud/QuoteOutbox.kt")
        assertTrue(outbox.contains("suspend fun sendWaiting() = turns.outbox {"))
        assertTrue(outbox.contains("turns.settled(q, step)"))
    }

    @Test
    fun `two days is the longest it waits, and a clock set back is not fresh`() {
        val queued = q.queuedAt
        assertEquals(Step.Send, before(at = queued + QuoteOutboxRules.KEEP_FOR_MS))
        assertEquals(Step.Drop(Why.TOO_OLD), before(at = queued + QuoteOutboxRules.KEEP_FOR_MS + 1))
        assertEquals(Step.Drop(Why.TOO_OLD), before(at = queued - 1))
    }

    @Test
    fun `only an answer proving nothing left keeps it waiting, may-have-gone is never tried again`() {
        assertEquals(Step.Done, QuoteOutboxRules.afterSending(QuoteEmailApi.Result.Sent("sent")))
        assertEquals(Step.Wait, QuoteOutboxRules.afterSending(QuoteEmailApi.Result.Failed("x", neverLeft = true)))
        assertEquals(Step.Drop(Why.MAY_HAVE_GONE), QuoteOutboxRules.afterSending(QuoteEmailApi.Result.Failed("x", unsure = true)))
        assertEquals(
            Step.Drop(Why.REFUSED, "20 an hour reached"),
            QuoteOutboxRules.afterSending(QuoteEmailApi.Result.Failed("20 an hour reached"))
        )
    }

    @Test
    fun `no route to the server is the only exception read as never left`() {
        assertTrue(QuoteEmailApi.neverReached(java.net.UnknownHostException("no dns")))
        assertTrue(QuoteEmailApi.neverReached(RuntimeException(java.net.ConnectException("refused"))))
        assertTrue(QuoteEmailApi.neverReached(java.net.NoRouteToHostException()))
        assertFalse(QuoteEmailApi.neverReached(java.net.SocketTimeoutException("read")))
        assertFalse(QuoteEmailApi.neverReached(java.io.IOException("reset by peer")))
    }

    @Test
    fun `the link goes where the stand-in is, and a letter without one is not sent linkless`() {
        assertEquals("Open it: https://fenceflowapp.com/quote.html?t=abc",
            QuoteOutboxRules.withLink(q.body, QuoteOutboxRules.quoteUrl("abc")))
        assertNull(QuoteOutboxRules.withLink("no link here", "https://x"))
        assertNull(QuoteOutboxRules.withLink(q.body, " "))
    }

    @Test
    fun `mail-send's unsure answers are marked unsure, so the queue cannot send them twice`() {
        val api = source("app/src/main/java/com/fenceestimator/app/cloud/QuoteEmailApi.kt")
        assertTrue(Regex("""Check Sent before sending it again\.",\s+unsure = true""").containsMatchIn(api))
        assertTrue(api.contains("neverLeft = never, unsure = !never"))
    }

    @Test
    fun `the job screen queues with the stand-in and no payment link, and only the job screen queues`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt")
        assertTrue(screen.contains("body = quoteEmailBody(com.fenceestimator.app.cloud.QuoteOutboxRules.LINK, \"\")"))
        assertTrue(screen.contains("onClick = { app.quoteOutbox.remove(j.id) }"))
        val main = File(listOf("app/src/main/java", "../app/src/main/java").first { File(it).exists() })
        val adders = main.walkTopDown().filter { it.isFile && it.extension == "kt" && it.readText().contains("quoteOutbox.add(") }
            .map { it.name }.toList()
        assertEquals(listOf("JobDetailScreen.kt"), adders)
        // With the app closed, the hourly job with a connection sends it.
        assertTrue(source("app/src/main/java/com/fenceestimator/app/notify/BackgroundAlerts.kt")
            .contains("app.quoteOutbox.checkOnce()"))
    }

    @Test
    fun `every new line is in english, spanish and french with the same blanks`() {
        val names = Regex("""<string name="(quote_outbox_[a-z_]+)">([^<]*)<""")
        fun read(dir: String) = names.findAll(source("app/src/main/res/$dir/strings.xml"))
            .associate { it.groupValues[1] to Regex("%\\d\\\$s").findAll(it.groupValues[2]).map { m -> m.value }.toSet() }
        val en = read("values")
        assertEquals(17, en.size)
        for (lang in listOf("values-es", "values-fr")) assertEquals(lang, en, read(lang))
    }
}
