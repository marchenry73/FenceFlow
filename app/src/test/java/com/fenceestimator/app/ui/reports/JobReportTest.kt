package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Profit job by job, how long a balance has been open, and crew by record. */
class JobReportTest {

    private val hour = 3_600_000L
    private val day = 86_400_000L

    private fun job(id: Long, name: String, status: JobStatus = JobStatus.ACCEPTED) =
        Job(id = id, customerName = name, status = status)

    private fun line(jobId: Long, price: Double, supplier: Double? = null) = EstimateLineItem(
        jobId = jobId, description = "x", quantity = 1.0, unitPrice = price, supplierUnitPrice = supplier
    )

    private fun shift(jobId: Long, hours: Int, rate: Double, approved: Boolean = true, person: Long? = null) =
        TimeEntry(
            jobId = jobId, employeeId = person, startedAt = 0L, endedAt = hours * hour,
            hourlyRate = rate, approvedAt = if (approved) 1L else null
        )

    private fun rows(
        jobs: List<Job>, contracts: Map<Long, Double> = emptyMap(), lines: List<EstimateLineItem> = emptyList(),
        times: List<TimeEntry> = emptyList(), expenses: List<Expense> = emptyList()
    ) = jobProfitRows(jobs, contracts, lines.groupBy { it.jobId }, times, expenses, "Untitled")

    @Test
    fun `the worst job comes first, and the rows add up to the profit on the report`() {
        val kept = job(3, "Kept").copy(cancelledAt = 1L, materialsOrderedAt = 1L)
        val out = rows(
            jobs = listOf(job(1, "Good"), job(2, "Bad"), kept, job(4, "Quote only", JobStatus.SENT), job(5, "Walked", JobStatus.DECLINED)),
            // A quote nobody accepted has a price too. It is not a sale.
            contracts = mapOf(1L to 5000.0, 2L to 1000.0, 3L to 400.0, 4L to 9000.0, 5L to 7000.0),
            lines = listOf(line(1, 2500.0, 2000.0), line(2, 900.0, 900.0), line(3, 300.0, 300.0), line(4, 4000.0), line(5, 10.0)),
            times = listOf(shift(1, 10, 20.0), shift(2, 10, 20.0), shift(5, 1, 25.0)),
            expenses = listOf(Expense(jobId = 2, amount = 50.0))
        )
        assertEquals(listOf("Bad", "Walked", "Kept", "Good"), out.map { it.name })
        assertEquals(listOf(-150.0, -25.0, 100.0, 2800.0), out.map { it.profit })
        assertNull("no sale, no margin", out[1].marginPercent)
        assertEquals(-15.0, out[0].marginPercent!!, 0.001)

        // The same costs, added up the way buildTotals() does.
        val total = ReportTotals(
            materialCost = 2000.0 + 900.0 + 300.0, laborCost = 200.0 + 200.0 + 25.0, otherExpenses = 50.0,
            contractValue = 5000.0 + 1000.0 + 400.0
        )
        assertEquals(total.profit, out.sumOf { it.profit }, 0.001)
    }

    @Test
    fun `a profit that cannot be trusted says why`() {
        val (lost, guessed, real) = rows(
            jobs = listOf(job(1, "A"), job(2, "B"), job(3, "C")),
            contracts = mapOf(1L to 1000.0, 2L to 1000.0, 3L to 1000.0),
            lines = listOf(line(2, 600.0), line(3, 600.0, 400.0), line(3, 100.0))
        ).sortedBy { it.name }
        assertTrue(lost.noMaterials && !lost.sellPrices)
        assertTrue(guessed.sellPrices && !guessed.noMaterials)
        assertFalse(real.sellPrices || real.noMaterials)
    }

    @Test
    fun `hours that cost nothing yet are counted apart`() {
        val rejected = shift(1, 5, 20.0, approved = false).copy(rejectedAt = 1L)
        val row = rows(
            jobs = listOf(job(1, "A")), contracts = mapOf(1L to 1000.0),
            times = listOf(shift(1, 8, 20.0), shift(1, 4, 20.0, approved = false), shift(1, 2, 0.0), rejected)
        ).single()
        assertEquals(160.0, row.labor, 0.001)
        assertEquals("waiting; a refused shift is not", 4.0, row.pendingHours, 0.001)
        assertEquals(2.0, row.unratedHours, 0.001)
    }

    @Test
    fun `a balance is as old as the office says it is`() {
        val now = 1_000 * day
        val made = job(1, "A").copy(createdAt = now - 90 * day)
        assertEquals(90, daysOut(made, now))
        assertEquals(40, daysOut(made.copy(scheduledDate = now - 40 * day), now))
        assertEquals(10, daysOut(made.copy(scheduledDate = now - 40 * day, finalSignOffAt = now - 11 * day + 1), now))
        assertEquals("work still to come is not late", 0, daysOut(made.copy(scheduledDate = now + 5 * day), now))

        // ar_aging() is the rule this copies.
        val sql = listOf(File("../supabase_r7_reports_accepted_price.sql"), File("supabase_r7_reports_accepted_price.sql"))
            .first { it.isFile }.readText()
        assertTrue("coalesce(j.final_sign_off_at, j.scheduled_date, j.created_at) as since" in sql)
    }

    @Test
    fun `two people with one name keep two lines`() {
        val people = listOf(Employee(id = 1, name = "Jose"), Employee(id = 2, name = "Jose"), Employee(id = 3))
        val out = crewRows(
            jobs = listOf(job(1, "A").copy(assignedEmployeeId = 3)),
            times = listOf(shift(1, 8, 20.0, person = 1), shift(1, 6, 30.0, person = 2), shift(1, 1, 10.0), shift(1, 2, 5.0, person = 99)),
            employees = people
        )
        assertEquals(listOf("Jose", "Jose", "Unassigned", "Unnamed"), out.map { it.name })
        assertEquals(listOf(160.0, 180.0, 10.0, 10.0), out.map { it.cost })
        assertEquals("a tap has to find the right one", 4, out.map { it.key }.distinct().size)
    }

    @Test
    fun `profit by job and the age of a debt stay behind the plan that has them`() {
        val base = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val screen = File(base, "com/fenceestimator/app/ui/reports/ReportsScreen.kt").readText()
        assertTrue("if (ent.advancedReports && data.jobProfits.isNotEmpty()) item {" in screen)
        assertTrue("if (ent.advancedReports) OwedAge(o.daysOut)" in screen)
    }
}
