package com.fenceestimator.app.estimate

import com.fenceestimator.app.cloud.CloudJob
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.SyncJson
import com.fenceestimator.app.cloud.jobMoneySnapshot
import com.fenceestimator.app.cloud.jobSyncSnapshot
import com.fenceestimator.app.cloud.mergeOnto
import com.fenceestimator.app.cloud.officeFactsToAdopt
import com.fenceestimator.app.cloud.toLocalJob
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.SchemaV60
import com.fenceestimator.app.data.cancelledAfterOrdering
import com.fenceestimator.app.data.isWon
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A cancelled job on the phone: it owes what was kept, its ordered materials
 * were paid for, and the phone has to be told both. The office's half is a603.
 */
class CancelledJobMoneyTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val ordered = "2026-12-01T12:00:00+00:00"
    private val cloud = CloudJob(
        syncId = "gone", companyId = "co-1", status = "ACCEPTED", cancelledAt = t0,
        cancellationRetained = 150.0, materialsOrderedAt = ordered, updatedAt = t0
    )
    private val gone = cloud.toLocalJob().copy(amountPaid = 100.0)

    @Test
    fun `a cancelled job owes what was kept, not the contract`() {
        assertEquals(50.0, JobMoney.stillOwed(gone, JobMoney.owedAgainst(gone, 4000.0)), 0.001)
        // Paid more than was kept: nothing to ask for, and the balance is the refund.
        val over = gone.copy(amountPaid = 900.0)
        assertEquals(0.0, JobMoney.nextRequestAmount(over, JobMoney.owedAgainst(over, 4000.0)), 0.001)
        assertEquals(-750.0, JobMoney.balance(over, JobMoney.owedAgainst(over, 4000.0)), 0.001)
        // Planted failure: measured against the contract, it asks for the fence.
        assertEquals(3900.0, JobMoney.nextRequestAmount(gone, 4000.0), 0.001)
    }

    @Test
    fun `a kept amount nobody recorded asks for nothing, and a live job is untouched`() {
        assertEquals(0.0, JobMoney.owedAgainst(gone.copy(cancellationRetained = null), 4000.0), 0.0)
        assertEquals(0.0, JobMoney.owedAgainst(gone.copy(cancellationRetained = -5.0), 4000.0), 0.0)
        // A stale kept figure on a job brought back to life means nothing.
        assertEquals(4000.0, JobMoney.owedAgainst(gone.copy(cancelledAt = null), 4000.0), 0.0)
    }

    @Test
    fun `the invoice prints no kept amount and no balance that nobody recorded`() {
        assertFalse(JobMoney.balanceKnown(gone.copy(cancellationRetained = null)))
        assertTrue(JobMoney.balanceKnown(gone))
        assertTrue(JobMoney.balanceKnown(gone.copy(cancellationRetained = 0.0)))
        assertTrue(JobMoney.balanceKnown(gone.copy(cancelledAt = null, cancellationRetained = null)))
        val pdf = File("src/main/java/com/fenceestimator/app/estimate/PdfExporter.kt").readText()
        assertTrue("job.cancelledAt != null && balanceKnown) totalRow(labels.keptAfterCancel" in pdf)
        assertTrue("if (balanceKnown) totalRow(\n                labels.balanceDue" in pdf.replace("\r\n", "\n"))
    }

    @Test
    fun `materials ordered for a cancelled job were still paid for`() {
        assertTrue(gone.cancelledAfterOrdering)
        // Reports adds it beside the won jobs, so it must never be one of them.
        assertFalse(gone.isWon)
        assertFalse(gone.copy(materialsOrderedAt = null).cancelledAfterOrdering)
        assertFalse(Job(status = JobStatus.COMPLETED, materialsOrderedAt = 1L).cancelledAfterOrdering)
        assertFalse(Job(status = JobStatus.SENT, materialsOrderedAt = 1L).cancelledAfterOrdering)
    }

    @Test
    fun `the phone is told, also about a job cancelled before it knew to ask`() {
        assertEquals(150.0, gone.cancellationRetained!!, 0.001)
        assertEquals(CloudTime.parseMillis(ordered), gone.materialsOrderedAt)
        val old = gone.copy(cancellationRetained = null, materialsOrderedAt = null)
        val now = officeFactsToAdopt(old, cloud)!!
        assertEquals(gone, now)
        assertNull("nothing to write twice", officeFactsToAdopt(now, cloud))
        // Brought back to life in the office: both go.
        val live = cloud.copy(cancelledAt = null, cancellationRetained = null, materialsOrderedAt = null)
        val back = live.mergeOnto(gone)
        assertNull(back.cancellationRetained)
        assertNull(back.materialsOrderedAt)
        // The crew door carries neither, which is no answer.
        assertEquals(gone.materialsOrderedAt, live.mergeOnto(gone, keepMoney = true).materialsOrderedAt)
    }

    @Test
    fun `the phone never sends either`() {
        val sent = jobSyncSnapshot(gone, "co-1", null, null).keys + jobMoneySnapshot(gone).keys
        assertFalse("materials_ordered_at" in sent)
        assertFalse("cancellation_retained" in sent)
        // Planted failure: the encoder does send one that is set.
        assertTrue("cancellation_retained" in SyncJson.encodeToString(CloudJob.serializer(), cloud))
    }

    @Test
    fun `the screens ask for the right figure, and the kept amount is wiped with the money`() {
        fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText()
        listOf(
            "ui/reports/ReportsViewModel.kt", "ui/jobs/JobsViewModel.kt", "ui/jobs/JobDetailMoneySections.kt",
            "estimate/PdfExporter.kt" // the invoice asked for the whole fence
        ).forEach {
            assertTrue(it, "JobMoney.owedAgainst(" in src(it))
        }
        assertEquals(2, Regex("it\\.cancelledAfterOrdering \\}").findAll(src("ui/reports/ReportsViewModel.kt")).count())
        // Both totals really add up the cancelled jobs, not only the won ones.
        assertTrue("owing.sumOf { job ->" in src("ui/jobs/JobsViewModel.kt"))
        assertTrue(".plus(allJobs.filter { it.cancelledAt != null }).map { job ->" in src("ui/reports/ReportsViewModel.kt"))
        assertTrue("cancellationRetained = NULL" in src("data/Daos.kt"))
        assertTrue("ALTER TABLE `jobs` ADD COLUMN `cancellationRetained` REAL" in SchemaV60.MIGRATION_59_60_STATEMENTS)
        assertTrue("ALTER TABLE `jobs` ADD COLUMN `materialsOrderedAt` INTEGER" in SchemaV60.MIGRATION_59_60_STATEMENTS)
    }
}
