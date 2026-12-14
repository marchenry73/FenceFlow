package com.fenceestimator.app.data

import com.fenceestimator.app.cloud.CloudJobStep
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.STEP_TICK
import com.fenceestimator.app.cloud.jobStepPushRows
import com.fenceestimator.app.cloud.stepFromCloud
import com.fenceestimator.app.cloud.tickPatches
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.UUID

/**
 * Two phones that opened the same job before either had synced each made a
 * checklist of their own, and then everybody saw every step twice.
 */
class OneChecklistPerJobTest {

    private val job = Job(id = 4, syncId = "11111111-1111-4111-8111-111111111111")
    private val onMine = DefaultJobSteps.missingRows(job, emptySet())
    // The other phone has the same job under another number.
    private val onTheirs = DefaultJobSteps.missingRows(job.copy(id = 9), emptySet())

    @Test
    fun `two phones make the same rows, and another job makes others`() {
        assertEquals(DefaultJobSteps.BY_KEY.size, onMine.size)
        assertEquals(onMine.map { it.syncId }, onTheirs.map { it.syncId })
        assertEquals(onMine.size, onMine.map { it.syncId }.toSet().size)
        assertEquals(setOf(4L), onMine.map { it.jobId }.toSet())
        // The cloud's column is a uuid.
        onMine.forEach { assertEquals(it.syncId, UUID.fromString(it.syncId).toString()) }
        val other = DefaultJobSteps.missingRows(job.copy(syncId = "22222222-2222-4222-8222-222222222222"), emptySet())
        assertNotEquals(onMine.first().syncId, other.first().syncId)
        assertTrue(onMine.none { mine -> other.any { it.syncId == mine.syncId } })
    }

    @Test
    fun `only the lists that are missing are added`() {
        val added = DefaultJobSteps.missingRows(job, setOf(JobStepKind.WALKTHROUGH, JobStepKind.INSTALL))
        assertEquals(DefaultJobSteps.FINAL.map { it.key }, added.map { it.stepKey })
        assertTrue(DefaultJobSteps.missingRows(job, JobStepKind.entries.toSet()).isEmpty())
    }

    @Test
    fun `a fresh empty box never goes over the other phone's tick, and takes it`() {
        val mine = onMine.first()
        val sent = CloudJobStep("c", mine.syncId, job.syncId, mine.kind.name, mine.description)
        val owed = listOf(mine).filter { it.tickOwed == true }.map { it.syncId }.toSet()
        assertTrue(tickPatches(jobStepPushRows(listOf(sent)).flatten(), STEP_TICK, owed).isEmpty())

        val at = 1_765_000_000_000L
        val after = stepFromCloud(mine, sent.copy(checked = true, completedAt = CloudTime.format(at)))
        assertTrue(after.checked)
        assertEquals(at, after.completedAt)
        assertEquals(false, after.tickOwed)
    }

    @Test
    fun `the checklist is started in one go, and the fetch does not add a row twice`() {
        val repository = File("src/main/java/com/fenceestimator/app/data/Repository.kt").readText()
        val seed = repository.substringAfter("fun ensureJobStepsSeeded").substringBefore("fun observePunchList")
        assertTrue(seed.indexOf("withTransaction") in 0 until seed.indexOf("getForJob"))
        assertTrue(repository.contains("if (jobStepDao.getBySyncId(step.syncId) == null) jobStepDao.insert(step)"))
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        assertFalse(sync.contains("repository.insertJobStep("))
    }
}
