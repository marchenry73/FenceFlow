package com.fenceestimator.app.cloud

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * A change order signed in the cloud (the customer's quote link, another
 * phone) keeps the terms it was signed for when a phone that has not pulled
 * the signature yet pushes its older, unsigned copy: $400 signed must never
 * go up as $650 under that signature. The phone's half of r121.
 */
class SignedChangeOrderTermsTest {

    private val company = "11111111-1111-1111-1111-111111111111"
    private val job = "22222222-2222-2222-2222-222222222222"
    private val id = "33333333-3333-3333-3333-333333333333"

    private fun row(syncId: String = id, cost: Double = 650.0, signedAt: String? = null, accepted: Boolean? = null) =
        CloudChangeOrder(
            company, syncId, job, "extra 60 ft", 60.0, cost, 300.0, signedAt,
            inAcceptedTotal = accepted
        )

    private val signedThere = CloudSignedTerms(id, "extra 40 ft", 40.0, 400.0, 200.0)

    @Test
    fun `an order unsigned here but signed in the cloud goes up with the signed terms`() {
        val sent = keepSignedTerms(listOf(row()), listOf(signedThere), clearing = emptySet()).single()
        assertEquals("extra 40 ft", sent.description)
        assertEquals(40.0, sent.additionalFeet, 0.0)
        assertEquals(400.0, sent.additionalCost, 0.0)
        assertEquals(200.0, sent.materialCost, 0.0)
        // Still unsigned in the body: signed_at stays out, the cloud's stands.
        assertEquals(null, sent.signedAt)
    }

    @Test
    fun `the acceptance mark still goes up with the signed terms`() {
        val sent = keepSignedTerms(listOf(row(accepted = true)), listOf(signedThere), emptySet()).single()
        assertEquals(true, sent.inAcceptedTotal)
        assertEquals(400.0, sent.additionalCost, 0.0)
    }

    @Test
    fun `an order the cloud does not hold signed goes as it is`() {
        val other = row(syncId = "44444444-4444-4444-4444-444444444444")
        assertEquals(listOf(other), keepSignedTerms(listOf(other), listOf(signedThere), emptySet()))
        assertEquals(listOf(row()), keepSignedTerms(listOf(row()), emptyList(), emptySet()))
    }

    @Test
    fun `an order signed here keeps its own terms`() {
        val mine = row(signedAt = "2026-12-19T20:00:00Z")
        assertEquals(listOf(mine), keepSignedTerms(listOf(mine), listOf(signedThere), emptySet()))
    }

    /**
     * Edited here after it was signed: the phone voided the signature on
     * purpose, and the clear request carries its new terms with signed_at
     * null. Rewriting those would undo the edit.
     */
    @Test
    fun `an order whose signature this phone voided keeps its new terms`() {
        val edited = row()
        assertEquals(listOf(edited), keepSignedTerms(listOf(edited), listOf(signedThere), setOf(id)))
        val clear = changeOrderSignatureClearRows(listOf(edited), setOf(id)).single().single()
        assertEquals(JsonPrimitive(650.0), clear["additional_cost"])
        assertEquals(JsonNull, clear["signed_at"])
    }

    /**
     * This phone holds an older signature (pulled 1 Dec, $400) and edits only
     * the wording while away. Meanwhile the order was revised and the customer
     * signed again elsewhere ($650, 10 Dec). Sent as it stood, the push put the
     * old date, the old drawing and the old price back over the newer
     * signature. The later signature stands, with its own terms and drawing.
     */
    @Test
    fun `an older signature held here never goes up over a newer one in the cloud`() {
        val old = row(cost = 400.0, signedAt = "2026-12-01T15:00:00Z").copy(signatureStoragePath = "c/j/change-order/old.png")
        val newer = CloudSignedTerms(
            id, "extra 60 ft, revised", 60.0, 650.0, 300.0,
            signedAt = "2026-12-10T18:30:00.123+00:00", signatureStoragePath = "c/j/change-order/web-new.png"
        )
        val sent = keepSignedTerms(listOf(old), listOf(newer), emptySet()).single()
        assertEquals("2026-12-10T18:30:00.123+00:00", sent.signedAt)
        assertEquals("c/j/change-order/web-new.png", sent.signatureStoragePath)
        assertEquals("extra 60 ft, revised", sent.description)
        assertEquals(650.0, sent.additionalCost, 0.0)
        assertEquals(300.0, sent.materialCost, 0.0)
    }

    @Test
    fun `a signature made here after the cloud's goes up as it is`() {
        val mine = row(signedAt = "2026-12-12T09:00:00Z").copy(signatureStoragePath = "c/j/change-order/mine.png")
        val earlier = CloudSignedTerms(
            id, "extra 40 ft", 40.0, 400.0, 200.0,
            signedAt = "2026-12-10T18:30:00Z", signatureStoragePath = "c/j/change-order/web-old.png"
        )
        assertEquals(listOf(mine), keepSignedTerms(listOf(mine), listOf(earlier), emptySet()))
        // The same moment (written with other digits) is the same signature.
        val same = earlier.copy(signedAt = "2026-12-12T09:00:00.000+00:00")
        assertEquals(listOf(mine), keepSignedTerms(listOf(mine), listOf(same), emptySet()))
    }

    @Test
    fun `a newer cloud signature whose drawing is not up yet keeps the date and terms, path left out`() {
        val old = row(cost = 400.0, signedAt = "2026-12-01T15:00:00Z").copy(signatureStoragePath = "c/j/change-order/old.png")
        val newer = CloudSignedTerms(id, "extra 60 ft", 60.0, 650.0, 300.0, signedAt = "2026-12-10T18:30:00Z")
        val sent = keepSignedTerms(listOf(old), listOf(newer), emptySet()).single()
        assertEquals("2026-12-10T18:30:00Z", sent.signedAt)
        // Never this phone's old drawing beside the new date; null is left out
        // of the body, so the cloud's (coming) path stands.
        assertEquals(null, sent.signatureStoragePath)
        assertEquals(650.0, sent.additionalCost, 0.0)
    }

    @Test
    fun `only the matching order of several is rewritten`() {
        val other = row(syncId = "44444444-4444-4444-4444-444444444444", cost = 900.0)
        val sent = keepSignedTerms(listOf(other, row()), listOf(signedThere), emptySet())
        assertEquals(900.0, sent[0].additionalCost, 0.0)
        assertEquals(400.0, sent[1].additionalCost, 0.0)
    }
}
