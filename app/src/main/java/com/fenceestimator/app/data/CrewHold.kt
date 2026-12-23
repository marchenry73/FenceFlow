package com.fenceestimator.app.data

/**
 * Why a job was stopped, and whether the customer was told about THAT stop.
 *
 * "Customer told" is what an argument about a delayed job later turns on, so
 * it must be about the reason on screen. An owner's or manager's phone that
 * emptied the reason never cleared the stamp in the cloud (a null is left out
 * of its push), the next pull handed it back, and the next stop on the same
 * job opened as "customer told" on the day of the one before it.
 */

/**
 * When the customer was told about the stop that is written now, or null.
 * A stamp from before the reason was written is about an earlier stop. The
 * office reads the same rule (website/js/lib/crew-hold.mjs, crewHoldShown).
 */
fun Job.customerToldAboutHoldAt(): Long? {
    val told = customerNotifiedAt ?: return null
    if (blockedReason.isBlank()) return null
    val since = blockedAt ?: return told
    return told.takeIf { it >= since }
}

/**
 * This job with the customer told at [now]. Never earlier than the stop
 * itself, which another phone's clock may have stamped a little ahead of this
 * one: such a stamp would read as being about an earlier stop.
 */
fun Job.withCustomerToldAboutHold(now: Long): Job = copy(customerNotifiedAt = maxOf(now, blockedAt ?: now))

/**
 * This job with [text] as the reason it stopped. The day is stamped the first
 * time a reason is written and cleared when the reason is removed, so the date
 * always means something; a reason written where there was none is a new stop,
 * which nobody has been told about yet.
 */
fun Job.withBlockedReason(text: String, now: Long): Job = copy(
    blockedReason = text,
    blockedAt = if (text.isBlank()) null else blockedAt ?: now,
    customerNotifiedAt = if (text.isBlank() || blockedReason.isBlank()) null else customerNotifiedAt
)
