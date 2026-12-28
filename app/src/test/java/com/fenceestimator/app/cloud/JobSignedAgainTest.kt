package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.signedWith
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A customer who signs again on the phone after a price change.
 *
 * "Get New Signature" set a new drawing, date and price and left the stored
 * path of the first drawing. JobFileUploader sends a signature only where
 * there is no stored path, and the pull kept whatever path the cloud held, so
 * the cloud, every other phone and this phone after a reinstall showed the new
 * date and price over the earlier drawing.
 */
class JobSignedAgainTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!
    private val later = ms("2026-12-20T15:30:00+00:00")

    private val snap: (Job) -> JsonObject = { jobSyncSnapshot(it, "co-1", null, null) }
    private val refs: (CloudJob, Job) -> Job = { _, job -> job }

    /** Signed on 13 Dec for $9,710, its drawing up. */
    private val cloud = CloudJob(
        syncId = "job-1", companyId = "co-1", customerName = "Ann", status = "SENT",
        signedAt = t0, signatureStoragePath = "co-1/job-1/signature/first.png",
        signedContractTotal = 9710.0, createdAt = t0, updatedAt = t0
    )

    /** This phone, in step with [cloud], holding the first drawing. */
    private val inStep = cloud.toLocalJob().copy(id = 7, signatureImagePath = "/files/first.png")
        .let { it.copy(crewBase = encodeSnapshot(snap(it))) }

    private val signedAgain = inStep.signedWith("/files/second.png", total = 13410.0, feet = 181f, at = later)
        .copy(updatedAt = later)

    /** What JobSync builds (TwoPeopleOneJobTest's way): this phone's columns over the cloud's row. */
    private fun push(job: Job, cloud: CloudJob): JsonObject = ownerRowToPush(
        cloud.copy(
            customerName = job.customerName, signedAt = job.signedAt?.let { CloudTime.format(it) },
            signatureStoragePath = job.signatureStoragePath, signedContractTotal = job.signedContractTotal,
            signedLinearFeet = job.signedLinearFeet
        ),
        job, snap(job), decodeSnapshot(job.crewBase),
        withCloudIds(snap(refs(cloud, cloud.mergeOnto(job))), cloud)
    )

    @Test
    fun `signing again takes the old drawing's stored path off`() {
        assertNull(signedAgain.signatureStoragePath)
        assertEquals("/files/second.png", signedAgain.signatureImagePath)
        assertEquals(later, signedAgain.signedAt)
        assertEquals(13410.0, signedAgain.signedContractTotal, 0.0)
        assertEquals(181f, signedAgain.signedLinearFeet)
        assertEquals(13410.0, signedAgain.acceptedTotal!!, 0.0)
        // So the uploader takes it: it sends where there is a file and no stored path.
        assertEquals(signedAgain.copy(signatureStoragePath = "co-1/job-1/signature/second.png"),
            JobPicture.SIGNATURE.sent(signedAgain, signedAgain, "co-1/job-1/signature/second.png"))
        // Totals not loaded yet: the standing accepted price stays.
        assertEquals(9710.0, inStep.copy(acceptedTotal = 9710.0).signedWith("/x.png", 0.0, 0f).acceptedTotal!!, 0.0)
    }

    @Test
    fun `the push empties the cloud's old path beside the new date`() {
        val sent = push(signedAgain, cloud)
        assertEquals(JsonNull, sent["signature_storage_path"])
        assertEquals(CloudTime.format(later), (sent["signed_at"] as kotlinx.serialization.json.JsonPrimitive).content)
        // An unrelated edit with the drawing up sends no such null.
        assertFalse(push(inStep.copy(customerName = "Ann B", updatedAt = later), cloud)["signature_storage_path"] == JsonNull)
        // And once the new drawing is up, its path goes.
        val up = signedAgain.copy(signatureStoragePath = "co-1/job-1/signature/second.png")
        assertEquals("co-1/job-1/signature/second.png",
            (push(up, cloud)["signature_storage_path"] as kotlinx.serialization.json.JsonPrimitive).content)
    }

    @Test
    fun `a pull never puts the old path back over a drawing waiting to go up`() {
        // The push landed the new date; the server kept the old path (an older
        // app's push, or the null not taken): the same signature, the old path.
        val back = cloud.copy(signedAt = CloudTime.format(later), signedContractTotal = 13410.0, updatedAt = CloudTime.format(later))
        assertNull(back.mergeOnto(signedAgain).signatureStoragePath)
        assertNull(pulledKeepingEdits(back, signedAgain, false, snap, refs).signatureStoragePath)
        // The cloud signed at ANOTHER moment (the quote link, another phone): its path stands.
        val elsewhere = cloud.copy(signedAt = "2026-12-21T10:00:00+00:00", signatureStoragePath = "co-1/job-1/signature/link.png")
        assertEquals("co-1/job-1/signature/link.png", elsewhere.mergeOnto(signedAgain).signatureStoragePath)
        // A drawing already up keeps taking the cloud's path, as before.
        assertEquals("co-1/job-1/signature/first.png", cloud.mergeOnto(inStep).signatureStoragePath)
        // A phone holding no drawing at all takes the cloud's (a new phone, a reinstall).
        assertEquals("co-1/job-1/signature/first.png", cloud.mergeOnto(inStep.copy(signatureImagePath = null, signatureStoragePath = null)).signatureStoragePath)
    }

    @Test
    fun `the old capture's row, kept for contrast, is never uploaded`() {
        val old = inStep.copy(signatureImagePath = "/files/second.png", signedAt = later, updatedAt = later)
        // The old capture: the stored path left on the row.
        assertEquals("co-1/job-1/signature/first.png", old.signatureStoragePath)
        assertNull("the uploader skips a row with a stored path", JobPicture.SIGNATURE.sent(old, old, "x"))
    }

    @Test
    fun `both signature screens sign through signedWith`() {
        val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "app/src/main").isDirectory }
        listOf("ui/jobs/JobDetailViewModel.kt", "ui/estimate/EstimateViewModel.kt").forEach { path ->
            val text = File(root, "app/src/main/java/com/fenceestimator/app/$path").readText()
            val body = text.substring(text.indexOf("fun captureSignature("), text.indexOf("fun captureSignature(") + 700)
            assertTrue(path, "signedWith(path, agreed.grandTotal, agreed.billableLinearFeet)" in body)
            assertFalse(path, "signatureImagePath = path" in body)
        }
    }
}
