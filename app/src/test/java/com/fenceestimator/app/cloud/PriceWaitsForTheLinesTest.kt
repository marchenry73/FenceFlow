package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The office changed a fence and priced the job. The phone sends totals before
 * it pulls lines, so it sent the old price over the new one. It must wait for
 * the lines ([PricesSeen]), and must not wait for ever.
 */
class PriceWaitsForTheLinesTest {

    private val first = "2026-12-13T10:00:00Z"
    private val later = "2026-12-13T11:00:00Z"

    private fun inStep(at: String?) = PricesSeen().apply {
        read(mapOf("job" to at))
        linesPulled()
    }

    @Test fun `a price made since the last pull is waited for, once`() {
        val seen = inStep(first)
        assertFalse(seen.isBehind("job", first))

        seen.read(mapOf("job" to later))
        assertTrue(seen.isBehind("job", later))
        seen.linesPulled()
        assertFalse(seen.isBehind("job", later))
    }

    @Test fun `a pull that never finished leaves the job waiting`() {
        val seen = inStep(first)
        seen.read(mapOf("job" to later))
        seen.read(mapOf("job" to later))
        assertTrue(seen.isBehind("job", later))
    }

    @Test fun `a price that landed after the table was read is not vouched for`() {
        val seen = inStep(first)
        seen.read(mapOf("job" to first))
        seen.linesPulled()
        assertTrue(seen.isBehind("job", later))
    }

    @Test fun `this phone's own price is never waited for, however the server writes the time`() {
        val seen = inStep(first)
        seen.read(mapOf("job" to first))
        seen.own("job", "2026-12-13T11:00:00.123456Z")
        assertFalse(seen.isBehind("job", "2026-12-13 11:00:00.123456+00"))
        seen.linesPulled()
        assertFalse(seen.isBehind("job", "2026-12-13 11:00:00.123456+00"))
    }

    @Test fun `a job nobody has priced is priced at once`() {
        assertFalse(PricesSeen().isBehind("job", null))
        assertFalse(PricesSeen().isBehind("job", ""))
    }

    @Test fun `after a restart the first pull comes first`() {
        assertTrue(PricesSeen().isBehind("job", first))
    }

    /** The sync itself cannot run here, so its wiring is read. */
    @Test fun `the sync asks before every total it sends, and comes back for the ones that waited`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        val loop = sync.substring(sync.indexOf("val linesBehind = "), sync.indexOf("if (cloudJob == null) {"))
        // Both ways a total is decided, the agreed price and the fresh one.
        assertEquals(2, loop.split("if (linesBehind) totalsWaiting++ else {").size - 1)
        val beforeFirstSend = loop.substring(0, loop.indexOf("pushContractTotal("))
        assertTrue("if (linesBehind) totalsWaiting++ else {" in beforeFirstSend)
        assertTrue("totalsWaiting = totalsWaiting" in sync)

        val auto = File("src/main/java/com/fenceestimator/app/cloud/AutoSync.kt").readText()
        val pulled = auto.indexOf("JobSync.pricesSeen.linesPulled()")
        assertTrue(pulled > auto.lastIndexOf("EntitySync.pullAll("))
        assertTrue("scope == MoneyScope.ALLOWED && !deadSpot" in auto)
        assertTrue(auto.indexOf("?: 0) > 0) pendingSync.set(true)", pulled) > pulled)
    }

    /** A real fault in another table is reported first, and hid the timeout. */
    @Test fun `lines lost to a dead spot keep prices waiting whatever else failed`() {
        val timeout = Result.failure<Int>(java.net.SocketTimeoutException("timeout"))
        assertTrue(EntitySync.linesNeverCame(listOf(Result.success(3), timeout)))
        assertFalse(EntitySync.linesNeverCame(listOf(Result.success(3), Result.failure<Int>(IllegalStateException("column")))))
        assertFalse(EntitySync.linesNeverCame(listOf(Result.success(0), Result.success(0))))
        val auto = File("src/main/java/com/fenceestimator/app/cloud/AutoSync.kt").readText()
        assertTrue("!EntitySync.linesTimedOut" in auto.substring(0, auto.indexOf("JobSync.pricesSeen.linesPulled()")))
    }
}
