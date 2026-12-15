package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WHICH LETTER A PRESS BELONGS TO.
 *
 * mail-send never sends the same client_send_id twice, and [SendAttempts]
 * keeps one id per letter until the server settles it -- so a second press
 * after a lost answer cannot double a send. That protection has a sharp edge:
 * the second press is answered {duplicate:true, state:"sent"} and NOTHING is
 * sent, which is the right answer only while it really is the same letter.
 *
 * Five of these letters are composed in a review step the person can type
 * into, and their subjects do not move with their bodies. So what counts as
 * one letter is a decision with a wrong answer in each direction, and
 * [AppMailApi.letterKey] is where it is made.
 *
 * In its own file rather than appended to MailSendVerdictTest, for the reason
 * LogoAdjustTest.kt records: a second class in a file named after the first
 * is invisible to every targeted run that filters on the file name.
 */
class AppMailLetterKeyTest {

    @Test
    fun `an edited message is a new letter, not a duplicate of the old one`() {
        // THE WAY THIS WOULD HAVE LIED. SendAttempts keeps one
        // client_send_id per letter until the server settles it, so that a
        // second press after a lost answer cannot send twice. mail-send then
        // answers the second press {duplicate:true, state:"sent"} and sends
        // NOTHING -- correct when it is the same letter, and a falsehood when
        // it is not. The subject does not move with the body here: two
        // different suggestions both read "Feedback: suggestion", and a
        // blocked-job notice keeps its subject while its reason is rewritten.
        // So the body has to be part of what makes a letter.
        val a = AppMailApi.letterKey(null, "office@example.com", "Feedback: suggestion", "Gate hinges keep seizing.")
        val b = AppMailApi.letterKey(null, "office@example.com", "Feedback: suggestion", "The truck needs new straps.")
        assertTrue("two different messages must not be the same letter", a != b)

        val attempts = SendAttempts()
        val first = attempts.idFor(a, 1_000L) { "id-1" }
        val second = attempts.idFor(b, 2_000L) { "id-2" }
        assertEquals("id-1", first)
        assertEquals("a rewritten message must carry a new send id", "id-2", second)
    }

    @Test
    fun `the same message pressed twice is still one letter`() {
        // The other direction, and the one that matters more: a press, no
        // answer, a press again. Same id, so mail-send refuses to send it a
        // second time -- which is the whole protection, and it must survive
        // the body being part of the key.
        val letter = AppMailApi.letterKey("job-1", "her@example.com", "Your fence", "We are held up at the gate.")
        val same = AppMailApi.letterKey("job-1", "her@example.com", "Your fence", "We are held up at the gate.")
        assertEquals(letter, same)

        val attempts = SendAttempts()
        val first = attempts.idFor(letter, 1_000L) { "id-1" }
        val retry = attempts.idFor(same, 5_000L) { "id-2" }
        assertEquals("a repeat press must reuse the id", first, retry)

        // ...and once the server has settled it, the next press is a new
        // letter rather than a duplicate of a letter already delivered.
        attempts.answered(letter)
        assertEquals("id-3", attempts.idFor(letter, 6_000L) { "id-3" })
    }

    @Test
    fun `a letter with no job is told apart by its address`() {
        // The feedback message belongs to no job, so jobSyncId is null for
        // both of these and only the address separates them.
        assertTrue(
            AppMailApi.letterKey(null, "one@example.com", "Feedback", "Same words") !=
                AppMailApi.letterKey(null, "two@example.com", "Feedback", "Same words")
        )
    }
}
