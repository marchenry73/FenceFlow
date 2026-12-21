package com.fenceestimator.app.ui.crew

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Looper
import androidx.core.content.ContextCompat
import com.fenceestimator.app.cloud.CLOCK_LOCATION_COLUMNS_LIVE
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * The phone's place at one Clock In or Clock Out: ONE reading, in the
 * foreground, then the listener is gone. No background location, nothing
 * between punches. Android's own LocationManager, so no new library.
 *
 * Not unit-tested (it is the Android call); the rules around it are
 * [ClockLocation], which is.
 */
object PhoneLocation {

    /** How long a punch waits for a fresh reading before it saves without one. */
    private const val WAIT_MS = 10_000L

    val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

    fun granted(context: Context): Boolean = PERMISSIONS.any {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences("clock_location", Context.MODE_PRIVATE)

    /** This phone has shown the notice and let Android ask once. */
    fun askedBefore(context: Context): Boolean = prefs(context).getBoolean("asked", false)

    fun markAsked(context: Context) {
        prefs(context).edit().putBoolean("asked", true).apply()
    }

    /**
     * What this tap saw, or null when it is not asked at all (the company has
     * it off, or the cloud cannot take it yet). Never throws: a failure is
     * "unavailable", and the punch is saved either way.
     */
    suspend fun punch(context: Context, companyRecords: Boolean?): ClockLocation.Punch? {
        if (!ClockLocation.shouldAsk(companyRecords, CLOCK_LOCATION_COLUMNS_LIVE)) return null
        val at = System.currentTimeMillis()
        if (!granted(context)) return ClockLocation.Punch(at, null, refused = true)
        // Each on its own: a fresh reading that throws must not take the
        // last-known one with it.
        val fix = quietly { fresh(context) } ?: quietly { lastKnown(context, at) }
        return ClockLocation.Punch(at, fix, refused = false)
    }

    /** Null for any failure but a cancellation, which stays one. */
    private inline fun <T> quietly(read: () -> T?): T? = try {
        read()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    private fun manager(context: Context): LocationManager? =
        context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

    private fun precise(context: Context): Boolean = ContextCompat.checkSelfPermission(
        context, Manifest.permission.ACCESS_FINE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED

    private fun providers(context: Context, lm: LocationManager): List<String> {
        val on = { p: String -> runCatching { lm.isProviderEnabled(p) }.getOrDefault(false) }
        return ClockLocation.providersToAsk(
            precise(context), on(LocationManager.GPS_PROVIDER), on(LocationManager.NETWORK_PROVIDER)
        )
    }

    private fun Location.toFix() = ClockLocation.Fix(
        latitude, longitude, if (hasAccuracy()) accuracy.toDouble() else null
    )

    /**
     * Every provider this phone may ask ([ClockLocation.providersToAsk]), at
     * once: the first reading sure enough ends the wait, else the surest one
     * that came within it.
     */
    private suspend fun fresh(context: Context): ClockLocation.Fix? {
        val lm = manager(context) ?: return null
        var best: ClockLocation.Fix? = null
        withTimeoutOrNull(WAIT_MS) {
            providers(context, lm)
                .map { p -> flow { emit(quietly { one(context, lm, p) }) } }
                .merge()
                .filterNotNull()
                .firstOrNull { fix ->
                    best = ClockLocation.better(best, fix)
                    ClockLocation.goodEnough(fix)
                }
        }
        return best
    }

    @SuppressLint("MissingPermission") // granted() is checked by the only caller
    private suspend fun one(context: Context, lm: LocationManager, provider: String): ClockLocation.Fix? {
        return suspendCancellableCoroutine { cont ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val cancel = CancellationSignal()
                cont.invokeOnCancellation { cancel.cancel() }
                lm.getCurrentLocation(provider, cancel, ContextCompat.getMainExecutor(context)) { loc ->
                    if (cont.isActive) cont.resume(loc?.toFix())
                }
            } else {
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) {
                        lm.removeUpdates(this)
                        if (cont.isActive) cont.resume(location.toFix())
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                    override fun onProviderEnabled(provider: String) = Unit
                    override fun onProviderDisabled(provider: String) = Unit
                }
                cont.invokeOnCancellation { lm.removeUpdates(listener) }
                @Suppress("DEPRECATION")
                lm.requestSingleUpdate(provider, listener, Looper.getMainLooper())
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun lastKnown(context: Context, tappedAt: Long): ClockLocation.Fix? {
        val lm = manager(context) ?: return null
        return listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            .mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .filter { ClockLocation.recentEnough(it.time, tappedAt) }
            .maxByOrNull { it.time }
            ?.toFix()
    }
}
