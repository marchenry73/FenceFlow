package com.fenceestimator.app.data

/*
 * What a person does to a change order on this phone, put onto the order as it
 * is stored now. The window they did it in shows the order as it was when they
 * opened it, and a sync can bring a signature or a new price in between.
 */

/** The customer's signature stands on this order, so its words are theirs too. */
internal val ChangeOrder.wordsAreSigned: Boolean get() = isSigned || signedAt != null

/**
 * This order with what was typed over [opened], the copy the window showed.
 *
 * Feet, charge and materials are one agreement: touched here, all three are
 * what was typed; untouched, all three stay as they are now. Only new terms
 * take the signature off.
 *
 * The text goes by itself until the customer has signed: what they signed for
 * is the words too. The server has put other words back under the same
 * signature since r121, so typed here they showed until the next sync and then
 * went, unsaid. They change together with new terms and a new signature.
 */
internal fun ChangeOrder.withTerms(
    opened: ChangeOrder,
    description: String,
    additionalFeet: Double,
    additionalCost: Double,
    materialCost: Double,
    at: Long = System.currentTimeMillis()
): ChangeOrder {
    val typedTerms = additionalCost != opened.additionalCost ||
        additionalFeet != opened.additionalFeet ||
        materialCost != opened.materialCost
    val edited = if (description == opened.description) this else copy(description = description)
    // The same terms typed here and brought by a sync: whoever signed, signed these.
    val sameAsNow = additionalCost == this.additionalCost &&
        additionalFeet == this.additionalFeet &&
        materialCost == this.materialCost
    if (!typedTerms || sameAsNow) return if (wordsAreSigned) this else edited
    return edited.copy(
        additionalFeet = additionalFeet,
        additionalCost = additionalCost,
        materialCost = materialCost,
        signatureImagePath = null,
        signatureStoragePath = null,
        signedAt = null,
        // Says out loud that this phone cleared it, so the push sends the clear
        // instead of leaving the field out and the pull putting the old
        // signature back. Only when there was one to clear.
        signatureClearedAt = if (signedAt != null || signatureStoragePath != null) at else signatureClearedAt
    )
}

/**
 * This order signed by the customer, who was shown [shown]: the signature and
 * the terms it stands for go in together. The stored file of an earlier
 * signature goes, or the new one would never be sent (JobFileUploader sends one
 * only where there is no stored file yet).
 */
internal fun ChangeOrder.signedFor(
    shown: ChangeOrder,
    signaturePath: String,
    at: Long = System.currentTimeMillis()
): ChangeOrder = copy(
    description = shown.description,
    additionalFeet = shown.additionalFeet,
    additionalCost = shown.additionalCost,
    materialCost = shown.materialCost,
    signatureImagePath = signaturePath,
    signatureStoragePath = null,
    signedAt = at
)
