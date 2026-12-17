package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.AluminumStyle
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.WoodStyle
import com.fenceestimator.app.estimate.EstimateEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.Modifier

/**
 * A side marked "old fence to tear down" in the office stayed a new fence on
 * every phone that already had it: the pull copied every column but that one.
 * The phone then counted the old fence as fence to build, and its next edit of
 * the side sent the old mark back up.
 */
class TeardownReachesThePhoneTest {

    private val earlier = "2026-12-16T10:00:00Z"
    private val later = "2026-12-16T11:00:00Z"
    private val earlierMillis = CloudTime.parseMillis(earlier)!!
    private val laterMillis = CloudTime.parseMillis(later)!!

    private val held = FenceRun(
        id = 3, syncId = "run", jobId = 9, label = "Back", manualLinearFeet = 80f, updatedAt = earlierMillis
    )

    private fun row(teardown: Boolean, at: String) = CloudFenceRun(
        companyId = "co", syncId = "run", jobSyncId = "job", label = "Back",
        manualLinearFeet = 80f, isTeardown = teardown, startJoint = "", endJoint = "", updatedAt = at
    )

    @Test
    fun `a side marked as old fence in the office stops being billed as new fence here`() {
        val job = Job(id = 9, customerName = "Test")
        assertEquals(80f, EstimateEngine.linearFeet(job, listOf(held)), 0.01f)

        val merged = fenceRunFromCloud(held, row(teardown = true, at = later))!!
        assertTrue(merged.isTeardown)
        assertEquals(0f, EstimateEngine.linearFeet(job, listOf(merged)), 0.01f)
        assertEquals(80f, EstimateEngine.teardownLinearFeet(job, listOf(merged)), 0.01f)

        val back = fenceRunFromCloud(merged.copy(updatedAt = earlierMillis), row(teardown = false, at = later))!!
        assertEquals(80f, EstimateEngine.linearFeet(job, listOf(back)), 0.01f)
    }

    /** The old pull took the cloud's clock without the mark, so the clock alone says "up to date". */
    @Test
    fun `a phone that already missed the mark is put right at the next sync`() {
        val stuck = held.copy(updatedAt = laterMillis)
        assertEquals(true, fenceRunFromCloud(stuck, row(teardown = true, at = later))?.isTeardown)
    }

    @Test
    fun `an edit made here and not sent yet stays`() {
        val edited = held.copy(manualLinearFeet = 95f, updatedAt = laterMillis + 1)
        assertNull(fenceRunFromCloud(edited, row(teardown = true, at = later)))
    }

    @Test
    fun `a cloud row without a readable clock changes nothing`() {
        assertNull(fenceRunFromCloud(held, row(teardown = true, at = later).copy(updatedAt = null)))
        assertNull(fenceRunFromCloud(held.copy(updatedAt = 0L), row(teardown = true, at = later).copy(updatedAt = null)))
    }

    @Test
    fun `the same copy again is not a change`() {
        val merged = fenceRunFromCloud(held, row(teardown = true, at = later))!!
        assertNull(fenceRunFromCloud(merged, row(teardown = true, at = later)))
    }

    /** Every column, so the next one added to a run cannot be forgotten in the same way. */
    @Test
    fun `every column the cloud carries arrives on a run the phone already has`() {
        val everythingElse = CloudFenceRun(
            companyId = "co", syncId = "run", jobSyncId = "job",
            label = "Front", fenceType = FenceType.WOOD.name, colorOrFinish = "Cedar",
            pointsEncoded = "1,1;2,2", gatesEncoded = "1,1,4", closedLoop = true, isTeardown = true,
            panelWidthFt = 8f, panelHeightFt = 5f, postSpacingFt = 7f, concreteBagsPerPost = 2f,
            manualLinearFeet = 41f, manualCornerCount = 3, suppressedRolesCsv = "POST_CAP", sortOrder = 4,
            aluminumStyle = AluminumStyle.entries.first { it != held.aluminumStyle }.name,
            woodStyle = WoodStyle.entries.first { it != held.woodStyle }.name,
            woodRailCount = 2, picketWidthIn = 3.5f, picketGapIn = 1f, fabricHeightFt = 6f,
            includeTopRail = false, includeTensionWire = true, includeBarbedWireArms = true,
            includePrivacySlats = true, splitRailCount = 3, startJoint = "a", endJoint = "b", updatedAt = later
        )
        val merged = fenceRunFromCloud(held, everythingElse)
        assertNotNull(merged)

        // This phone's own, or not sent to the cloud at all.
        val own = setOf("id", "syncId", "jobId", "buildTemplateSyncId")
        FenceRun::class.java.declaredFields
            .filter { !Modifier.isStatic(it.modifiers) && !it.isSynthetic }
            .forEach { field ->
                field.isAccessible = true
                if (field.name in own) assertEquals(field.name, field.get(held), field.get(merged))
                else assertNotEquals("${field.name} never reaches a phone that has the run", field.get(held), field.get(merged))
            }
    }

    /** Read from the source: neither the pull nor Room runs in these tests. */
    @Test
    fun `the pull decides on the stored row, in the transaction that writes it`() {
        fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
        val pull = src("cloud/EntitySync.kt").substringAfter("private suspend fun pullFenceRuns(").substringBefore("\n    }\n")
        assertTrue("repository.updateFenceRunFromCloud(existing.id) { now -> fenceRunFromCloud(now, row) }" in pull)
        val write = src("data/Repository.kt").substringAfter("suspend fun updateFenceRunFromCloud(").substringBefore("\n    }\n")
        assertTrue(write.indexOf("db.withTransaction {") in 0 until write.indexOf("fenceRunDao.getById(id)"))
    }
}
