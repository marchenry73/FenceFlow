package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The crew "Your Pay" card worked out overtime per JOB: 30 h on one job and
 * 15 h on another in the same week is 45 h, five of them overtime, and the
 * office pays them (renderPay buckets a person's week across jobs); the card
 * saw 30 h on the first and 15 h on the second and showed overtime on neither.
 * On the 27 Dec list as "still open".
 *
 * Now CrewPay.forJob takes the person's approved shifts on every job
 * (allMyShifts): the week is counted across all of them, the hours after the
 * threshold belong to the job they were worked on (in the order the shifts
 * started), at the office's hours-weighted week rate, so a person's jobs add up
 * to exactly the office's figure for the week.
 */
class WeekOvertimeAcrossJobsTest {

    private val worker = Employee(id = 7, payType = PayType.HOURLY, hourlyRate = 20.0)
    private val hour = 3_600_000L

    /** A Wednesday morning, local time, so a few days of shifts stay in one Sunday-start week. */
    private val wednesday: Long = java.time.LocalDate.of(2026, 12, 16).atTime(6, 0)
        .atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()

    private fun shift(
        job: Long,
        hours: Double,
        startsAfterHours: Long,
        rate: Double = 20.0,
        employeeId: Long? = 7,
        approved: Boolean = true,
    ): TimeEntry {
        val started = wednesday + startsAfterHours * hour
        val ended = started + (hours * hour).toLong()
        return TimeEntry(
            jobId = job, employeeId = employeeId, startedAt = started, endedAt = ended,
            hourlyRate = rate, approvedAt = if (approved) ended + 1 else null,
        )
    }

    private fun card(thisJob: Long, all: List<TimeEntry>, allMyShifts: List<TimeEntry>? = all) =
        CrewPay.forJob(worker, all.filter { it.jobId == thisJob }, emptyList(), 10f, allMyShifts = allMyShifts).amount

    @Test
    fun `30 hours on one job then 15 on another pays the five overtime hours on the second`() {
        val all = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0), shift(job = 2, hours = 15.0, startsAfterHours = 40))
        assertEquals(600.0, card(1, all), 0.0001) // 30 x 20, all before the 40th hour
        assertEquals(350.0, card(2, all), 0.0001) // 10 x 20 + 5 x 30
        // The office's week: 40 x 20 + 5 x 20 x 1.5.
        assertEquals(950.0, card(1, all) + card(2, all), 0.0001)
    }

    @Test
    fun `PLANTED FAILURE -- with only the job's own shifts, neither card shows any overtime`() {
        val all = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0), shift(job = 2, hours = 15.0, startsAfterHours = 40))
        val jobOnly = card(1, all, allMyShifts = null) + card(2, all, allMyShifts = null)
        assertEquals(900.0, jobOnly, 0.0001) // 45 x 20: the five overtime hours paid as plain hours
    }

    @Test
    fun `the overtime goes to the job worked after the 40th hour, whichever that is`() {
        val all = listOf(shift(job = 2, hours = 15.0, startsAfterHours = 0), shift(job = 1, hours = 30.0, startsAfterHours = 20))
        assertEquals(300.0, card(2, all), 0.0001)
        assertEquals(650.0, card(1, all), 0.0001) // 25 x 20 + 5 x 30
    }

    @Test
    fun `a different week on another job adds nothing to this week`() {
        val all = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0), shift(job = 2, hours = 15.0, startsAfterHours = 7 * 24))
        assertEquals(600.0, card(1, all), 0.0001)
        assertEquals(300.0, card(2, all), 0.0001)
    }

    @Test
    fun `at two rates the jobs still add up to the office's hours-weighted week`() {
        val all = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0, rate = 20.0), shift(job = 2, hours = 15.0, startsAfterHours = 40, rate = 30.0))
        val weighted = (30.0 * 20.0 + 15.0 * 30.0) / 45.0
        val office = 40.0 * weighted + 5.0 * weighted * 1.5
        assertEquals(office, card(1, all) + card(2, all), 0.0001)
    }

    @Test
    fun `a colleague's shifts and unapproved ones do not count toward this person's week`() {
        val mine = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0))
        val others = listOf(
            shift(job = 2, hours = 15.0, startsAfterHours = 40, employeeId = 8),
            shift(job = 2, hours = 15.0, startsAfterHours = 60, approved = false),
        )
        assertEquals(600.0, card(1, mine + others), 0.0001)
    }

    @Test
    fun `this job's shifts are in both lists, as the phone's query returns them, and count once`() {
        val all = listOf(shift(job = 1, hours = 45.0, startsAfterHours = 0))
        assertEquals(950.0, card(1, all), 0.0001) // 40 x 20 + 5 x 30, not 45 + 45 hours
        assertEquals(card(1, all, allMyShifts = null), card(1, all), 0.0001)
    }

    @Test
    fun `nothing on other jobs, or the list not read yet, gives the job-only figure as before`() {
        val all = listOf(shift(job = 1, hours = 30.0, startsAfterHours = 0), shift(job = 1, hours = 10.5, startsAfterHours = 31))
        assertEquals(815.0, card(1, all, allMyShifts = emptyList()), 0.0001)
        assertEquals(815.0, card(1, all, allMyShifts = null), 0.0001)
        assertEquals(815.0, card(1, all), 0.0001)
    }
}
