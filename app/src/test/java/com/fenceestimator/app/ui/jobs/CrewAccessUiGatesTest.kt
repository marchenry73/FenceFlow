package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.ui.nav.JobsBottomNav
import com.fenceestimator.app.ui.nav.JobsMoreEntry
import com.fenceestimator.app.ui.nav.JobsNavGates
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The gates on the home screen, the settings route and the job screen that
 * live in composables, where no unit test can call them. Read from the
 * source, the way HeldJobQueriesTest holds the DAO's SQL, so the next edit
 * cannot quietly put back what the owner asked to be taken away: a price on
 * a crew phone's job row, a "+" that makes jobs the office never receives, a
 * Settings entry only the owner can reach, a lead picker offered to people
 * the server refuses.
 *
 * Every checker is also run once on the line or block it replaced, which it
 * must fail -- a check that cannot fail proves nothing.
 */
class CrewAccessUiGatesTest {

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app")
        )
        val base = bases.firstOrNull { it.isDirectory } ?: error("could not locate sources from ${File(".").absolutePath}")
        // Line endings follow the checkout (core.autocrlf), not the code.
        return File(base, rel).readText().replace("\r\n", "\n")
    }

    /** From [marker] to the brace that closes the one it opens (or the first one after it). */
    private fun block(text: String, marker: String, from: Int = 0): String {
        val start = text.indexOf(marker, from)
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

    /**
     * An account with no permission at all and nothing optional wired, as the
     * jobs screen's bottom bar sees it. The starting point for asking what a
     * gate lets through: add one permission and see one entry appear.
     */
    private val noPermissions = JobsNavGates(
        canSeeCustomerContact = false,
        canSeeMoney = false,
        pipelineEntitled = false,
        canEditCatalogAndSettings = false,
        canDelete = false,
        trashWired = false,
    )

    /** `trailingText =` lines that put money on a row without asking [gate] first. */
    private fun ungatedPrices(text: String, gate: String): List<String> =
        text.lines().map { it.trim() }
            .filter { it.startsWith("trailingText =") && "Money." in it && gate !in it }

    // ---- money on job rows ---------------------------------------------

    @Test
    fun `no job row in the list shows a price without SEE_MONEY`() {
        assertEquals(emptyList<String>(), ungatedPrices(src("ui/jobs/JobsListScreen.kt"), "session.canSeeMoney"))
    }

    @Test
    fun `no row in This Week shows a price without SEE_MONEY`() {
        assertEquals(emptyList<String>(), ungatedPrices(src("ui/jobs/HomeDashboard.kt"), "showMoney"))
    }

    @Test
    fun `the price checker catches the line it replaced -- planted failure`() {
        val before = "                        trailingText = Money.short(jobTotals[job.id] ?: 0.0),"
        assertEquals(1, ungatedPrices(before, "session.canSeeMoney").size)
    }

    // ---- the top bar and the "+" ---------------------------------------

    @Test
    fun `the new-job button is only for someone who can make a job`() {
        val fab = block(src("ui/jobs/JobsListScreen.kt"), "floatingActionButton = {")
        assertTrue(fab.indexOf("session.canEditJobs") in 0 until fab.indexOf("FloatingActionButton("))
    }

    @Test
    fun `the new-job checker fails an ungated button -- planted failure`() {
        val before = "floatingActionButton = {\n FloatingActionButton(onClick = {}) { }\n }"
        val fab = block(before, "floatingActionButton = {")
        assertFalse(fab.indexOf("session.canEditJobs") in 0 until fab.indexOf("FloatingActionButton("))
    }

    /**
     * REWRITTEN 11 Dec 2026, when the five unlabelled top-bar icons became a
     * four-tab NavigationBar. This asked for the block
     * `if (session.canSeeCustomerContact) {` in JobsListScreen.kt and looked
     * for `onOpenCustomers` inside it. The gate did not go away -- the
     * Customers destination moved into the bar's More section, and its gate
     * moved with it into JobsBottomNav.moreEntries, which is a function a
     * test can CALL.
     *
     * So this now asks the gate instead of asking what the gate looks like,
     * which is strictly stronger: the old slice would have passed on a block
     * that was present and ignored. Both directions are asserted, because an
     * entry that is always absent would satisfy a one-sided check while
     * taking the screen away from the people who are allowed it.
     */
    @Test
    fun `the customers destination is behind customer contact`() {
        assertFalse(
            "Customers offered without SEE_CUSTOMER_CONTACT",
            JobsMoreEntry.CUSTOMERS in JobsBottomNav.moreEntries(noPermissions)
        )
        assertTrue(
            "Customers withheld from an account that has SEE_CUSTOMER_CONTACT",
            JobsMoreEntry.CUSTOMERS in
                JobsBottomNav.moreEntries(noPermissions.copy(canSeeCustomerContact = true))
        )
    }

    /**
     * REWRITTEN 11 Dec 2026, with the test above and for the same reason: the
     * overflow menu this sliced is now the bar's More section, and its two
     * entries are gated in JobsBottomNav.moreEntries.
     *
     * The thing being refused is unchanged and is the important one on this
     * screen: a crew phone whose sign-in has expired reaches sign-in,
     * language, theme, auto-lock and Help through Settings and nowhere else
     * here, so Settings must not ride on the catalog permission. The catalog
     * itself must, which is asserted in the same breath -- an implementation
     * that ungated both would pass a check that only looked at Settings.
     */
    @Test
    fun `Settings is offered to everyone, never behind the catalog permission`() {
        val entries = JobsBottomNav.moreEntries(noPermissions)
        assertTrue("Settings withheld from an account with no permissions", JobsMoreEntry.SETTINGS in entries)
        assertFalse("the catalog is offered without EDIT_CATALOG_AND_SETTINGS", JobsMoreEntry.CATALOG in entries)
        // And the catalog appears for the permission that owns it, so the
        // line above is a gate rather than the entry simply never being
        // listed at all.
        assertTrue(
            "the catalog is withheld from an account that may edit it",
            JobsMoreEntry.CATALOG in
                JobsBottomNav.moreEntries(noPermissions.copy(canEditCatalogAndSettings = true))
        )
        // Still the resource the row shows, so a rename cannot silently leave
        // the section drawing nothing where Settings was.
        assertTrue(src("ui/jobs/JobsListScreen.kt").contains("R.string.jobs_settings"))
    }

    // ---- routes ----------------------------------------------------------

    @Test
    fun `the settings route opens a screen for everyone, never a wall`() {
        val settings = block(src("MainActivity.kt"), "composable(Routes.SETTINGS) {")
        assertTrue("PersonalSettingsScreen(" in settings)
        // The full screen is still there for the people who may change the company's settings.
        assertTrue(Regex("(?<![A-Za-z.])SettingsScreen\\(").containsMatchIn(settings))
        assertTrue("session.canEditCatalogAndSettings" in settings)
        assertFalse("AccessGuard(" in settings)
    }

    @Test
    fun `answering access requests is behind SCHEDULE_AND_ASSIGN, asking is not walled`() {
        val main = src("MainActivity.kt")
        val answer = block(main, "composable(Routes.ACCESS_REQUESTS) {")
        assertTrue("session.canScheduleAndAssign" in answer)
        assertTrue("AccessRequestsScreen(" in answer)
        val ask = block(main, "composable(Routes.REQUEST_ACCESS) {")
        assertTrue("RequestAccessScreen(" in ask)
        assertFalse("AccessGuard(" in ask)
    }

    // ---- the job screen ----------------------------------------------------

    @Test
    fun `the lead picker is only editable with SCHEDULE_AND_ASSIGN`() {
        val text = src("ui/jobs/JobDetailScreen.kt")
        val call = text.substring(text.indexOf("CrewFields(\n"), text.indexOf("JobCrewSection("))
        assertTrue(Regex("editable\\s*=\\s*session\\.canScheduleAndAssign\\s*,").containsMatchIn(call))
        assertFalse("canEditJobs" in call.substringAfter("editable").substringBefore(","))
    }

    @Test
    fun `the date moves only with SCHEDULE_AND_ASSIGN`() {
        val text = src("ui/jobs/JobDetailScreen.kt")
        assertTrue(Regex("canMoveDate\\s*=\\s*session\\.canScheduleAndAssign\\s*,").containsMatchIn(text))
    }
}
