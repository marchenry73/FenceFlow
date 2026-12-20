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

    @Test
    fun `only the matching order of several is rewritten`() {
        val other = row(syncId = "44444444-4444-4444-4444-444444444444", cost = 900.0)
        val sent = keepSignedTerms(listOf(other, row()), listOf(signedThere), emptySet())
        assertEquals(900.0, sent[0].additionalCost, 0.0)
        assertEquals(400.0, sent[1].additionalCost, 0.0)
    }
}
