package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.R
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The report's summary and statement say what the figures say, and no more. */
class ReportFrontTest {

    private val money: (Double) -> String = { "$" + "%.0f".format(it) }
    private val totals = ReportTotals(
        collected = 500.0, materialCost = 400.0, laborCost = 200.0, otherExpenses = 50.0,
        jobsWon = 1, quotesSent = 4, contractValue = 1000.0
    )

    @Test
    fun `a job not paid for yet is not a loss`() {
        val unpaid = totals.copy(collected = 0.0)
        assertEquals(350.0, unpaid.profit, 0.001)
        assertEquals(35.0, unpaid.marginPercent, 0.001)
        assertEquals("the statement adds up", unpaid.contractValue, unpaid.profit + unpaid.totalCost, 0.001)
    }

    @Test
    fun `the hours beside the labor cost are the hours it was worked out from`() {
        val hour = 3_600_000L
        val shift = TimeEntry(jobId = 1L, startedAt = 0L, endedAt = 8 * hour, hourlyRate = 25.0)
        val times = listOf(shift.copy(approvedAt = 1L), shift)
        assertEquals(8.0, approvedHours(times), 0.001)
        assertEquals("hours x rate is the cost", times.sumOf { it.laborCost }, approvedHours(times) * 25.0, 0.001)
        assertEquals("control: more was clocked", 16.0, times.sumOf { it.hours }, 0.001)
        val screen = File("src/main/java/com/fenceestimator/app/ui/reports/ReportsScreen.kt").readText()
        assertTrue(screen.contains("rep_row_labor_cost, \"%.1f\".format(totals.hoursApproved)"))
    }

    @Test
    fun `the average job is what a won job is worth, not the cash that came in`() {
        // Two jobs won at 4000 and 6000, only a 500 deposit in so far, and 300 kept of a cancelled one.
        val t = totals.copy(jobsWon = 2, collected = 500.0, wonValue = 10_000.0, contractValue = 10_300.0)
        assertEquals(5000.0, t.averageJob, 0.001)
        assertEquals(0.0, ReportTotals().averageJob, 0.0)
    }

    @Test
    fun `a shift waiting for approval does not lower the crew's hourly rate`() {
        val hour = 3_600_000L
        val shift = TimeEntry(jobId = 1L, startedAt = 0L, endedAt = 8 * hour, hourlyRate = 25.0)
        val row = crewRows(emptyList(), listOf(shift.copy(approvedAt = 1L), shift), emptyList()).single()
        assertEquals(16.0, row.hours, 0.001)
        assertEquals(25.0, row.perHour!!, 0.001)
        assertEquals("nothing approved, no rate", null, crewRows(emptyList(), listOf(shift), emptyList()).single().perHour)
    }

    @Test
    fun `no contracts means no margin rather than a division by zero`() {
        assertEquals(0.0, ReportTotals(materialCost = 10.0).marginPercent, 0.0)
    }

    @Test
    fun `money in is compared only when there is something to compare with`() {
        fun first(prev: PrevTotals, collected: Double = 500.0) =
            keyPoints(totals.copy(collected = collected), prev, true, money).first()

        val up = first(PrevTotals(comparable = true, collected = 400.0))
        assertEquals(R.string.rep_kp_up, up.head)
        assertEquals(listOf<Any>("25%"), up.headArgs)
        assertEquals(listOf<Any>("$500", "$400"), up.bodyArgs)
        assertEquals(false, first(PrevTotals(comparable = true, collected = 1000.0)).good)
        assertEquals(R.string.rep_kp_no_prev, first(PrevTotals(comparable = true)).body)
        assertEquals(R.string.rep_kp_no_prev, first(PrevTotals(comparable = false, collected = 400.0)).body)
        assertEquals(R.string.rep_kp_none, first(PrevTotals(), collected = 0.0).body)
    }

    @Test
    fun `a loss is said as one, and profit stays off a plan without it`() {
        val loss = totals.copy(materialCost = 900.0)
        assertTrue(keyPoints(loss, PrevTotals(), true, money).any { it.head == R.string.rep_kp_loss && it.headArgs == listOf<Any>("$150") })
        val heads = keyPoints(loss, PrevTotals(), false, money).map { it.head }
        assertTrue(R.string.rep_kp_loss !in heads && R.string.rep_kp_kept !in heads)
    }

    @Test
    fun `the contract value counts the same jobs as the materials do`() {
        val base = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val vm = File(base, "com/fenceestimator/app/ui/reports/ReportsViewModel.kt").readText()
        assertTrue("contractValue = jobs.filter { j -> j.isWon || j.cancelledAfterOrdering }.sumOf { contractOf(it) }" in vm)
    }
}
