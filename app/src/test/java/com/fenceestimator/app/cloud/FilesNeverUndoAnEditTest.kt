package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.Job
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A job's pictures go up and come down while somebody is working on that job.
 * The row read before the first file used to be written back after each one, so
 * a note typed meanwhile was gone, and its edit clock with it.
 */
class FilesNeverUndoAnEditTest {

    private val was = Job(
        id = 1, notes = "old", updatedAt = 100,
        signatureImagePath = "/s.png", finalSignOffImagePath = "/f.png", surveyImagePath = "/v.jpg"
    )
    private val typedOn = was.copy(notes = "gate code 4411", updatedAt = 200)

    @Test
    fun `a file that went up brings its place and nothing else`() {
        val all = JobPicture.entries.fold(typedOn) { now, picture -> picture.sent(now, was, "co/job/${picture.kind}/x")!! }
        // Each one is kept, not only the last, and so are the words typed meanwhile.
        assertEquals(
            typedOn.copy(
                signatureStoragePath = "co/job/signature/x",
                finalSignOffStoragePath = "co/job/final-sign-off/x",
                surveyStoragePath = "co/job/survey/x"
            ), all
        )
    }

    @Test
    fun `a file that came down brings its path and nothing else`() {
        val stored = Job(id = 1, notes = "old", updatedAt = 100, signatureStoragePath = "a", finalSignOffStoragePath = "b", surveyStoragePath = "c")
        val now = stored.copy(notes = "new", updatedAt = 200)
        val all = JobPicture.entries.fold(now) { job, picture -> picture.fetched(job, stored, "/" + picture.kind)!! }
        assertEquals(
            now.copy(signatureImagePath = "/signature", finalSignOffImagePath = "/final-sign-off", surveyImagePath = "/survey"), all
        )
    }

    @Test
    fun `a path is not put on another picture`() {
        val survey = JobPicture.SURVEY
        assertNull("another photo since", survey.sent(typedOn.copy(surveyImagePath = "/other.jpg"), was, "x"))
        assertNull("the cloud's landed first", survey.sent(typedOn.copy(surveyStoragePath = "theirs"), was, "x"))
        val stored = Job(id = 1, surveyStoragePath = "c")
        assertNull("another one stored since", survey.fetched(stored.copy(surveyStoragePath = "d"), stored, "/c.jpg"))
        assertNull("one taken here since", survey.fetched(stored.copy(surveyImagePath = "/mine.jpg"), stored, "/c.jpg"))
    }

    @Test
    fun `extra work repriced while its signature went up keeps the new price unsigned`() {
        val signed = ChangeOrder(id = 3, jobId = 1, additionalCost = 1200.0, signatureImagePath = "/s.png", signedAt = 50)
        assertEquals(
            signed.copy(description = "typo put right", signatureStoragePath = "x"),
            signed.copy(description = "typo put right").signatureSent(signed, "x")
        )
        val repriced = signed.copy(additionalCost = 3400.0, signatureImagePath = null, signedAt = null)
        assertNull(repriced.signatureSent(signed, "x"))
        assertNull("signed again", signed.copy(signedAt = 90).signatureSent(signed, "x"))
    }

    @Test
    fun `nothing here writes back a row it read before the file travelled`() {
        val source = File("src/main/java/com/fenceestimator/app/cloud/JobFileUploader.kt").readText()
        listOf("updateJobFromCloud(", "updateJob(", "updatePhoto(", "updateChangeOrder(").forEach {
            assertFalse(it, "repository.$it" in source)
        }
        // The row handed to the decision is read inside the same transaction that writes it.
        val repo = File("src/main/java/com/fenceestimator/app/data/Repository.kt").readText()
        listOf("jobPhotoDao.getById(photo.id)?.let(decide)", "changeOrderDao.getById(order.id)?.let(decide)", "jobDao.getById(jobId)").forEach { read ->
            val at = repo.indexOf(read)
            assertTrue(read, at > 0 && repo.substring(0, at).trimEnd().endsWith("db.withTransaction {") || "val current = $read" in repo)
        }
    }
}
