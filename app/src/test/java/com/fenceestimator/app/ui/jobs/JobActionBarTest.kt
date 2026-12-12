package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The job screen's two pieces of permanent chrome: the sticky tab row above
 * the cards and the sticky action bar below them (Phase 6, item 2).
 *
 * WHAT THIS EXISTS TO CATCH, in the order it would hurt:
 *
 *  1. An action that cannot be taken back, reachable by a resting thumb.
 *     The bar sits at the bottom edge of the phone for the whole life of the
 *     screen, so the set of things in it is a safety question and not a
 *     layout one. This screen can delete a job, cancel a job, take a deposit
 *     and sign a contract; none of those may ever be in the bar. The check
 *     carries its own positive control -- every name it looks for is first
 *     proved to exist somewhere in the screen, so a renamed control turns the
 *     check red rather than quietly making it vacuous.
 *
 *  2. The bar or the tab row drifting INTO the scrolling list. A tab row that
 *     scrolls away cannot be got back to without scrolling up through the
 *     cards it was there to skip, and the bar is the only route to the pull
 *     sheet at all -- so "sticky" is load-bearing twice over and is asserted
 *     structurally, not described in a comment.
 *
 *  3. A card orphaned off every tab. JobTabAssignmentTest holds the mapping
 *     itself; this holds the property the mapping relies on -- that ONE
 *     section is enough to raise its own tab, so no card can be mapped to a
 *     tab the row then declines to offer.
 *
 *  4. A tab label clipped in Spanish or French. The row scrolls on purpose;
 *     the longest translated label is measured out of the resources here, so
 *     the reason stays attached to the data, and the ellipsis/single-line
 *     escape hatches are refused by name.
 *
 * Read out of the source, because all of this lives inside composables where
 * no unit test can call it. Every checker is also run against the shape it
 * must reject.
 */
class JobActionBarTest {

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        // Normalised, so a check that reads source as text does not depend on
        // which line ending the checkout happened to write.
        return File(base, rel).readText().replace("\r\n", "\n")
    }

    private fun resDir(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate src/main/res from ${File(".").absolutePath}")

    private fun res(rel: String): String =
        File(resDir(), rel).readText().replace("\r\n", "\n")

    /**
     * Every string file of one language, concatenated.
     *
     * Not values/strings.xml by name: this app keeps a feature's strings in a
     * file of its own, and the four tab labels live in strings_field_ux.xml
     * because that is the brief they were written for. A check pinned to a
     * file name would go quietly green the day somebody moved them.
     */
    private fun allStrings(dir: String): String =
        File(resDir(), dir).listFiles().orEmpty()
            .filter { it.name.endsWith(".xml") }
            .sortedBy { it.name }
            .joinToString("\n") { it.readText().replace("\r\n", "\n") }

    /**
     * The source with its prose taken out.
     *
     * A must-not-contain check that reads comments answers itself: this file's
     * own commentary names every control it forbids, and so does the bar's.
     * Block comments go entirely. A `//` tail goes only on a line with no
     * quote before it, because cutting at the first `//` of a line holding a
     * URL would end a string literal mid-way and unbalance the braces that
     * [block] counts.
     */
    private fun codeOnly(text: String): String {
        val noBlocks = Regex("/\\*[\\s\\S]*?\\*/").replace(text, " ")
        return noBlocks.split("\n").joinToString("\n") { line ->
            val at = line.indexOf("//")
            val quote = line.indexOf('"')
            if (at >= 0 && (quote < 0 || quote > at)) line.substring(0, at) else line
        }
    }

    /** From [marker] to the end of the brace-balanced block it opens. */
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

    private val screen get() = codeOnly(src("ui/jobs/JobDetailScreen.kt"))
    private val barSource get() = codeOnly(block(src("ui/jobs/JobDetailQuickActions.kt"), "fun JobQuickActions("))
    private val tabRowSource get() = codeOnly(block(src("ui/jobs/JobDetailTabs.kt"), "fun JobDetailTabRow("))
    /**
     * The Scaffold's bottomBar lambda.
     *
     * Guarded with its own message rather than letting [block] report a
     * missing marker: the interesting failure here is not "a string was not
     * found", it is that the action bar has left the bottom of the screen.
     */
    private val bottomBarBlock: String
        get() {
            val text = screen
            require("bottomBar = {" in text) {
                "JobDetailScreen's Scaffold has no bottomBar, so the action bar is " +
                    "either gone or back inside the scrolling content"
            }
            return block(text, "bottomBar = {")
        }

    /**
     * Controls on this screen that must never appear in a bar under the thumb.
     *
     * Each is an identifier the screen really uses, which the positive control
     * below proves -- a name nobody uses any more would make the must-not
     * check pass for the wrong reason.
     */
    private val mustNotBeInTheBar = listOf(
        "confirmDeleteJob",     // delete the job
        "viewModel.delete",     // and the call behind it
        "jd_delete_job",        // and its label
        "cancelAsk",            // cancel the job
        "CancellationApi",      // and the call behind it
        "showSignatureConfirm", // sign the contract
        "showSignaturePad",
        "captureSignature",
        "markQuoteSent",        // stamp the quote as sent, which stops re-pricing
        "PaymentsApi",          // take money
        "PaymentLinkGate",
    )

    // ---- 1. nothing irreversible under the thumb -------------------------

    @Test
    fun `every control the bar must not hold is a real control on this screen`() {
        // THE POSITIVE CONTROL. Without it the test below is one rename away
        // from checking a list of names that mean nothing.
        val absent = mustNotBeInTheBar.filterNot { it in screen }
        assertEquals(
            "these names no longer exist in JobDetailScreen.kt, so the " +
                "must-not-be-in-the-bar check is looking for nothing: $absent",
            emptyList<String>(), absent,
        )
    }

    @Test
    fun `nothing destructive and nothing that moves money is in the bar`() {
        val inBar = mustNotBeInTheBar.filter { it in barSource || it in bottomBarBlock }
        assertEquals(
            "a resting thumb must not be able to reach these: $inBar",
            emptyList<String>(), inBar,
        )
    }

    @Test
    fun `the bar holds exactly the four actions that were promoted to it`() {
        // Named one by one rather than counted. Draw, Estimate and Pull sheet
        // navigate; Send quote scrolls. A fifth action is a decision somebody
        // has to come here and make, which is the point of pinning the set
        // rather than its size.
        val chips = Regex("""ActionChip\(R\.string\.(\w+)""")
            .findAll(barSource).map { it.groupValues[1] }.toList()
        assertEquals(
            listOf("mode_draw", "est_title", "jd_send_quote_short", "pull_sheet_open_button"),
            chips,
        )
    }

    @Test
    fun `each of the bar's four handlers only navigates or scrolls`() {
        // The handlers are wired at the call site, so the set above says
        // nothing about what they do. This is what makes "Back undoes all
        // four" true rather than claimed.
        val wiring = Regex("""on(Draw|Estimate|SendQuote|PullSheet) = \{ ([^}]+) \}""")
            .findAll(bottomBarBlock).associate { it.groupValues[1] to it.groupValues[2].trim() }
        assertEquals(
            "all four handlers must be wired in the bottom bar",
            setOf("Draw", "Estimate", "SendQuote", "PullSheet"), wiring.keys,
        )
        val harmless = Regex("""^(onOpen\w+\(jobId\)|scrollTo\(SECTION_[A-Z_]+\))$""")
        val offenders = wiring.filterValues { !harmless.matches(it) }
        assertEquals(
            "a bar handler does something other than navigate or scroll: $offenders",
            emptyMap<String, String>(), offenders,
        )
    }

    @Test
    fun `the checkers catch an irreversible action planted in the bar -- planted failure`() {
        val planted = """
            Row {
                ActionChip(R.string.mode_draw, Icons.Filled.Map, onDraw)
                ActionChip(R.string.jd_delete_job, Icons.Filled.Delete) { confirmDeleteJob = true }
            }
        """.trimIndent()
        assertEquals(
            listOf("confirmDeleteJob", "jd_delete_job"),
            mustNotBeInTheBar.filter { it in planted },
        )
        val chips = Regex("""ActionChip\(R\.string\.(\w+)""")
            .findAll(planted).map { it.groupValues[1] }.toList()
        assertEquals(listOf("mode_draw", "jd_delete_job"), chips)

        // And a handler that does more than navigate.
        val badWiring = """bottomBar = { onPullSheet = { viewModel.delete(onDeleted) } }"""
        val found = Regex("""on(Draw|Estimate|SendQuote|PullSheet) = \{ ([^}]+) \}""")
            .findAll(badWiring).associate { it.groupValues[1] to it.groupValues[2].trim() }
        val harmless = Regex("""^(onOpen\w+\(jobId\)|scrollTo\(SECTION_[A-Z_]+\))$""")
        assertEquals(mapOf("PullSheet" to "viewModel.delete(onDeleted)"), found.filterValues { !harmless.matches(it) })
    }

    // ---- 2. sticky, and why it has to be ---------------------------------

    @Test
    fun `the bar is the Scaffold's bottom bar and outside the scrolling list`() {
        val barAt = screen.indexOf("bottomBar = {")
        val listAt = screen.indexOf("LazyColumn(")
        assertTrue("the bar must be declared as the Scaffold's bottomBar", barAt > 0)
        assertTrue("the bottomBar must be declared before the list", barAt < listAt)
        assertEquals(
            "the bar must be emitted once, in the bottomBar and nowhere else",
            1, Regex("""JobQuickActions\(""").findAll(screen).count(),
        )
        assertTrue("JobQuickActions must be inside the bottomBar", "JobQuickActions(" in bottomBarBlock)
        assertFalse("the bar must not be a list item", "item(" in bottomBarBlock)
    }

    @Test
    fun `the bar is the only route to the pull sheet, which is why it must not scroll away`() {
        // The pull sheet has no card of its own: the strip was the only thing
        // that ever navigated to it (and before the strip, nothing did -- the
        // whole screen existed with the route unreachable). So the bar being
        // outside the list is not a nicety for this one action, it is the
        // difference between the pull sheet being reachable and not.
        val calls = Regex("""onOpenPullSheet\(""").findAll(screen).map { it.range.first }.toList()
        assertEquals("the pull sheet must be navigated to exactly once", 1, calls.size)
        val barAt = screen.indexOf("bottomBar = {")
        assertTrue(
            "the one route to the pull sheet must be inside the bottom bar",
            calls.single() > barAt && calls.single() < barAt + bottomBarBlock.length,
        )
    }

    @Test
    fun `the tab row is above the list and outside it`() {
        val rowAt = screen.indexOf("JobDetailTabRow(")
        val listAt = screen.indexOf("LazyColumn(")
        assertTrue("the tab row must be emitted", rowAt > 0)
        assertTrue("the tab row must be emitted before the list", rowAt < listAt)
        assertFalse(
            "the tab row must not be a list item",
            "item(" in screen.substring(rowAt, listAt),
        )
        assertFalse(
            "the tab row belongs above the cards, not in the bottom bar",
            "JobDetailTabRow(" in bottomBarBlock,
        )
    }

    @Test
    fun `the list is inset by the Scaffold padding, so the last card clears the bar`() {
        // Without this the bar covers the bottom of the final card -- and on
        // the More tab the final card is the delete button, which would be
        // half-hidden under a bar rather than at the end of a list.
        assertTrue(
            "the content Column must apply the Scaffold's padding",
            Regex("""Column\(modifier = Modifier\.fillMaxWidth\(\)\.padding\(padding\)\)""")
                .containsMatchIn(screen),
        )
    }

    @Test
    fun `the bar is 64dp tall and sets that height itself`() {
        assertEquals(
            "the brief's figure, and the height the list is inset by",
            64f, JobActionBarHeight.value, 0f,
        )
        assertTrue(
            "the bar must apply its own height, so the Scaffold reports it",
            "height(JobActionBarHeight)" in barSource,
        )
    }

    @Test
    fun `the sticky checks catch a bar emitted inside the list -- planted failure`() {
        val planted = """
            LazyColumn(state = listState) {
                item(key = "actions") { JobQuickActions(canSeeMoney = true) }
            }
        """.trimIndent()
        val barAt = planted.indexOf("JobQuickActions(")
        val listAt = planted.indexOf("LazyColumn(")
        assertFalse("a bar inside the list must be caught", barAt in 1 until listAt)
        assertTrue("and so must a bar emitted as a list item", "item(" in planted)
    }

    // ---- 3. no card off every tab ----------------------------------------

    @Test
    fun `one section is enough to raise its own tab, so no card can be orphaned`() {
        // The property the whole mapping rests on. tabsWorthShowing decides
        // which tabs the row offers; if it ever asked for more than one
        // section before offering a tab, the cards on the thin tabs would
        // still be mapped, still be gated in, and still be undrawable.
        val unreachable = SECTION_TABS.entries.filterNot { (key, tab) ->
            tab in tabsWorthShowing(listOf(key))
        }
        assertEquals(
            "these sections would be mapped to a tab the row never offers: " +
                unreachable.map { it.key },
            emptyList<Map.Entry<String, JobTab>>(), unreachable,
        )
    }

    @Test
    fun `the four tabs between them draw every section an owner is shown`() {
        val order = SECTION_TABS.keys.toList() + "cancelled-banner"
        val drawn = tabsWorthShowing(order).flatMap { sectionsOnTab(order, it) }.toSet()
        assertEquals(
            "a section no tab draws is a control nobody can reach",
            order.toSet(), drawn,
        )
    }

    @Test
    fun `the orphan check catches a tab that wants two sections -- planted failure`() {
        // tabsWorthShowing as it would be if it demanded more than one
        // section. Every tab holding exactly one card would disappear with
        // its card still mapped to it.
        fun greedy(order: List<String>) =
            JobTab.values().filter { tab -> order.count { SECTION_TABS[it] == tab } > 1 }
        val onlyQuote = listOf("customer")
        assertTrue(
            "the real function offers the tab",
            JobTab.QUOTE in tabsWorthShowing(onlyQuote),
        )
        assertFalse("the greedy one does not, which is the shape to refuse", JobTab.QUOTE in greedy(onlyQuote))
    }

    // ---- 4. four tabs, three languages -----------------------------------

    @Test
    fun `the tab row scrolls rather than dividing the width four ways`() {
        assertTrue(
            "the row must be the primary scrollable one",
            "PrimaryScrollableTabRow(" in tabRowSource,
        )
        assertFalse(
            "a fixed PrimaryTabRow gives each label a quarter of the width, " +
                "which the Spanish and French labels do not fit",
            Regex("""\bPrimaryTabRow\(""").containsMatchIn(tabRowSource),
        )
    }

    @Test
    fun `no tab label is clipped, ellipsised or forced onto one line`() {
        // The escape hatches that make a too-wide label LOOK like it fits.
        // "Presup..." is not a tab, and letting one Spanish word wrap makes
        // every tab in every language taller.
        listOf("maxLines", "softWrap", "TextOverflow", "Ellipsis", "basicMarquee")
            .forEach {
                assertFalse("the tab label must not use $it: $tabRowSource", it in tabRowSource)
            }
    }

    @Test
    fun `the four tab labels exist in all three languages`() {
        val wanted = JobTab.values().map { it.name.lowercase() }.map { "jd_tab_$it" }
        assertEquals(
            "the enum's own names are the resource names",
            listOf("jd_tab_quote", "jd_tab_build", "jd_tab_money", "jd_tab_more"), wanted,
        )
        listOf("values", "values-es", "values-fr").forEach { dir ->
            val text = allStrings(dir)
            val missing = wanted.filterNot { """name="$it"""" in text }
            assertEquals("$dir is missing tab labels: $missing", emptyList<String>(), missing)
        }
        // And the two names this screen's own chrome adds, in the file this
        // change brought with it.
        listOf("values", "values-es", "values-fr").forEach { dir ->
            val text = res("$dir/strings_job_detail.xml")
            listOf("jd_actions_pane", "jd_tabs_pane").forEach {
                assertTrue("$dir/strings_job_detail.xml is missing $it", """name="$it"""" in text)
            }
        }
    }

    @Test
    fun `the longest translated tab label is wider than a quarter of a narrow phone`() {
        // THE MEASUREMENT BEHIND THE SCROLLABLE ROW, kept next to the decision
        // so that a future shortening of the labels is noticed rather than
        // leaving a scroll nobody needs -- and so that nobody reverts to a
        // fixed row on the strength of the English labels alone.
        val labels = listOf("values", "values-es", "values-fr").flatMap { dir ->
            Regex("""<string name="(jd_tab_\w+)">([^<]*)</string>""")
                .findAll(allStrings(dir))
                .map { "$dir/${it.groupValues[1]}" to it.groupValues[2] }
                .toList()
        }
        assertEquals("twelve labels: four tabs in three languages", 12, labels.size)
        val longest = labels.maxBy { it.second.length }
        assertTrue(
            "the longest tab label is now ${longest.second.length} characters " +
                "(${longest.first} = \"${longest.second}\"). A fixed four-way row " +
                "leaves about 58dp per label on a 360dp phone, which is roughly " +
                "eight characters at labelLarge -- so a label this long is the " +
                "reason the row scrolls. If every label is now short enough, this " +
                "test is the place to revisit that decision.",
            longest.second.length >= 10,
        )
    }

    // ---- the four tabs are still four ------------------------------------

    @Test
    fun `there are four tabs and the screen names all of them`() {
        assertEquals(4, JobTab.values().size)
        val tabsFile = src("ui/jobs/JobDetailTabs.kt")
        JobTab.values().forEach { tab ->
            assertTrue(
                "${tab.name} must have a label resource",
                Regex("""${tab.name}\(R\.string\.\w+\)""").containsMatchIn(tabsFile),
            )
        }
    }
}
