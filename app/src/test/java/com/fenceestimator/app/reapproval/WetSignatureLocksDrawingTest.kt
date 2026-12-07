package com.fenceestimator.app.reapproval

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A SIGNATURE ON THE PHONE IS AN APPROVAL, so the drawing warning has to
 * respect it.
 *
 * The app has two ways for a customer to accept a job and the codebase says so
 * in its own words. [com.fenceestimator.app.estimate.JobMoney.isAccepted] is
 * `job.signedAt != null || job.quoteApprovedAt != null`, and the documentation
 * on `Job.acceptedTotal` lists "Two writers, one per way of accepting: a drawn
 * signature (signedAt) ... an online approval (quoteApprovedAt)".
 *
 * [shouldWarnBeforeEditingDrawing] read only the second one. A customer who
 * signed on the installer's phone -- the ordinary way a job is closed in the
 * field -- got NO warning before the drawing that signature covers was
 * redrawn, while a customer who clicked approve in an email got one. The field
 * user was never told that the thing in their hand had just stopped matching
 * what was signed, and `Job.signedLinearFeet` exists precisely because
 * "redraw the layout afterwards and the old signature silently becomes a
 * customer's agreement to a job that no longer exists".
 *
 * WHAT THIS FILE CHECKS, which the compiler cannot. Making `signedAt` a
 * required parameter forces both call sites to pass something; it does not
 * force them to pass the JOB'S signature. A call site that quietens the
 * compiler with a literal `null` would leave that surface exactly as broken as
 * before while every predicate test below stayed green -- a control that
 * silently does nothing, which this codebase keeps recording as the worse bug
 * because it looks like it worked.
 *
 * Source text rather than a running screen, for the reason `GuestReadOnlyTest`
 * sets out: one of these two is a Composable and the other opens with an eager
 * `stateIn(viewModelScope)` over a Room database that has no off-device
 * `_Impl`, and this module's only test dependency is junit 4.13.2. The
 * predicate itself IS pure and is tested directly in [ReapprovalRulesTest];
 * this file is only about the wiring.
 *
 * Comments are stripped before anything is matched. These files carry long
 * comments about approvals and signatures, and this repo has already shipped
 * one check that passed on a sentence instead of the code (2e15a325).
 */
class WetSignatureLocksDrawingTest {

    private val callee = "shouldWarnBeforeEditingDrawing("

    /** Every surface that asks whether there is an approval an edit would cost. */
    private val callers = listOf(
        "ui/survey/SurveyDrawScreen.kt" to
            "the warning shown before an approved job's drawing is edited",
        "ui/survey/SurveyViewModel.kt" to
            "approvalAtRisk, behind the attach/detach dialog's warning",
    )

    @Test
    fun `both places that ask what an edit would cost pass the signature`() {
        val offenders = callers.filterNot { (rel, _) ->
            passesTheSignature(src(rel))
        }.map { (rel, what) -> "$rel ($what)" }

        assertEquals(
            "these decide whether editing the drawing costs an approval without looking at " +
                "Job.signedAt, so a job the customer signed in person is treated as never " +
                "accepted and the person editing it is told nothing: " +
                offenders.joinToString("; "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `each surface asks once, so a second unguarded path cannot appear quietly`() {
        callers.forEach { (rel, what) ->
            assertEquals(
                "$rel ($what) should ask exactly once; a second call is a second rule",
                1, count(codeOf(src(rel)), callee)
            )
        }
    }

    /**
     * TEETH. The check above is only worth anything if it would notice the
     * argument going away, so take the real call, remove the signature from
     * it, and confirm the same predicate then reports it.
     *
     * Without this, `passesTheSignature` could be matching the word `signedAt`
     * from somewhere else in the file entirely and would keep saying yes after
     * the wiring was undone.
     */
    @Test
    fun `the signature argument is what this check is reading`() {
        callers.forEach { (rel, _) ->
            val text = src(rel)
            val args = callArgs(codeOf(text), callee)
            assertTrue(
                "$rel: the call's own arguments do not name signedAt -- there is nothing " +
                    "here for the check above to be reading",
                args.contains("signedAt")
            )

            val gutted = text.replace(args, args.replace("signedAt", "quoteApprovedAt"))
            assertFalse(
                "$rel: the file did not change when the signature was taken out of the call",
                gutted == text
            )
            assertFalse(
                "$rel: with signedAt removed from the real call, the check still passed -- " +
                    "it is reading something other than the argument",
                passesTheSignature(gutted)
            )
        }
    }

    // ------------------------------------------------------------------
    // Reading the source.
    // ------------------------------------------------------------------

    /**
     * Whether this file's call hands the predicate the job's own signature.
     *
     * A literal `null` in the argument list fails on purpose: it compiles, and
     * it leaves the surface behaving exactly as it did before the parameter
     * existed.
     */
    private fun passesTheSignature(text: String): Boolean {
        val args = callArgs(codeOf(text), callee)
        if (!args.contains(".signedAt")) return false
        return !Regex("""signedAt\s*=\s*null""").containsMatchIn(args)
    }

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app")
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        val f = File(base, rel)
        check(f.isFile) { "no such source: ${f.absolutePath}" }
        // This worktree is CRLF and the committed blobs are LF. A text check
        // must not depend on which one it got.
        return f.readText().replace("\r\n", "\n")
    }

    /**
     * [text] with comments removed, so a match means code and not prose.
     *
     * Line comments and block comments both, and a `"` string is stepped over
     * so a `//` inside one is not mistaken for the start of a comment.
     */
    private fun codeOf(text: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            val c = text[i]
            when {
                c == '/' && i + 1 < text.length && text[i + 1] == '/' -> {
                    while (i < text.length && text[i] != '\n') i++
                }
                c == '/' && i + 1 < text.length && text[i + 1] == '*' -> {
                    i += 2
                    while (i + 1 < text.length && !(text[i] == '*' && text[i + 1] == '/')) i++
                    i += 2
                }
                c == '"' -> {
                    out.append(c); i++
                    while (i < text.length && text[i] != '"') {
                        if (text[i] == '\\') { out.append(text[i]); i++ }
                        if (i < text.length) { out.append(text[i]); i++ }
                    }
                    if (i < text.length) { out.append(text[i]); i++ }
                }
                else -> { out.append(c); i++ }
            }
        }
        return out.toString()
    }

    /** Where the [openChar] at [openIndex] is closed, tracking depth. -1 if unbalanced. */
    private fun matchingClose(text: String, openIndex: Int, openChar: Char, closeChar: Char): Int {
        var depth = 0
        var i = openIndex
        while (i < text.length) {
            when (text[i]) {
                openChar -> depth++
                closeChar -> { depth--; if (depth == 0) return i }
            }
            i++
        }
        return -1
    }

    /**
     * What is passed to the first call of [calleeWithParen], brackets balanced.
     *
     * Raises, naming what it could not find, rather than returning a guess: a
     * probe that cannot read the code must say so instead of reporting a
     * verdict that happens to be wrong.
     */
    private fun callArgs(text: String, calleeWithParen: String): String {
        val at = text.indexOf(calleeWithParen)
        if (at < 0) error("the call I was checking is gone or was renamed: $calleeWithParen")
        val open = at + calleeWithParen.length - 1
        val close = matchingClose(text, open, '(', ')')
        if (close < 0) error("unbalanced brackets after $calleeWithParen")
        return text.substring(open + 1, close)
    }

    private fun count(text: String, needle: String): Int {
        var n = 0
        var i = text.indexOf(needle)
        while (i >= 0) {
            n++
            i = text.indexOf(needle, i + needle.length)
        }
        return n
    }
}
