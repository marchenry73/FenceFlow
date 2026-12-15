package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.SchemaV61
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.data.UnsyncedSummary
import com.fenceestimator.app.reapproval.allowSignOut
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Hours are somebody's pay. Two ways they were lost, both without a word:
 * signing out deleted a running or unsent shift, and on a phone passed round
 * the crew one clock per job put the second person's day on the first one's
 * shift. And one way they never arrived: a foreman's phone does not send a
 * colleague's shift, not even one it clocked itself.
 */
class HoursOnlyOnThisPhoneTest {

    private val sam = Employee(id = 1, syncId = "e1", name = "Sam", profileId = "p1")
    private val lee = Employee(id = 2, syncId = "e2", name = "Lee", profileId = "p2")
    private val kim = Employee(id = 3, syncId = "e3", name = "Kim")
    private val crew = listOf(sam, lee, kim)
    private val asSam = ClockInIdentity.Result.Resolved(1, 0.0)

    private fun shift(id: Long, who: Long?, running: Boolean = false, owed: Boolean? = true) = TimeEntry(
        id = id, syncId = "s$id", jobId = 1, employeeId = who, startedAt = id * 1000,
        endedAt = if (running) null else id * 1000 + 500, uploadOwed = owed
    )

    private fun maySignOut(vararg shifts: TimeEntry) = allowSignOut(
        hasUnsyncedWork = !UnsyncedSummary(jobs = 0, files = 0, shifts = shifts.count { it.isOnlyOnThisPhone }).isEmpty,
        force = false
    )

    // ---- signing out ----

    @Test
    fun `a running clock or an unsent shift stops a sign-out`() {
        assertFalse(maySignOut(shift(1, 1, running = true)))
        assertFalse("one from before the mark still runs", maySignOut(shift(1, 1, running = true, owed = null)))
        assertFalse(maySignOut(shift(1, 1)))
    }

    @Test
    fun `a shift the cloud has, or one it will never take, does not`() {
        assertTrue(maySignOut(shift(1, 1, owed = false), shift(2, 2, owed = null)))
        assertTrue(maySignOut(shift(1, 1).copy(syncBlockedReason = TimeEntrySyncBlock.SERVER_REJECTED.name)))
    }

    @Test
    fun `the mark is set by clocking in, counted, and cleared only once the cloud has the shift`() {
        val repo = source("data/Repository.kt")
        assertTrue(repo.substringAfter("suspend fun clockIn(").substringBefore("suspend fun clockOut").contains("uploadOwed = true"))
        assertTrue(repo.substringAfter("suspend fun unsyncedSummary()").substringBefore("suspend fun hasUnsyncedWork").contains("it.isOnlyOnThisPhone"))
        val push = source("cloud/EntitySync.kt").substringAfter("private suspend fun pushTimeEntryRows(").substringBefore("private suspend fun pushWorkerChanges(")
        assertEquals(2, Regex("markShiftsInCloud").findAll(push).count())
        for (at in Regex("markShiftsInCloud").findAll(push).map { it.range.first }) {
            assertTrue("cleared outside a success", Regex("""pushed ?\+""").containsMatchIn(push.substring(0, at).takeLast(120)))
        }
        assertTrue("ALTER TABLE `time_entries` ADD COLUMN `uploadOwed` INTEGER" in SchemaV61.MIGRATION_60_61_STATEMENTS)
    }

    // ---- a clock for each person ----

    @Test
    fun `somebody else's running shift is not mine to end, and does not stop mine`() {
        val leeRuns = shift(5, 2, running = true)
        assertNull("the buttons acted on Lee's shift", ClockInIdentity.myClock(listOf(leeRuns), asSam))
        assertEquals(listOf(leeRuns), ClockInIdentity.othersOnTheClock(listOf(leeRuns), null))
        val mine = shift(6, 1, running = true)
        assertEquals(mine, ClockInIdentity.myClock(listOf(leeRuns, mine), asSam))
        assertEquals(listOf(leeRuns), ClockInIdentity.othersOnTheClock(listOf(mine, leeRuns), mine))
    }

    @Test
    fun `every running shift has a button somewhere`() {
        val all = listOf(shift(7, null, running = true), shift(5, 2, running = true), shift(6, 9, running = true), shift(8, 1))
        for (who in listOf(asSam, null)) {
            val mine = ClockInIdentity.myClock(all, who)
            assertEquals("a shift with nobody on it can still be ended", 7L, mine?.id)
            assertEquals(listOf(5L, 6L), ClockInIdentity.othersOnTheClock(all, mine).map { it.id })
        }
    }

    @Test
    fun `who can be clocked in by name`() {
        fun names(of: List<Employee>, entries: List<TimeEntry> = emptyList()) =
            ClockInIdentity.canBeClockedIn(of, entries, asSam).map { it.name }
        assertEquals(listOf("Kim", "Lee"), names(crew))
        assertEquals("already on the clock", listOf("Kim"), names(crew, listOf(shift(5, 2, running = true))))
        assertEquals("a finished shift is no reason", listOf("Kim", "Lee"), names(crew, listOf(shift(5, 2))))
        assertEquals(
            emptyList<String>(),
            names(listOf(lee.copy(isActive = false), kim.copy(canClockIn = false), kim.copy(id = 4, syncId = "")))
        )
    }

    @Test
    fun `the buttons name the shift they end, and finishing the job ends them all`() {
        val vm = source("ui/crew/CrewJobViewModel.kt")
        assertFalse(Regex("""repository\.(clockOut|startBreak|endBreak)\(jobId\)""").containsMatchIn(vm))
        assertTrue(vm.substringAfter("fun markJobComplete()").contains("repository.clockOutEveryone(jobId)"))
        val start = vm.substringAfter("fun clockInFor(").substringBefore("repository.clockIn(")
        assertTrue("anybody could start a colleague's clock", start.contains("!now.canApproveTime"))
        val clockIn = source("data/Repository.kt").substringAfter("suspend fun clockIn(").substringBefore("val entry =")
        assertTrue(clockIn.contains("it.employeeId == employeeId"))
    }

    // ---- and getting it to the office ----

    @Test
    fun `a colleague's shift clocked here is sent, one that came from the cloud is not`() {
        fun goes(entry: TimeEntry) = isColleaguesShiftToInsert(entry, crew, "p1", null)
        assertTrue(goes(shift(1, 2)))
        assertFalse("already there", goes(shift(1, 2, owed = false)))
        assertFalse("came from the cloud", goes(shift(1, 2, owed = null)))
        assertFalse("still running", goes(shift(1, 2, running = true)))
        assertFalse("my own goes the usual way", goes(shift(1, 1)))
    }

    @Test
    fun `and it keeps a deleted job until it has gone`() {
        fun holding(entry: TimeEntry) = shiftsThatKeepADeletedJob(listOf(entry), crew, true, "p1", null).size
        assertEquals(1, holding(shift(1, 2)))
        assertEquals(0, holding(shift(1, 2, owed = false)))
    }

    private fun source(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText()
}
