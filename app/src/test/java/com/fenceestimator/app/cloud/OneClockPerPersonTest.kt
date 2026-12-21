package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Clocking in on a second job while the first one's clock still ran started a
 * second shift without a word, and the same hours were on two jobs.
 */
class OneClockPerPersonTest {

    private fun shift(id: Long, job: Long, who: Long?, running: Boolean = true) = TimeEntry(
        id = id, jobId = job, employeeId = who, startedAt = id * 1000, endedAt = if (running) null else id * 1000 + 500
    )

    private fun elsewhere(vararg entries: TimeEntry) =
        ClockInIdentity.runningElsewhere(entries.toList(), employeeId = 1, jobId = 10).map { it.id }

    @Test
    fun `only this person's open shifts on other jobs count, oldest first`() {
        assertEquals(listOf(3L, 5L), elsewhere(shift(5, 12, 1), shift(3, 11, 1)))
        assertEquals("already running here is a double tap", emptyList<Long>(), elsewhere(shift(3, 10, 1)))
        assertEquals("finished", emptyList<Long>(), elsewhere(shift(3, 11, 1, running = false)))
        assertEquals("somebody else's, or nobody's", emptyList<Long>(), elsewhere(shift(3, 11, 2), shift(4, 11, null)))
    }

    @Test
    fun `both ways of clocking in ask first, and no other line starts a clock`() {
        val vm = source("ui/crew/CrewJobViewModel.kt")
        for (way in listOf("fun clockIn() {", "fun clockInFor(")) {
            val body = vm.substringAfter(way).substringBefore("\n    }\n")
            assertTrue(way, body.contains("startOrAsk("))
            assertFalse(way, body.contains("repository.clockIn("))
        }
        assertEquals(1, Regex("""repository\.clockIn\(""").findAll(vm).count())
        val ask = vm.substringAfter("private suspend fun startOrAsk(").substringBefore("\n    }\n")
        assertTrue(ask.indexOf("repository.runningElsewhere(") in 0 until ask.indexOf("repository.clockIn("))
        assertTrue(Regex("""if \(elsewhere\.isEmpty\(\)\) \{\s*repository\.clockIn\([^)]*\)\s*return""").containsMatchIn(ask))
    }

    @Test
    fun `moving the clock ends the old shift and starts the new one together`() {
        val body = source("data/Repository.kt").substringAfter("suspend fun switchClock(").substringBefore("\n    }\n")
        val inTransaction = body.substringAfter("db.withTransaction {", "")
        // With the punch's place since location clock-in (one reading for both punches).
        val end = inTransaction.indexOf("clockOut(it.id, place)")
        assertTrue("the old shift is not ended in the transaction", end >= 0)
        assertTrue("the new one does not start after it", inTransaction.indexOf("clockIn(jobId, employeeId") > end)
    }

    private fun source(path: String) =
        File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
}
