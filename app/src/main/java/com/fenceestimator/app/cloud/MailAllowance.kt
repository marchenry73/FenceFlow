package com.fenceestimator.app.cloud

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * HOW MANY SENDS ARE LEFT, as the office's Mail page says it
 * (dashboard.html refreshMailAllowance / paintMailAllowance), from
 * my_mail_allowance() (supabase_r24_my_mail_allowance.sql): the same rows that
 * refuse the next send.
 *
 * The provider in use is the one with sends on it, so the larger of the two
 * counts is what has been used. The hour is only named when it is the tighter
 * of the two, the only time it is the number that will stop the next send.
 */
data class MailAllowance(val dayLeft: Long, val dayCap: Long, val hourLeft: Long) {
    /** The hour runs out before the day does: say so. */
    val hourIsTighter: Boolean get() = hourLeft < dayLeft

    companion object {
        /**
         * Null for anything that is not the function's answer (no answer, an
         * error body, no day cap): no line is better than a wrong number.
         */
        fun from(answer: JsonElement?): MailAllowance? {
            val o = answer as? JsonObject ?: return null
            fun n(key: String): Long = ((o[key] as? JsonPrimitive)?.longOrNull ?: 0L).coerceAtLeast(0L)
            val dayCap = n("day_cap")
            if (dayCap <= 0L) return null
            val hourCap = n("hour_cap")
            val dayUsed = maxOf(n("resend_day"), n("smtp_day"))
            val hourUsed = maxOf(n("resend_hour"), n("smtp_hour"))
            return MailAllowance(
                dayLeft = (dayCap - dayUsed).coerceAtLeast(0L),
                dayCap = dayCap,
                hourLeft = (hourCap - hourUsed).coerceAtLeast(0L)
            )
        }
    }
}
