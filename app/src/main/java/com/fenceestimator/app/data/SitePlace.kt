package com.fenceestimator.app.data

import com.fenceestimator.app.ui.crew.ClockLocation

/** Where a job was on the map, and the address that was looked up for it. */
data class PlacedAddress(val address: String, val lat: Double, val lon: Double)

/** Placed on the map. 0/0 is the office's "looked for and not found", not a place at sea. */
val Job.hasPlace: Boolean get() = ClockLocation.isPlace(siteLat, siteLon)

fun Job.placedAddress(): PlacedAddress? = if (hasPlace) PlacedAddress(address, siteLat!!, siteLon!!) else null

/** Taken off the map ([withAddress]) or never found, and still at this very address. */
fun Job.waitsForPlace(at: String): Boolean = address == at && siteLat != null && !hasPlace

/**
 * May be looked up with nobody asking, when the job is merely opened. The
 * lookup's answer is an edit like any other and stamps the job newest, so not:
 * a finished job (an old one is paid by the date of its last edit), nor one
 * whose own edit has not gone up yet (the stamp would carry this phone's older
 * copy over what the office saved since; it is asked again after the sync).
 */
fun Job.mayBePlacedUnasked(): Boolean =
    address.isNotBlank() && waitsForPlace(address) && status != JobStatus.COMPLETED && !jobHoldsUnpushedEdit(this)

/**
 * The job with its address typed over.
 *
 * The place on the map was looked up from the address once and kept, so a job
 * corrected from Oak St to Oak Ave went on showing the old house to trace, and
 * clock-ins were measured from it. A different address takes the place away;
 * typing [was]'s address again gives it back, since a box is saved on every
 * letter. Taken away is 0/0, never null: a null is not sent, and the cloud's
 * copy of the old place would come back with the next sync.
 */
fun Job.withAddress(text: String, was: PlacedAddress?): Job = when {
    siteLat == null -> copy(address = text)
    was != null && sameAddress(text, was.address) -> copy(address = text, siteLat = was.lat, siteLon = was.lon)
    sameAddress(text, address) -> copy(address = text)
    else -> copy(address = text, siteLat = 0.0, siteLon = 0.0)
}

/** Capitals, spaces and commas do not move a house. */
internal fun sameAddress(a: String, b: String): Boolean = addressKey(a) == addressKey(b)

private fun addressKey(address: String): String =
    address.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }.joinToString(" ")
