package com.fenceestimator.app.data

/**
 * This job signed by the customer, for [total] over [feet]: the drawing, the
 * moment and the price go in together.
 *
 * The stored file of an earlier signature goes with them. JobFileUploader
 * sends a signature only where there is no stored file yet, and the pull kept
 * whatever path the cloud held, so a customer who signed again after a price
 * change kept her OLD drawing in the cloud, on every other phone and on this
 * one after a reinstall, under the new date and price. ChangeOrder.signedFor
 * does the same for change orders.
 *
 * A zero [total] (totals not loaded yet) freezes no accepted price: the one
 * standing stays.
 */
internal fun Job.signedWith(drawing: String, total: Double, feet: Float, at: Long = System.currentTimeMillis()): Job =
    copy(
        signatureImagePath = drawing,
        signatureStoragePath = null,
        signedAt = at,
        signedContractTotal = total,
        signedLinearFeet = feet,
        acceptedTotal = total.takeIf { it > 0.005 } ?: acceptedTotal
    )

/**
 * This phone holds a drawing it has not uploaded yet, for the signature the
 * cloud also holds (the same moment, or the cloud has none). Any path the
 * cloud has then belongs to an earlier drawing: taking it would stop the new
 * one from ever going up (see [signedWith]).
 */
internal fun Job.awaitsItsOwnUpload(cloudSignedAt: Long?): Boolean =
    signatureImagePath != null && signatureStoragePath == null &&
        (cloudSignedAt == null || cloudSignedAt == signedAt)
