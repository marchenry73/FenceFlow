package com.fenceestimator.app.estimate

import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

/**
 * A crew needs to know whether they are finishing tonight or coming back.
 *
 * "Eighteen estimated hours" does not answer that. "Day two of three" does, and
 * it is what decides whether they start hanging gates, whether the customer
 * gets a phone call, and whether the next customer's date is still good.
 */
class JobScheduleTest {

    private val workday = 8.0

    private fun day(year: Int, month: Int, dayOfMonth: Int): Long =
        Calendar.getInstance().apply {
            set(year, month - 1, dayOfMonth, 9, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis

    private fun job(hours: Double, start: Long?, status: JobStatus = JobStatus.ACCEPTED) = Job(
        customerName = "Test",
        estimatedDurationHours = hours,
        scheduledDate = start,
        status = status
    )

    @Test
    fun `a short job is one day`() {
        val plan = JobSchedule.plan(job(6.0, day(2026, 8, 20)), workday, day(2026, 8, 20))
        assertEquals(1, plan.totalDays)
        assertTrue(plan.isFinalDay)
        assertTrue(plan.crewSummary.contains("finish today"))
    }

    @Test
    fun `half a day over still costs a whole day`() {
        // Nine hours is two days on site, because the crew have to turn up for
        // the second one whether it is an hour or eight.
        assertEquals(2, JobSchedule.plan(job(9.0, day(2026, 8, 20)), workday).totalDays)
    }

    @Test
    fun `the middle of a job says it will not finish today`() {
        val plan = JobSchedule.plan(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, 21))
        assertEquals(3, plan.totalDays)
        assertEquals(2, plan.dayNumber)
        assertFalse(plan.isFinalDay)
        assertTrue(plan.crewSummary.contains("not expected to finish today"))
    }

    @Test
    fun `the last day says so`() {
        val plan = JobSchedule.plan(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, 22))
        assertEquals(3, plan.dayNumber)
        assertTrue(plan.isFinalDay)
        assertTrue(plan.crewSummary.contains("expected to finish today"))
    }

    @Test
    fun `an unscheduled job has no day number`() {
        val plan = JobSchedule.plan(job(24.0, null), workday)
        assertEquals(0, plan.dayNumber)
        assertNull(plan.expectedFinish)
    }

    // ---- running over ----

    @Test
    fun `a job is not overrunning on its final day`() {
        assertFalse(JobSchedule.hasOverrun(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, 22)))
    }

    @Test
    fun `a job past its finish date is overrunning`() {
        assertTrue(JobSchedule.hasOverrun(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, 23)))
        assertEquals(1, JobSchedule.daysOverrun(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, 23)))
    }

    @Test
    fun `a finished job is never overrunning`() {
        // It ran late, but it is done -- nothing downstream is waiting on it.
        val done = job(24.0, day(2026, 8, 20), JobStatus.COMPLETED)
        assertFalse(JobSchedule.hasOverrun(done, workday, day(2026, 8, 30)))
    }

    @Test
    fun `work nobody is going to do is never overrunning`() {
        assertFalse(JobSchedule.hasOverrun(job(8.0, day(2026, 8, 20), JobStatus.DECLINED), workday, day(2026, 8, 30)))
        assertFalse(JobSchedule.hasOverrun(job(8.0, day(2026, 8, 20)).copy(cancelledAt = 1L), workday, day(2026, 8, 30)))
    }

    @Test
    fun `the short day the clocks go forward is still a day`() {
        val before = java.util.TimeZone.getDefault()
        try {
            java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("America/New_York"))
            // 14 March 2027 has 23 hours.
            val long = job(24.0, day(2027, 3, 13))
            assertEquals(2, JobSchedule.plan(long, workday, day(2027, 3, 14)).dayNumber)
            assertEquals(3, JobSchedule.plan(long, workday, day(2027, 3, 15)).dayNumber)
            assertEquals(1, JobSchedule.daysOverrun(job(8.0, day(2027, 3, 14)), workday, day(2027, 3, 15)))
        } finally {
            java.util.TimeZone.setDefault(before)
        }
    }

    @Test
    fun `the coming week starts with today`() {
        val now = day(2026, 8, 20) // nine in the morning
        fun at(d: Int) = job(8.0, JobSchedule.startOfDay(day(2026, 8, d)))
        assertFalse(JobSchedule.isInComingWeek(at(19), now))
        assertTrue(JobSchedule.isInComingWeek(at(20), now))
        assertTrue(JobSchedule.isInComingWeek(at(26), now))
        assertFalse(JobSchedule.isInComingWeek(at(27), now))
        assertFalse(JobSchedule.isInComingWeek(job(8.0, null), now))
    }

    // ---- what the screens say ----

    @Test
    fun `the crew is told about today, and only on one of the job's days`() {
        fun said(hours: Double, on: Int) = JobSchedule.plan(job(hours, day(2026, 8, 20)), workday, day(2026, 8, on)).crewMessage()
        assertEquals(LocateTicket.Message(R.string.sched_plan_one_day_today), said(6.0, 20))
        // The day before, and the day after, it is not "expected to finish today".
        assertEquals(LocateTicket.Message(R.string.sched_plan_one_day), said(6.0, 19))
        assertEquals(LocateTicket.Message(R.string.sched_plan_one_day), said(6.0, 21))
        assertEquals(LocateTicket.Message(R.string.sched_plan_many_days, listOf(3)), said(24.0, 19))
        assertEquals(LocateTicket.Message(R.string.sched_plan_middle_day_today, listOf(2, 3)), said(24.0, 21))
        assertEquals(LocateTicket.Message(R.string.sched_plan_last_day_today, listOf(3, 3)), said(24.0, 22))
    }

    @Test
    fun `a day on the calendar is not called today`() {
        fun said(hours: Double, on: Int) = JobSchedule.plan(job(hours, day(2026, 8, 20)), workday, day(2026, 8, on)).calendarMessage()
        assertEquals(LocateTicket.Message(R.string.sched_plan_one_day), said(6.0, 20))
        assertEquals(LocateTicket.Message(R.string.sched_plan_day_of, listOf(3, 3)), said(24.0, 22))
    }

    @Test
    fun `you are back tomorrow only between the first day and the last`() {
        fun back(on: Int) = JobSchedule.plan(job(24.0, day(2026, 8, 20)), workday, day(2026, 8, on)).crewComesBack
        assertEquals(listOf(false, true, true, false, false), listOf(19, 20, 21, 22, 23).map(::back))
        assertFalse(JobSchedule.plan(job(24.0, null), workday).crewComesBack)
    }

    @Test
    fun `a day set in the office has no start time, and goes in the calendar at eight`() {
        val midnight = JobSchedule.startOfDay(day(2026, 8, 20))
        assertFalse(JobSchedule.hasStartTime(midnight))
        assertEquals(8, Calendar.getInstance().apply { timeInMillis = JobSchedule.calendarStart(midnight) }.get(Calendar.HOUR_OF_DAY))
        assertEquals(midnight, JobSchedule.startOfDay(JobSchedule.calendarStart(midnight)))
        val nine = day(2026, 8, 20)
        assertTrue(JobSchedule.hasStartTime(nine))
        assertEquals(nine, JobSchedule.calendarStart(nine))
    }

    // ---- who gets pushed ----

    @Test
    fun `a customer who said no is not told about a delay`() {
        val running = job(24.0, day(2026, 8, 20))
        val all = listOf(
            running,
            job(8.0, day(2026, 8, 23), JobStatus.DECLINED).copy(id = 2, customerName = "Said no"),
            job(8.0, day(2026, 8, 24)).copy(id = 3, customerName = "Real next")
        )
        assertEquals("Real next", JobSchedule.nextAffected(running, all, workday)?.customerName)
    }

    @Test
    fun `the next scheduled job is the one affected`() {
        val running = job(24.0, day(2026, 8, 20))
        val all = listOf(
            running,
            job(8.0, day(2026, 8, 25)).copy(id = 2, customerName = "Later"),
            job(8.0, day(2026, 8, 23)).copy(id = 3, customerName = "Next")
        )
        val next = JobSchedule.nextAffected(running, all, workday)
        assertEquals("Next", next?.customerName)
    }

    @Test
    fun `a job scheduled before this one is not downstream of it`() {
        val running = job(24.0, day(2026, 8, 20))
        val all = listOf(running, job(8.0, day(2026, 8, 18)).copy(id = 2, customerName = "Earlier"))
        assertNull(JobSchedule.nextAffected(running, all, workday))
    }

    @Test
    fun `an already finished job cannot be pushed`() {
        val running = job(24.0, day(2026, 8, 20))
        val all = listOf(
            running,
            job(8.0, day(2026, 8, 23), JobStatus.COMPLETED).copy(id = 2, customerName = "Done"),
            job(8.0, day(2026, 8, 24)).copy(id = 3, customerName = "Real next")
        )
        assertEquals("Real next", JobSchedule.nextAffected(running, all, workday)?.customerName)
    }
}
