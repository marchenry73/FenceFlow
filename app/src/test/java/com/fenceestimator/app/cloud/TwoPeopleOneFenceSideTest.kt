package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.estimate.TakeoffRefresher
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The office ticks "old fence to tear down" on a side while a phone changes its
 * height. Whichever was later by the clock used to put the other's column back,
 * and the price with it. Now only the columns changed here go up, and the fetch
 * keeps exactly those (FenceRunBase.kt).
 */
class TwoPeopleOneFenceSideTest {

    private val earlier = "2026-12-19T10:00:00Z"
    private val later = "2026-12-19T11:00:00Z"
    private val earlierMillis = CloudTime.parseMillis(earlier)!!
    private val laterMillis = CloudTime.parseMillis(later)!!

    private fun row(at: String = earlier) = CloudFenceRun(
        companyId = "co", syncId = "run", jobSyncId = "job", label = "Back",
        pointsEncoded = "0,0;40,0", gatesEncoded = "", manualLinearFeet = null,
        startJoint = "", endJoint = "", updatedAt = at
    )

    /** The side as a phone holds it after taking [row] from the cloud: it has the mark. */
    private fun agreed(): FenceRun {
        val fresh = FenceRun(id = 3, syncId = "run", jobId = 9, label = "Old", updatedAt = 0L)
        return fenceRunFromCloud(fresh, row())!!
    }

    @Test
    fun `a side taken from the cloud carries the mark and has nothing to send`() {
        val held = agreed()
        assertNotNull(held.cloudBase)
        assertEquals(emptySet<String>(), runChangedHere(held))
        assertNull(runPatch(held))
    }

    @Test
    fun `the office's teardown and this phone's height both survive`() {
        // Changed here after the fetch, so this phone's clock is the later one.
        val mine = agreed().let { it.copy(panelHeightFt = 4f, updatedAt = laterMillis + 60_000) }
        assertEquals(mapOf("panel_height_ft" to JsonPrimitive(4f)), runPatch(mine))

        // The office's tick lands with an older clock than the edit here.
        val office = row(later).copy(isTeardown = true)
        val kept = fenceRunFromCloud(mine, office)!!
        assertTrue("the office's teardown arrives", kept.isTeardown)
        assertEquals("this phone's height stays", 4f, kept.panelHeightFt)
        // Still owed, and only the height: the teardown is not sent back over the office's.
        assertEquals(mapOf("panel_height_ft" to JsonPrimitive(4f)), runPatch(kept))
        assertEquals("the clock stays this phone's while something is owed", mine.updatedAt, kept.updatedAt)
    }

    @Test
    fun `a newer office copy no longer overwrites an edit not sent yet`() {
        // The old rule: the cloud's later clock took the whole side, height included.
        val mine = agreed().copy(panelHeightFt = 4f, updatedAt = earlierMillis + 1)
        val kept = fenceRunFromCloud(mine, row(later).copy(label = "Back yard"))!!
        assertEquals(4f, kept.panelHeightFt)
        assertEquals("Back yard", kept.label)
    }

    @Test
    fun `nothing changed here means nothing is sent, whatever the clock says`() {
        val held = agreed().copy(updatedAt = laterMillis + 999_999)
        assertNull(runPatch(held))
    }

    @Test
    fun `once sent, the column is no longer owed, and a change made meanwhile still is`() {
        val mine = agreed().copy(panelHeightFt = 4f)
        val sent = runPatch(mine)!!
        assertEquals(emptySet<String>(), runChangedHere(mine.copy(cloudBase = runBaseAfterSending(mine.cloudBase, sent))))

        val changedAgain = mine.copy(panelHeightFt = 5f)
        assertEquals(setOf("panel_height_ft"), runChangedHere(changedAgain.copy(cloudBase = runBaseAfterSending(mine.cloudBase, sent))))
        assertNull("no mark stays no mark", runBaseAfterSending(null, sent))
    }

    @Test
    fun `a redrawn line takes its gates and joints with it`() {
        val mine = agreed().copy(pointsEncoded = "0,0;50,0")
        val patch = runPatch(mine)!!
        assertEquals(RUN_DRAWING, patch.keys)

        // The office added a gate to the old line meanwhile: on the new line it
        // would stand in the wrong place, so the line drawn here wins whole.
        val kept = fenceRunFromCloud(mine, row(later).copy(gatesEncoded = "35,4"))!!
        assertEquals("0,0;50,0", kept.pointsEncoded)
        assertEquals("", kept.gatesEncoded)
    }

    @Test
    fun `a new fence type takes its own heights and spacing with it`() {
        val mine = agreed().copy(fenceType = FenceType.WOOD)
        val patch = runPatch(mine)!!
        assertEquals(RUN_SPEC, patch.keys)

        val kept = fenceRunFromCloud(mine, row(later).copy(panelHeightFt = 8f, label = "Side"))!!
        assertEquals(FenceType.WOOD, kept.fenceType)
        assertEquals("the office's height for the old type is not kept", 6f, kept.panelHeightFt)
        assertEquals("other columns still arrive", "Side", kept.label)
    }

    @Test
    fun `clearing typed feet is a change, and travels as an empty value`() {
        val typed = fenceRunFromCloud(
            FenceRun(id = 3, syncId = "run", jobId = 9, updatedAt = 0L),
            row().copy(manualLinearFeet = 80f)
        )!!
        val cleared = typed.copy(manualLinearFeet = null)
        assertEquals(mapOf("manual_linear_feet" to JsonNull), runPatch(cleared))
    }

    @Test
    fun `a side without a mark is decided by the clock, as before`() {
        val unmarked = agreed().copy(cloudBase = null, panelHeightFt = 4f, updatedAt = laterMillis + 1)
        assertNull(runChangedHere(unmarked))
        assertNull(runPatch(unmarked))
        assertNull("newer here: the fetch leaves it", fenceRunFromCloud(unmarked, row(later).copy(isTeardown = true)))

        val older = unmarked.copy(updatedAt = earlierMillis)
        val taken = fenceRunFromCloud(older, row(later).copy(isTeardown = true))!!
        assertTrue(taken.isTeardown)
        assertEquals(6f, taken.panelHeightFt)
        assertNotNull("taken whole: the mark is written", taken.cloudBase)
    }

    @Test
    fun `a mark that does not parse means cannot tell`() {
        assertNull(runChangedHere(agreed().copy(cloudBase = "not json")))
        assertNull(runChangedHere(agreed().copy(cloudBase = "{}")))
    }

    @Test
    fun `a whole side taken by the cloud becomes the mark, unless it changed on the way`() {
        val local = FenceRun(id = 3, syncId = "run", jobId = 9, label = "New", panelHeightFt = 5f)
        val sent = runSnapshot(local)
        val marked = runBaseAfterUpsert(local, cloudRowOf(local))!!
        assertEquals(sent, decodeSnapshot(marked.cloudBase))
        assertNull("already marked", runBaseAfterUpsert(marked, cloudRowOf(local)))
        assertNull("changed again meanwhile", runBaseAfterUpsert(local.copy(panelHeightFt = 4f), cloudRowOf(local)))
    }

    @Test
    fun `the same cloud copy twice is not a change`() {
        val held = agreed()
        assertNull(fenceRunFromCloud(held, row()))
        val mine = held.copy(panelHeightFt = 4f, updatedAt = laterMillis)
        assertNull(fenceRunFromCloud(mine, row()))
    }

    /** The drawing screen re-prices on a changed signature, over quantities typed on the Estimate screen. */
    @Test
    fun `moving the mark alone does not re-price the side`() {
        val held = agreed()
        assertEquals(
            TakeoffRefresher.pricingSignature(held),
            TakeoffRefresher.pricingSignature(held.copy(cloudBase = runBaseAfterSending(held.cloudBase, runSnapshot(held))))
        )
        assertEquals(TakeoffRefresher.pricingSignature(held), TakeoffRefresher.pricingSignature(held.copy(cloudBase = null)))
        assertTrue(TakeoffRefresher.pricingSignature(held) != TakeoffRefresher.pricingSignature(held.copy(panelHeightFt = 4f)))
    }

    /** Read from the source: the push and Room do not run in these tests. */
    @Test
    fun `saves on the phone keep the stored mark, and a copy or a new side starts without one`() {
        fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
        val repo = src("data/Repository.kt")
        val update = repo.substringAfter("suspend fun updateFenceRun(run: FenceRun)").substringBefore("\n    }\n")
        assertTrue("cloudBase = if (stored != null) stored.cloudBase else run.cloudBase" in update)
        val create = repo.substringAfter("suspend fun createFenceRun(run: FenceRun)").substringBefore("\n    }\n")
        assertTrue("cloudBase = null" in create)
        val copy = repo.substringAfter("guardWrite(\"createJobCopy\")").substringBefore("lines.forEach")
        assertTrue("cloudBase = null" in copy)

        val push = src("cloud/EntitySync.kt").substringAfter("private suspend fun pushFenceRuns(").substringBefore("\n    }\n")
        assertTrue("sendColumns(\"fence_runs\"" in push)
        assertTrue("runBaseAfterUpsert" in push)
    }

    private fun cloudRowOf(run: FenceRun) = CloudFenceRun(
        companyId = "co", syncId = run.syncId, jobSyncId = "job", label = run.label,
        fenceType = run.fenceType.name, colorOrFinish = run.colorOrFinish, pointsEncoded = run.pointsEncoded,
        gatesEncoded = run.gatesEncoded, closedLoop = run.closedLoop, isTeardown = run.isTeardown,
        panelWidthFt = run.panelWidthFt, panelHeightFt = run.panelHeightFt, postSpacingFt = run.postSpacingFt,
        concreteBagsPerPost = run.concreteBagsPerPost, manualLinearFeet = run.manualLinearFeet,
        manualCornerCount = run.manualCornerCount, suppressedRolesCsv = run.suppressedRolesCsv, sortOrder = run.sortOrder,
        aluminumStyle = run.aluminumStyle.name, woodStyle = run.woodStyle.name, woodRailCount = run.woodRailCount,
        picketWidthIn = run.picketWidthIn, picketGapIn = run.picketGapIn, fabricHeightFt = run.fabricHeightFt,
        includeTopRail = run.includeTopRail, includeTensionWire = run.includeTensionWire,
        includeBarbedWireArms = run.includeBarbedWireArms, includePrivacySlats = run.includePrivacySlats,
        splitRailCount = run.splitRailCount, startJoint = run.startJoint, endJoint = run.endJoint
    )
}
