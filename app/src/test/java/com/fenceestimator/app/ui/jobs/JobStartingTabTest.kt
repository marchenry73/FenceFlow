package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobMoney
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Product plan S2: a job opens on the tab that fits where it stands, not
 * always on Quote. Quote while it is being priced or waiting on an answer,
 * Build once agreed, Money when it is finished or cancelled with money still
 * to settle.
 */
class JobStartingTabTest {

    private fun job(status: JobStatus) = Job(id = 1, customerName = "Test", status = status)

    @Test
    fun `a quote being written or waiting on an answer opens on Quote`() {
        listOf(JobStatus.DRAFT, JobStatus.SENT, JobStatus.DECLINED).forEach {
            assertEquals(it.name, JobTab.QUOTE, startingTab(job(it), balance = null))
            assertEquals(it.name, JobTab.QUOTE, startingTab(job(it), balance = 900.0))
        }
    }

    @Test
    fun `an agreed job opens on Build, owed or not`() {
        assertEquals(JobTab.BUILD, startingTab(job(JobStatus.ACCEPTED), balance = null))
        assertEquals(JobTab.BUILD, startingTab(job(JobStatus.ACCEPTED), balance = 4200.0))
    }

    @Test
    fun `a finished job with a balance either way opens on Money`() {
        val done = job(JobStatus.COMPLETED)
        assertEquals(JobTab.MONEY, startingTab(done, balance = 1500.0))
        assertEquals("overpaid: money goes back", JobTab.MONEY, startingTab(done, balance = -250.0))
    }

    @Test
    fun `a finished job that is square opens on Quote, as before`() {
        val done = job(JobStatus.COMPLETED)
        assertEquals(JobTab.QUOTE, startingTab(done, balance = 0.0))
        assertEquals("a rounding cent is square", JobTab.QUOTE, startingTab(done, balance = 0.004))
    }

    @Test
    fun `a finished job waits for its balance instead of guessing`() {
        assertNull(startingTab(job(JobStatus.COMPLETED), balance = null))
        assertNull(startingTab(job(JobStatus.ACCEPTED).copy(cancelledAt = 1L), balance = null))
    }

    @Test
    fun `a cancelled job is judged by its balance, whatever its status says`() {
        val cancelled = job(JobStatus.ACCEPTED).copy(cancelledAt = 1L)
        assertEquals(JobTab.MONEY, startingTab(cancelled, balance = -800.0))
        assertEquals(JobTab.QUOTE, startingTab(cancelled, balance = 0.0))
    }

    @Test
    fun `a job needing reapproval opens on Quote, where the new price is sent`() {
        val changed = job(JobStatus.ACCEPTED).copy(reapprovalRequiredAt = 1L)
        assertEquals(JobTab.QUOTE, startingTab(changed, balance = null))
        assertEquals(JobTab.QUOTE, startingTab(changed.copy(status = JobStatus.COMPLETED), balance = 900.0))
    }

    /**
     * The balance the view model hands in is the Money card's: kept-on-cancel,
     * net of refunds. A cancelled job that kept exactly what was paid is
     * square; one that kept less owes money back and opens on Money.
     */
    @Test
    fun `the cancelled balance comes from what was kept, net of refunds`() {
        val paid = job(JobStatus.ACCEPTED).copy(cancelledAt = 1L, amountPaid = 1000.0, refundedAmount = 200.0)
        fun balanceOf(j: Job) = JobMoney.balance(j, JobMoney.owedAgainst(j, billable = 5000.0))
        assertEquals(JobTab.QUOTE, startingTab(paid.copy(cancellationRetained = 800.0), balanceOf(paid.copy(cancellationRetained = 800.0))))
        assertEquals(JobTab.MONEY, startingTab(paid.copy(cancellationRetained = 300.0), balanceOf(paid.copy(cancellationRetained = 300.0))))
        assertEquals("nothing said kept: what was taken is settled on Money",
            JobTab.MONEY, startingTab(paid, balanceOf(paid)))
    }

    /** The screen starts with no tab chosen and takes the first decided one. */
    @Test
    fun `the job screen opens on startingTab and then holds it`() {
        val root = listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .first { it.isDirectory }
        val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()
        assertTrue("selectedTab starts undecided",
            Regex("""var selectedTab by rememberSaveable\(currentJob\.syncId\) \{ mutableStateOf<JobTab\?>\(null\) \}""").containsMatchIn(screen))
        assertTrue("the opening tab comes from startingTab",
            "startingTab(currentJob, openingBalance)" in screen)
        assertTrue("and is held once decided",
            "if (selectedTab == null && openingTab != null) selectedTab = openingTab" in screen)
    }
}
