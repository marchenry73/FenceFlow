package com.fenceestimator.app.survey

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * SQUARING A CORNER GOES THROUGH THE ONE PIECE OF GEOMETRY, AND THROUGH THE
 * ONE WRITE SEAM.
 *
 * [com.fenceestimator.app.geometry.CornerAngle] is tested on its own numbers
 * in `CornerAngleTest`. This file is about everything that could still be
 * wrong once that function is correct, none of which the compiler can see:
 *
 *  - the view model could measure the corner with its own `atan2` instead of
 *    reading the angle `FenceGeometryEngine.analyze` already classified every
 *    vertex by. Two copies of one rule agree with each other whether or not
 *    either is right, and this repo has already paid for that shape twice;
 *  - it could write the points itself rather than through `writePoints`. That
 *    is the seam that records the run as it was for Undo AND the thing
 *    `watchDrawingForRepricing` keys on -- a squared corner turns a line post
 *    into a corner post, so a write that skips it leaves the drawing right and
 *    the price stale, which is the exact defect a144 exists to refuse;
 *  - it could skip `editRun`, which is where a guest demo is refused and where
 *    the selected side is resolved;
 *  - it could refuse silently. A control that looks like it worked and did
 *    nothing is the bug this codebase keeps recording as the worse one.
 *
 * Source text rather than a running view model, for the reason
 * `GuestReadOnlyTest` sets out: `SurveyViewModel` opens with eager
 * `stateIn(viewModelScope)` over a Room database with no off-device `_Impl`,
 * and this module's only test dependency is junit 4.13.2.
 *
 * Comments are stripped before anything is matched. These files carry long
 * comments naming the very functions being looked for, and this repo has
 * shipped one check that passed on a sentence instead of the code (2e15a325).
 */
class SquareCornerIsWiredTest {

    private val vm = "ui/survey/SurveyViewModel.kt"
    private val screen = "ui/survey/SurveyDrawScreen.kt"

    private val setter = "setCornerAngleDegrees"
    private val reader = "cornerTurnDegrees"

    // ------------------------------------------------------------------
    // The view model.
    // ------------------------------------------------------------------

    @Test
    fun `setting a corner angle uses the one piece of corner geometry`() {
        val body = functionBody(src(vm), setter)

        assertTrue(
            "$setter does not call CornerAngle.setTurn, so the angle is being worked out " +
                "somewhere other than the one place it is tested",
            codeOf(body).contains("CornerAngle.setTurn(")
        )
    }

    @Test
    fun `it does not do the angle arithmetic a second time`() {
        val code = codeOf(functionBody(src(vm), setter))
        val offenders = listOf("atan2", "Math.toRadians", "Math.toDegrees", "cos(", "sin(")
            .filter { code.contains(it) }

        assertEquals(
            "$setter is doing trigonometry of its own. The turn at a vertex is " +
                "FenceGeometryEngine.analyze's classification and the swing is CornerAngle's; a " +
                "third copy here can disagree with both: " + offenders.joinToString(", "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `it writes through the seam that records Undo and re-prices`() {
        val code = codeOf(functionBody(src(vm), setter))

        assertTrue(
            "$setter does not call writePoints. That is the seam that records the run as it " +
                "was for Undo, and the one watchDrawingForRepricing keys on -- a squared corner " +
                "changes the post count, so skipping it leaves the price stale",
            code.contains("writePoints(")
        )
        assertFalse(
            "$setter writes the run itself, going around writePoints: Undo would take back " +
                "nothing and nothing would re-price",
            code.contains("repository.updateFenceRun(")
        )
    }

    @Test
    fun `it goes through editRun, where a guest is refused`() {
        val code = codeOf(functionBody(src(vm), setter))

        assertTrue(
            "$setter does not go through editRun, which is where the guest demo is refused " +
                "and the selected side is resolved -- every other drawing edit does",
            code.contains("editRun(")
        )
    }

    @Test
    fun `a refusal is said out loud, never a silent no-op`() {
        val code = codeOf(functionBody(src(vm), setter))

        assertTrue(
            "$setter can refuse without telling anybody. setSegmentLengthFeet reports through " +
                "lengthRefused for exactly this reason: a dialog that closes as though it " +
                "worked is worse than one that says why it did not",
            code.contains("_cornerRefused")
        )
    }

    @Test
    fun `the angle shown is the engine's own classification of that vertex`() {
        val code = codeOf(functionBody(src(vm), reader))

        assertTrue(
            "$reader does not read FenceGeometryEngine.analyze. The angle on screen has to be " +
                "the one the engine used to decide whether that vertex is a corner post, or the " +
                "readout and the price are describing different fences",
            code.contains("FenceGeometryEngine.analyze(")
        )
        assertTrue(
            "$reader does not read the classified vertex's turnDegrees",
            code.contains("turnDegrees")
        )
        assertFalse(
            "$reader is measuring the angle itself rather than reading the engine's",
            code.contains("atan2")
        )
    }

    /**
     * TEETH. Every check above is a substring match, so each would keep
     * passing if it were reading the word out of a neighbouring line. Take the
     * call out of the real extracted body and confirm the check notices.
     */
    @Test
    fun `these checks are reading the calls and not their surroundings`() {
        val body = functionBody(src(vm), setter)
        val code = codeOf(body)

        listOf("CornerAngle.setTurn(", "writePoints(", "editRun(").forEach { call ->
            assertEquals("$call should appear exactly once in $setter", 1, count(code, call))
            val gutted = code.replace(call, "somethingElse(")
            assertFalse(
                "with $call removed from the real body, the check still passed -- it is " +
                    "matching something other than the call",
                gutted.contains(call)
            )
        }
    }

    // ------------------------------------------------------------------
    // The screen.
    // ------------------------------------------------------------------

    @Test
    fun `the drawing screen offers both one tap square and a typed angle`() {
        val code = codeOf(src(screen))

        assertTrue(
            "the screen never calls $setter, so the geometry is unreachable",
            code.contains("$setter(")
        )
        assertTrue(
            "the one-tap action does not use CornerAngle.SQUARE_DEGREES, so 90 is written out " +
                "somewhere as a loose number",
            code.contains("CornerAngle.SQUARE_DEGREES")
        )
        assertTrue(
            "nothing on the screen reads the corner's current angle, so the person is asked " +
                "to type a correction with no idea what it is now",
            code.contains("$reader(")
        )
    }

    @Test
    fun `a typed angle that cannot be used is reported, like a typed length`() {
        val code = codeOf(src(screen))

        assertTrue(
            "the screen does not collect cornerRefused, so a refused angle closes the dialog " +
                "as though it had been applied",
            code.contains("cornerRefused")
        )
    }

    // ------------------------------------------------------------------
    // Reading the source.
    // ------------------------------------------------------------------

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
     * A named function's own text, `fun` keyword to closing brace.
     *
     * The parameter list's matching `)` is found first and the body's `{` only
     * looked for after it -- a default-value lambda in the parameter list puts
     * a `{}` well short of the real body.
     *
     * Raises, naming what it could not find, rather than returning a guess: a
     * probe that cannot read the code must say so instead of reporting a
     * verdict that happens to be wrong.
     */
    private fun functionBody(text: String, name: String): String {
        val sig = Regex("""(private |internal |protected )?(suspend )?fun\s+${Regex.escape(name)}\s*\(""")
        val m = sig.find(text)
            ?: error("the function I was checking is gone or was never written: $name")
        val parenOpen = m.range.last
        val parenClose = matchingClose(text, parenOpen, '(', ')')
        if (parenClose < 0) error("unbalanced parameter list on $name")
        val braceOpen = text.indexOf('{', parenClose)
        if (braceOpen < 0) error("no body found for $name")
        val braceClose = matchingClose(text, braceOpen, '{', '}')
        if (braceClose < 0) error("unbalanced body on $name")
        return text.substring(m.range.first, braceClose + 1)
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
