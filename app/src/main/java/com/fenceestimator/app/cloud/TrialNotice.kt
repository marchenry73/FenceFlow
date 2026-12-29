package com.fenceestimator.app.cloud

/**
 * WHAT THE BANNER UNDER THE TOP BAR SAYS ABOUT THE FREE TIME, IF ANYTHING.
 *
 * A company that signs itself up is 'pending' with 30 free days (r75); the
 * banner asked for 'trialing' only, so the free month ended with no word on
 * the phone (and, until r138, no number from the server either). Its words
 * were also hard-coded English, and day 1 read "ends today".
 *
 * Mirrors showServiceBanner() in website/dashboard.html: a subscriber is told
 * when the plan starts (a charge, not a lockout); a company with no plan is
 * told when its free time ends, here from three days out (the phone's own
 * choice since the banner was added; the office says it from seven).
 * Pure: the caller draws it.
 */
object TrialNotice {

    enum class Kind { PLAN_STARTS, FREE_TIME_ENDS }

    data class Notice(val kind: Kind, val days: Int)

    /** Statuses whose free time runs out by itself when nobody picks a plan. */
    private val FREE_TIME = setOf("trialing", "pending")

    fun of(status: ServiceStatus?): Notice? {
        val s = status ?: return null
        val days = s.trialDaysLeft ?: return null
        // Refused: the blocked screen is the whole UI, a banner above it is noise.
        if (!s.allowed || days < 0) return null
        if (s.subscribed) return if (days <= 7) Notice(Kind.PLAN_STARTS, days) else null
        if (s.subscriptionStatus in FREE_TIME && days <= 3) return Notice(Kind.FREE_TIME_ENDS, days)
        return null
    }
}
