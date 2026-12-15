package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WHAT THE APP IS ALLOWED TO CALL "SENT".
 *
 * Six buttons used to hand a letter to the phone's mail app, which meant the
 * app never learned what became of it and -- correctly -- never claimed one
 * had gone. Now FenceFlow sends them itself, and the whole value of that is
 * that it can say "Sent" honestly. Which makes the opposite the new failure
 * mode: a screen that says Sent for a letter the provider never took.
 *
 * mail-send answers in four ways and its header says `state`, not the HTTP
 * code, is what a caller must go by. These pin each one.
 */
class MailSendVerdictTest {

    private fun verdict(state: String?, why: String? = null, http: Int = 200) =
        MailSendVerdict.of(state, why, http)

    @Test
    fun `the provider took it`() {
        assertEquals(
            MailSendVerdict.Verdict.Sent("sent"),
            verdict("sent")
        )
    }

    @Test
    fun `a duplicate that already went is sent, because it is in their inbox`() {
        // mail-send answers {duplicate:true, state:"sent"} for a second press
        // of the same client_send_id. The letter IS with them, from the first
        // attempt; it simply did not go twice. Calling that a failure would
        // have him send it again by hand.
        assertEquals(MailSendVerdict.Verdict.Sent("sent"), verdict("sent"))
    }

    @Test
    fun `sending is never sent, and never failed either`() {
        // THE DANGEROUS ONE. "sending" means the message may have gone out --
        // the connection dropped after it was on its way, or the provider
        // never answered. Read as sent, a customer is told they have a letter
        // nobody can prove left. Read as failed, the next press sends it
        // twice. mail-send's header is explicit that it must be neither.
        val answer = verdict("sending", why = "Resend did not answer.")
        assertEquals(MailSendVerdict.Verdict.Unconfirmed, answer)
        assertTrue(answer !is MailSendVerdict.Verdict.Sent)
        assertTrue(answer !is MailSendVerdict.Verdict.NotSent)
    }

    @Test
    fun `failed carries the server's own words`() {
        assertEquals(
            MailSendVerdict.Verdict.NotSent("60 an hour reached."),
            verdict("failed", why = "60 an hour reached.")
        )
    }

    @Test
    fun `a refusal before anything was recorded is not sent`() {
        // {error_code, message} with no state at all: refused before a byte
        // went anywhere.
        assertEquals(
            MailSendVerdict.Verdict.NotSent("Choose the mailbox to send from."),
            verdict(null, why = "Choose the mailbox to send from.", http = 400)
        )
    }

    @Test
    fun `a 200 with nothing in it is not a send`() {
        // The shape that would make an HTTP-code reading claim success: a
        // body that did not parse, or parsed to no state. Nothing here knows
        // a letter went, so nothing may say one did.
        val answer = verdict(null, why = null, http = 200)
        assertTrue("a bodyless 200 must not read as sent: $answer", answer is MailSendVerdict.Verdict.NotSent)
    }

    @Test
    fun `a state nobody has heard of is not sent`() {
        // A later mail-send could answer "queued" or "accepted". Neither is
        // the one word, so neither may be reported as sent.
        for (state in listOf("queued", "accepted", "ok", "SENT", "sent ")) {
            val answer = verdict(state)
            assertTrue(
                "\"$state\" must not be read as sent",
                answer !is MailSendVerdict.Verdict.Sent
            )
        }
    }

    @Test
    fun `only sent and failed settle a letter`() {
        // SendAttempts keeps a letter's client_send_id until the server says
        // for certain what became of it, so that a second press cannot double
        // a send. "sending" must NOT release it.
        assertTrue(MailSendVerdict.settles("sent"))
        assertTrue(MailSendVerdict.settles("failed"))
        assertTrue("sending must not release the send id", !MailSendVerdict.settles("sending"))
        assertTrue(!MailSendVerdict.settles(null))
    }
}
