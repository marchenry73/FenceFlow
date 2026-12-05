package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.estimate.JobMoney
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Outstanding AR is a STATE TODAY, not an event in the report's window.
 *
 * The failure: Reports built its "money owed" card from the date-windowed
 * `jobs` list, so a job accepted in January and still unpaid simply was not in
 * the February report. The card then said everything was paid up -- an absent
 * figure reads as a figure of zero, which is the worst available way for that
 * to be wrong -- while the Jobs screen's own total (JobsViewModel.
 * outstandingTotal, which has never taken a window) still counted it. One
 * question, two answers, and neither screen able to say why.
 *
 * Two different things are pinned here, because the bug had two halves:
 *
 *  1. WHICH JOBS are counted. Proved against the report's own window
 *     predicate, with a job 90 days old: the window drops it, the won-status
 *     filter keeps it. Then read out of ReportsViewModel's source, because the
 *     selection lives inside a `recompute()` no unit test can call -- the
 *     idiom CrewAccessUiGatesTest established for gates that live in code a
 *     test cannot reach.
 *
 *  2. WHAT IS OWED on each. [OwedRow.outstanding] spelled the subtraction out
 *     a second time instead of reading the definition JobsViewModel bills
 *     from. The arithmetic agreed on the day it was written, which is exactly
 *     how two copies of a money rule stay undetected until one of them moves.
 *
 * Every source checker below is also run once on the text it replaced, which
 * it must fail -- a check that cannot fail proves nothing.
 */
class OutstandingArWindowTest {

    private val day = 86_400_000L

    /** A won job with a real balance, dated [daysAgo]. */
    private fun wonJob(daysAgo: Int, contractPaid: Double = 500.0) = Job(
        id = 1,
        customerName = "Woody",
        status = JobStatus.ACCEPTED,
        createdAt = System.currentTimeMillis() - daysAgo * day,
        amountPaid = contractPaid
    )

    /**
     * The report's own window test, as ReportsViewModel.recompute applies it:
     * `allJobs.filter { jobDate(it) in fromMillis..toMillis }`, where
     * `jobDate(job) = job.scheduledDate ?: job.createdAt`.
     */
    private fun inWindow(job: Job, from: Long, to: Long): Boolean =
        (job.scheduledDate ?: job.createdAt) in from..to

    // ---- 1. which jobs are counted -------------------------------------

    @Test
    fun `a 90-day-old unpaid won job is outside a 30-day window but still owes money`() {
        val overdue = wonJob(daysAgo = 90)
        val from = System.currentTimeMillis() - 30 * day
        val to = System.currentTimeMillis()

        // The job really is outside the window -- this is the old behaviour,
        // and if this assertion ever fails the test below proves nothing.
        assertFalse(
            "a 90-day-old job must fall outside a 30-day window",
            inWindow(overdue, from, to)
        )
        // So the windowed list, which is what the card used to be built from,
        // drops it entirely.
        assertEquals(emptyList<Job>(), listOf(overdue).filter { inWindow(it, from, to) })

        // The won-job list, which is what it is built from now, keeps it...
        assertEquals(listOf(overdue), listOf(overdue).filter { it.status.isWon })
        // ...and it is genuinely owed: $3,620 accepted, $500 paid.
        assertEquals(3_120.0, JobMoney.stillOwed(overdue, 3_620.0), 0.001)
    }

    @Test
    fun `a declined quote is not owed however recent it is`() {
        // The other half of the selection, which must not be lost while fixing
        // the window: nobody agreed to pay a declined quote.
        val declined = wonJob(daysAgo = 1).copy(status = JobStatus.DECLINED)
        assertEquals(emptyList<Job>(), listOf(declined).filter { it.status.isWon })
    }

    @Test
    fun `Reports builds outstanding from every won job, not from the windowed list`() {
        val assignment = outstandingAssignment(src("ui/reports/ReportsViewModel.kt"))
        assertTrue(
            "outstanding must be built from allJobs, not the date-windowed `jobs`: $assignment",
            builtFromAllWonJobs(assignment)
        )
    }

    @Test
    fun `the window checker catches the line it replaced -- planted failure`() {
        // Exactly what stood here before, windowed list and all.
        val before = "                outstanding = jobs.filter { it.status.isWon }.map { job ->"
        assertFalse(builtFromAllWonJobs(before))
    }

    // ---- 2. what is owed on each ---------------------------------------

    @Test
    fun `OwedRow owes the same as the figure the Jobs screen bills from`() {
        // One definition, asked twice. A second copy of this subtraction is
        // what put Reports and the home screen at odds in the first place.
        val cases = listOf(
            3_620.0 to 500.0,     // ordinary balance
            3_620.0 to 0.0,       // nothing paid
            3_620.0 to 3_620.0,   // paid off exactly
            3_620.0 to 4_000.0,   // OVERPAID -- both must floor at zero
            0.0 to 0.0,           // a job with no price yet
            0.0 to 250.0          // paid against no price at all
        )
        cases.forEach { (contract, paid) ->
            val job = wonJob(daysAgo = 5, contractPaid = paid)
            assertEquals(
                "contract=$contract paid=$paid",
                JobMoney.stillOwed(job, contract),
                OwedRow("Woody", JobStatus.ACCEPTED.name, contract, JobMoney.netPaid(job)).outstanding,
                0.0 // identical, not merely close: it must be the SAME definition
            )
        }
    }

    @Test
    fun `an overpaid job owes zero, not a negative that credits the AR total`() {
        // Added 4 Dec 2026 after a canary: deleting `.coerceAtLeast(0.0)` from
        // JobMoney.owedFrom left all seven tests in this file GREEN.
        //
        // The overpaid case was already in the table above -- 3,620 contracted
        // against 4,000 paid -- but that test asks whether the two surfaces
        // AGREE, and since the change made them agree on -380.0 it passed. Two
        // readings of one definition cannot catch the definition being wrong;
        // only an absolute figure can. So this pins the number itself.
        //
        // What the floor is worth: a customer who overpays by $380 would
        // otherwise carry -380 into the Outstanding card, SUBTRACTING from
        // what every other customer owes. One overpaid job quietly shrinks the
        // total the owner chases, and the figure still looks like a plausible
        // amount of money, which is the kind of wrong nobody notices.
        val overpaid = wonJob(daysAgo = 5, contractPaid = 4_000.0)
        val row = OwedRow("Woody", JobStatus.ACCEPTED.name, 3_620.0, JobMoney.netPaid(overpaid))
        assertEquals("an overpaid job owes nothing, and never less than nothing",
            0.0, row.outstanding, 0.0)
        assertEquals("the same floor on the figure the Jobs screen bills from",
            0.0, JobMoney.stillOwed(overpaid, 3_620.0), 0.0)

        // And the sum is not dragged down by it: one job owing 3,120 plus an
        // overpaid one must total 3,120, not 2,740.
        val owing = wonJob(daysAgo = 5, contractPaid = 500.0)
        val total = listOf(
            OwedRow("Owing", JobStatus.ACCEPTED.name, 3_620.0, JobMoney.netPaid(owing)),
            row
        ).sumOf { it.outstanding }
        assertEquals("an overpaid customer must not pay down somebody else's balance",
            3_120.0, total, 0.0)
    }

    @Test
    fun `OwedRow reads the shared definition rather than spelling it out again`() {
        val text = src("ui/reports/ReportsViewModel.kt")
        val row = text.substring(text.indexOf("data class OwedRow"))
            .substringBefore("\n)")
        val body = text.substring(text.indexOf("data class OwedRow"))
        val outstanding = body.lines().first { it.contains("val outstanding") }
        assertTrue(
            "OwedRow.outstanding must defer to JobMoney, not restate the arithmetic: $outstanding",
            "JobMoney." in outstanding
        )
        // And the restated form must be gone.
        assertFalse("coerceAtLeast" in outstanding && "JobMoney." !in outstanding)
        assertTrue(row.isNotEmpty())
    }

    @Test
    fun `the OwedRow checker catches the line it replaced -- planted failure`() {
        val before = "    val outstanding: Double get() = (contractTotal - paid).coerceAtLeast(0.0)"
        assertFalse("JobMoney." in before)
    }

    // ---- reading the source --------------------------------------------

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app")
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        // Line endings follow the checkout (core.autocrlf), not the code.
        return File(base, rel).readText().replace("\r\n", "\n")
    }

    /** The `outstanding = ...` assignment inside the ReportData being built. */
    private fun outstandingAssignment(text: String): String {
        val at = text.indexOf("outstanding = ")
        require(at >= 0) { "no `outstanding = ` assignment in ReportsViewModel" }
        return text.substring(at, text.indexOf('\n', at))
    }

    /**
     * True when the assignment starts from every won job rather than from the
     * date-windowed list. `allJobs` is the unwindowed one; `jobs` is the
     * windowed one, and the two differ by exactly this bug.
     */
    private fun builtFromAllWonJobs(assignment: String): Boolean =
        Regex("outstanding\\s*=\\s*allJobs\\s*\\.filter\\s*\\{[^}]*isWon").containsMatchIn(assignment)
}
