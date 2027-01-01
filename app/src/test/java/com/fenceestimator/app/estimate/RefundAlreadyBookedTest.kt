package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.PaymentRecord
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A card refund sent back in Stripe or Square books itself. Typed on the phone
 * as well, $500 back reads as $1,000 and the customer is asked for $500 twice.
 */
class RefundAlreadyBookedTest {
    private val day = 24L * 60 * 60 * 1000
    private val now = 1_800_000_000_000L

    private fun row(amount: Double, syncId: String = "typed", reference: String = "", at: Long = now - day) =
        PaymentRecord(syncId = syncId, jobId = 1, amount = amount, reference = reference, receivedAt = at)

    private fun warns(typed: Double, vararg rows: PaymentRecord) =
        JobMoney.refundAlreadyBooked(rows.toList(), typed, now)

    @Test fun `a refund Stripe or Square booked is said before it is typed again`() {
        assertTrue(warns(500.0, row(-500.0, "stripe-refund-re_1")))
        assertTrue(warns(500.0, row(-500.0, "square-refund-r1")))
        assertTrue("matched to one typed here first", warns(500.0, row(-500.0, reference = "re_1")))
    }

    @Test fun `anything else is not`() {
        assertFalse("nothing typed yet", warns(0.0, row(-500.0, "stripe-refund-re_1")))
        assertFalse("another amount", warns(400.0, row(-500.0, "stripe-refund-re_1")))
        assertFalse("typed here, cash", warns(500.0, row(-500.0)))
        assertFalse("the payment itself", warns(500.0, row(500.0, "stripe-pi_1")))
        assertFalse("eight days ago", warns(500.0, row(-500.0, "stripe-refund-re_1", at = now - 8 * day)))
    }
}
