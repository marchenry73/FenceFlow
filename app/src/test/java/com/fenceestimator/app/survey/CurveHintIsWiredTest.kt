package com.fenceestimator.app.survey

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * THE CURVE MODE'S THREE-TAP GUIDANCE IS ON A SCREEN, AND STAYS THERE.
 *
 * `draw_curve_hint_start` / `_through` / `_end` were written on 6 Oct 2026
 * when the curve mode was built, and then had no display site for seven
 * weeks: four localized strings, in three languages, that no code ever read.
 * The mode itself was unreachable for the same stretch -- the `add(SurveyMode
 * .CURVE ...)` line was simply missing -- so nobody noticed that the one mode
 * where a tap means something different each time was also the one mode that
 * said nothing about which tap it was waiting for.
 *
 * Both halves are fixed now. Nothing held them fixed. A string resource with
 * no reader does not break a build, does not fail a lint, and does not show
 * up in any suite: deleting the hint block would put this back exactly as it
 * was, silently, and the next person to open the tool would get no guidance
 * and no reason to think any was intended. That is the gap this file closes.
 *
 * It also pins the ORDER of the three. The strings only help if the first tap
 * is told it is the start and the last is told it is the end; swap two and the
 * guidance is worse than none, because it is confidently wrong. The compiler
 * cannot see that, and neither can a test that only asks whether the strings
 * are mentioned somewhere.
 *
 * Source text rather than a running Composable, for the reason
 * `SquareCornerIsWiredTest` sets out: `SurveyViewModel` opens with eager
 * `stateIn(viewModelScope)` over a Room database with no off-device `_Impl`,
 * and this module's only test dependency is junit 4.13.2.
 *
 * COMMENTS ARE STRIPPED BEFORE ANYTHING IS MATCHED, and that is not a detail
 * here -- it is the whole reason this file can be believed. The screen carries
 * a long comment that names all three strings and explains that they "never
 * got a display site". A check that matched raw text would pass on that
 * sentence while the code did nothing, which is the exact failure 2e15a325
 * already shipped once. `the comment stripper really strips` below proves the
 * stripping works, so the other assertions are known to be about code.
 */
class CurveHintIsWiredTest {

    private val screen = "ui/survey/SurveyDrawScreen.kt"

    private val hints = listOf(
        "draw_curve_hint_start",
        "draw_curve_hint_through",
        "draw_curve_hint_end"
    )

    // ------------------------------------------------------------------
    // The canary first. If comments are not really being stripped, every
    // other assertion in this file is meaningless, so this is the one that
    // decides whether to trust the rest.
    // ------------------------------------------------------------------

    @Test
    fun `the comment stripper really strips`() {
        val raw = src(screen)
        val code = codeOf(raw)

        // This sentence exists ONLY inside the screen's comments. If it
        // survives stripping, the stripper is not working and the checks
        // below could be passing on prose.
        //
        // Compared with whitespace collapsed, because a comment gets
        // re-wrapped whenever the paragraph around it is edited: the first
        // version of this canary anchored on a phrase that a line break ran
        // through, so it matched nothing and the canary reported its own
        // anchor as missing. That was the right behaviour -- it refused to
        // vouch for the rest of the file rather than passing quietly -- but
        // an anchor should survive re-wrapping, so it is flattened.
        val prose = flat("CURVE wants three taps")
        assertTrue(
            "the screen no longer carries the comment this canary is anchored on, so this " +
                "test can no longer tell code from prose -- re-anchor it on another " +
                "comment-only sentence before trusting the rest of this file",
            flat(raw).contains(prose)
        )
        assertFalse(
            "comments are NOT being stripped: a sentence that appears only in a comment " +
                "survived codeOf(). Every other assertion in this file is therefore " +
                "worthless -- fix the stripper first",
            flat(code).contains(prose)
        )
    }

    // ------------------------------------------------------------------
    // The mode is reachable at all.
    // ------------------------------------------------------------------

    @Test
    fun `the curve mode is offered in the mode list`() {
        val code = codeOf(src(screen))

        assertTrue(
            "SurveyMode.CURVE is not added to the mode list, so the curve tool is " +
                "unreachable again -- the state it was in for seven weeks after it was built",
            code.contains("SurveyMode.CURVE to")
        )
    }

    // ------------------------------------------------------------------
    // The three strings are actually read by code.
    // ------------------------------------------------------------------

    @Test
    fun `all three curve hints have a display site`() {
        val code = codeOf(src(screen))

        val orphans = hints.filterNot { code.contains(it) }

        assertTrue(
            "these curve hint strings are not read by any code on the screen, so the " +
                "curve mode gives no on-screen guidance: $orphans. They exist in three " +
                "languages and nothing reads them -- the same orphaned state they were " +
                "written into",
            orphans.isEmpty()
        )
    }

    @Test
    fun `the hint is shown only in curve mode`() {
        val code = codeOf(src(screen))

        // The hint block is gated on the mode. Without the gate the curve
        // guidance would sit on the canvas while someone is drawing or
        // placing a gate, telling them to tap a start point they do not want.
        val gated = Regex("""mode\s*==\s*SurveyMode\.CURVE""").containsMatchIn(code)

        assertTrue(
            "no `mode == SurveyMode.CURVE` guard appears in code on the screen, so either " +
                "the curve hint is not gated on the mode (it would show in every mode) or " +
                "the guard moved somewhere this check cannot see it",
            gated
        )
    }

    // ------------------------------------------------------------------
    // And they are in the right order.
    // ------------------------------------------------------------------

    @Test
    fun `the three hints are selected in tap order`() {
        val code = codeOf(src(screen))

        val first = code.indexOf("draw_curve_hint_start")
        val second = code.indexOf("draw_curve_hint_through")
        val third = code.indexOf("draw_curve_hint_end")

        assertTrue(
            "one of the three curve hints is not read in code, so their order cannot be " +
                "checked (see the display-site test)",
            first >= 0 && second >= 0 && third >= 0
        )

        // The selection is a `when (curveTaps.size)` with 0 -> start,
        // 1 -> through, else -> end. Pinning the textual order is a proxy for
        // pinning that mapping: the strings are read in exactly one place, in
        // that one branch, so start before through before end is the mapping
        // being right. If the selection is ever rewritten into a form where
        // source order no longer implies tap order, this assertion should be
        // replaced rather than relaxed.
        assertTrue(
            "the curve hints are read out of tap order (start at $first, through at " +
                "$second, end at $third). A first tap told it is the end, or a last tap " +
                "told it is the start, is guidance that is confidently wrong -- worse than " +
                "the none it replaced",
            first < second && second < third
        )
    }

    @Test
    fun `the tap count is what chooses between them`() {
        val code = codeOf(src(screen))

        val hintBlock = code.substringAfter("draw_curve_hint_start", "")
            .let { code.substring(maxOf(0, code.indexOf("draw_curve_hint_start") - 400)) }

        assertTrue(
            "the curve hint is not chosen by curveTaps, so it cannot be saying which of " +
                "the three taps the mode is waiting for -- the one thing it exists to say",
            hintBlock.take(900).contains("curveTaps")
        )
    }

    // ------------------------------------------------------------------
    // A display site for a string that does not exist is a crash, so the
    // strings have to be in every language the app ships.
    // ------------------------------------------------------------------

    @Test
    fun `every language has all three hints`() {
        val missing = mutableListOf<String>()

        for (dir in listOf("values", "values-es", "values-fr")) {
            val xml = strings(dir)
            for (h in hints) {
                if (!xml.contains("\"$h\"")) missing.add("$dir/$h")
            }
        }

        assertTrue(
            "these curve hint strings are missing from a language the app ships, and the " +
                "screen now reads them, so the hint would come up blank or crash for " +
                "anyone running that language: $missing",
            missing.isEmpty()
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

    private fun strings(dir: String): String {
        val bases = listOf(File("src/main/res"), File("app/src/main/res"))
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate res from ${File(".").absolutePath}")
        val f = File(base, "$dir/strings.xml")
        check(f.isFile) { "no such strings file: ${f.absolutePath}" }
        return f.readText().replace("\r\n", "\n")
    }

    /** [text] with runs of whitespace collapsed to one space, so a match survives re-wrapping. */
    private fun flat(text: String): String =
        text.replace(Regex("\\s+"), " ").trim()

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
}
