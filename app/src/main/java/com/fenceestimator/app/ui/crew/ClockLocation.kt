package com.fenceestimator.app.ui.crew

import com.fenceestimator.app.data.TimeEntry
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Location clock-in (owner, 20 Dec): the office knows each Clock In and Clock
 * Out happened at the job, without tracking anybody all day.
 *
 * One fix at each punch, in the foreground, nothing between them. The company
 * turns it on (owner or manager only; supabase_r122 enforces that), the radius
 * says how far from the job's map point still counts as "at the job". A
 * refused or missing fix never stops the punch: it is saved and marked.
 *
 * Pure rules only; the phone's location call is in the crew screen.
 */
object ClockLocation {

    /** The company's radius when it has not set one: 500 ft. */
    const val DEFAULT_RADIUS_FT = 500

    /** The radius the settings may hold (r122's check says the same). */
    const val MIN_RADIUS_FT = 100
    const val MAX_RADIUS_FT = 5280

    /** Values of [TimeEntry.clockInFix] / [TimeEntry.clockOutFix]. */
    const val FIX_OK = "ok"
    const val FIX_REFUSED = "refused"
    const val FIX_UNAVAILABLE = "unavailable"

    private const val EARTH_RADIUS_M = 6_371_008.8
    private const val FEET_PER_METRE = 1 / 0.3048

    /** One fix from the phone. */
    data class Fix(val lat: Double, val lng: Double, val accuracyM: Double?)

    /**
     * What the phone saw at one tap: when it was tapped, and the fix or why
     * there is none. Measured against a job only when written
     * ([stampFor]), so one reading can close a shift on one job and open
     * one on another, each against its own point.
     */
    data class Punch(val at: Long, val fix: Fix?, val refused: Boolean) {
        fun stampFor(siteLat: Double?, siteLng: Double?): Stamp = stamp(fix, refused, siteLat, siteLng)
    }

    /** What is stored for one punch. */
    data class Stamp(
        val lat: Double?,
        val lng: Double?,
        val accuracyM: Double?,
        val distanceFt: Int?,
        val fix: String
    )

    /**
     * Whether this punch asks the phone for its place at all. Off unless the
     * company turned it on AND this build may send the columns (the cloud half
     * is r122; see EntitySync.CLOCK_LOCATION_COLUMNS_LIVE). Off means no
     * request, no prompt, nothing stored.
     */
    fun shouldAsk(companyRecords: Boolean?, columnsLive: Boolean): Boolean =
        columnsLive && companyRecords == true

    /**
     * Who may turn it on or off or move the radius: the owner and a manager
     * (owner, 20 Dec 21:15). Everyone else sees the switch, greyed. r122's
     * trigger holds the same rule on the server.
     */
    fun mayChangeSetting(role: com.fenceestimator.app.cloud.UserRole?, guestDemo: Boolean): Boolean =
        !guestDemo && (role == com.fenceestimator.app.cloud.UserRole.OWNER ||
            role == com.fenceestimator.app.cloud.UserRole.MANAGER)

    /** What a Clock In / Clock Out tap does first. */
    enum class BeforePunch { PUNCH, EXPLAIN_THEN_ASK }

    /**
     * Say what is recorded, then let Android ask, the first time only: when
     * the company records it, this phone has no permission yet, and has not
     * asked before (a second "no" would be Android refusing without a word).
     * Every other tap punches at once; without permission it saves "refused".
     */
    fun beforePunch(asks: Boolean, granted: Boolean, askedBefore: Boolean): BeforePunch =
        if (asks && !granted && !askedBefore) BeforePunch.EXPLAIN_THEN_ASK else BeforePunch.PUNCH

    /** Android's two providers, by the names LocationManager gives them. */
    const val GPS = "gps"
    const val NETWORK = "network"

    /** A reading this sure (metres) is taken at once; a rougher one waits for a better. */
    const val GOOD_ACCURACY_M = 100.0

    /** A last-known reading this long before the tap may stand in for a fresh one. */
    const val RECENT_MS = 2 * 60_000L

    /**
     * Which providers one punch asks, both at once. GPS only with the precise
     * permission: somebody who answered Android's prompt with "Approximate"
     * holds the coarse one alone, and asking GPS then throws, which read as
     * "no location" on every punch of a person who had said yes. The network
     * is asked beside GPS, not instead of it: indoors or in the truck GPS has
     * no sky and the whole wait ended in "no location".
     */
    fun providersToAsk(precise: Boolean, gpsOn: Boolean, networkOn: Boolean): List<String> =
        listOfNotNull(GPS.takeIf { precise && gpsOn }, NETWORK.takeIf { networkOn })

    /** The surer of two readings (the smaller accuracy; one without a figure loses). */
    fun better(a: Fix?, b: Fix?): Fix? = when {
        a == null -> b
        b == null -> a
        (b.accuracyM ?: Double.MAX_VALUE) < (a.accuracyM ?: Double.MAX_VALUE) -> b
        else -> a
    }

    /** Sure enough to stop waiting for another provider. */
    fun goodEnough(fix: Fix): Boolean = fix.accuracyM != null && fix.accuracyM <= GOOD_ACCURACY_M

    /**
     * May a last-known reading taken at [fixTime] stand in for a punch tapped
     * at [tappedAt]? Up to [RECENT_MS] before the tap, or any time since it:
     * one that arrived during the wait is the freshest there is (it used to
     * be thrown away as "from the future").
     */
    fun recentEnough(fixTime: Long, tappedAt: Long): Boolean = fixTime >= tappedAt - RECENT_MS

    /** The radius to judge by: the company's, held to the allowed range. */
    fun radiusFt(companyRadius: Int?): Int =
        companyRadius?.coerceIn(MIN_RADIUS_FT, MAX_RADIUS_FT) ?: DEFAULT_RADIUS_FT

    /** Is this a real place on Earth (not the 0/0 "not found" mark the office writes)? */
    fun isPlace(lat: Double?, lng: Double?): Boolean =
        lat != null && lng != null && !lat.isNaN() && !lng.isNaN() &&
            lat in -90.0..90.0 && lng in -180.0..180.0 &&
            !(lat == 0.0 && lng == 0.0)

    /** Great-circle distance in feet. */
    fun distanceFt(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val p1 = Math.toRadians(lat1)
        val p2 = Math.toRadians(lat2)
        val dp = p2 - p1
        val dl = Math.toRadians(lng2 - lng1)
        val h = sin(dp / 2) * sin(dp / 2) + cos(p1) * cos(p2) * sin(dl / 2) * sin(dl / 2)
        return 2 * EARTH_RADIUS_M * asin(min(1.0, sqrt(h))) * FEET_PER_METRE
    }

    /**
     * The stamp for one punch. [fix] null with [refused] true is "refused",
     * null otherwise "unavailable". Distance only when both the fix and the
     * job's map point are real places.
     */
    fun stamp(fix: Fix?, refused: Boolean, siteLat: Double?, siteLng: Double?): Stamp {
        if (fix == null || !isPlace(fix.lat, fix.lng)) {
            return Stamp(null, null, null, null, if (refused) FIX_REFUSED else FIX_UNAVAILABLE)
        }
        val distance = if (isPlace(siteLat, siteLng)) {
            distanceFt(fix.lat, fix.lng, siteLat!!, siteLng!!).roundToInt()
        } else null
        val accuracy = fix.accuracyM?.takeIf { !it.isNaN() && it >= 0 }
        return Stamp(fix.lat, fix.lng, accuracy, distance, FIX_OK)
    }

    fun TimeEntry.withClockIn(s: Stamp): TimeEntry = copy(
        clockInLat = s.lat, clockInLng = s.lng, clockInAccuracyM = s.accuracyM,
        clockInDistanceFt = s.distanceFt, clockInFix = s.fix
    )

    fun TimeEntry.withClockOut(s: Stamp): TimeEntry = copy(
        clockOutLat = s.lat, clockOutLng = s.lng, clockOutAccuracyM = s.accuracyM,
        clockOutDistanceFt = s.distanceFt, clockOutFix = s.fix
    )

    /** What the office is told about one punch. */
    enum class Verdict { NOT_RECORDED, NO_LOCATION, NO_JOB_POINT, AT_JOB, AWAY }

    data class Reading(
        val verdict: Verdict,
        /** Feet from the job, when known. */
        val distanceFt: Int?,
        /** The fix is coarser than the radius, so "away" or "at" is a rough call. */
        val rough: Boolean,
        val lat: Double?,
        val lng: Double?
    )

    /**
     * How one punch reads. The stored distance is used when there is one; a
     * shift stamped before the job had a map point is measured now from the
     * point it has since (both are the same job's point).
     */
    fun read(
        fixCode: String?,
        lat: Double?,
        lng: Double?,
        accuracyM: Double?,
        storedDistanceFt: Int?,
        siteLat: Double?,
        siteLng: Double?,
        radiusFt: Int
    ): Reading {
        if (fixCode == null) return Reading(Verdict.NOT_RECORDED, null, false, null, null)
        if (fixCode != FIX_OK || !isPlace(lat, lng)) {
            return Reading(Verdict.NO_LOCATION, null, false, null, null)
        }
        val distance = storedDistanceFt
            ?: if (isPlace(siteLat, siteLng)) distanceFt(lat!!, lng!!, siteLat!!, siteLng!!).roundToInt() else null
        if (distance == null) return Reading(Verdict.NO_JOB_POINT, null, false, lat, lng)
        val rough = accuracyM != null && accuracyM * FEET_PER_METRE > radiusFt
        val verdict = if (distance > radiusFt) Verdict.AWAY else Verdict.AT_JOB
        return Reading(verdict, distance, rough, lat, lng)
    }

    fun readClockIn(e: TimeEntry, siteLat: Double?, siteLng: Double?, radiusFt: Int): Reading =
        read(e.clockInFix, e.clockInLat, e.clockInLng, e.clockInAccuracyM, e.clockInDistanceFt, siteLat, siteLng, radiusFt)

    fun readClockOut(e: TimeEntry, siteLat: Double?, siteLng: Double?, radiusFt: Int): Reading =
        read(e.clockOutFix, e.clockOutLat, e.clockOutLng, e.clockOutAccuracyM, e.clockOutDistanceFt, siteLat, siteLng, radiusFt)

    /** A map link for the office to open; the place itself, no address sent anywhere. */
    fun mapLink(lat: Double, lng: Double): String =
        "https://www.google.com/maps/search/?api=1&query=" +
            String.format(java.util.Locale.ROOT, "%.6f,%.6f", lat, lng)
}
