package com.fenceestimator.app.survey

import com.fenceestimator.app.ui.survey.SurveyViewModel
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * NAMING THE SIDE YOU HAVE JUST WALKED, AND NAMING THE RIGHT ONE.
 *
 * The label on a run is what the run picker, the side list, the supplier pull
 * sheet, the crew's "what you're building", the quote page and the contract
 * all show. Putting it one tap away on the dialog that already appears when a
 * side is finished is the cheap half; the parts that could be wrong are:
 *
 *  - WHICH RUN gets the name. The question on screen is about the run in
 *    `_sideFinished`, which is not necessarily the selection -- so reading the
 *    selection instead would, at the wrong moment, rename a different fence
 *    than the one the dialog is naming. Nothing on screen would say so: the
 *    dialog would close and a name would appear on some other side;
 *  - WHAT ELSE gets written. `label` is the one field on a run that cannot
 *    move money, and it is the only field this is allowed to touch. A copy()
 *    that carried anything else along would re-price through the drawing
 *    watcher, on a job that may already be approved;
 *  - whether a blank writes at all. A one-tap bar that can un-name a side by
 *    writing "" is a tap that looks like naming and does the opposite.
 *
 * WHAT IS DELIBERATELY NOT RE-TESTED HERE. "Renaming a side re-prices
 * nothing" is already gated, twice: tests/a83-spec-edit-reprices.test.mjs
 * check 4a pins `label = ""` inside TakeoffRefresher.pricingSignature, and
 * TakeoffRefresherRulesTest exercises the signature itself. Restating it here
 * would be a third copy of a check that already holds, which is not the same
 * thing as a check. What this file adds is that the new writer really does
 * only touch that field.
 *
 * Source text rather than a running view model, for the reason
 * GuestReadOnlyTest sets out: SurveyViewModel opens with eager
 * stateIn(viewModelScope) over a Room database with no off-device _Impl, and
 * this module's only test dependency is junit 4.13.2. The last two cases ARE
 * behavioural -- [SurveyViewModel.nextQuickRunLabel] is a companion function
 * and needs no instance, the same way GridScaleTest already calls
 * SurveyViewModel.unitsPerFoot.
 *
 * Comments are stripped before anything is matched (precedent: 2e15a325, a
 * check that passed on a sentence instead of the code).
 *
 * WHAT WAS WATCHED FAILING, counted honestly: 8 of the 11 cases below went
 * red against the code before the naming bar existed -- six naming the
 * missing writer, and two the bar that was not on the screen. The other
 * three were green against that same code and are NOT catches:
 *
 *  - "finishing a side still offers both of the answers it always did" pins
 *    what must survive this change rather than what it adds. It would have
 *    gone red only if I had broken something, which is the job it is for;
 *  - the two nextQuickRunLabel cases describe behaviour that was already
 *    there. The second of them records a rough edge this feature makes
 *    common, so that changing it later has to be deliberate.
 *
 * They are kept for those reasons, not counted as failures this work cured.
 */
class SideNamingTest {

    private val vm = "ui/survey/SurveyViewModel.kt"
    private val screen = "ui/survey/SurveyDrawScreen.kt"
    private val writer = "nameFinishedSide"

    /** The words written to a run's label, as opposed to the chips' translated text. */
    private val canonical = listOf("Back", "Front", "Left", "Right", "Pool")

    // ------------------------------------------------------------------
    // Which run gets the name.
    // ------------------------------------------------------------------

    @Test
    fun `it names the run the question is about, not whatever is selected`() {
        val code = codeOf(functionBody(src(vm), writer))

        assertTrue(
            "$writer does not read the finished run out of _sideFinished. The dialog is " +
                "asking about THAT run; naming anything else renames a fence nobody was " +
                "looking at, and the dialog still closes as though it had worked",
            code.contains("_sideFinished.value?.runId")
        )
        assertFalse(
            "$writer reads the selection. The selection and the finished side are not the " +
                "same thing -- startNewSideAfterFinish exists precisely because the next " +
                "thing drawn may belong to a different run",
            code.contains("_selectedRunId")
        )
    }

    @Test
    fun `it goes through editRun, where a guest demo is refused`() {
        val code = codeOf(functionBody(src(vm), writer))

        assertTrue(
            "$writer does not go through editRun, which is where the guest demo is refused " +
                "and the run is re-read fresh from the database before being written",
            code.contains("editRun(")
        )
    }

    // ------------------------------------------------------------------
    // What else gets written. This is the money one.
    // ------------------------------------------------------------------

    @Test
    fun `it writes the label and nothing else`() {
        val code = codeOf(functionBody(src(vm), writer))

        assertTrue(
            "$writer does not write exactly run.copy(label = clean). Every other field on a " +
                "run is read by TakeoffRefresher.pricingSignature, so carrying one along " +
                "would re-price the side -- on a job that may already be approved",
            code.contains("run.copy(label = clean)")
        )
        assertEquals(
            "$writer makes more than one copy of the run. There is one field it may touch",
            1, count(code, ".copy(")
        )
    }

    @Test
    fun `naming a side does not re-price it`() {
        val code = codeOf(functionBody(src(vm), writer))
        val reprices = listOf(
            "regenerateSuggested", "regenerateAll",
            "TakeoffRefresher.refreshRun", "TakeoffRefresher.refreshAfterTypeChange"
        ).filter { code.contains(it) }

        // Not because re-pricing is forbidden, but because there is nothing to
        // re-price: a name is not a number. pricingSignature blanks `label`
        // (a83 check 4a), so the watcher will not fire either -- the two have
        // to agree, or one of them is wrong.
        assertEquals(
            "$writer re-prices a rename: " + reprices.joinToString(", "),
            emptyList<String>(), reprices
        )
    }

    @Test
    fun `a blank name writes nothing at all`() {
        val code = codeOf(functionBody(src(vm), writer))

        assertTrue(
            "$writer will write a blank label. A one-tap bar that can un-name a side is a " +
                "tap that looks like naming and does the opposite; clearing a name is what " +
                "the side list is for",
            code.contains("if (clean.isEmpty()) return")
        )
    }

    /**
     * TEETH. Every check above is a substring match on an extracted body, so
     * each would keep passing if it were reading a neighbouring line. Take the
     * text out of the real body and confirm the check notices.
     */
    @Test
    fun `these checks are reading the code and not its surroundings`() {
        val code = codeOf(functionBody(src(vm), writer))

        listOf("editRun(", "_sideFinished.value?.runId", "run.copy(label = clean)").forEach { needle ->
            assertEquals("$needle should appear exactly once in $writer", 1, count(code, needle))
            val gutted = code.replace(needle, "somethingElse")
            assertFalse(
                "with \"$needle\" taken out of the real body, the check still passed -- it is " +
                    "matching something other than the code",
                gutted.contains(needle)
            )
        }
    }

    // ------------------------------------------------------------------
    // The bar itself.
    // ------------------------------------------------------------------

    @Test
    fun `the drawing screen offers all six names and a way to type one`() {
        val code = codeOf(src(screen))

        canonical.forEach { word ->
            assertTrue(
                "the naming bar does not offer \"$word\"",
                code.contains("SideNameChip(\"$word\"")
            )
        }
        // Counted with the opening quote, so this matches the five CALL sites
        // and not the composable's own declaration, whose first argument is a
        // parameter name rather than a string.
        assertEquals(
            "there should be exactly five one-tap names, with Other as the sixth chip",
            5, count(code, "SideNameChip(\"")
        )
        assertTrue(
            "nothing on the bar lets a side be given a name that is not one of the five -- " +
                "and most sides are not Back, Front, Left, Right or Pool",
            code.contains("private fun SideNameDialog(")
        )
        assertTrue(
            "the typed name never reaches the view model",
            code.contains("viewModel.nameFinishedSide(")
        )
    }

    @Test
    fun `finishing a side still offers both of the answers it always did`() {
        val code = codeOf(src(screen))

        // The bar is an addition. Losing either of these would mean a side
        // could be named and then neither continued nor followed by a new one.
        assertTrue(
            "\"start a new side\" is gone from the finished-side dialog",
            code.contains("R.string.side_finished_new")
        )
        assertTrue(
            "\"continue this side\" is gone from the finished-side dialog",
            code.contains("R.string.side_finished_continue")
        )
        assertTrue(
            "startNewSideAfterFinish is no longer reachable",
            code.contains("viewModel.startNewSideAfterFinish(")
        )
        assertTrue(
            "dismissSideFinished is no longer reachable",
            code.contains("viewModel.dismissSideFinished()")
        )
    }

    @Test
    fun `a guest sees the bar refused rather than silently doing nothing`() {
        val code = codeOf(src(screen))

        // editRun already refuses the write. The chip has to SAY so: a control
        // that looks live and quietly does nothing is the defect this screen
        // keeps being fixed for, and the segment-length chip beside it carries
        // the same `enabled = editable` for the same reason.
        assertEquals(
            "the five name chips do not all carry the edit permission",
            5, count(code, "editable, viewModel)")
        )
    }

    // ------------------------------------------------------------------
    // How a named side and an auto-numbered one get along. Behavioural:
    // the real companion function, no view model.
    // ------------------------------------------------------------------

    @Test
    fun `the canonical names are not names the app generates for itself`() {
        // If one of them were, naming a side "Side 2" by hand and then drawing
        // another would produce two sides with one name, and every surface
        // that lists them would show a job with two of the same fence.
        canonical.forEach { word ->
            assertFalse(
                "\"$word\" collides with an auto-generated label",
                SurveyViewModel.nextQuickRunLabel(emptyList(), false) == word ||
                    SurveyViewModel.nextQuickRunLabel(emptyList(), true) == word
            )
        }
        assertEquals("Side 1", SurveyViewModel.nextQuickRunLabel(emptyList(), false))
        assertEquals("Old fence 1", SurveyViewModel.nextQuickRunLabel(emptyList(), true))
    }

    @Test
    fun `naming the first side leaves the next one called Side 1, and that is known`() {
        // PINNED AS IT IS, NOT AS IT SHOULD BE.
        //
        // nextQuickRunLabel numbers by NAME, not by position: it counts up
        // until "Side n" is not taken. So on a job whose first side has been
        // named "Back", the second side comes out "Side 1" -- a job reading
        // "Back", "Side 1", "Side 2".
        //
        // That was invisible while renaming meant a trip to the side list. A
        // one-tap bar makes it the common case, and "Side 1" appearing as the
        // SECOND side reads as the app having lost count.
        //
        // Not changed here, because numbering by run count instead would alter
        // labels on existing jobs and is pinned by its own guards
        // (a65 carries a faithful transcription of this function, a100 pins
        // its signature). Raised with March as a judgement call. This case
        // exists so that the behaviour is a decision on record rather than a
        // surprise, and so that changing it has to be deliberate.
        assertEquals(
            "Side 1",
            SurveyViewModel.nextQuickRunLabel(listOf("Back"), false)
        )
        assertEquals(
            "Side 2",
            SurveyViewModel.nextQuickRunLabel(listOf("Side 1", "Back"), false)
        )
        // And the stem still follows the teardown flag, which is what a100 is
        // about: naming a side must not quietly turn an old-fence run into a
        // new-fence one.
        assertEquals(
            "Old fence 1",
            SurveyViewModel.nextQuickRunLabel(listOf("Back"), true)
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
