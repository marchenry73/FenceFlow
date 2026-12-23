package com.fenceestimator.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * "Customer told" on a stopped job is about the reason written now. A stamp
 * left from an earlier stop opened the next one as already told, on the phone
 * and (since the office reads these columns) on the office's job sheet.
 */
class CustomerToldIsAboutThisStopTest {

    private val day = 86_400_000L
    private val t0 = 1_766_000_000_000L

    @Test
    fun `a reason written where there was none is a stop nobody was told about`() {
        // What an older app left behind: no reason, no day, and the old stamp.
        val residue = Job(blockedReason = "", blockedAt = null, customerNotifiedAt = t0)
        val again = residue.withBlockedReason("Dog in the yard", t0 + 5 * day)
        assertEquals(t0 + 5 * day, again.blockedAt)
        assertNull(again.customerNotifiedAt)
        assertNull(again.customerToldAboutHoldAt())
    }

    @Test
    fun `editing the reason keeps its day and its told stamp, emptying it clears both`() {
        val told = Job(blockedReason = "Gate locked", blockedAt = t0, customerNotifiedAt = t0 + 1000)
        val edited = told.withBlockedReason("Gate locked, no key", t0 + day)
        assertEquals(t0, edited.blockedAt)
        assertEquals(t0 + 1000, edited.customerNotifiedAt)
        assertEquals(t0 + 1000, edited.customerToldAboutHoldAt())
        val emptied = edited.withBlockedReason("  ", t0 + day)
        assertNull(emptied.blockedAt)
        assertNull(emptied.customerNotifiedAt)
    }

    @Test
    fun `a stamp from before the stop does not count, one with no day to compare does`() {
        // Pulled from a cloud row that kept the stamp of the stop before.
        assertNull(Job(blockedReason = "Dog", blockedAt = t0 + day, customerNotifiedAt = t0).customerToldAboutHoldAt())
        assertEquals(t0, Job(blockedReason = "Dog", blockedAt = null, customerNotifiedAt = t0).customerToldAboutHoldAt())
        assertEquals(t0, Job(blockedReason = "Dog", blockedAt = t0, customerNotifiedAt = t0).customerToldAboutHoldAt())
        assertNull(Job(blockedReason = "", blockedAt = null, customerNotifiedAt = t0).customerToldAboutHoldAt())
        assertNull(Job(blockedReason = "Dog", blockedAt = t0).customerToldAboutHoldAt())
    }

    @Test
    fun `telling the customer is never stamped before the stop itself`() {
        val held = Job(blockedReason = "Dog", blockedAt = t0)
        assertEquals(t0 + 60_000, held.withCustomerToldAboutHold(t0 + 60_000).customerToldAboutHoldAt())
        // This phone's clock runs behind the one that wrote the stop.
        val behind = held.withCustomerToldAboutHold(t0 - 90_000)
        assertEquals(t0, behind.customerNotifiedAt)
        assertEquals(t0, behind.customerToldAboutHoldAt())
        assertEquals(t0 + 5, Job(blockedReason = "Dog").withCustomerToldAboutHold(t0 + 5).customerNotifiedAt)
    }
}
