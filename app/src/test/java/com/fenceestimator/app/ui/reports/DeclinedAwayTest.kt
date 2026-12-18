package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.cloud.CloudJob
import com.fenceestimator.app.cloud.toLocalJob
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.isWon
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

/**
 * A declined quote hidden in the trash still counts in the phone's Reports
 * (the phone's half of a693). The phone removes a trashed job's row, so the
 * cloud's declined rows in the trash are added back for the quote figures.
 */
class DeclinedAwayTest {

    private fun job(sync: String, status: JobStatus, source: String = "Google", reason: String? = null) =
        Job(syncId = sync, customerName = sync, status = status, referralSource = source, lostReason = reason)

    private fun closeRate(jobs: List<Job>) =
        ReportTotals(jobsWon = jobs.count { it.isWon }, quotesSent = quotesSentOf(jobs)).closeRatePercent

    /** 2 won of 4 quotes; one of the two lost ones was hidden. */
    private val onPhone = listOf(
        job("won-1", JobStatus.ACCEPTED), job("won-2", JobStatus.ACCEPTED),
        job("lost-1", JobStatus.DECLINED, reason = "Postponed")
    )
    private val inTrash = listOf(job("lost-2", JobStatus.DECLINED, source = "Yard sign", reason = "Price too high"))

    @Test
    fun `a hidden declined quote keeps the close rate where it was`() {
        assertEquals("what the phone said before", 66.67, closeRate(onPhone), 0.01)
        assertEquals(50.0, closeRate(quoteHistoryJobs(onPhone, inTrash)), 0.001)
    }

    @Test
    fun `its lead source and its lost reason are counted`() {
        val all = quoteHistoryJobs(onPhone, inTrash)
        val sign = leadSourceRows(all).single { it.source == "Yard sign" }
        assertEquals(1, sign.quotes)
        assertEquals(1, sign.declined)
        assertEquals(0, sign.won)
        assertEquals(
            listOf("postponed" to 1, "price too high" to 1),
            lostReasonRows(all)!!.map { it.key to it.jobs.size }.sortedBy { it.first }
        )
    }

    @Test
    fun `only declined jobs come back, and each once`() {
        val back = quoteHistoryJobs(
            onPhone,
            listOf(
                // Trashed by mistake, never declined: not a lost quote.
                job("dup", JobStatus.SENT), job("draft", JobStatus.DRAFT),
                // Put back between the two reads: the phone's copy counts.
                job("lost-1", JobStatus.DECLINED, reason = "Price too high"),
                job("lost-2", JobStatus.DECLINED), job("lost-2", JobStatus.DECLINED)
            )
        )
        assertEquals(listOf("won-1", "won-2", "lost-1", "lost-2"), back.map { it.syncId })
        assertEquals("Postponed", back.single { it.syncId == "lost-1" }.lostReason)
    }

    @Test
    fun `nothing in the trash leaves the list as it was`() {
        assertSame(onPhone, quoteHistoryJobs(onPhone, emptyList()))
    }

    @Test
    fun `a row read from the trash carries what the figures need`() {
        val t0 = "2026-11-02T15:00:00+00:00"
        val row = CloudJob(
            syncId = "lost-3", companyId = "co-1", status = "DECLINED", referralSource = "Facebook",
            lostReason = "No answer", createdAt = t0, updatedAt = t0, deletedAt = "2026-11-20T15:00:00+00:00"
        ).toLocalJob()
        assertEquals(JobStatus.DECLINED, row.status)
        assertEquals("Facebook", row.referralSource)
        assertEquals("No answer", row.lostReason)
        // The report's window goes by this date when nothing is scheduled.
        assertEquals(java.time.Instant.parse("2026-11-02T15:00:00Z").toEpochMilli(), row.createdAt)
        assertEquals(1, quotesSentOf(quoteHistoryJobs(emptyList(), listOf(row))))
    }
}
