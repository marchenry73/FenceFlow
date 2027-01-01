package com.fenceestimator.app.ui.account

import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.looksLikeNoNetwork
import com.fenceestimator.app.cloud.shownError
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.UiMessageException
import io.github.jan.supabase.exceptions.RestException

/**
 * The rules of the phone's sign-in form and its "set up your business" card,
 * kept out of the composables so they can be run in a test.
 *
 * The phone took a 6-character password for a NEW account where the office's
 * sign-up asks for 8, said "Account created" when the account could not be
 * used until an email link was tapped, and printed the server's raw failure
 * (request dump and access token included) under the setup buttons.
 */
internal object SignUpRules {
    /** The office's sign-up asks for the same (dashboard.html). */
    const val SIGN_UP_MIN_PASSWORD = 8

    /**
     * Signing IN keeps the old floor: accounts made on the phone before this
     * may have a 6-character password, and refusing to send it would lock
     * them out of an account that is fine.
     */
    const val SIGN_IN_MIN_PASSWORD = 6

    fun minPassword(isSignUp: Boolean): Int =
        if (isSignUp) SIGN_UP_MIN_PASSWORD else SIGN_IN_MIN_PASSWORD

    fun canSubmit(busy: Boolean, email: String, password: String, isSignUp: Boolean): Boolean =
        !busy && email.isNotBlank() && password.length >= minPassword(isSignUp)

    /** Said under the password box while a new account's password is too short. */
    fun passwordTooShort(password: String, isSignUp: Boolean): Boolean =
        isSignUp && password.isNotEmpty() && password.length < SIGN_UP_MIN_PASSWORD

    /**
     * What to say after a sign-up the server accepted. Null when it signed
     * the person straight in (the usual snackbar says so). Otherwise the
     * project asks for the email link first -- or the address already had an
     * account, which the server answers the same way on purpose; the sentence
     * covers both without saying which, so it tells a stranger nothing.
     */
    fun signUpNotice(signedIn: Boolean, email: String): UiMessage? =
        if (signedIn) null else UiMessage(R.string.vm_account_check_email, listOf(email.trim()))

    private val TEAM_CODE = Regex(
        "(?<![\\w-])[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?![\\w-])"
    )

    /**
     * A team code is a uuid (r18's join code, sent in join_company's uuid
     * argument; the company's id until then). Anything else is refused by
     * the database with "invalid input syntax for type uuid", which is not a
     * sentence for a crew member, so it is asked here first.
     *
     * Found inside whatever was pasted: on a phone the whole message is
     * easier to copy than the code in it. Null when there is no code, or two
     * different ones and no telling which team was meant.
     */
    fun teamCodeIn(pasted: String): String? =
        TEAM_CODE.findAll(pasted).map { it.value.lowercase() }.distinct().singleOrNull()

    /** The database's answer to a team code that is not uuid-shaped. */
    fun isMistypedTeamCode(error: Throwable): Boolean =
        serverSaid(error, "invalid input syntax for type uuid")

    /**
     * A well-formed code that opens no team: replaced by the owner, or the
     * company's id, which phones with an older app still hand out as the code.
     * The sentence is join_company's (r18); only it is matched, so a full plan
     * or a removed member keeps its own.
     */
    fun isDeadTeamCode(error: Throwable): Boolean = serverSaid(error, "team code is not valid")

    private fun serverSaid(error: Throwable, words: String): Boolean =
        generateSequence(error) { it.cause }.any {
            // The server's sentence is in RestException.error; message is
            // the client's own text and need not repeat it.
            listOfNotNull((it as? RestException)?.error, it.message).any { said ->
                said.contains(words, ignoreCase = true)
            }
        }

    /**
     * A sign-up the auth server refused. Its exception carries a machine code
     * ("over_email_send_rate_limit") where a database's carries a sentence,
     * and a rate limit only happens for an address with no account yet, so one
     * fixed sentence is said for all of them.
     */
    fun signUpFailure(error: Throwable): UiMessageException = when {
        error is UiMessageException -> error
        looksLikeNoNetwork(error) -> UiMessageException(UiMessage(R.string.vm_no_signal_try_again))
        else -> UiMessageException(UiMessage(R.string.vm_sign_up_failed))
    }

    /**
     * What the account screen shows when a call fails. Never `error.message`:
     * postgrest-kt puts the URL and every header (the access token among
     * them) in it. [shownError] keeps the server's own sentence only.
     */
    fun failureMessage(error: Throwable): UiMessage = when {
        error is UiMessageException -> error.ui
        looksLikeNoNetwork(error) -> UiMessage(R.string.vm_no_signal_try_again)
        else -> shownError(error, "").let { said ->
            if (said.isEmpty()) UiMessage(R.string.vm_something_went_wrong)
            else UiMessage(R.string.vm_failed_with, listOf(said))
        }
    }
}
