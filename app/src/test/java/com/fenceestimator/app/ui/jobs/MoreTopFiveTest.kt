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
 * MORE: THE TOP FIVE (product plan R2, 20 Dec).
 *
 * An owner's More tab listed ten rows. The five opened week in, week out --
 * Customers, Hours To Approve, Crew & Employees, Business Reports, Settings --
 * are drawn first; everything else folds under one "Less used" row. Folded,
 * never removed: every screen More offered before is still one tap further.
 */
class MoreTopFiveTest {

    private fun srcRoot(): File =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    private fun resRoot(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate res from ${File(".").absolutePath}")

    private fun code(text: String): String =
        text.replace("\r\n", "\n").replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)//.*$"), "")

    private val none = JobsNavGates(false, false, false, false, false, false)
    private val owner = JobsNavGates(
        canSeeCustomerContact = true, canSeeMoney = true, pipelineEntitled = true,
        canEditCatalogAndSettings = true, canDelete = true, trashWired = true, canUseMail = true,
        canApproveHours = true, canOpenCrew = true, canManageAccess = true
    )

    /** Every combination of the ten gates. */
    private fun allGates(): List<JobsNavGates> = (0 until 1024).map { b ->
        fun bit(i: Int) = (b shr i) and 1 == 1
        JobsNavGates(bit(0), bit(1), bit(2), bit(3), bit(4), bit(5), bit(6), bit(7), bit(8), bit(9))
    }

    @Test
    fun `an owner sees the five first, in order, and the other five folded`() {
        val g = JobsBottomNav.moreGroups(JobsBottomNav.moreEntries(owner))
        assertEquals(
            listOf(
                JobsMoreEntry.CUSTOMERS, JobsMoreEntry.HOURS, JobsMoreEntry.CREW,
                JobsMoreEntry.REPORTS, JobsMoreEntry.SETTINGS
            ),
            g.top
        )
        // The rest keep the order More always listed them in.
        assertEquals(
            listOf(
                JobsMoreEntry.MAIL, JobsMoreEntry.ACCESS, JobsMoreEntry.PIPELINE,
                JobsMoreEntry.CATALOG, JobsMoreEntry.TRASH
            ),
            g.lessUsed
        )
    }

    @Test
    fun `the fold neither adds nor drops a screen, for any login`() {
        allGates().forEach { gates ->
            val entries = JobsBottomNav.moreEntries(gates)
            val g = JobsBottomNav.moreGroups(entries)
            val both = g.top + g.lessUsed
            assertEquals("under $gates", entries.size, both.size)
            assertEquals("under $gates", entries.toSet(), both.toSet())
            // Settings is never folded away: a crew phone signs in through it.
            assertTrue("Settings folded under $gates", JobsMoreEntry.SETTINGS in g.top)
        }
    }

    @Test
    fun `a fold that would hide one row is not drawn`() {
        allGates().forEach { gates ->
            val g = JobsBottomNav.moreGroups(JobsBottomNav.moreEntries(gates))
            assertTrue("a fold of one row under $gates", g.lessUsed.size != 1)
        }
        // A crew login with the catalog only: Settings and Catalog, no fold.
        val crew = JobsBottomNav.moreGroups(JobsBottomNav.moreEntries(none.copy(canEditCatalogAndSettings = true)))
        assertEquals(listOf(JobsMoreEntry.SETTINGS, JobsMoreEntry.CATALOG), crew.top)
        assertTrue(crew.lessUsed.isEmpty())
        // The barest login: Settings alone.
        assertEquals(listOf(JobsMoreEntry.SETTINGS), JobsBottomNav.moreGroups(JobsBottomNav.moreEntries(none)).top)
    }

    @Test
    fun `a top screen the login may not open is not drawn, and does not pull another up`() {
        // No money: no Reports. The top is four, Pipeline stays out with it.
        val g = JobsBottomNav.moreGroups(JobsBottomNav.moreEntries(owner.copy(canSeeMoney = false)))
        assertFalse(JobsMoreEntry.REPORTS in g.top)
        assertFalse(JobsMoreEntry.PIPELINE in g.top + g.lessUsed)
        assertEquals(4, g.top.size)
    }

    @Test
    fun `the section draws the top, then the fold row, then the folded rows only when open`() {
        val src = code(File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText())
        val section = src.substringAfter("private fun JobsMoreSection(").substringBefore("private fun JobsMoreRow(")
        val top = section.indexOf("items(groups.top")
        val fold = section.indexOf("item(key = \"less_used\")")
        val rest = section.indexOf("if (lessUsedOpen) items(groups.lessUsed")
        assertTrue("top rows not drawn from moreGroups", top >= 0)
        assertTrue("no fold row", fold > top)
        assertTrue("folded rows not after the fold row, or drawn while shut", rest > fold)
        assertTrue("JobsBottomNav.moreGroups(entries)" in section)
        assertTrue("the fold must start shut and survive rotation", "rememberSaveable { mutableStateOf(false) }" in section)
        assertTrue("the fold row must say whether it is open", "stateDescription = state" in section)
        assertTrue("the fold row must be a 48dp target", ".heightIn(min = 48.dp)" in section)
    }

    @Test
    fun `the fold row's words are in all three languages, with the count`() {
        listOf("values", "values-es", "values-fr").forEach { lang ->
            val xml = File(resRoot(), "$lang/strings_jobs_nav.xml").readText()
            fun value(key: String) =
                Regex("<string name=\"$key\">([^<]*)</string>").find(xml)?.groupValues?.get(1)
                    ?: error("$lang is missing $key")
            assertTrue("$lang/jobs_nav_less_used has no count", "%1\$d" in value("jobs_nav_less_used"))
            assertTrue(value("jobs_nav_less_used_shown").isNotBlank())
            assertTrue(value("jobs_nav_less_used_hidden").isNotBlank())
        }
    }
}
