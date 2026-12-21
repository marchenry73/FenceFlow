package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Product plan R1: when the office's automatic review email will ask this
 * customer, the job's review card says so in one line and folds the
 * hand-written request away; otherwise the card is as it was.
 */
class ReviewAskTest {
    private val day = 86_400_000L
    private val now = 1_800_000_000_000L
    private val on = ReviewSettings(link = "https://g.page/r/example", autoOn = true, afterDays = 3)
    private val done = Job(
        id = 1, customerName = "Test", email = "c@example.com",
        status = JobStatus.COMPLETED, completedAt = now - day,
    )

    @Test
    fun `a finished job with the switch on goes on its day`() {
        assertEquals(ReviewAsk.GoesOn(now - day + 3 * day), reviewAsk(done, on, now))
    }

    @Test
    fun `a job not finished yet says how long after finishing`() {
        listOf(JobStatus.DRAFT, JobStatus.SENT, JobStatus.ACCEPTED).forEach {
            assertEquals(it.name, ReviewAsk.AfterFinish(3), reviewAsk(done.copy(status = it, completedAt = null), on, now))
        }
    }

    @Test
    fun `already sent wins whatever the settings say`() {
        val sent = done.copy(reviewEmailSentAt = now - 5)
        assertEquals(ReviewAsk.Sent(now - 5), reviewAsk(sent, null, now))
        assertEquals(ReviewAsk.Sent(now - 5), reviewAsk(sent, on.copy(autoOn = false), now))
    }

    @Test
    fun `nothing goes by itself, so the request is by hand`() {
        val byHand = ReviewAsk.ByHand
        assertEquals("settings not known (signed out, demo)", byHand, reviewAsk(done, null, now))
        assertEquals("switched off", byHand, reviewAsk(done, on.copy(autoOn = false), now))
        assertEquals("no review link: the server sends nothing", byHand, reviewAsk(done, on.copy(link = "  "), now))
        assertEquals("no email on the job", byHand, reviewAsk(done.copy(email = ""), on, now))
        assertEquals("cancelled", byHand, reviewAsk(done.copy(cancelledAt = now), on, now))
        assertEquals("declined", byHand, reviewAsk(done.copy(status = JobStatus.DECLINED, completedAt = null), on, now))
        assertEquals("finished with no stamp (before r47, or not synced yet)", byHand, reviewAsk(done.copy(completedAt = null), on, now))
        assertEquals("finished longer ago than the server's window", byHand, reviewAsk(done.copy(completedAt = now - 31 * day), on, now))
        assertEquals("a wait longer than the window is never reached", byHand, reviewAsk(done, on.copy(afterDays = 45), now))
    }

    @Test
    fun `the last day of the window still goes`() {
        val edge = done.copy(completedAt = now - 30 * day)
        assertEquals(ReviewAsk.GoesOn(now - 27 * day), reviewAsk(edge, on, now))
    }

    /** The phone's copy of the server's rule must not drift from it. */
    @Test
    fun `the window and the default wait are send-follow-ups' own`() {
        val logic = listOf(File("supabase/functions/_shared/follow-up-logic.ts"), File("../supabase/functions/_shared/follow-up-logic.ts"))
            .first { it.isFile }.readText()
        assertTrue("REVIEW_MAX_AGE_DAYS", "export const REVIEW_MAX_AGE_DAYS = $REVIEW_MAX_AGE_DAYS;" in logic)
        assertTrue("default wait", "job_done_review_days: ${ReviewLink.DEFAULT_REVIEW_DAYS}," in logic)
        assertTrue("the server needs both switches", "if (!settings.enabled) return null;" in logic && "settings.job_done_review_enabled &&" in logic)
    }

    /** The card folds the composer only when something will go by itself. */
    @Test
    fun `the review card folds the composer behind ask by hand`() {
        val root = listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .first { it.isDirectory }
        val card = File(root, "ui/jobs/JobDetailMoreSections.kt").readText()
        val fold = card.indexOf("if (!byHand && ask !is com.fenceestimator.app.cloud.ReviewAsk.ByHand)")
        val composer = card.indexOf("stringResource(R.string.jd_review_send_when)")
        assertTrue("the fold exists", fold > 0)
        assertTrue("and comes before the composer", fold < composer)
        assertTrue("with a way back to the composer", "onClick = { byHand = true }" in card)
    }
}
