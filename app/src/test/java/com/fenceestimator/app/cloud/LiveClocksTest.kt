package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Two phones could have the same person on the clock and neither knew. */
class LiveClocksTest {

    private val jobs = listOf(Job(id = 10, customerName = "A", syncId = "job-10"))
    private val people = listOf(Employee(id = 1, name = "Sam", syncId = "emp-1"), Employee(id = 2, name = "New", syncId = ""))

    private fun shift(sync: String, job: Long = 10, who: Long? = 1, ended: Long? = null) =
        TimeEntry(jobId = job, employeeId = who, startedAt = 1_700_000_000_000, endedAt = ended, syncId = sync, hourlyRate = 31.0)

    @Test
    fun `only running clocks with a person and a job the cloud can know are said, and never the pay`() {
        val rows = LiveClocks.rows(
            listOf(
                shift("runs"), shift("finished", ended = 1_700_000_900_000), shift("nobody", who = null),
                shift("person not in the cloud", who = 2), shift("job gone", job = 99)
            ),
            jobs, people
        )
        assertEquals(1, rows.size)
        val row = rows[0].jsonObject
        assertEquals(setOf("shift_sync_id", "employee_sync_id", "job_sync_id", "started_at"), row.keys)
        assertEquals("runs", row["shift_sync_id"]!!.jsonPrimitive.content)
        assertEquals("emp-1", row["employee_sync_id"]!!.jsonPrimitive.content)
        assertEquals(1_700_000_000_000, CloudTime.parseMillis(row["started_at"]!!.jsonPrimitive.content))
    }

    @Test
    fun `an unchanged list is repeated now and then, a changed one at once`() {
        assertTrue(LiveClocks.isDue(same = false, saidAt = 1000, now = 1001))
        assertFalse(LiveClocks.isDue(same = true, saidAt = 1000, now = 1001))
        assertTrue(LiveClocks.isDue(same = true, saidAt = 1000, now = 1000 + LiveClocks.REPEAT_AFTER_MS))
        assertTrue("the phone's clock was put back", LiveClocks.isDue(same = true, saidAt = 5000, now = 1000))
    }

    private fun remote(id: String, who: String, at: String) =
        LiveClocks.Remote(shiftSyncId = id, employeeSyncId = who, startedAt = at)

    @Test
    fun `only this person's clock that this phone does not hold itself counts`() {
        val early = remote("a", "emp-1", "2026-12-16T07:00:00+00:00")
        val late = remote("b", "emp-1", "2026-12-16T09:00:00+00:00")
        assertEquals(early, LiveClocks.onAnotherPhone(listOf(late, early), "emp-1", emptySet()))
        assertEquals("held here", late, LiveClocks.onAnotherPhone(listOf(late, early), "emp-1", setOf("a")))
        assertNull("somebody else's", LiveClocks.onAnotherPhone(listOf(early), "emp-2", emptySet()))
        assertNull("no readable time", LiveClocks.onAnotherPhone(listOf(remote("c", "emp-1", "")), "emp-1", emptySet()))
    }

    @Test
    fun `clocking in asks about other phones before it starts a clock`() {
        val ask = source("ui/crew/CrewJobViewModel.kt")
            .substringAfter("private suspend fun startOrAsk(").substringBefore("\n    }\n")
        assertTrue(ask.indexOf("clockOnAnotherPhone(") in 0 until ask.indexOf("repository.clockIn("))
        assertTrue(source("ui/crew/CrewJobScreen.kt").contains("LiveClocks.elsewhere("))
    }

    @Test
    fun `the names the phone uses are the ones the server file has`() {
        val sql = File("../supabase_r117_who_is_on_the_clock.sql").readText()
        val kt = source("cloud/LiveClocks.kt")
        assertTrue(sql.contains("function public.report_open_clocks(p_device text, p_clocks jsonb)"))
        assertTrue(sql.contains("function public.who_is_on_the_clock(p_device text default null)"))
        for (name in listOf("\"report_open_clocks\"", "\"who_is_on_the_clock\"", "\"p_device\"", "\"p_clocks\"")) {
            assertTrue(name, kt.contains(name))
        }
        for (column in listOf("shift_sync_id", "employee_sync_id", "job_sync_id", "started_at")) {
            assertTrue(column, sql.contains("c.$column"))
        }
    }

    @Test
    fun `the sync pass says it after the shifts went up`() {
        val auto = source("cloud/AutoSync.kt")
        assertTrue(auto.indexOf("LiveClocks.report(") > auto.lastIndexOf("EntitySync.pushAll("))
    }

    private fun source(path: String) =
        File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
}
