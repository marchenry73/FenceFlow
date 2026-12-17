package com.fenceestimator.app.ui.crew

import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.LiveClocks
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Who is on the clock right now, on this phone and on the others. */
class WorkingNowTest {

    private val now = 1_765_900_000_000L
    private val hour = 3_600_000L
    private val people = listOf(Employee(id = 1, name = "Sam", syncId = "emp-1"), Employee(id = 2, name = "Kim", syncId = ""))
    private val jobs = listOf(Job(id = 10, customerName = "North yard", syncId = "job-10"))

    private fun here(sync: String, who: Long? = 1, since: Long = now - hour, ended: Long? = null) =
        TimeEntry(id = sync.hashCode().toLong(), jobId = 10, employeeId = who, startedAt = since, endedAt = ended, syncId = sync)

    private fun there(sync: String, who: String, since: Long = now - hour, seen: Long = now) = LiveClocks.Remote(
        shiftSyncId = sync, employeeSyncId = who, jobName = "South yard", startedAt = CloudTime.format(since),
        employeeName = "Name of $who", seenAt = CloudTime.format(seen)
    )

    private fun rows(here: List<TimeEntry>, others: List<LiveClocks.Remote>) = WorkingNow.rows(here, others, people, jobs, now)

    @Test
    fun `this phone's clocks and the others are one list, the longest running first`() {
        val list = rows(
            listOf(here("a"), here("done", ended = now)),
            listOf(there("b", "emp-9", since = now - 3 * hour - 5 * 60_000))
        )
        assertEquals(listOf("Name of emp-9" to "South yard", "Sam" to "North yard"), list.map { it.who to it.job })
        assertEquals(185L, list[0].minutes)
        assertTrue(list.none { it.twice || it.long || it.quietSince != null })
    }

    @Test
    fun `one person on two phones is marked, and a shift this phone holds is listed once`() {
        assertEquals(listOf(true, true), rows(listOf(here("a")), listOf(there("b", "emp-1"))).map { it.twice })
        assertEquals(listOf(false), rows(listOf(here("a")), listOf(there("a", "emp-1"))).map { it.twice })
        // Two shifts with nobody on them are not one person twice.
        assertEquals(listOf(false, false), rows(listOf(here("a", who = null), here("b", who = null)), emptyList()).map { it.twice })
        // Somebody the cloud does not know yet can still be on twice here.
        assertEquals(listOf(true, true), rows(listOf(here("a", who = 2), here("b", who = 2)), emptyList()).map { it.twice })
    }

    @Test
    fun `a forgotten clock and a silent phone are said`() {
        assertFalse(rows(listOf(here("a", since = now - 14 * hour)), emptyList()).single().long)
        assertTrue(rows(listOf(here("a", since = now - 14 * hour - 60_000)), emptyList()).single().long)
        assertNull(rows(emptyList(), listOf(there("b", "x", seen = now - 2 * hour))).single().quietSince)
        val silent = now - 2 * hour - 60_000
        assertEquals(silent, rows(emptyList(), listOf(there("b", "x", seen = silent))).single().quietSince)
    }

    @Test
    fun `a phone whose clock runs ahead shows no negative time, and no readable start no row`() {
        assertEquals(0L, rows(listOf(here("a", since = now + hour)), emptyList()).single().minutes)
        assertTrue(rows(emptyList(), listOf(there("b", "x").copy(startedAt = ""))).isEmpty())
    }

    @Test
    fun `an unknown answer never brings up an empty list by itself where the server cannot tell`() {
        val one = rows(listOf(here("a")), emptyList())
        assertFalse(WorkingNow.isShown(null, emptyList()))
        assertFalse(WorkingNow.isShown(LiveClocks.Others.CannotTell, emptyList()))
        assertTrue(WorkingNow.isShown(LiveClocks.Others.CannotTell, one))
        assertTrue(WorkingNow.isShown(LiveClocks.Others.NoAnswer, emptyList()))
        assertTrue(WorkingNow.isShown(LiveClocks.Others.Known(emptyList()), emptyList()))
        // "Nobody" is only ever said on an answer.
        assertTrue(source("ui/crew/WorkingNow.kt").contains("if (rows.isEmpty() && others is LiveClocks.Others.Known)"))
    }

    @Test
    fun `the answer is read by the names the server file gives`() {
        val sql = File("../supabase_r117_who_is_on_the_clock.sql").readText()
        val returned = sql.substringAfter("returns table (").substringBefore("\n)")
        for (name in listOf("shift_sync_id", "employee_sync_id", "employee_name", "job_name", "started_at", "seen_at")) {
            assertTrue(name, Regex("\\b$name\\b").containsMatchIn(returned))
        }
        val read = Json { ignoreUnknownKeys = true }.decodeFromString<List<LiveClocks.Remote>>(
            """[{"shift_sync_id":"s","employee_sync_id":"e","employee_name":"Ana","job_sync_id":"j","job_name":null,
               "started_at":"2026-12-16T07:00:00+00:00","seen_at":"2026-12-16T09:00:00.123456+00:00"}]"""
        ).single()
        assertEquals("Ana", read.employeeName)
        assertEquals(CloudTime.parseMillis("2026-12-16T07:00:00+00:00"), read.since)
        assertTrue(CloudTime.parseMillis(read.seenAt!!) != null)
    }

    @Test
    fun `it asks only for somebody who approves hours, and only while on screen`() {
        val screen = source("ui/crew/TimeApprovalScreen.kt")
        val ask = screen.indexOf("LiveClocks.others(")
        assertTrue(screen.substring(0, ask).substringAfterLast("if (session.canApproveTime)").contains("Lifecycle.State.RESUMED"))
        // What is shown to everybody else ends before the list is drawn.
        assertTrue(screen.indexOf("if (!session.canApproveTime)") in 0 until screen.indexOf("WorkingNowCard("))
    }

    private fun source(path: String) =
        File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
}
