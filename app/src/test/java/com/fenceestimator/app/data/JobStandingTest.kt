package com.fenceestimator.app.data

import com.fenceestimator.app.cloud.statusToPush
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What cancelling does to "won", and what sending a quote does to the status. */
class JobStandingTest {

    private fun job(status: JobStatus, cancelled: Long? = null, approved: Long? = null, signed: Long? = null) =
        Job(status = status, cancelledAt = cancelled, quoteApprovedAt = approved, signedAt = signed)

    @Test
    fun `a cancelled job is not won, whatever its status says`() {
        assertTrue(job(JobStatus.ACCEPTED).isWon)
        assertTrue(job(JobStatus.COMPLETED).isWon)
        assertFalse(job(JobStatus.ACCEPTED, cancelled = 1L).isWon)
        assertFalse(job(JobStatus.COMPLETED, cancelled = 1L).isWon)
        assertFalse(job(JobStatus.SENT).isWon)
    }

    @Test
    fun `sending a quote moves a draft, or a no from before it`() {
        assertEquals(JobStatus.SENT, job(JobStatus.DRAFT).statusOnceQuoteSent)
        assertEquals(JobStatus.SENT, job(JobStatus.DECLINED).statusOnceQuoteSent)
        assertEquals(JobStatus.SENT, job(JobStatus.SENT).statusOnceQuoteSent)
    }

    @Test
    fun `sending the link again never takes back a yes, a finished job or a cancellation`() {
        assertEquals(JobStatus.ACCEPTED, job(JobStatus.ACCEPTED, approved = 1L).statusOnceQuoteSent)
        assertEquals(JobStatus.COMPLETED, job(JobStatus.COMPLETED).statusOnceQuoteSent)
        assertEquals(JobStatus.DRAFT, job(JobStatus.DRAFT, signed = 1L).statusOnceQuoteSent)
        assertEquals(JobStatus.DRAFT, job(JobStatus.DRAFT, cancelled = 1L).statusOnceQuoteSent)
    }

    @Test
    fun `an edit on a phone that missed the approval keeps the sale`() {
        assertEquals("ACCEPTED", statusToPush("SENT", null, "ACCEPTED", "2026-12-12T10:00:00Z"))
        assertEquals("COMPLETED", statusToPush("COMPLETED", null, "ACCEPTED", "2026-12-12T10:00:00Z"))
    }

    @Test
    fun `a phone that knows about the approval may still change the status`() {
        assertEquals("DECLINED", statusToPush("DECLINED", 1L, "ACCEPTED", "2026-12-12T10:00:00Z"))
        assertEquals("SENT", statusToPush("SENT", null, "DRAFT", null))
    }

    @Test
    fun `an edit on a phone that missed the customer's no does not undo it`() {
        assertEquals("DECLINED", statusToPush("SENT", null, "DECLINED", null, cloudMovedOn = true))
        // A yes taken here, in front of the customer, is the later word.
        assertEquals("ACCEPTED", statusToPush("ACCEPTED", null, "DECLINED", null, cloudMovedOn = true))
    }

    @Test
    fun `a phone that has seen the no may reopen the job`() {
        assertEquals("SENT", statusToPush("SENT", null, "DECLINED", null, cloudMovedOn = false))
    }
}
