package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The quick-action strip is gated the way the sections it leads to are gated.
 *
 * ABSENT, NOT DISABLED, which was the explicit requirement and is the rule
 * CrewAccessUiGatesTest already holds the rest of this screen to. A greyed-out
 * Estimate button tells a crew member that this job has an estimate and that
 * they are not allowed to see it; no button tells them nothing. The second is
 * the behaviour the crew money shield exists for -- the point was never to
 * stop the tap, it was to stop the screen advertising what it is hiding.
 *
 * Read out of the source, because these gates live inside composables where
 * no unit test can call them. Each checker also runs against the shape it
 * must reject.
 */
class QuickActionGatesTest {

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        return File(base, rel).readText().replace("\r\n", "\n")
    }

    private fun block(text: String, marker: String): String {
        val start = text.indexOf(marker)
        require(start >= 0) { "marker not found: $marker" }
        val open = text.indexOf('{', start)
        var depth = 0
        for (i in open until text.length) {
            when (text[i]) {
                '{' -> depth++
                '}' -> if (--depth == 0) return text.substring(start, i + 1)
            }
        }
        error("unbalanced after $marker")
    }

    private val strip get() = block(src("ui/jobs/JobDetailQuickActions.kt"), "fun JobQuickActions(")
    private val row get() = block(src("ui/jobs/JobDetailQuickActions.kt"), "fun CustomerActionRow(")

    // ---- the strip -------------------------------------------------------

    @Test
    fun `the two money actions exist only for an account that may see money`() {
        val gated = block(strip, "if (canSeeMoney)")
        assertTrue("Estimate must be inside the money gate", "est_title" in gated)
        assertTrue("Send quote must be inside the money gate", "jd_send_quote_short" in gated)
        // And the crew's two must NOT be: the pull sheet carries no prices and
        // drawing is the crew's own job.
        assertFalse("Draw must not be money-gated", "mode_draw" in gated)
        assertFalse("the pull sheet must not be money-gated", "pull_sheet_open_button" in gated)
    }

    @Test
    fun `nothing in the strip is merely disabled`() {
        // `enabled = false` is the shape this test exists to refuse. A chip
        // that is present and dead is the thing the brief ruled out.
        assertFalse(
            "the strip must gate by absence, not by `enabled`: $strip",
            Regex("enabled\\s*=").containsMatchIn(strip)
        )
    }

    @Test
    fun `all four actions are present for an owner`() {
        // The whole point of the strip. If one of these ever drops out, the
        // test above would still pass on the remaining three.
        listOf("mode_draw", "est_title", "jd_send_quote_short", "pull_sheet_open_button")
            .forEach { assertTrue("$it is missing from the strip", it in strip) }
    }

    @Test
    fun `Send quote scrolls to the quote section rather than starting it`() {
        // The quote flow mints a payment link and watches the share sheet.
        // Running a second copy of that from the strip is how a job comes to
        // have two payment links for one balance.
        val screen = src("ui/jobs/JobDetailScreen.kt")
        assertTrue(
            "the strip's Send quote must scroll to the section",
            Regex("onSendQuote\\s*=\\s*\\{\\s*scrollTo\\(SECTION_SEND_QUOTE\\)").containsMatchIn(screen)
        )
        assertTrue(
            "the quote item must carry the key the strip scrolls to",
            Regex("item\\(key = SECTION_SEND_QUOTE\\)").containsMatchIn(screen)
        )
    }

    @Test
    fun `the strip sits outside the scrolling list`() {
        val screen = src("ui/jobs/JobDetailScreen.kt")
        val stripAt = screen.indexOf("JobQuickActions(")
        val listAt = screen.indexOf("LazyColumn(")
        assertTrue("the strip must be emitted before the list", stripAt in 1 until listAt)
        // Not an `item {}`, which is what would make it scroll away.
        val between = screen.substring(stripAt, listAt)
        assertFalse("the strip must not be a list item", "item {" in between)
    }

    // ---- the customer row ------------------------------------------------

    @Test
    fun `call and text are absent without a phone, navigate without an address`() {
        assertTrue("hasPhone must gate calling and texting", "if (hasPhone)" in row)
        assertTrue("hasAddress must gate navigating", "if (hasAddress)" in row)
        // And the whole row goes when there is neither, rather than leaving an
        // empty strip of padding where three buttons used to be.
        assertTrue(
            "the row must disappear entirely with neither",
            Regex("if \\(!hasPhone && !hasAddress\\) return").containsMatchIn(row)
        )
        // Contact permission decides whether it exists at all.
        assertTrue(
            "showContact must gate the row",
            Regex("if \\(!showContact\\) return").containsMatchIn(row)
        )
    }

    @Test
    fun `a tap that opens nothing says so`() {
        // IntentHelpers reports rather than throws; the row has to act on it,
        // or a phone with no dialler has three buttons that do nothing.
        assertTrue("the row must report a failed open", "jd_action_no_app" in row)
        listOf("IntentHelpers.dial", "IntentHelpers.openSmsDraft", "IntentHelpers.navigateTo")
            .forEach {
                assertTrue(
                    "$it must be wrapped in the report",
                    Regex("report\\(\\s*" + Regex.escape(it)).containsMatchIn(row)
                )
            }
    }

    @Test
    fun `the helpers the row depends on still report success`() {
        // The row is only as honest as these three return values. dial used to
        // return Unit and swallow the failure with runCatching.
        val helpers = src("ui/components/IntentHelpers.kt")
        listOf("dial", "navigateTo").forEach { name ->
            assertTrue(
                "IntentHelpers.$name must return Boolean",
                Regex("fun $name\\([^)]*\\)\\s*:\\s*Boolean").containsMatchIn(helpers)
            )
        }
        assertTrue(
            "IntentHelpers.openSmsDraft must return Boolean",
            Regex("fun openSmsDraft\\([^)]*\\)\\s*:\\s*Boolean").containsMatchIn(helpers)
        )
    }

    // ---- planted failures ------------------------------------------------

    @Test
    fun `the checkers catch a disabled control and an ungated one -- planted failure`() {
        val disabled = """
            fun JobQuickActions() {
                ActionChip(R.string.est_title, enabled = canSeeMoney) { }
            }
        """.trimIndent()
        assertTrue(
            "a disabled control must be caught",
            Regex("enabled\\s*=").containsMatchIn(disabled)
        )

        val ungated = """
            fun JobQuickActions() {
                ActionChip(R.string.mode_draw) { }
                ActionChip(R.string.est_title) { }
            }
        """.trimIndent()
        assertFalse("an ungated money action must be caught", "if (canSeeMoney)" in ungated)
    }

    // ---- the section index map -------------------------------------------

    @Test
    fun `the section index map counts every item the list emits`() {
        // scrollTo indexes into the LazyColumn by POSITION, so a missing entry
        // silently moves every target after it. Four always-emitted items were
        // missing and two entries stood for one item, which put all three
        // "next thing to do" taps three cards early.
        val screen = src("ui/jobs/JobDetailScreen.kt")
        val map = block(screen, "val sectionOrder = remember(")
        listOf("mail", "saved-notice", "SECTION_SEND_QUOTE", "email-quote", "crew-and-inventory")
            .forEach { assertTrue("sectionOrder is missing $it", it in map) }
        assertFalse(
            "crew-view and inventory are one item now, not two",
            "add(\"crew-view\")" in map
        )
        // The two conditional banners sit above everything and have to be
        // counted when they are there.
        assertTrue("the cancelled banner must be counted", "cancelled-banner" in map)
        assertTrue("the reapproval banner must be counted", "reapproval-banner" in map)
    }

    @Test
    fun `every key the screen scrolls to is in the map`() {
        val screen = src("ui/jobs/JobDetailScreen.kt")
        val map = block(screen, "val sectionOrder = remember(")
        val targets = Regex("scrollTo\\((SECTION_[A-Z_]+)\\)").findAll(screen)
            .map { it.groupValues[1] }.toSet()
        assertTrue("expected some scroll targets", targets.isNotEmpty())
        val missing = targets.filterNot { it in map }
        assertEquals("scroll targets absent from sectionOrder", emptyList<String>(), missing)
    }
}
