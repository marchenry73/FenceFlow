package com.fenceestimator.app.cloud

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The HOA letter's send outlives the HOA card. The card is a LazyColumn item:
 * scrolled away, folded or rotated, its own scope was cancelled with the send's
 * answer, so the association's copy never set the job to pending and the
 * button came back ready to send a second letter.
 */
class HoaLetterSenderTest {

    private val sent = HoaLetterApi.Result.Sent(to = "board@hoa.example", recipient = "hoa", pdfAttached = true)

    @Test
    fun `a send in the card's own scope loses its answer when the card goes`() = runBlocking {
        // What HoaFields did before: launched in rememberCoroutineScope.
        val server = CompletableDeferred<HoaLetterApi.Result>()
        val card = CoroutineScope(coroutineContext + Job(coroutineContext[Job]))
        var pending = false
        card.launch { if (server.await() is HoaLetterApi.Result.Sent) pending = true }
        yield()
        card.cancel() // scrolled off screen
        server.complete(sent)
        repeat(3) { yield() }
        assertFalse("the letter went, the job never moved to pending", pending)
    }

    @Test
    fun `the answer lands after the card has gone`() = runBlocking {
        val server = CompletableDeferred<HoaLetterApi.Result>()
        val owner = CoroutineScope(coroutineContext + SupervisorJob(coroutineContext[Job]))
        val sender = HoaLetterSender(owner) { _, _ -> server.await() }
        var pending = false
        assertTrue(sender.start("job-1", HoaLetterApi.Recipient.HOA, "board@hoa.example") { pending = true })
        yield()
        assertEquals(HoaLetterApi.Recipient.HOA, sender.state.value.sendingTo)
        // The card leaves composition: nothing of the send belongs to it now.
        server.complete(sent)
        repeat(3) { yield() }
        assertTrue(pending)
        val s = sender.state.value
        assertNull(s.sendingTo)
        assertEquals(HoaLetterSender.Done(HoaLetterApi.Recipient.HOA, "board@hoa.example", sent), s.done)
        owner.cancel()
    }

    @Test
    fun `a second letter is refused while the first is out, for either address`() = runBlocking {
        val server = CompletableDeferred<HoaLetterApi.Result>()
        var calls = 0
        val owner = CoroutineScope(coroutineContext + SupervisorJob(coroutineContext[Job]))
        val sender = HoaLetterSender(owner) { _, _ -> calls++; server.await() }
        assertTrue(sender.start("job-1", HoaLetterApi.Recipient.HOA, "board@hoa.example"))
        yield()
        assertFalse(sender.start("job-1", HoaLetterApi.Recipient.HOA, "board@hoa.example"))
        assertFalse(sender.start("job-1", HoaLetterApi.Recipient.CUSTOMER, "dana@example.com"))
        server.complete(sent)
        repeat(3) { yield() }
        assertEquals(1, calls)
        // Once answered, another may go, and the old answer is cleared from the screen.
        assertTrue(sender.start("job-1", HoaLetterApi.Recipient.CUSTOMER, "dana@example.com"))
        assertNull(sender.state.value.done)
        repeat(3) { yield() }
        assertEquals(2, calls)
        owner.cancel()
    }

    @Test
    fun `a failure is shown and does not set pending`() = runBlocking {
        val owner = CoroutineScope(coroutineContext + SupervisorJob(coroutineContext[Job]))
        var pending = false
        val sender = HoaLetterSender(owner) { _, _ -> HoaLetterApi.Result.Failed("No connection.") }
        sender.start("job-1", HoaLetterApi.Recipient.HOA, "board@hoa.example") { pending = true }
        repeat(3) { yield() }
        assertFalse(pending)
        assertEquals(HoaLetterApi.Result.Failed("No connection."), sender.state.value.done?.result)
        assertNull(sender.state.value.sendingTo)
        owner.cancel()
    }

    @Test
    fun `a send that throws is a failure on screen, never a button stuck on Sending`() = runBlocking {
        val owner = CoroutineScope(coroutineContext + SupervisorJob(coroutineContext[Job]))
        val sender = HoaLetterSender(owner) { _, _ -> throw IllegalStateException("socket closed") }
        sender.start("job-1", HoaLetterApi.Recipient.CUSTOMER, "dana@example.com")
        repeat(3) { yield() }
        assertNull(sender.state.value.sendingTo)
        assertEquals(HoaLetterApi.Result.Failed("socket closed"), sender.state.value.done?.result)
        owner.cancel()
    }
}
