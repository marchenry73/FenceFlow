package com.fenceestimator.app.ui.components

import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.TimeApproval
import com.fenceestimator.app.cloud.TimeCorrection
import com.fenceestimator.app.cloud.RowRejection
import com.fenceestimator.app.cloud.classifyRowRejection
import com.fenceestimator.app.cloud.classifyWorkerChangeRejection
import com.fenceestimator.app.cloud.shownError
import io.github.jan.supabase.exceptions.RestException
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A failed call says why without the request, whose headers hold the access
 * token. Two dozen places printed `error.message` (the trash, team access,
 * "accept my hours", the quote link, moving a job's stage...) after
 * ShownError.kt was written for the Admin console.
 */
class RawErrorsStayOffTheScreenTest {

    private val token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl"

    private fun refused(said: String, status: Int = 400) = RestException(
        said, null, status,
        "$said\nURL: https://example.supabase.co/rest/v1/rpc/x\nHeaders: [Authorization=[Bearer $token]]"
    )

    private fun reasonText(m: UiMessage): String = (m.args.single() as UiMessage).args.single() as String

    @Test
    fun `the reason is the server's sentence, without the request or the token`() {
        val error = refused("Only the owner can do this.")
        assertTrue("the fixture must carry the token", error.message!!.contains(token))
        val shown = failedWith(R.string.vm_couldnt_restore, error)
        assertEquals(R.string.vm_couldnt_restore, shown.textRes)
        assertEquals("Only the owner can do this.", reasonText(shown))
    }

    @Test
    fun `no signal, our own words and nothing to say are worded by the app`() {
        assertEquals(
            UiMessage(R.string.vm_reason_no_signal),
            failureReason(java.net.UnknownHostException("Unable to resolve host"))
        )
        val ours = UiMessage(R.string.vm_team_code_not_valid)
        assertEquals(ours, failureReason(UiMessageException(ours)))
        assertEquals(UiMessage(R.string.vm_something_went_wrong), failureReason(IllegalStateException()))
        assertEquals(UiMessage(R.string.vm_something_went_wrong), failureReason(null))
        // An ordinary local failure keeps its words.
        assertEquals(
            UiMessage(R.string.vm_failed_with, listOf("database or disk is full")),
            failureReason(IllegalStateException("database or disk is full"))
        )
    }

    @Test
    fun `the client's request line is cut from a call that got no answer`() {
        assertEquals(
            "Bad thing",
            shownError(IllegalStateException("HTTP request to https://x.supabase.co/a?b=c (GET) failed with message: Bad thing"), "f")
        )
    }

    @Test
    fun `a refusal with no words never falls back to the request`() {
        val silent = refused("", 400)
        assertEquals("The server refused the correction.", (TimeCorrection.classify(silent) as TimeCorrection.Outcome.Refused).detail)
        assertEquals("The server refused the sign-off.", (TimeApproval.classify(silent) as TimeApproval.Outcome.Refused).detail)
        // Null: the Time screen then shows its own sentence.
        assertNull((classifyRowRejection(silent) as RowRejection.Permanent).detail)
        assertNull((classifyWorkerChangeRejection(refused("", 403)) as RowRejection.Permanent).detail)
    }

    /** Raw exception text on its way to a screen, in the ways it was written. */
    private val raw = Regex(
        """\b(it|e|error|failed|problem|ex|t|err|exception|throwable|cause|failure)\??\.message\b""" +
            """|exceptionOrNull\(\)\?\.message|\.localizedMessage|\b(e|ex|err|exception|throwable)\.toString\(\)"""
    )

    /** AdminScreen's `e` is a row of the error log, stored redacted; the log line is logcat only. */
    private val fine = Regex("""AdminScreen\.kt.*\be\.message\b|password reset request failed|"\$\{e::class\.simpleName\} \$\{e\.message\}"\.lowercase\(\)""")

    private fun offenders(name: String, text: String): List<String> = text.lines()
        .filterNot { it.trim().let { l -> l.startsWith("//") || l.startsWith("*") || l.startsWith("/*") } }
        .map { "$name: ${it.trim()}" }
        .filter { raw.containsMatchIn(it) && !fine.containsMatchIn(it) }

    @Test
    fun `no screen or view model prints an exception's own message`() {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val files = File(root, "com/fenceestimator/app/ui").walkTopDown().filter { it.extension == "kt" }.toList()
        assertTrue("the screens were not found", files.size > 50)
        // The two filtered out only match on the words, to choose a sentence of our own.
        val found = files.flatMap { offenders(it.name, it.readText()) }
            .filterNot { "contains(\"not assigned to you\"" in it || "listOfNotNull((it as? RestException)?.error" in it }
        assertEquals("use failedWith / failureReason instead", emptyList<String>(), found)
    }

    @Test
    fun `PLANTED the scan sees the old shapes`() {
        assertFalse(offenders("X.kt", ".onFailure { m = UiMessage(R.string.a, listOf(it.message.orEmpty())) }").isEmpty())
        assertFalse(offenders("X.kt", "context.getString(R.string.a, result.exceptionOrNull()?.message)").isEmpty())
        assertTrue(offenders("X.kt", "// Never error.message").isEmpty())
        // The names the first scan did not know (review, 29 Dec).
        for (shape in listOf("err.message", "exception.message", "cause?.message", "throwable.message", "e.toString()"))
            assertFalse(shape, offenders("X.kt", "state = state.copy(problem = $shape)").isEmpty())
    }
}
