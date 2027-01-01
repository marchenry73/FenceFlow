package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.PaymentRecord

/**
 * True when Stripe or Square has booked this same refund in the last week
 * (record-payment.ts): a row of its own (`stripe-refund-...`,
 * `square-refund-...`), or its refund number put as the reference on a row
 * typed here first. A refund typed here has no reference.
 *
 * Not in JobMoney.kt: it only warns, and that file is pinned by the tests that
 * compare what a customer is charged.
 */
fun refundAlreadyBooked(
    ledger: List<PaymentRecord>,
    amount: Double,
    now: Long = System.currentTimeMillis(),
): Boolean = amount > 0.0 && ledger.any { row ->
    row.isRefund && kotlin.math.abs(row.amount + amount) < 0.005 &&
        now - row.receivedAt < 7L * 24 * 60 * 60 * 1000 &&
        (row.reference.isNotBlank() || row.syncId.startsWith("stripe-refund-") ||
            row.syncId.startsWith("square-refund-"))
}
