package com.fenceestimator.app.data

import com.fenceestimator.app.cloud.CloudChangeOrder
import com.fenceestimator.app.cloud.changeOrderFromCloud
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A change order's window shows the order as it was when it was opened. Saving
 * wrote that whole copy back: a signature or a price that a sync had brought in
 * the meantime was gone, and new terms could end up beside the old signature,
 * because this phone did not know there was one to take off.
 */
class ChangeOrderEditsTest {

    private fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")

    private val opened = ChangeOrder(
        id = 5, syncId = "o", jobId = 9, description = "Extra 40 ft", additionalFeet = 40.0,
        additionalCost = 900.0, materialCost = 300.0, createdAt = 1
    )
    /** What a sync brought while the window was open: signed on a crew phone. */
    private val signedMeanwhile = opened.copy(
        signatureImagePath = "/crew.png", signatureStoragePath = "co/job/change-order/crew.png", signedAt = 50,
        inAcceptedTotal = true
    )

    /**
     * The new words used to go in beside the signature here. Since r121 the
     * server puts the signed words back at the next sync, so they were lost
     * all the same, only later and unsaid.
     */
    @Test
    fun `a signature that arrived while only the text was edited stays, with the words it was given for`() {
        val saved = signedMeanwhile.withTerms(opened, "Extra 40 ft at the back", 40.0, 900.0, 300.0, at = 99)
        assertEquals(signedMeanwhile, saved)
        // The drawing may not have reached this phone: the date is the signature (r121's test).
        val noPicture = signedMeanwhile.copy(signatureImagePath = null)
        assertEquals(noPicture, noPicture.withTerms(opened, "Other words", 40.0, 900.0, 300.0))
    }

    @Test
    fun `signed words change together with new terms, and unsigned ones by themselves`() {
        val saved = signedMeanwhile.withTerms(signedMeanwhile, "Extra 60 ft", 60.0, 1300.0, 300.0, at = 99)
        assertEquals("Extra 60 ft", saved.description)
        assertFalse(saved.wordsAreSigned)
        assertEquals("Extra forty", opened.withTerms(opened, "Extra forty", 40.0, 900.0, 300.0).description)
        val window = File("src/main/java/com/fenceestimator/app/ui/jobs/JobDetailMoneySections.kt").readText()
        assertTrue("the window says so and does not take the words", "enabled = !wordsSigned," in window && "R.string.jd_words_are_signed" in window)
        val r121 = listOf(File("../supabase_r121_signed_change_order_keeps_its_terms.sql"), File("supabase_r121_signed_change_order_keeps_its_terms.sql"))
            .first { it.isFile }.readText()
        assertTrue("new.description     := old.description;" in r121)
    }

    @Test
    fun `new terms take off a signature this phone learned of only meanwhile, and say so to the server`() {
        val saved = signedMeanwhile.withTerms(opened, opened.description, 40.0, 3400.0, 300.0, at = 99)
        assertEquals(3400.0, saved.additionalCost, 0.0)
        assertFalse(saved.isSigned)
        assertNull(saved.signedAt)
        assertNull(saved.signatureStoragePath)
        assertEquals("without this the server keeps the old signature", 99L, saved.signatureClearedAt)
        assertTrue("an accepted price stays marked", saved.inAcceptedTotal)
    }

    @Test
    fun `a price changed elsewhere meanwhile is not put back by an edit of the text`() {
        val repriced = opened.copy(additionalCost = 400.0, materialCost = 100.0)
        val saved = repriced.withTerms(opened, "Typo put right", 40.0, 900.0, 300.0)
        assertEquals(400.0, saved.additionalCost, 0.0)
        assertEquals(100.0, saved.materialCost, 0.0)
        assertEquals("Typo put right", saved.description)
    }

    /** Feet, charge and materials are one agreement: never half from here and half from there. */
    @Test
    fun `money typed here goes in whole`() {
        val repriced = opened.copy(additionalCost = 400.0, materialCost = 100.0, description = "Their text")
        val saved = repriced.withTerms(opened, opened.description, 40.0, 900.0, 600.0)
        assertEquals(900.0, saved.additionalCost, 0.0)
        assertEquals(600.0, saved.materialCost, 0.0)
        assertEquals("Their text", saved.description)
    }

    @Test
    fun `the same new price typed here and signed elsewhere keeps the signature`() {
        val signedAtNewPrice = signedMeanwhile.copy(additionalCost = 1200.0)
        assertEquals(signedAtNewPrice, signedAtNewPrice.withTerms(opened, opened.description, 40.0, 1200.0, 300.0))
    }

    @Test
    fun `with nothing in between, terms clear the signature and text does not`() {
        val signed = opened.copy(signatureImagePath = "/a.png", signatureStoragePath = "co/a.png", signedAt = 7)
        val repriced = signed.withTerms(signed, signed.description, 40.0, 1000.0, 300.0, at = 99)
        assertFalse(repriced.isSigned)
        assertEquals(99L, repriced.signatureClearedAt)
        assertEquals("other words do not clear it, and do not go in under it", signed, signed.withTerms(signed, "x", 40.0, 900.0, 300.0))
        assertNull("nothing to clear", opened.withTerms(opened, "x", 40.0, 1000.0, 300.0).signatureClearedAt)
    }

    @Test
    fun `the customer's signature stands beside the terms they were shown`() {
        val now = signedMeanwhile.copy(additionalCost = 3400.0, description = "More work")
        val signed = now.signedFor(opened, "/new.png", at = 99)
        assertEquals(900.0, signed.additionalCost, 0.0)
        assertEquals("Extra 40 ft", signed.description)
        assertEquals("/new.png", signed.signatureImagePath)
        assertEquals(99L, signed.signedAt)
        assertNull("the old file is not the proof of this one, and would stop the new one going up", signed.signatureStoragePath)
        assertTrue(signed.inAcceptedTotal)
    }

    private val row = CloudChangeOrder(
        companyId = "co", syncId = "o", jobSyncId = "job", description = "Extra 40 ft",
        additionalFeet = 40.0, additionalCost = 1200.0, materialCost = 300.0
    )

    @Test
    fun `the fetch leaves an order changed here alone and takes a new price otherwise`() {
        assertNull(changeOrderFromCloud(opened.copy(pendingPush = true), row, seesCosts = true))
        assertNull(changeOrderFromCloud(opened.copy(signatureClearedAt = 9), row, seesCosts = true))
        assertEquals(1200.0, changeOrderFromCloud(opened, row, seesCosts = true)!!.additionalCost, 0.0)
        assertNull("a crew phone gets no costs, so nothing changed", changeOrderFromCloud(opened, row, seesCosts = false))
    }

    /** Read from the source: Room does not run in these tests. */
    @Test
    fun `every one of these goes onto the stored row, in the transaction that writes it`() {
        val repo = src("data/Repository.kt")
        listOf("suspend fun editChangeOrder(", "suspend fun updateChangeOrderFromCloud(").forEach { start ->
            val body = repo.substringAfter(start, "").substringBefore("\n    }\n")
            assertTrue(start, body.indexOf("db.withTransaction") in 0 until body.indexOf("changeOrderDao.getById(id)"))
        }
        val screen = src("ui/jobs/JobDetailViewModel.kt")
        assertTrue("repository.editChangeOrder(order.id) { now -> now.signedFor(order, signaturePath) }" in screen)
        assertTrue("now.withTerms(order, description, additionalFeet, additionalCost, materialCost)" in screen)
        val pull = src("cloud/EntitySync.kt").substringAfter("private suspend fun pullJobChildren(")
        assertTrue("repository.updateChangeOrderFromCloud(existing.id) { now ->" in pull)
    }

    @Test
    fun `an order signed elsewhere is signed here before its drawing has come down`() {
        assertTrue(opened.copy(signedAt = 7).wordsAreSigned)
        assertTrue(opened.copy(signatureImagePath = "/a.png").wordsAreSigned)
        assertFalse(opened.wordsAreSigned)
        // The card asks that, and not for the drawing: it offered "Get Customer Signature" on signed work.
        val screen = src("ui/jobs/JobDetailMoneySections.kt")
        assertTrue(screen.contains("if (order.wordsAreSigned) {"))
        assertFalse(Regex("""\b(order|it)\.isSigned\b""").containsMatchIn(screen))
    }
}
