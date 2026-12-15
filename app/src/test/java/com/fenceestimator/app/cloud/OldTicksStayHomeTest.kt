package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.JobStep
import com.fenceestimator.app.data.JobStepKind
import com.fenceestimator.app.data.PunchListItem
import com.fenceestimator.app.data.SchemaV61
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A punch item ticked off in the office while the app was closed was unticked
 * by the phone's old copy the next time it was opened. See TickSync.kt.
 */
class OldTicksStayHomeTest {

    private val item = PunchListItem(id = 1, syncId = "a", jobId = 1, description = "Gate sticks", tickOwed = false)
    private val cloudItem = CloudPunchItem("c", "a", "j", "Gate sticks")

    private val t1 = 1_765_000_000_000L
    private val step = JobStep(
        id = 1, syncId = "s", jobId = 1, kind = JobStepKind.INSTALL, description = "Dig", stepKey = "dig", tickOwed = false
    )
    private val cloudStep = CloudJobStep("c", "s", "j", description = "Dig")
    private fun CloudJobStep.tickedAt(ms: Long) = copy(checked = true, completedAt = CloudTime.format(ms))

    private fun rows(vararg s: CloudJobStep) = jobStepPushRows(s.toList()).flatten()

    @Test
    fun `an old copy owes nothing, and takes the tick from the office`() {
        assertTrue(tickPatches(rows(cloudStep), STEP_TICK, emptySet()).isEmpty())
        assertTrue(punchFromCloud(item, cloudItem.copy(resolved = true)).resolved)
        val taken = stepFromCloud(step, cloudStep.tickedAt(t1))
        assertTrue(taken.checked)
        assertEquals(t1, taken.completedAt)
    }

    @Test
    fun `an untick made elsewhere arrives`() {
        val here = step.copy(checked = true, completedAt = t1)
        assertFalse(stepFromCloud(here, cloudStep).checked)
        assertFalse(punchFromCloud(item.copy(resolved = true), cloudItem).resolved)
    }

    @Test
    fun `a tick or an untick still owed is not undone, and the words still come down`() {
        val ticked = item.copy(resolved = true, tickOwed = true)
        val after = punchFromCloud(ticked, cloudItem.copy(description = "Gate sticks badly"))
        assertEquals(ticked.copy(description = "Gate sticks badly"), after)
        // The untick is the one the old rule, whoever ticked last, could not see.
        val unticked = stepFromCloud(step.copy(tickOwed = true), cloudStep.tickedAt(t1))
        assertFalse(unticked.checked)
        assertEquals(null, unticked.completedAt)
        assertEquals(true, unticked.tickOwed)
    }

    @Test
    fun `rows from before the mark are compared once, and then settled`() {
        val offlineTick = step.copy(checked = true, completedAt = t1, tickOwed = null)
        val kept = stepFromCloud(offlineTick, cloudStep)
        assertTrue(kept.checked)
        assertEquals("the tick made before the update still has to go up", true, kept.tickOwed)
        assertEquals(false, stepFromCloud(offlineTick, cloudStep.tickedAt(t1)).tickOwed)
        assertEquals(t1 + 5_000, stepFromCloud(offlineTick, cloudStep.tickedAt(t1 + 5_000)).completedAt)
        assertEquals(false, stepFromCloud(step.copy(tickOwed = null), cloudStep).tickOwed)
        assertEquals(true, punchFromCloud(item.copy(resolved = true, tickOwed = null), cloudItem).tickOwed)
        assertEquals(false, punchFromCloud(item.copy(tickOwed = null), cloudItem).tickOwed)
    }

    @Test
    fun `only the tick goes up, the same ticks together, and an untick clears its date`() {
        val all = rows(
            cloudStep, cloudStep.copy(syncId = "s2", stepKey = "set"),
            cloudStep.copy(syncId = "s3").tickedAt(t1), cloudStep.copy(syncId = "old")
        )
        val sent = tickPatches(all, STEP_TICK, setOf("s", "s2", "s3"))
        assertEquals(setOf(listOf("s", "s2"), listOf("s3")), sent.map { it.syncIds }.toSet())
        sent.forEach { assertEquals(STEP_TICK.toSet(), it.values.keys) }
        assertEquals(JsonNull, sent.first { "s" in it.syncIds }.values["completed_at"])
        assertEquals(JsonPrimitive(true), sent.first { "s3" in it.syncIds }.values["checked"])
        // The ids travel in the address.
        val many = List(250) { cloudStep.copy(syncId = "n$it") }
        assertEquals(listOf(100, 100, 50), tickPatches(rows(*many.toTypedArray()), STEP_TICK, many.map { it.syncId }.toSet()).map { it.syncIds.size })
    }

    @Test
    fun `something added here is owed until the cloud has it, and a key is never blanked`() {
        assertEquals(true, PunchListItem(jobId = 1).tickOwed)
        assertEquals(true, JobStep(jobId = 1, kind = JobStepKind.INSTALL, description = "x").tickOwed)
        assertEquals("dig", stepFromCloud(step, cloudStep).stepKey)
        assertEquals(step, stepFromCloud(step, cloudStep))
    }

    @Test
    fun `the sync and the database use it`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        // No old copy may go over the cloud's row, whole.
        assertTrue(sync.contains("pushOwed(\"expenses\", asRows(CloudExpense.serializer(), rows.expenses), insertOnly = true)"))
        assertTrue(sync.contains("pushOwed(\"punch_list_items\", punch, insertOnly = true)"))
        assertTrue(sync.contains("pushOwed(\"job_steps\", steps, insertOnly = true)"))
        // The sync's own writes must not read as a person's tick.
        assertFalse(sync.contains("repository.updateJobStep("))
        assertFalse(sync.contains("repository.updatePunchListItem("))
        val dao = File("src/main/java/com/fenceestimator/app/data/Daos.kt").readText()
        assertTrue(dao.contains("checked = :checked AND completedAt IS :completedAt"))
        listOf("job_steps", "punch_list_items").forEach {
            assertTrue("ALTER TABLE `$it` ADD COLUMN `tickOwed` INTEGER" in SchemaV61.MIGRATION_60_61_STATEMENTS)
        }
    }
}
