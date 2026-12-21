package com.fenceestimator.app.ui.crew

import com.fenceestimator.app.cloud.ClockInIdentity
import com.fenceestimator.app.cloud.JobScope
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.crew.CrewToday.Arrival
import com.fenceestimator.app.ui.crew.CrewToday.Clock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar

/**
 * CREW "TODAY" CARD (product plan A5, 20 Dec): today's job at the top of crew
 * Home with Directions, Clock in and On my way. The card never starts a shift
 * itself; the crew screen clocks in on arrival with its own rules.
 */
class CrewTodayTest {

    private fun srcRoot(): File =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    private fun resRoot(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate res from ${File(".").absolutePath}")

    private fun code(text: String): String =
        text.replace("\r\n", "\n").replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)//.*$"), "")

    private val now = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 20, 9, 30, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
    private fun at(day: Int, hour: Int) =
        Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, day, hour, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis

    private val me = Employee(id = 1, syncId = "me", name = "Me", email = "me@example.com")
    private val other = Employee(id = 2, syncId = "other", name = "Other", email = "other@example.com")
    private val todayJob = Job(id = 7, customerName = "Smith", address = "1 Main St", phone = "555-0100", scheduledDate = at(20, 8))

    private fun card(
        jobs: List<Job> = listOf(todayJob),
        guestDemo: Boolean = false,
        timeAndCrew: Boolean = true,
        mayClockIn: Boolean = true,
        crewSeesPhone: Boolean = true,
        running: List<TimeEntry> = emptyList(),
        employees: List<Employee> = listOf(me, other)
    ) = CrewToday.card(jobs, now, 7.0, guestDemo, timeAndCrew, mayClockIn, crewSeesPhone, running, employees, null, "me@example.com")

    @Test
    fun `only this person's jobs are theirs, on a phone that holds the whole company's`() {
        val mine = todayJob.copy(id = 1, assignedEmployeeId = 1)
        val theirs = todayJob.copy(id = 2, assignedEmployeeId = 2, scheduledDate = at(20, 6))
        val nobodys = todayJob.copy(id = 3)
        val all = listOf(theirs, mine, nobodys)
        // No crew scope on the server, or not answered yet: every job is on the phone.
        for (scope in listOf(JobScope.NotDeployed, JobScope.Unknown, JobScope.SeesAll)) {
            assertEquals(scope.toString(), listOf(mine), CrewAttention.mine(all, 1, scope))
        }
        // The card made from them is my job, not the company's earliest.
        assertEquals(1L, card(jobs = CrewAttention.mine(all, 1, JobScope.NotDeployed))!!.job.id)
        // A login with no crew record is on nothing.
        assertEquals(emptyList<Job>(), CrewAttention.mine(all, null, JobScope.NotDeployed))
        assertNull(card(jobs = CrewAttention.mine(all, null, JobScope.NotDeployed)))
        // Scoped by the server: what it sent is theirs, lead or not.
        val sent = listOf(theirs.copy(lastSyncedAt = 1), mine.copy(lastSyncedAt = 1))
        assertEquals(sent, CrewAttention.mine(sent, 1, JobScope.Scoped(linked = true, visible = 2, pendingRequests = 0)))
        // More on the phone than the server says: the hiding has not run, the lead column decides.
        assertEquals(listOf(sent[1]), CrewAttention.mine(sent, 1, JobScope.Scoped(linked = true, visible = 1, pendingRequests = 0)))
    }

    @Test
    fun `Home gives the card and the attention list the same jobs, and the phone setting once it is read`() {
        val home = code(File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText())
        val call = home.substringAfter("CrewToday.card(").substringBefore("} else null")
        assertTrue(call.contains("jobs = myCrewJobs,"))
        assertTrue(call.contains("workdayHours = todayWorkday"))
        assertTrue("not the default profile, which shows the phone", call.contains("crewSeesPhone = loadedProfile?.crewSeesPhone == true"))
        assertTrue(home.contains("crewAttentionViewModel.mine.collectAsState().value"))
        val vm = code(File(srcRoot(), "ui/crew/CrewAttentionViewModel.kt").readText())
        assertTrue(vm.contains("CrewAttention.mine(jobs, id, scope)"))
    }

    @Test
    fun `a job of several days keeps its card on each day, a finished or declined one loses it`() {
        val threeDays = todayJob.copy(scheduledDate = at(19, 8), estimatedDurationHours = 20.0)
        assertEquals(7L, card(jobs = listOf(threeDays))!!.job.id)
        assertNull(card(jobs = listOf(threeDays.copy(scheduledDate = at(17, 8)))))
        val afternoon = todayJob.copy(id = 8, scheduledDate = at(20, 13))
        val c = card(jobs = listOf(todayJob.copy(status = JobStatus.COMPLETED), afternoon))!!
        assertEquals("the morning's finished job gives way to the afternoon's", 8L, c.job.id)
        assertEquals(1, c.jobsToday)
        assertNull(card(jobs = listOf(todayJob.copy(status = JobStatus.DECLINED))))
    }

    @Test
    fun `today's job gets all three buttons`() {
        val c = card()!!
        assertEquals(7L, c.job.id)
        assertEquals(1, c.jobsToday)
        assertTrue(c.directions)
        assertTrue(c.onMyWay)
        assertEquals(Clock.CLOCK_IN, c.clock)
    }

    @Test
    fun `no card without a job booked today, cancelled or taken off`() {
        assertNull(card(jobs = emptyList()))
        assertNull(card(jobs = listOf(todayJob.copy(scheduledDate = at(21, 8)), todayJob.copy(id = 8, scheduledDate = at(19, 23)))))
        assertNull(card(jobs = listOf(todayJob.copy(cancelledAt = at(19, 10)))))
        assertNull(card(jobs = listOf(todayJob.copy(accessEndedAt = at(20, 7)))))
    }

    @Test
    fun `several today shows the earliest and counts them all`() {
        val late = todayJob.copy(id = 3, scheduledDate = at(20, 13))
        val early = todayJob.copy(id = 9, scheduledDate = at(20, 7))
        val c = card(jobs = listOf(late, todayJob, early))!!
        assertEquals(9L, c.job.id)
        assertEquals(3, c.jobsToday)
    }

    @Test
    fun `buttons follow the job and the company's rules`() {
        assertFalse(card(jobs = listOf(todayJob.copy(address = "")))!!.directions)
        assertFalse(card(jobs = listOf(todayJob.copy(phone = "")))!!.onMyWay)
        assertFalse("the company hides the phone from crew", card(crewSeesPhone = false)!!.onMyWay)
        assertFalse("the demo texts nobody", card(guestDemo = true)!!.onMyWay)
        assertEquals(Clock.NONE, card(timeAndCrew = false)!!.clock)
        assertEquals(Clock.NONE, card(mayClockIn = false)!!.clock)
        assertEquals(Clock.NONE, card(guestDemo = true)!!.clock)
    }

    @Test
    fun `my running shift on the job turns Clock in into On the clock, nobody else's does`() {
        val mine = TimeEntry(id = 1, jobId = 7, employeeId = 1, startedAt = at(20, 7))
        val theirs = TimeEntry(id = 2, jobId = 7, employeeId = 2, startedAt = at(20, 7))
        val elsewhere = TimeEntry(id = 3, jobId = 99, employeeId = 1, startedAt = at(20, 7))
        assertEquals(Clock.ON_THE_CLOCK, card(running = listOf(mine))!!.clock)
        assertEquals(Clock.CLOCK_IN, card(running = listOf(theirs))!!.clock)
        assertEquals(Clock.CLOCK_IN, card(running = listOf(elsewhere))!!.clock)
        // Still shown as running when the plan or record would hide the button: it must be ended.
        assertEquals(Clock.ON_THE_CLOCK, card(running = listOf(mine), timeAndCrew = false)!!.clock)
    }

    @Test
    fun `the attention list drops only its today row for the card's job`() {
        val c = card()!!
        val todayRow = CrewAttentionItem(key = "t7", jobId = 7, kind = CrewAttentionItem.Kind.JOB_TODAY) to todayJob
        val otherToday = CrewAttentionItem(key = "t8", jobId = 8, kind = CrewAttentionItem.Kind.JOB_TODAY) to null
        val locate = CrewAttentionItem(key = "l7", jobId = 7, kind = CrewAttentionItem.Kind.LOCATE_EXPIRED) to todayJob
        val items = listOf(todayRow, otherToday, locate)
        assertEquals(listOf(otherToday, locate), CrewToday.withoutCardRow(items, c))
        assertEquals(items, CrewToday.withoutCardRow(items, null))
    }

    @Test
    fun `arrival clocks in only when it is safe to`() {
        val resolved = ClockInIdentity.Result.Resolved(1, 20.0, viaJobAssignment = false)
        val running = TimeEntry(id = 1, jobId = 7, employeeId = 1, startedAt = at(20, 7))
        val finished = running.copy(endedAt = at(20, 8))
        assertEquals(Arrival.CLOCK_IN, CrewToday.arrival(false, true, resolved, emptyList()))
        assertEquals(Arrival.CLOCK_IN, CrewToday.arrival(false, true, resolved, listOf(finished)))
        assertEquals("a second press opens no second shift", Arrival.NOTHING, CrewToday.arrival(false, true, resolved, listOf(running)))
        assertEquals(Arrival.NOTHING, CrewToday.arrival(true, true, resolved, emptyList()))
        assertEquals(Arrival.NOTHING, CrewToday.arrival(false, false, resolved, emptyList()))
        assertEquals(Arrival.NO_IDENTITY, CrewToday.arrival(false, true, ClockInIdentity.Result.NoIdentity, emptyList()))
    }

    @Test
    fun `Home asks the crew screen and the crew screen follows it once, from the database`() {
        val home = code(File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText())
        assertTrue(home.contains("CrewToday.clockInRequested.value = id"))
        assertTrue("the card sits above the attention list", home.indexOf("CrewTodayCard(") in 0 until home.indexOf("CrewAttentionSection("))
        assertTrue(home.contains("CrewToday.withoutCardRow(crewAttentionItems, crewToday)"))
        val screen = code(File(srcRoot(), "ui/crew/CrewJobScreen.kt").readText())
        val follow = screen.substringAfter("if (CrewToday.clockInRequested.value == jobId) {").substringBefore("}")
        assertTrue(follow.contains("CrewToday.clockInRequested.value = null"))
        assertTrue(follow.contains("viewModel.clockInOnArrival()"))
        val vm = code(File(srcRoot(), "ui/crew/CrewJobViewModel.kt").readText())
        val arrival = vm.substringAfter("fun clockInOnArrival()").substringBefore("fun clockInFor(")
        assertTrue(arrival.contains("isGuestDemo) return"))
        assertTrue(arrival.contains("repository.observeEmployees().first()"))
        assertTrue(arrival.contains("repository.observeTimeEntries(jobId).first()"))
        assertFalse("not the screen's first, empty frame", arrival.contains("employees.value"))
        assertTrue(arrival.contains("startOrAsk(it.employeeId, it.hourlyRate, staff, place())"))
        // The card itself never writes a shift.
        val card = code(File(srcRoot(), "ui/crew/CrewToday.kt").readText())
        assertFalse(card.contains("repository"))
        assertFalse(card.contains("clockIn("))
    }

    @Test
    fun `words in every language, buttons 56dp`() {
        val names = listOf("crew_today_title", "crew_today_clock_in", "crew_today_on_the_clock", "crew_today_on_my_way", "crew_today_more")
        for (dir in listOf("values", "values-es", "values-fr")) {
            val xml = File(resRoot(), "$dir/strings_crewtoday.xml").readText()
            names.forEach { assertTrue("$dir lacks $it", xml.contains("name=\"$it\"")) }
            assertTrue(xml.contains("%1\$d"))
        }
        val card = code(File(srcRoot(), "ui/crew/CrewToday.kt").readText())
        assertTrue(card.contains("heightIn(min = 56.dp)"))
    }
}
