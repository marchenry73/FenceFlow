package com.fenceestimator.app.cloud

/**
 * HOW LONG A PAST-DUE COMPANY HAS LEFT, AND WHETHER TO SAY SO.
 *
 * `ServiceStatus.graceEndsAt` has been decoded off the wire since the field
 * was added and read by nothing. The owner of a company whose card has failed
 * carries on working normally, and then one morning the app stops: the gate is
 *
 *     c.subscription_status = 'past_due'
 *       and coalesce(c.grace_ends_at, c.subscription_ends_at,
 *                    '-infinity'::timestamptz) > now()
 *
 * (`supabase_access_gate_patch.sql`), and `stripe-webhook/index.ts:1499`
 * writes a seven-day `grace_ends_at` the moment it marks a card failed. So
 * there IS a date, the server sends it, and until now the only place anybody
 * was told was the Billing tab if they happened to open it.
 *
 * Pure, so the rule is held to a test rather than to a screenshot: no Android,
 * no clock of its own -- the caller passes `nowMs`.
 *
 * WHAT THIS DELIBERATELY DOES NOT COVER. The gate's `coalesce` falls back to
 * `subscription_ends_at` -- the date they have actually paid through -- when
 * `grace_ends_at` is null, and `my_service_status` returns the raw
 * `grace_ends_at` column rather than that effective date. A company past due
 * with no explicit grace but a future paid-through date therefore has a real
 * deadline this cannot see, and will be told nothing. Closing that means
 * sending the effective date from the RPC, which is a SQL change and the
 * owner's to apply. Half the cases warned is better than none, and saying
 * which half is better than implying it is all of them.
 */
object GraceNotice {

    /** Milliseconds in a day. */
    private const val DAY = 86_400_000L

    /**
     * Days left before access stops, or null when nothing should be said.
     *
     * Null for: no grace date, a date this build cannot parse, and a date
     * already past. The last one matters -- a company whose grace has expired
     * is refused by the gate and sees [ServiceBlocked] instead, so a banner
     * counting down to a date in the past would be contradicting the screen
     * it sits above.
     *
     * Rounds UP: 36 hours left is "2 days", not "1". Telling somebody they
     * have less time than they do is the safe direction for a deadline that
     * cuts off their business.
     */
    fun daysLeft(graceEndsAt: String?, nowMs: Long): Int? {
        val iso = graceEndsAt?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val endMs = runCatching { java.time.Instant.parse(iso).toEpochMilli() }
            .recoverCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }
            .getOrNull() ?: return null
        val remaining = endMs - nowMs
        if (remaining <= 0L) return null
        return ((remaining + DAY - 1L) / DAY).toInt()
    }

    /** Whether the banner should be shown at all for this status, at this moment. */
    fun shouldWarn(status: ServiceStatus?, nowMs: Long): Boolean {
        val s = status ?: return false
        // Only while access is still granted. Once it is not, the blocked
        // screen is the whole UI and a banner is noise on top of it.
        if (!s.allowed) return false
        return daysLeft(s.graceEndsAt, nowMs) != null
    }
}
