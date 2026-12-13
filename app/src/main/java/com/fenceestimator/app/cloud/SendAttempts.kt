package com.fenceestimator.app.cloud

/**
 * ONE LETTER, ONE SEND ID, UNTIL THE SERVER SAYS WHAT BECAME OF IT.
 *
 * mail-send never sends the same client_send_id twice. That only protects the
 * customer if a second press carries the SAME id as the first, and each press
 * used to make its own: a quote that went out while its answer was lost went
 * out again on the next press.
 *
 * Not kept for ever. If the server never learned whether a letter left, its id
 * can never be used to send again, so after [keepForMillis] a press is a new
 * letter. Counted from the first try, so pressing again does not extend it.
 */
internal class SendAttempts(private val keepForMillis: Long = 10 * 60_000L) {

    private class Attempt(val id: String, val firstTriedAt: Long)

    private val unanswered = HashMap<String, Attempt>()

    /** The id for this letter: the one already tried, or a new one from [mint]. */
    @Synchronized
    fun idFor(letter: String, nowMillis: Long, mint: () -> String): String {
        val kept = unanswered[letter]
        // A clock set back gives a negative age; that is not "recent".
        if (kept != null && nowMillis - kept.firstTriedAt in 0 until keepForMillis) return kept.id
        return mint().also { unanswered[letter] = Attempt(it, nowMillis) }
    }

    /** The server answered for certain, sent or not. The next press is a new letter. */
    @Synchronized
    fun answered(letter: String) {
        unanswered.remove(letter)
    }

    companion object {
        /**
         * Which letter this is. Not the body: it carries a payment link, which
         * can differ between two presses of the same button, and the price is
         * read live from the quote page.
         */
        fun letter(jobSyncId: String, to: String, subject: String): String =
            listOf(jobSyncId, to.trim().lowercase(), subject).joinToString("\n")
    }
}
