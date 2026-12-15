package com.fenceestimator.app.cloud

import com.fenceestimator.app.BuildConfig
import com.fenceestimator.app.ui.components.IntentHelpers
import io.github.jan.supabase.auth.auth
import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.util.UUID

/**
 * THE APP'S OTHER LETTERS, SENT FROM FENCEFLOW rather than handed to the
 * phone's mail app.
 *
 * MARCH, 13 Dec 2026: "I do not want it to close the app after sends an
 * email. I want it to say sent and then go to the previous page."
 *
 * Five buttons used to fire an ACTION_SENDTO intent -- the blocked-job notice,
 * the material order, the review request, the project update and the feedback
 * message. Gmail took the screen, FenceFlow looked like it had closed, and the
 * app could never know what became of the letter. Asked which way to fix it he
 * chose to send from FenceFlow, the way the quote email already does.
 *
 * SO THIS IS [QuoteEmailApi]'S PATH, for letters that are not the quote:
 * mail-send with from_account_id "fenceflow" -- Resend, under the company's
 * own name, replies coming back to the business. The function answers only
 * once the provider has taken the message, which is the whole reason the app
 * may now say "Sent" at all.
 *
 * WHAT IS DELIBERATELY DIFFERENT FROM THE QUOTE'S CALL:
 *
 *  - hide_cta_url is NOT set. mail-send defaults it to false for everything
 *    but the quote, and its header says why: a button with no visible url is
 *    the shape a phishing mail has. The quote is the exception because it
 *    carries two long signed links; none of these letters carries one.
 *  - job_sync_id is optional. The feedback message belongs to no job, and a
 *    job that has not reached the cloud yet has no sync id to give -- both
 *    send without one rather than being refused.
 *
 * THE ADDRESS GATE SURVIVES THE MOVE. The intent path refused, without
 * opening anything, anything that was not one plausible address
 * ([IntentHelpers.looksLikeOneAddress]) -- because `lead-intake` runs with
 * verify_jwt false and a stranger can write "her@example.com,
 * attacker@example.com" into jobs.email. The draft's To line was the last
 * thing standing between that and a letter reaching the stranger. Sending
 * from the server removes the To line a person would have read, so the same
 * predicate is asked HERE, at the one funnel every one of these letters goes
 * through, and a refusal can never become a "sent".
 *
 * IT DOES NOT FALL BACK BY ITSELF, for the reason QuoteEmailApi's header
 * gives: a mail app opening after somebody was told the letter did not send
 * would read as it having gone after all. The caller is told why, stays where
 * it is, and the mail-app handoff is still there to be chosen explicitly.
 */
object AppMailApi {

    /**
     * Why a letter was refused HERE, before anything was sent.
     *
     * A code rather than a sentence: these are the app's own words, not the
     * server's, and the app ships in three languages. The screen turns each
     * one into the string resource that says it.
     */
    enum class Refusal {
        /** Not one plausible address. The gate that was on the intent. */
        NOT_ONE_ADDRESS,
        /** Nothing to send -- an empty message. */
        NOTHING_TO_SEND,
        /** This phone is not signed in, so there is no company to send as. */
        NOT_SIGNED_IN,
        /** This build has no cloud configured at all. */
        NO_CLOUD,
        /** The request never completed. It MAY have gone out. */
        UNCONFIRMED,
        /** The mail service could not be reached. */
        UNREACHABLE,
    }

    sealed interface Result {
        /** The provider took it. [state] is mail-send's own word for what happened. */
        data class Sent(val state: String) : Result
        /** Refused or unanswered here. The screen says which, in its own language. */
        data class Refused(val refusal: Refusal) : Result
        /** The server answered, and it did not go. [why] is the server's own sentence. */
        data class Failed(val why: String) : Result
    }

    private val json = Json { ignoreUnknownKeys = true }

    private val attempts = SendAttempts()

    /**
     * @param to        one address; anything else is refused here
     * @param subject   already-translated subject line
     * @param body      plain text; mail-send builds the HTML from it
     * @param jobSyncId links the thread to a job, when there is one
     */
    suspend fun send(
        to: String,
        subject: String,
        body: String,
        jobSyncId: String? = null,
    ): Result = withContext(Dispatchers.IO) {
        // THE GATE FIRST, before a token is read or a socket opens: a letter
        // addressed to a list must not even be attempted.
        if (!IntentHelpers.looksLikeOneAddress(to)) {
            return@withContext Result.Refused(Refusal.NOT_ONE_ADDRESS)
        }
        if (body.isBlank()) return@withContext Result.Refused(Refusal.NOTHING_TO_SEND)
        if (!SupabaseModule.isConfigured) return@withContext Result.Refused(Refusal.NO_CLOUD)
        val token = SupabaseModule.client.auth.currentSessionOrNull()?.accessToken
            ?: return@withContext Result.Refused(Refusal.NOT_SIGNED_IN)

        val client = HttpClient(CIO) {
            install(HttpTimeout) {
                requestTimeoutMillis = 30_000
                connectTimeoutMillis = 15_000
                socketTimeoutMillis = 30_000
            }
        }
        val letter = letterKey(jobSyncId, to, subject, body)
        try {
            val payload = buildJsonObject {
                put("client_send_id", attempts.idFor(letter, System.currentTimeMillis()) { UUID.randomUUID().toString() })
                put("from_account_id", "fenceflow")
                put("to", JsonArray(listOf(JsonPrimitive(to.trim()))))
                put("subject", subject)
                put("text", body)
                // Omitted entirely when there is none: mail-send reads an
                // empty string as "no job", but a value that is not a uuid is
                // a bad_request, so nothing half-formed is offered to it.
                if (!jobSyncId.isNullOrBlank()) put("job_sync_id", jobSyncId)
            }
            val response = client.post("${BuildConfig.SUPABASE_URL}/functions/v1/mail-send") {
                header("Authorization", "Bearer $token")
                header("apikey", BuildConfig.SUPABASE_KEY)
                contentType(ContentType.Application.Json)
                setBody(payload.toString())
            }
            val text = response.bodyAsText()
            val obj = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull()

            val state = obj?.get("state")?.jsonPrimitive?.contentOrNullSafe()
            if (MailSendVerdict.settles(state)) attempts.answered(letter)
            // `message`, not `error`: a refusal's body is {error_code, message,
            // detail?}, and reading a key that is never there would show
            // "refused" with nothing to act on in place of "60 an hour
            // reached" or "no mailbox".
            val why = obj?.get("message")?.jsonPrimitive?.contentOrNullSafe()?.takeIf { it.isNotBlank() }
                ?: obj?.get("send_error")?.jsonPrimitive?.contentOrNullSafe()?.takeIf { it.isNotBlank() }
                ?: obj?.get("error_code")?.jsonPrimitive?.contentOrNullSafe()?.takeIf { it.isNotBlank() }
            when (val verdict = MailSendVerdict.of(state, why, response.status.value)) {
                is MailSendVerdict.Verdict.Sent -> Result.Sent(verdict.state)
                is MailSendVerdict.Verdict.Unconfirmed -> Result.Refused(Refusal.UNCONFIRMED)
                is MailSendVerdict.Verdict.NotSent -> Result.Failed(verdict.why)
            }
        } catch (e: HttpRequestTimeoutException) {
            // No answer is NOT a failure to send: it may have gone. Say so
            // rather than inviting a second press that could double it.
            Result.Refused(Refusal.UNCONFIRMED)
        } catch (e: Exception) {
            Result.Refused(Refusal.UNREACHABLE)
        } finally {
            client.close()
        }
    }

    /**
     * WHICH LETTER THIS IS, so that one letter keeps one client_send_id until
     * the server says what became of it. mail-send never sends the same id
     * twice, which is what stops a second press after a lost answer from
     * doubling a send.
     *
     * THE BODY IS PART OF IT HERE, where the quote deliberately leaves it
     * out. The quote's body carries a payment link minted at the moment of
     * sending, so two presses legitimately differ and must still count as one
     * letter. These five are the opposite: the body is the thing he has just
     * edited in the review step, and the subject does not move with it -- two
     * different suggestions carry the same "Feedback: suggestion" subject,
     * and a blocked-job notice keeps its subject while its reason is
     * rewritten. Keyed without the body, a second press inside the ten
     * minutes after a lost answer is answered "duplicate, state sent", and
     * this app would say Sent over text that never left.
     *
     * Same words, same id, so the protection against doubling a send is
     * untouched. Changed words, new letter.
     */
    internal fun letterKey(jobSyncId: String?, to: String, subject: String, body: String): String =
        SendAttempts.letter(jobSyncId.orEmpty(), to, subject) + "\n" + body

    /** `content` throws on a JsonNull; this keeps a null answer a null. */
    private fun JsonPrimitive.contentOrNullSafe(): String? =
        runCatching { content }.getOrNull()
}
