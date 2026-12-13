package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A quote whose answer was lost is not emailed to the customer a second time by the next press. */
class SendAttemptsTest {

    private var minted = 0
    private val mint = { "id-${++minted}" }
    private val quote = SendAttempts.letter("job-1", "ana@example.com", "Your quote")

    @Test
    fun `no answer, pressed again, the same id goes out`() {
        val attempts = SendAttempts()
        val first = attempts.idFor(quote, 1_000, mint)
        assertEquals(first, attempts.idFor(quote, 60_000, mint))
        assertEquals(1, minted)
    }

    @Test
    fun `once answered, sending again on purpose is a new letter`() {
        val attempts = SendAttempts()
        val first = attempts.idFor(quote, 1_000, mint)
        attempts.answered(quote)
        assertNotEquals(first, attempts.idFor(quote, 2_000, mint))
    }

    @Test
    fun `an id that never got an answer does not block the letter for ever`() {
        val attempts = SendAttempts(keepForMillis = 600_000)
        val first = attempts.idFor(quote, 0, mint)
        // Pressing again does not push the limit back.
        assertEquals(first, attempts.idFor(quote, 599_999, mint))
        assertNotEquals(first, attempts.idFor(quote, 600_000, mint))
    }

    @Test
    fun `a clock set back starts a new letter`() {
        val attempts = SendAttempts()
        val first = attempts.idFor(quote, 5_000, mint)
        assertNotEquals(first, attempts.idFor(quote, 4_000, mint))
    }

    @Test
    fun `another job, address or letter has its own id`() {
        val attempts = SendAttempts()
        val ids = listOf(
            quote,
            SendAttempts.letter("job-2", "ana@example.com", "Your quote"),
            SendAttempts.letter("job-1", "bea@example.com", "Your quote"),
            SendAttempts.letter("job-1", "ana@example.com", "Your job is cancelled"),
        ).map { attempts.idFor(it, 0, mint) }
        assertEquals(4, ids.toSet().size)
        assertEquals(quote, SendAttempts.letter("job-1", " Ana@Example.com ", "Your quote"))
    }

    @Test
    fun `only sent and failed settle a letter`() {
        assertTrue(QuoteEmailApi.settles("sent"))
        assertTrue(QuoteEmailApi.settles("failed"))
        assertFalse("it may have gone", QuoteEmailApi.settles("sending"))
        assertFalse("no verdict at all", QuoteEmailApi.settles(null))
    }

    @Test
    fun `both senders take their id from here`() {
        val dir = listOf("src/main/java", "app/src/main/java").map { File(it, "com/fenceestimator/app/cloud") }
            .first { it.isDirectory }
        for (name in listOf("QuoteEmailApi.kt", "ScheduledMailApi.kt")) {
            val src = File(dir, name).readText()
            assertTrue(name, src.contains("attempts.idFor(letter,"))
            assertTrue(name, src.contains("attempts.answered(letter)"))
            assertEquals("$name mints in one place", 1, Regex("UUID\\.randomUUID\\(\\)").findAll(src).count())
        }
    }
}
