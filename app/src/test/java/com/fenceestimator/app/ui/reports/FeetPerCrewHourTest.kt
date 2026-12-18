package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Feet per crew hour on the phone's Reports, counted as the office's
 * hoursVsEstimate() counts it (website/dashboard.html): jobs signed off in the
 * period, every finished shift on them that was not refused, breaks off, and a
 * job with under an hour on the clock left out and named.
 */
class FeetPerCrewHourTest {

    private val hour = 3_600_000L

    private fun job(id: Long, name: String) = Job(id = id, customerName = name)

    private fun shift(
        jobId: Long, hours: Double, breakMin: Int? = null, approved: Boolean = false,
        rejected: Boolean = false, running: Boolean = false
    ) = TimeEntry(
        jobId = jobId, startedAt = 0L, endedAt = if (running) null else (hours * hour).toLong(),
        breakMinutes = breakMin, approvedAt = if (approved) 1L else null, rejectedAt = if (rejected) 2L else null
    )

    @Test
    fun `feet over the crew hours on the same jobs, breaks off, refused and running shifts out`() {
        val out = feetPerCrewHour(
            installed = listOf(job(1, "Lee"), job(2, "Park")),
            feetOf = mapOf(1L to 200.0, 2L to 100.0),
            times = listOf(
                shift(1, 9.0, breakMin = 60, approved = true), // 8 paid
                shift(1, 4.0),                                  // waiting: still worked
                shift(1, 5.0, rejected = true),                 // refused: not counted
                shift(1, 3.0, running = true),                  // not finished
                shift(2, 6.0, rejected = true, approved = true), // refused, then approved: counts
                shift(9, 50.0)                                  // another job
            ),
            untitled = "Untitled"
        )
        assertEquals(300.0 / 18.0, out.perHour!!, 1e-9)
        assertEquals(2, out.jobs)
        assertEquals(0, out.thin)
        assertEquals(listOf(12.0, 6.0), out.rows.map { it.hours })
    }

    @Test
    fun `under an hour on the clock is an incomplete record, not a fast crew`() {
        val out = feetPerCrewHour(
            installed = listOf(job(1, "Quick"), job(2, "Real")),
            feetOf = mapOf(1L to 400.0, 2L to 100.0),
            times = listOf(shift(1, 0.1), shift(2, 10.0)),
            untitled = "Untitled"
        )
        // With the five-minute job in it this read 45.5 ft an hour.
        assertEquals(10.0, out.perHour!!, 1e-9)
        assertEquals(1, out.jobs)
        assertEquals(1, out.thin)
    }

    @Test
    fun `no feet or no hours is no figure, not zero`() {
        val out = feetPerCrewHour(
            installed = listOf(job(1, ""), job(2, "No drawing")),
            feetOf = mapOf(1L to 120.0),
            times = listOf(shift(2, 8.0)),
            untitled = "Untitled"
        )
        assertNull(out.perHour)
        assertEquals(0, out.jobs)
        assertEquals(listOf("Untitled", "No drawing"), out.rows.map { it.name })
        assertNull(feetPerCrewHour(emptyList(), emptyMap(), emptyList(), "Untitled").perHour)
    }

    @Test
    fun `the report reads it from the jobs signed off in the period, with teardown left out`() {
        val vm = File("src/main/java/com/fenceestimator/app/ui/reports/ReportsViewModel.kt").readText()
        assertTrue(vm.contains("it.finalSignOffAt?.let { at -> at in fromMillis..toMillis }"))
        assertTrue("feet as the estimate counts them, teardown out", vm.contains("EstimateEngine.linearFeet(job, repository.getFenceRuns(job.id))"))
        assertTrue(vm.contains("feetPerHour = feetPerCrewHour("))
        val screen = File("src/main/java/com/fenceestimator/app/ui/reports/ReportsScreen.kt").readText()
        assertTrue(screen.contains("R.string.rep_feet_per_hour"))
    }
}
