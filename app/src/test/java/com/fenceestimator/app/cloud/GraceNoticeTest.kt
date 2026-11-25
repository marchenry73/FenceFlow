package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The countdown a past-due owner should have been seeing all along.
 *
 * [GraceNotice] is pure and takes its own clock, so these are known-answer
 * cases rather than a screenshot. The one thing a test like this must not do
 * is call `System.currentTimeMillis()` itself: the assertion would then depend
 * on when it ran, and a date-sensitive test that passes today and fails in
 * March teaches people to delete it.
 */
class GraceNoticeTest {

    private val now = 1_764_000_000_000L   // a fixed instant; nothing here reads a real clock
    private val day = 86_400_000L
    private fun iso(ms: Long) = java.time.Instant.ofEpochMilli(ms).toString()

    @Test
    fun `nothing is said when there is no grace date`() {
        assertNull(GraceNotice.daysLeft(null, now))
        assertNull(GraceNotice.daysLeft("", now))
        assertNull(GraceNotice.daysLeft("   ", now))
    }

    @Test
    fun `nothing is said about a date already past`() {
        // The gate refuses a company whose grace has run out, so it is on the
        // blocked screen. A banner counting down to a past date would be
        // contradicting the screen it sits above.
        assertNull(GraceNotice.daysLeft(iso(now - day), now))
        assertNull("a grace ending this very instant is not a warning", GraceNotice.daysLeft(iso(now), now))
    }

    @Test
    fun `the seven days the webhook writes read as seven`() {
        // stripe-webhook/index.ts:1499 writes now + 7 * 86400000 when it marks
        // a card failed. That is the case this exists for, so it is the case
        // pinned by name.
        assertEquals(7, GraceNotice.daysLeft(iso(now + 7 * day), now))
    }

    @Test
    fun `a part day rounds up, never down`() {
        // 36 hours is "2 days". Telling somebody they have LESS time than they
        // do is the safe direction when the deadline stops their business;
        // rounding down would say "1 day" and could read as "today".
        assertEquals(2, GraceNotice.daysLeft(iso(now + 36 * 3_600_000L), now))
        assertEquals(1, GraceNotice.daysLeft(iso(now + 3_600_000L), now))
        assertEquals(1, GraceNotice.daysLeft(iso(now + 1L), now))
    }

    @Test
    fun `an unparseable date says nothing rather than guessing`() {
        for (bad in listOf("tomorrow", "2026-13-45T00:00:00Z", "not a date", "0")) {
            assertNull("\"$bad\" should produce no warning", GraceNotice.daysLeft(bad, now))
        }
    }

    @Test
    fun `an offset timestamp parses as well as a Z one`() {
        // Postgres timestamptz comes back as +00:00 through some clients and
        // Z through others, and a silent null here would be the warning simply
        // never appearing -- the exact failure this whole item is about.
        val z = GraceNotice.daysLeft("2026-12-01T00:00:00Z", now)
        val offset = GraceNotice.daysLeft("2026-12-01T00:00:00+00:00", now)
        assertEquals("the two spellings of the same instant disagree", z, offset)
        assertTrue("this case is vacuous unless that date is in the future of `now`", z != null)
    }

    @Test
    fun `shouldWarn stays quiet once access has already stopped`() {
        val stillAllowed = ServiceStatus(allowed = true, graceEndsAt = iso(now + 3 * day))
        val blocked = stillAllowed.copy(allowed = false)
        assertTrue(GraceNotice.shouldWarn(stillAllowed, now))
        assertFalse(
            "a blocked company would see this banner on top of the blocked screen",
            GraceNotice.shouldWarn(blocked, now)
        )
        assertFalse(GraceNotice.shouldWarn(null, now))
        assertFalse(
            "a company with no grace date must not be warned",
            GraceNotice.shouldWarn(ServiceStatus(allowed = true), now)
        )
    }

    @Test
    fun `CANARY -- the rule is not simply always-null or always-something`() {
        // Both halves, because each failure mode is silent in its own way:
        // always-null is the banner never appearing (the bug being fixed), and
        // always-something is a warning shown to every paying customer.
        assertTrue(
            "THE CANARY DID NOT FIRE: nothing produces a warning, so every assertion " +
                "above that expects silence passes for the wrong reason",
            GraceNotice.daysLeft(iso(now + 3 * day), now) != null
        )
        assertTrue(
            "THE CANARY DID NOT FIRE: everything produces a warning, so the quiet " +
                "cases above are not being tested at all",
            GraceNotice.daysLeft(null, now) == null && GraceNotice.daysLeft(iso(now - day), now) == null
        )
    }
}
