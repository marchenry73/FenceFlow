package com.fenceestimator.app.ui.admin

import com.fenceestimator.app.cloud.AdminRepository.Company
import com.fenceestimator.app.cloud.AdminRepository.Drift
import com.fenceestimator.app.cloud.AdminRepository.ErrorGroup
import com.fenceestimator.app.cloud.AdminRepository.Health
import com.fenceestimator.app.cloud.AdminRepository.Release
import java.time.Duration
import java.time.Instant

/** One thing somebody has to act on, and the admin tab it is dealt with on. */
data class AdminNeed(val title: String, val why: String, val tab: String, val urgent: Boolean)

/**
 * What needs the admin, worst first: the same list, by the same rules and in
 * the same order, as "Needs you" on the website's Overview (attentionItems in
 * admin.html).
 *
 * [errors] and [drift] are null when that read FAILED. That is a line of its
 * own rather than silence, because an empty list here is drawn as "Nothing
 * needs you", which is a claim about the business.
 *
 * Test companies and the admin's own are left out: nobody has to chase either.
 * [testCompanyIds] null means that read failed, which is said too.
 */
fun adminNeeds(
    companies: List<Company>,
    errors: List<ErrorGroup>?,
    drift: List<Drift>?,
    currentVersion: String?,
    ownCompanyId: String?,
    testCompanyIds: Set<String>?,
    now: Instant,
): List<AdminNeed> {
    val out = mutableListOf<Pair<Int, AdminNeed>>()
    for (c in companies) {
        if (c.suspended || c.id == ownCompanyId || testCompanyIds?.contains(c.id) == true) continue
        val trialEnd = TrialExtension.parse(c.trialEndsAt)
        val invitedDays = TrialExtension.parse(c.invitedAt)?.let { Duration.between(it, now).toDays() }
        fun add(rank: Int, why: String, urgent: Boolean = false) {
            out += rank to AdminNeed(c.name.ifBlank { "(unnamed)" }, why, "Companies", urgent)
        }
        when {
            c.subscriptionStatus == "past_due" -> add(
                0,
                "Payment is late." + (TrialExtension.parse(c.graceEndsAt)
                    ?.let { " The grace period ends ${TrialExtension.formatDate(it)}." } ?: ""),
                urgent = true
            )
            c.joinedAt == null ->
                if (invitedDays != null && invitedDays >= 3) {
                    add(3, "Invited $invitedDays days ago and has not joined.")
                }
            c.subscriptionStatus == "trialing" && trialEnd != null ->
                if (!trialEnd.isAfter(now)) {
                    add(1, "The trial ended ${TrialExtension.formatDate(trialEnd)}.", urgent = true)
                } else if (!trialEnd.isAfter(now.plus(Duration.ofDays(7)))) {
                    add(2, "The trial ends ${TrialExtension.formatDate(trialEnd)}.")
                }
            c.subscriptionStatus == "active" && c.health == Health.DORMANT ->
                add(4, "A customer, but nobody has opened the app in 30 days.")
        }
    }
    if (testCompanyIds == null && out.isNotEmpty()) {
        out += 6 to AdminNeed("Practice companies", "Could not be told apart, so some above may be practice.", "Companies", false)
    }
    val live = errors?.count { adminErrorIsLive(it, currentVersion) }
    if (live == null) {
        out += 1 to AdminNeed("Errors", "Could not be read.", "Errors", true)
    } else if (live > 0) {
        out += 1 to AdminNeed(
            "Errors",
            if (currentVersion == null) "$live not handled yet."
            else "$live not handled yet, still happening on the current version.",
            "Errors", true
        )
    }
    val unseen = drift?.count { it.seenAt == null }
    if (unseen == null) {
        out += 5 to AdminNeed("Pricing drift", "Could not be read.", "Drift", true)
    } else if (unseen > 0) {
        out += 5 to AdminNeed(
            "Pricing drift", "$unseen where the office and the phone gave different prices.", "Drift", false
        )
    }
    return out.sortedBy { it.first }.map { it.second }
}

/** The newest release somebody can have today, not one scheduled for later. */
fun currentVersion(releases: List<Release>, now: Instant): String? =
    releases.filter { TrialExtension.parse(it.availableFrom)?.isAfter(now) != true }
        .maxByOrNull { it.versionCode }?.versionName?.ifBlank { null }

/** Not handled yet, and the current build, a newer one, or the office website
 *  still has it. With no release to compare with, every unhandled one counts. */
fun adminErrorIsLive(e: ErrorGroup, currentVersion: String?): Boolean =
    e.anyUnseen && (e.isOffice || currentVersion == null || atLeast(e.latestVersion, currentVersion))

/** Version names end in the build number: "1.1374". */
internal fun atLeast(version: String?, current: String): Boolean {
    fun build(v: String?) = v?.trim()?.takeLastWhile { it.isDigit() }?.toLongOrNull()
    val a = build(version) ?: return false
    return a >= (build(current) ?: return version == current)
}

/** Where an invitation goes, or blank when there is no address to send one to. */
fun Company.inviteAddress(): String = email.ifBlank { billingEmail.orEmpty() }.trim()

/** Giving trial time PUTS a company on a trial. One that is paying, or late,
 *  would stop being a customer and be locked out when the days ran out. */
fun Company.canExtendTrial(): Boolean = subscriptionStatus != "active" && subscriptionStatus != "past_due"
