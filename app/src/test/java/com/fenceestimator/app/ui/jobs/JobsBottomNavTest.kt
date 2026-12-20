package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.ui.nav.JobsBottomNav
import com.fenceestimator.app.ui.nav.JobsMoreEntry
import com.fenceestimator.app.ui.nav.JobsNavGates
import com.fenceestimator.app.ui.nav.JobsTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * THE JOBS SCREEN'S FOUR-TAB BOTTOM BAR, AND WHAT IT MAY NOT LOSE.
 *
 * The screen carried five unlabelled TopAppBar icons until 11 Dec 2026:
 * Schedule, Customers, Pipeline, Reports, and a More overflow holding
 * Materials catalog, Settings and Deleted items. Four of the five were
 * destinations; More was not -- it opened a menu in place. The bar that
 * replaced them has four LABELLED tabs, two of which (Home, Jobs) are the
 * halves of this screen itself and were never icons.
 *
 * So the dangerous arithmetic is five into four, and the failure this class
 * exists to catch is a DESTINATION DROPPED. It is not theoretical: that top
 * bar was the only route in the whole app to Customers and to Deleted items,
 * and the only unconditional route to the catalog and to Settings -- a
 * signed-out crew phone reaches sign-in through Settings and nowhere else on
 * this screen.
 *
 * Three independent ways of asking, because each misses what the others see:
 *
 *  1. `nothing the five icon top bar could reach is unreachable now` compares
 *     JobsBottomNav against a SEPARATELY WRITTEN copy of the old bar's gates,
 *     over all 64 gate combinations, using literal route strings rather than
 *     Routes.* -- so a wrong constant fails too, not just a wrong gate.
 *  2. `every navigation callback the screen is handed is still called`
 *     measures the current source instead of trusting the list above. Drop a
 *     destination and its callback becomes an unused parameter, which this
 *     sees without anybody having remembered the destination existed.
 *  3. The source checks hold the SCREEN to the model: that it draws a
 *     NavigationBar, that no item is unlabelled, that the More section is
 *     built from JobsBottomNav.moreEntries rather than a second hand-written
 *     list, and that the five icons really are gone.
 */
class JobsBottomNavTest {

    // ---- sources ---------------------------------------------------------

    private fun srcRoot(): File =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    private fun resRoot(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate res from ${File(".").absolutePath}")

    private val screenSource: String by lazy {
        File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText().replace("\r\n", "\n")
    }

    /**
     * Comments stripped. A must-NOT-contain check run over the raw file is
     * answered by this class's own prose: the comments on the new bar name
     * every icon it replaced, "IconButton(onClick = onOpenSchedule)" included
     * in spirit, and a check that reads them can never go red.
     */
    private fun code(text: String): String =
        text.replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)//.*$"), "")

    /** The body of `fun JobsListScreen(`, up to its column-zero closing brace. */
    private val screenFn: String by lazy {
        val start = screenSource.indexOf("fun JobsListScreen(")
        require(start >= 0) { "fun JobsListScreen( not found" }
        val end = Regex("(?m)^\\}$").find(screenSource, start)?.range?.first
            ?: error("no column-zero close after fun JobsListScreen(")
        screenSource.substring(start, end)
    }

    /** Its parameter list only, paren-balanced so `(() -> Unit)?` is handled. */
    private val screenParams: String by lazy {
        val open = screenFn.indexOf('(')
        var depth = 0
        for (i in open until screenFn.length) {
            when (screenFn[i]) {
                '(' -> depth++
                ')' -> if (--depth == 0) return@lazy screenFn.substring(open, i + 1)
            }
        }
        error("unbalanced parameter list")
    }

    /** Everything after the parameter list. */
    private val screenBody: String by lazy { screenFn.substringAfter(screenParams) }

    /** The brace-balanced block that `marker` opens, so a window never spills. */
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

    // ---- the four tabs ---------------------------------------------------

    @Test
    fun `the bar has exactly four tabs, in bar order`() {
        assertEquals(
            listOf(JobsTab.HOME, JobsTab.JOBS, JobsTab.SCHEDULE, JobsTab.MORE),
            JobsBottomNav.tabs
        )
        // And every tab the enum declares is on the bar: a fifth destination
        // added to the enum and forgotten in `tabs` would be unreachable.
        assertEquals(JobsTab.values().toList().size, JobsBottomNav.tabs.size)
        assertEquals(JobsTab.values().toSet(), JobsBottomNav.tabs.toSet())
    }

    @Test
    fun `exactly one tab navigates away and it is Schedule`() {
        val leaving = JobsBottomNav.tabs.filter { it.route != null }
        assertEquals("only Schedule should leave this screen: $leaving", 1, leaving.size)
        assertEquals(JobsTab.SCHEDULE, leaving.single())
        assertEquals("schedule", JobsTab.SCHEDULE.route)
        // The other three are sections of the jobs screen, so they hold no
        // route at all -- a route on Home or Jobs would mean this screen
        // navigating to itself.
        assertEquals(
            listOf(JobsTab.HOME, JobsTab.JOBS, JobsTab.MORE),
            JobsBottomNav.sections
        )
    }

    // ---- THE TEETH: nothing reachable before may be unreachable now -------

    private fun allGates(): List<JobsNavGates> {
        val out = mutableListOf<JobsNavGates>()
        val b = listOf(false, true)
        for (contact in b) for (money in b) for (pipe in b)
            for (catalog in b) for (del in b) for (trash in b)
                out += JobsNavGates(contact, money, pipe, catalog, del, trash)
        return out
    }

    /**
     * What the five-icon top bar reached, written out independently of the
     * production code it is checking -- literal route strings, and each gate
     * transcribed from the bar as it stood at commit da5cbcf4:
     *
     *   IconButton(onOpenSchedule)                                 always
     *   if (session.canSeeCustomerContact) IconButton(onOpenCustomers)
     *   if (session.canSeeMoney && ent.pipeline) { onOpenPipeline; onOpenReports }
     *   overflow: if (session.canEditCatalogAndSettings) Materials catalog
     *   overflow: Settings                                          always
     *   overflow: if (session.canDelete && onOpenTrash != null) Deleted items
     */
    private fun whatTheOldTopBarReached(g: JobsNavGates): Set<String> {
        val reached = mutableSetOf("schedule")
        if (g.canSeeCustomerContact) reached += "customers"
        if (g.canSeeMoney && g.pipelineEntitled) {
            reached += "pipeline"
            reached += "reports"
        }
        if (g.canEditCatalogAndSettings) reached += "catalog"
        reached += "settings"
        if (g.canDelete && g.trashWired) reached += "trash"
        return reached
    }

    @Test
    fun `nothing the five icon top bar could reach is unreachable now`() {
        val lost = mutableListOf<String>()
        val gained = mutableListOf<String>()
        allGates().forEach { g ->
            val before = whatTheOldTopBarReached(g)
            val now = JobsBottomNav.reachableRoutes(g)
            (before - now).forEach { lost += "$it lost under $g" }
            // Both directions. A route that appears where it did not before is
            // a gate loosened by accident -- the crew money shield is exactly
            // the kind of thing that goes quietly missing in a redesign.
            (now - before).forEach { gained += "$it newly offered under $g" }
        }
        assertTrue("destinations lost: $lost", lost.isEmpty())
        assertTrue("destinations newly offered: $gained", gained.isEmpty())
    }

    @Test
    fun `the three destination icons that lost their tab are in the More section`() {
        // Pipeline and Reports only for an account that had them before.
        val full = JobsNavGates(
            canSeeCustomerContact = true, canSeeMoney = true, pipelineEntitled = true,
            canEditCatalogAndSettings = true, canDelete = true, trashWired = true, canUseMail = true,
            canApproveHours = true, canOpenCrew = true, canManageAccess = true
        )
        val entries = JobsBottomNav.moreEntries(full)
        listOf(JobsMoreEntry.CUSTOMERS, JobsMoreEntry.PIPELINE, JobsMoreEntry.REPORTS).forEach {
            assertTrue("$it was a top-bar icon and must be in More: $entries", it in entries)
        }
        // And the overflow's own three are still there.
        listOf(JobsMoreEntry.CATALOG, JobsMoreEntry.SETTINGS, JobsMoreEntry.TRASH).forEach {
            assertTrue("$it was in the overflow and must still be in More: $entries", it in entries)
        }
        assertEquals(JobsMoreEntry.values().toSet(), entries.toSet())
    }

    @Test
    fun `Settings is in the More section for every account, however restricted`() {
        // The one entry that must never be gated: a crew phone whose sign-in
        // has expired reaches sign-in, language, theme, auto-lock and Help
        // through Settings, and this screen offers no other way in.
        allGates().forEach { g ->
            assertTrue(
                "Settings missing under $g",
                JobsMoreEntry.SETTINGS in JobsBottomNav.moreEntries(g)
            )
        }
    }

    @Test
    fun `no More entry is offered to an account the old bar withheld it from`() {
        val none = JobsNavGates(false, false, false, false, false, false)
        assertEquals(listOf(JobsMoreEntry.SETTINGS), JobsBottomNav.moreEntries(none))
        // Money permission alone is not enough for the pipeline: the plan has
        // to carry it too, exactly as `canSeeMoney && ent.pipeline` did.
        val moneyNoPlan = none.copy(canSeeMoney = true)
        assertFalse(JobsMoreEntry.PIPELINE in JobsBottomNav.moreEntries(moneyNoPlan))
        assertFalse(JobsMoreEntry.REPORTS in JobsBottomNav.moreEntries(moneyNoPlan))
        // And the plan alone is not enough without the permission.
        val planNoMoney = none.copy(pipelineEntitled = true)
        assertFalse(JobsMoreEntry.PIPELINE in JobsBottomNav.moreEntries(planNoMoney))
        // Delete permission with the callback unwired shows no Deleted items
        // row rather than a tap that does nothing.
        assertFalse(JobsMoreEntry.TRASH in JobsBottomNav.moreEntries(none.copy(canDelete = true)))
    }

    @Test
    fun `email is in More only for a login that may use company email`() {
        allGates().forEach { g ->
            assertFalse("email offered under $g", JobsMoreEntry.MAIL in JobsBottomNav.moreEntries(g))
            assertTrue(JobsMoreEntry.MAIL in JobsBottomNav.moreEntries(g.copy(canUseMail = true)))
        }
        assertTrue("canUseMail must be the mail gate's answer", "canUseMail = com.fenceestimator.app.ui.mail.rememberMayUseMail()" in code(screenBody))
    }

    @Test
    fun `hours are in More only for a login that may approve them, on a plan that has them`() {
        allGates().forEach { g ->
            assertFalse("hours offered under $g", JobsMoreEntry.HOURS in JobsBottomNav.moreEntries(g))
            assertTrue(JobsMoreEntry.HOURS in JobsBottomNav.moreEntries(g.copy(canApproveHours = true)))
        }
        assertEquals("time_approval", JobsMoreEntry.HOURS.route)
        assertTrue("canApproveHours = session.canApproveTime && ent.timeAndCrew" in code(screenBody))
    }

    // ---- measured from the screen, not from the list above ----------------

    @Test
    fun `every navigation callback the screen is handed is still called`() {
        // Independent of this class's record of the old bar: a destination
        // dropped leaves its callback an unused parameter, and that is visible
        // here whether or not anybody remembered the destination.
        val declared = Regex("(on[A-Z][A-Za-z0-9]*)\\s*:")
            .findAll(screenParams).map { it.groupValues[1] }.toSet()
        assertTrue("expected the screen's onOpen* parameters, found $declared", declared.size >= 12)
        val body = code(screenBody)
        val uncalled = declared.filter { name ->
            !Regex("\\b" + Regex.escape(name) + "\\b").containsMatchIn(body)
        }
        assertTrue("navigation callbacks the screen no longer uses: $uncalled", uncalled.isEmpty())
    }

    @Test
    fun `the screen draws a NavigationBar and no longer draws the five icons`() {
        val body = code(screenBody)
        assertTrue("no NavigationBar on the jobs screen", "NavigationBar {" in body)
        assertTrue("the bar is not in the Scaffold's bottomBar", "bottomBar = {" in body)
        // The five that stood in the top bar, by the exact shape each had.
        listOf(
            "IconButton(onClick = onOpenSchedule)",
            "IconButton(onClick = onOpenCustomers)",
            "IconButton(onClick = onOpenPipeline)",
            "IconButton(onClick = onOpenReports)",
            "DropdownMenu(",
        ).forEach {
            assertFalse("the old top-bar shape is still here: $it", it in body)
        }
        // Email and Messages (the owner asked for email on 13 Dec 2026): each
        // carries an unread count, which has to be seen from every section.
        assertEquals(
            "the top bar's actions are no longer Email and Messages alone",
            listOf(
                "com.fenceestimator.app.ui.mail.MailButton(onOpenMail)",
                "com.fenceestimator.app.ui.chat.ChatButton(null, onOpenChats)"
            ),
            Regex("actions = \\{([^}]*)\\}").findAll(body)
                .flatMap { it.groupValues[1].trim().lines() }.map { it.trim() }.toList()
        )
    }

    @Test
    fun `every item on the bar carries a label`() {
        val body = code(screenBody)
        val bar = block(body, "NavigationBar {")
        assertTrue("NavigationBarItem not found inside the bar", "NavigationBarItem(" in bar)
        assertTrue("an item with no label = slot", "label = {" in bar)
        assertTrue("labels must be shown, not only for the selected tab", "alwaysShowLabel = true" in bar)
        // The four labels come from the bar's own string file, one each.
        listOf(
            "R.string.jobs_nav_home",
            "R.string.jobs_nav_jobs",
            "R.string.jobs_nav_schedule",
            "R.string.jobs_nav_more",
        ).forEach { assertTrue("$it is not used on the bar", it in bar) }
    }

    @Test
    fun `the More section is built from the model, not a second hand-written list`() {
        val body = code(screenBody)
        assertTrue(
            "the More section must be driven by JobsBottomNav.moreEntries",
            "JobsBottomNav.moreEntries(" in body
        )
        // Every entry the model can produce is rendered by the section, so an
        // entry added to the enum cannot be silently undrawn.
        val section = code(screenSource).substringAfter("private fun JobsMoreSection(")
        JobsMoreEntry.values().forEach {
            assertTrue(
                "JobsMoreSection draws no row for $it",
                "JobsMoreEntry.${it.name}" in section
            )
        }
    }

    // ---- the labels fit, in all three languages ---------------------------

    private fun labelsIn(lang: String): Map<String, String> {
        val f = File(resRoot(), "$lang/strings_jobs_nav.xml")
        assertTrue("missing $lang/strings_jobs_nav.xml", f.isFile)
        return Regex("<string name=\"([^\"]+)\">([^<]*)</string>")
            .findAll(f.readText()).associate { it.groupValues[1] to it.groupValues[2] }
    }

    @Test
    fun `a four tab bar's labels fit the width of a phone in all three languages`() {
        // Four NavigationBarItems share a phone's width, so each label has
        // roughly ten characters before Material truncates it with an
        // ellipsis. The longest translations here are "Chantiers" (9) and
        // "Trabajos" (8); the budget is checked rather than assumed, because
        // a retranslation is exactly the change that would ship a tab reading
        // "Calend...". The remedy for a label over budget is a SHORTER WORD.
        val budget = 10
        val tabKeys = listOf("jobs_nav_home", "jobs_nav_jobs", "jobs_nav_schedule", "jobs_nav_more")
        val tooLong = mutableListOf<String>()
        listOf("values", "values-es", "values-fr").forEach { lang ->
            val labels = labelsIn(lang)
            tabKeys.forEach { key ->
                val text = labels[key] ?: error("$lang is missing $key")
                assertTrue("$lang/$key is blank", text.isNotBlank())
                if (text.length > budget) tooLong += "$lang/$key = \"$text\" (${text.length})"
            }
        }
        assertTrue("tab labels over the $budget character budget: $tooLong", tooLong.isEmpty())
    }

    @Test
    fun `the bar is not made to fit by shrinking or unwrapping its labels`() {
        val bar = block(code(screenSource), "NavigationBar {")
        // The ways a too-long label gets hidden instead of shortened.
        listOf("softWrap = false", "TextOverflow.Visible", "fontSize", "autoSize", "basicMarquee")
            .forEach { assertFalse("the bar is papering over a long label with $it", it in bar) }
    }
}
