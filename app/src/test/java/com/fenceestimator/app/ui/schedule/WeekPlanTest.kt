package com.fenceestimator.app.ui.schedule

import com.fenceestimator.app.cloud.AccessRefusal
import com.fenceestimator.app.cloud.AccessResult
import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.cloud.JobAssignment
import com.fenceestimator.app.cloud.JobScope
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.schedule.ExtraCrew.Known
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/** Who is where each day of a week, and what may be said when not everything is known. */
class WeekPlanTest {

    private fun at(day: Int, hour: Int = 0, month: Int = 12, year: Int = 2026): Long = Calendar.getInstance().apply {
        set(year, month - 1, day, hour, 0, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    // Sunday 13 December to Saturday 19 December 2026; now is Wednesday morning.
    private val sunday = at(13)
    private val now = at(16, 9)

    private val ana = Employee(id = 1, syncId = "ana", name = "Ana")
    private val ben = Employee(id = 2, syncId = "ben", name = "Ben")
    private val cal = Employee(id = 3, syncId = "cal", name = "Cal")
    private val crew = listOf(cal, ben, ana)

    private fun job(id: Long, day: Int, lead: Long? = null, hours: Double = 4.0, status: JobStatus = JobStatus.ACCEPTED) = Job(
        id = id, syncId = "j$id", customerName = "Job $id", scheduledDate = at(day),
        estimatedDurationHours = hours, assignedEmployeeId = lead, status = status
    )

    private fun on(job: Long, who: String, since: Long = 1, kind: AssignmentKind = AssignmentKind.CREW, ended: Long? = null) =
        JobAssignment("$job-$who", "j$job", who, kind, null, since, ended)

    private fun week(
        jobs: List<Job>,
        extra: ExtraCrew = ExtraCrew(Known.ALL),
        employees: List<Employee> = crew
    ) = WeekPlan.build(sunday, jobs, employees, extra, 8.0, now).associateBy {
        Calendar.getInstance().apply { timeInMillis = it.start }.get(Calendar.DAY_OF_MONTH)
    }

    private fun List<Employee>.said() = map { it.name }

    @Test
    fun `a week starts on its Sunday`() {
        listOf(at(13), at(16, 9), at(19, 23)).forEach { assertEquals(sunday, WeekPlan.startOfWeek(it)) }
        assertEquals(at(20), WeekPlan.startOfWeek(at(20, 1)))
    }

    @Test
    fun `the week the clocks change still has seven midnights`() {
        val before = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            val start = WeekPlan.startOfWeek(at(17, 12, 3, 2027))
            val days = WeekPlan.build(start, emptyList(), emptyList(), ExtraCrew(Known.ALL), 8.0, start)
            assertEquals((14..20).map { at(it, 0, 3, 2027) }, days.map { it.start })
        } finally {
            TimeZone.setDefault(before)
        }
    }

    @Test
    fun `a long job is there each of its days, lead first and then the others in order`() {
        val w = week(
            listOf(job(1, 17, lead = 2, hours = 20.0)),
            ExtraCrew(Known.ALL, listOf(on(1, "cal", since = 9), on(1, "ana", since = 5), on(1, "ben", since = 1)))
        )
        assertEquals(emptyList<Any>(), w.getValue(16).jobs)
        listOf(17, 18, 19).forEachIndexed { i, d ->
            val one = w.getValue(d).jobs.single()
            assertEquals(listOf("Ben", "Ana", "Cal"), one.crew.said())
            assertEquals(i + 1 to 3, one.dayNumber to one.totalDays)
        }
    }

    @Test
    fun `work nobody will do takes nobody's day`() {
        val w = week(listOf(job(1, 17, lead = 1, status = JobStatus.DECLINED), job(2, 17, lead = 2).copy(cancelledAt = 5)))
        assertEquals(0, w.getValue(17).jobs.size)
        assertEquals(listOf("Ana", "Ben", "Cal"), w.getValue(17).notBooked.said())
    }

    @Test
    fun `somebody let in to look, or taken off, is not on the job`() {
        val w = week(
            listOf(job(1, 17)),
            ExtraCrew(Known.ALL, listOf(on(1, "ana", kind = AssignmentKind.ACCESS), on(1, "ben", ended = 7)))
        )
        assertTrue(w.getValue(17).jobs.single().nobody)
        assertEquals(listOf("Ana", "Ben", "Cal"), w.getValue(17).notBooked.said())
    }

    @Test
    fun `who is left is said from today on, and not for an idle weekend`() {
        val w = week(listOf(job(1, 19, lead = 1)))
        assertEquals(emptyList<String>(), w.getValue(15).notBooked.said())
        assertEquals(listOf("Ana", "Ben", "Cal"), w.getValue(16).notBooked.said())
        assertEquals("a Saturday with work on it", listOf("Ben", "Cal"), w.getValue(19).notBooked.said())
        val idle = WeekPlan.build(at(20), emptyList(), crew, ExtraCrew(Known.ALL), 8.0, now)
        assertEquals(listOf(0, 3, 3, 3, 3, 3, 0), idle.map { it.notBooked.size })
    }

    @Test
    fun `nobody is called free, and no job empty, when the extra crew is not known`() {
        listOf(Known.LOADING, Known.OWN_ONLY, Known.UNREADABLE).forEach { known ->
            val d = week(listOf(job(1, 17)), ExtraCrew(known)).getValue(17)
            assertFalse("$known", d.jobs.single().nobody)
            assertEquals("$known", emptyList<String>(), d.notBooked.said())
        }
    }

    @Test
    fun `a person this phone has no name for is still on the job`() {
        val extra = ExtraCrew(Known.ALL, listOf(on(1, "stranger")))
        assertFalse(week(listOf(job(1, 17)), extra).getValue(17).jobs.single().nobody)
        assertFalse(week(listOf(job(1, 17, lead = 99))).getValue(17).jobs.single().nobody)
    }

    @Test
    fun `somebody who left keeps the days behind us and gets none ahead`() {
        val gone = ana.copy(isActive = false)
        val w = week(listOf(job(1, 14, lead = 1), job(2, 17, lead = 1)), employees = listOf(gone, ben))
        assertEquals(listOf("Ana"), w.getValue(14).jobs.single().crew.said())
        assertTrue(w.getValue(17).jobs.single().nobody)
        assertEquals(listOf("Ben"), w.getValue(17).notBooked.said())
    }

    @Test
    fun `two short jobs in a day are said, two long ones are too much`() {
        val short = week(listOf(job(1, 17, lead = 1), job(2, 17, lead = 1))).getValue(17)
        assertEquals(listOf("Ana") to emptyList<String>(), short.onSeveral.said() to short.tooMuch.said())

        // As the lead of one and as extra crew on the other.
        val long = week(
            listOf(job(1, 17, lead = 1, hours = 8.0), job(2, 17, hours = 6.0)), ExtraCrew(Known.ALL, listOf(on(2, "ana")))
        ).getValue(17)
        assertEquals(emptyList<String>() to listOf("Ana"), long.onSeveral.said() to long.tooMuch.said())
    }

    @Test
    fun `the short last day of a long job leaves room, its full days do not`() {
        // Ten hours from the 16th: eight then, two on the 17th.
        val w = week(listOf(job(1, 16, lead = 1, hours = 10.0), job(2, 16, lead = 1), job(3, 17, lead = 1)))
        assertEquals(listOf("Ana"), w.getValue(16).tooMuch.said())
        assertEquals(emptyList<String>(), w.getValue(17).tooMuch.said())
        assertEquals(listOf("Ana"), w.getValue(17).onSeveral.said())
    }

    @Test
    fun `a finished job is shown but holds nobody to a second one`() {
        val w = week(listOf(job(1, 17, lead = 1, hours = 8.0, status = JobStatus.COMPLETED), job(2, 17, lead = 1, hours = 8.0)))
        assertEquals(2, w.getValue(17).jobs.size)
        assertEquals(emptyList<String>(), w.getValue(17).tooMuch.said())
    }

    // ---- what is known about the extra crew ----

    private val rows = listOf(on(1, "ana"))
    private val read = AccessResult.Ok(rows)
    private val dropped = AccessResult.Refused(AccessRefusal.entries.first { it != AccessRefusal.NOT_AVAILABLE && it != AccessRefusal.NOT_ALLOWED })
    private val loading = ExtraCrew(Known.LOADING)

    @Test
    fun `everybody's crew is known only to somebody who sees every job`() {
        assertEquals(ExtraCrew(Known.ALL, rows), ExtraCrew.from(loading, JobScope.SeesAll, false, read))
        assertEquals(ExtraCrew(Known.ALL, rows), ExtraCrew.from(loading, JobScope.Unknown, true, read))
        val scoped = JobScope.Scoped(linked = true, visible = 1, pendingRequests = 0)
        // The server's answer outranks what the phone thinks.
        assertEquals(ExtraCrew(Known.OWN_ONLY, rows), ExtraCrew.from(loading, scoped, true, read))
        assertEquals(Known.UNREADABLE, ExtraCrew.from(loading, JobScope.Unknown, false, read).known)
    }

    @Test
    fun `a dropped signal keeps what was read, and never makes an empty list of it`() {
        val before = ExtraCrew(Known.ALL, rows)
        listOf(null, dropped).forEach { answer ->
            assertEquals(before, ExtraCrew.from(before, JobScope.SeesAll, true, answer))
            assertEquals(ExtraCrew(Known.UNREADABLE), ExtraCrew.from(loading, JobScope.SeesAll, true, answer))
        }
    }

    @Test
    fun `without extra crew on the server the lead is everybody`() {
        assertEquals(ExtraCrew(Known.ALL), ExtraCrew.from(loading, JobScope.NotDeployed, true, null))
        val missing = AccessResult.Refused(AccessRefusal.NOT_AVAILABLE)
        assertEquals(ExtraCrew(Known.ALL), ExtraCrew.from(loading, JobScope.Unknown, true, missing))
    }

    @Test
    fun `the dates of the week are midnights`() {
        assertTrue(WeekPlan.build(sunday, emptyList(), crew, ExtraCrew(Known.ALL), 8.0, now).all { it.start == JobSchedule.startOfDay(it.start) })
    }
}
