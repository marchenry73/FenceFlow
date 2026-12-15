package com.fenceestimator.app.cloud

/**
 * WHAT mail-send'S ANSWER MEANS, as one function, so that no screen has to
 * decide it twice.
 *
 * mail-send's own header names four answers and says that `state` -- not the
 * HTTP code -- is what a caller must go by:
 *
 *   "sent"     it went. A duplicate answer carries this too, and that is the
 *              right verdict: the message is in their inbox from the first
 *              attempt, it simply did not go twice.
 *   "sending"  it MAY have gone (the connection dropped once the message was
 *              on its way, or the provider never answered). The header is
 *              explicit that this must never be reported as a failure -- a
 *              second attempt could double it -- so it says to check Sent.
 *   "failed"   certainly not sent, with `message` saying why.
 *   absent     refused before anything was recorded or sent.
 *
 * ONE PLACE, because the thing being decided is whether the app may tell
 * somebody their letter went. [QuoteEmailApi] worked this out inline when it
 * was the only sender; with five more buttons on the same function, a second
 * reading of "sending" is a screen that says Sent for a letter nobody can
 * confirm. The quote path is deliberately left as it stands -- it is in the
 * owner's hands and working -- and MailSendVerdictTest pins the two to the
 * same rule instead of refactoring it.
 *
 * [Verdict.Unconfirmed] IS ITS OWN ANSWER, not a flavour of failure. A screen
 * that collapsed it into "not sent" would invite the second press that sends
 * the letter twice; one that collapsed it into "sent" would tell somebody a
 * customer has a quote nobody can prove left.
 */
internal object MailSendVerdict {

    /** The only two answers that settle a letter: it went, or it certainly did not. */
    fun settles(state: String?): Boolean = state == "sent" || state == "failed"

    /**
     * Sent, not sent, or not knowable, from the body mail-send returned.
     *
     * @param state      the body's `state`, or null when it carried none
     * @param why        `message`, `send_error` or `error_code`, already picked
     * @param httpStatus the response code, used only when the body said nothing
     */
    fun of(state: String?, why: String?, httpStatus: Int): Verdict = when {
        // SENT IS THE ONE WORD. Not the HTTP code, not a 200 with an empty
        // body, not "accepted", not "queued".
        state == "sent" -> Verdict.Sent(state)
        // MAY have gone. Never reported as a failure, or a second press
        // doubles it.
        state == "sending" -> Verdict.Unconfirmed
        !why.isNullOrBlank() -> Verdict.NotSent(why)
        state != null -> Verdict.NotSent("state=$state")
        else -> Verdict.NotSent("HTTP $httpStatus")
    }

    sealed interface Verdict {
        /** The provider took it. [state] is mail-send's own word for what happened. */
        data class Sent(val state: String) : Verdict
        /** It may have gone out. Nothing may claim it did, and nothing may claim it did not. */
        data object Unconfirmed : Verdict
        /** Certainly not sent. [why] is the server's own words, or the shortest honest stand-in. */
        data class NotSent(val why: String) : Verdict
    }
}
