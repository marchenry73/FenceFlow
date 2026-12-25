package com.fenceestimator.app.ui.schedule

import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.cloud.JobAssignment
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.ui.schedule.ExtraCrew.Known
import com.fenceestimator.app.ui.schedule.FirstOpenDay.Answer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar
import java.util.TimeZone

/** The phone's offer of the first open day for a signed job with no date (the office's a748, by the phone's calendar). */
class FirstOpenDayTest {

    private fun at(day: Int, hour: Int = 0, month: Int = 12, year: Int = 2026): Long = Calendar.getInstance().apply {
        set(year, month - 1, day, hour, 0, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    // Friday 25 December 2026, evening. Tomorrow is Saturday the 26th; the 27th is a Sunday.
    private val now = at(25, 19)

    private val ana = Employee(id = 1, syncId = "ana", name = "Ana")
    private val ben = Employee(id = 2, syncId = "ben", name = "Ben")
    private val cal = Employee(id = 3, syncId = "cal", name = "Cal")
    private val crew = listOf(cal, ben, ana)

    private fun job(id: Long, day: Int? = null, lead: Long? = null, hours: Double = 4.0, status: JobStatus = JobStatus.ACCEPTED, month: Int = 12) = Job(
        id = id, syncId = "j$id", customerName = "Job $id", scheduledDate = day?.let { at(it, 8, month) },
        estimatedDurationHours = hours, assignedEmployeeId = lead, status = status
    )

    private fun on(job: Long, who: String, ended: Long? = null, kind: AssignmentKind = AssignmentKind.CREW) =
        JobAssignment("$job-$who", "j$job", who, kind, null, 1, ended)

    private fun find(target: Job, others: List<Job>, extra: ExtraCrew = ExtraCrew(Known.ALL), employees: List<Employee> = crew, look: Int = 90) =
        FirstOpenDay.find(target, others + target, employees, extra, 8.0, now, look)

    private fun Long.dom() = Calendar.getInstance().apply { timeInMillis = this@dom }.get(Calendar.DAY_OF_MONTH)

    @Test
    fun `the lead is offered the first day from tomorrow on no other job`() {
        val signed = job(10, lead = ana.id)
        val busy = listOf(job(1, 26, lead = ana.id), job(2, 28, lead = ana.id))
        val open = find(signed, busy) as Answer.Open
        // 26th booked, 27th a Sunday, 28th booked.
        assertEquals(29, open.start.dom())
        assertEquals(listOf("Ana"), open.who.map { it.name })
        assertNull("she is already the lead", open.newLead)
    }

    @Test
    fun `a job of several days needs every one of them free, run back to back`() {
        val signed = job(10, lead = ana.id, hours = 20.0) // three days of 8
        val open = find(signed, listOf(job(1, 28, lead = ana.id))) as Answer.Open
        // From the 26th it would take the 26th, 27th and 28th (the phone's calendar does not skip a
        // Sunday inside a job) and the 28th is booked; the 27th is a Sunday start; the 28th is booked.
        assertEquals(29, open.start.dom())
        assertEquals(3, open.totalDays)
        assertEquals(31, open.lastDay.dom())
    }

    @Test
    fun `with a lead and extra crew picked, every one of them must be free`() {
        val signed = job(10, lead = ana.id)
        val extra = ExtraCrew(Known.ALL, listOf(on(10, "ben"), on(1, "ben")))
        val open = find(signed, listOf(job(1, 26, lead = cal.id)), extra) as Answer.Open
        // Ben is extra crew on job 1 on the 26th; the 27th is a Sunday.
        assertEquals(28, open.start.dom())
        assertEquals(listOf("Ana", "Ben"), open.who.map { it.name })
    }

    @Test
    fun `with nobody on it, the first free person by name gets the day and becomes the lead`() {
        val signed = job(10)
        val open = find(signed, listOf(job(1, 26, lead = ana.id), job(2, 26, lead = ben.id))) as Answer.Open
        assertEquals(26, open.start.dom())
        assertEquals(cal, open.newLead)
        val first = find(signed, emptyList()) as Answer.Open
        assertEquals("Ana comes first by name", ana, first.newLead)
    }

    @Test
    fun `cancelled, declined and completed jobs give their days back, and ended crew is not on a job`() {
        val signed = job(10, lead = ana.id)
        val others = listOf(
            job(1, 26, lead = ana.id, status = JobStatus.DECLINED),
            job(2, 26, lead = ana.id, status = JobStatus.COMPLETED),
            job(3, 26, lead = ana.id).copy(cancelledAt = 5),
            job(4, 26, lead = cal.id)
        )
        val extra = ExtraCrew(Known.ALL, listOf(on(4, "ana", ended = 9), on(4, "ana-guest", kind = AssignmentKind.ACCESS)))
        assertEquals(26, (find(signed, others, extra) as Answer.Open).start.dom())
    }

    @Test
    fun `a day booked across a job of several days counts on each of its days`() {
        val signed = job(10, lead = ana.id)
        // Job 1 starts Saturday the 26th and takes three days: 26, 27, 28.
        val open = find(signed, listOf(job(1, 26, lead = ana.id, hours = 24.0))) as Answer.Open
        assertEquals(29, open.start.dom())
    }

    @Test
    fun `nothing is said while the extra crew of every job is not known`() {
        val signed = job(10, lead = ana.id)
        listOf(Known.LOADING, Known.OWN_ONLY, Known.UNREADABLE).forEach {
            assertNull(it.name, find(signed, emptyList(), ExtraCrew(it)))
        }
    }

    @Test
    fun `nothing is offered on a job that has a date or no work left`() {
        assertNull(find(job(10, 30, lead = ana.id), emptyList()))
        listOf(JobStatus.DECLINED, JobStatus.COMPLETED).forEach { assertNull(find(job(10, lead = ana.id, status = it), emptyList())) }
        assertNull(find(job(10, lead = ana.id).copy(cancelledAt = 5), emptyList()))
    }

    @Test
    fun `somebody this phone cannot name on the job means no offer`() {
        assertNull("lead not on the list", find(job(10, lead = 99), emptyList()))
        assertNull("extra crew not on the list", find(job(10, lead = ana.id), emptyList(), ExtraCrew(Known.ALL, listOf(on(10, "zed")))))
        assertNull("nobody at all", find(job(10), emptyList(), employees = emptyList()))
    }

    @Test
    fun `nobody free within the look ahead is said, not a day past it`() {
        val signed = job(10, lead = ana.id)
        val busy = (26..31).map { job(it.toLong(), it, lead = ana.id) }
        val none = find(signed, busy, look = 6)
        assertTrue(none is Answer.NoneFree)
        assertEquals(listOf(ana), (none as Answer.NoneFree).who)
        assertTrue(find(signed, busy, look = 7) is Answer.Open)
    }

    @Test
    fun `the date given is eight in the morning, as the date button sets it, across a clock change`() {
        val before = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            // Saturday 7 March 2026; the clocks go forward on Sunday the 8th.
            val sat = Calendar.getInstance().apply { set(2026, 2, 7, 19, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
            val open = FirstOpenDay.find(job(10, lead = ana.id, hours = 16.0), emptyList(), crew, ExtraCrew(Known.ALL), 8.0, sat) as Answer.Open
            val c = Calendar.getInstance().apply { timeInMillis = FirstOpenDay.startAt(open.start) }
            assertEquals(9, c.get(Calendar.DAY_OF_MONTH)) // Monday: the 8th is a Sunday
            assertEquals(8, c.get(Calendar.HOUR_OF_DAY))
            assertEquals(10, Calendar.getInstance().apply { timeInMillis = open.lastDay }.get(Calendar.DAY_OF_MONTH))
        } finally {
            TimeZone.setDefault(before)
        }
    }

    @Test
    fun `the job screen offers it under the date button, for whoever may move the date, and books with the date button's own write`() {
        val src = File("src/main/java/com/fenceestimator/app/ui/jobs/JobDetailBuildSections.kt").readText()
        val body = src.substringAfter("internal fun FirstOpenDayOffer(").substringBefore("\n}\n")
        assertTrue(body.contains("FirstOpenDay.find("))
        assertTrue(body.contains("scheduledDate = FirstOpenDay.startAt("))
        val fields = src.substringAfter("internal fun ScheduleFields(").substringBefore("val pxPerFt")
        assertTrue("only where the date button is live", fields.contains("if (canMoveDate && FirstOpenDay.applies(job))"))
    }
}
