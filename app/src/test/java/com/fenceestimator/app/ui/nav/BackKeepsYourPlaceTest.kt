package com.fenceestimator.app.ui.nav

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * "I want it to go back to the last thing I was at, not home."
 *
 * A screen is thrown away while another is open over it. What it was showing is
 * only there on the way back if it was kept with rememberSaveable; a plain
 * remember starts again, which on the jobs screen meant Home.
 */
class BackKeepsYourPlaceTest {
    private val root = listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
        .first { it.isDirectory }

    private fun kept(file: String, name: String) {
        val line = File(root, file).readLines().firstOrNull { Regex("\\bvar $name by ").containsMatchIn(it) }
            ?: error("$name not found in $file")
        assertTrue("$file forgets $name when another screen opens: $line", "rememberSaveable" in line)
    }

    @Test
    fun `the jobs screen keeps its tab, its search and its filter`() {
        listOf("tab", "query", "statusFilter").forEach { kept("ui/jobs/JobsListScreen.kt", it) }
    }

    @Test
    fun `a job keeps its tab and the schedule its month`() {
        kept("ui/jobs/JobDetailScreen.kt", "selectedTab")
        listOf("view", "weekStart", "monthStart", "selectedDay").forEach { kept("ui/schedule/ScheduleScreen.kt", it) }
    }

    @Test
    fun `unlocking returns to the open screen`() {
        val main = File(root, "MainActivity.kt").readText()
        assertTrue("behindLock.SaveableStateProvider(" in main)
    }
}
