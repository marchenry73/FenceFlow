package com.fenceestimator.app.cloud

import com.fenceestimator.app.cloud.TrialNotice.Kind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The free month says it is ending. A self-signed-up company is 'pending'
 * (r75), and the banner asked for 'trialing' only, so it never spoke.
 */
class TrialNoticeTest {

    private fun status(st: String, days: Int?, subscribed: Boolean = false, allowed: Boolean = true) =
        ServiceStatus(allowed = allowed, subscriptionStatus = st, trialDaysLeft = days, subscribed = subscribed)

    @Test
    fun `a self-signed-up company's free month is counted down`() {
        // Red before: the phone asked for "trialing" only.
        assertEquals(TrialNotice.Notice(Kind.FREE_TIME_ENDS, 3), TrialNotice.of(status("pending", 3)))
        assertEquals(TrialNotice.Notice(Kind.FREE_TIME_ENDS, 1), TrialNotice.of(status("pending", 1)))
        assertEquals(TrialNotice.Notice(Kind.FREE_TIME_ENDS, 0), TrialNotice.of(status("pending", 0)))
    }

    @Test
    fun `an unsubscribed trial is still counted down as before`() {
        assertEquals(TrialNotice.Notice(Kind.FREE_TIME_ENDS, 2), TrialNotice.of(status("trialing", 2)))
    }

    @Test
    fun `nothing is said with more than three days left, or no number`() {
        assertNull(TrialNotice.of(status("pending", 4)))
        assertNull(TrialNotice.of(status("pending", 30)))
        assertNull(TrialNotice.of(status("pending", null)))
        assertNull(TrialNotice.of(null))
    }

    @Test
    fun `a subscriber is told when the plan starts, from a week out`() {
        assertEquals(TrialNotice.Notice(Kind.PLAN_STARTS, 7), TrialNotice.of(status("trialing", 7, subscribed = true)))
        assertEquals(TrialNotice.Notice(Kind.PLAN_STARTS, 0), TrialNotice.of(status("trialing", 0, subscribed = true)))
        assertNull(TrialNotice.of(status("trialing", 8, subscribed = true)))
    }

    @Test
    fun `a paying or refused company is told nothing about free time`() {
        assertNull(TrialNotice.of(status("active", 2)))
        assertNull(TrialNotice.of(status("past_due", 2)))
        assertNull(TrialNotice.of(status("canceled", 2)))
        assertNull(TrialNotice.of(status("pending", 0, allowed = false)))
    }
}
