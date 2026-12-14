package com.fenceestimator.app.cloud

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The phone that synced every ten seconds because it kept hearing itself. See [CloudMirror]. */
class CloudMirrorTest {

    private val change = CloudFieldChange(
        companyId = "c", syncId = "f1", jobSyncId = "j", summary = "Move the gate",
        at = "2026-12-01T10:00:00.123Z", acknowledgedAt = "2026-12-01T11:00:00Z", isRequest = true
    )
    private val step = CloudJobStep(companyId = "c", syncId = "s1", jobSyncId = "j", description = "Dig")
    private val ticked = step.copy(checked = true, completedAt = "2026-12-01T10:00:00Z")

    private fun changes(vararg c: CloudFieldChange) = fieldChangePushRows(c.toList())
    private fun steps(vararg s: CloudJobStep) = jobStepPushRows(s.toList()).flatten()

    private fun mirror() = CloudMirror().apply { beginPass("c/me") }
    private fun CloudMirror.pullSteps(vararg s: CloudJobStep) =
        pulled("job_steps", CloudJobStep.serializer(), s.toList())

    /** Push then pull, as a pass does. True when something went up -- which is what echoes. */
    private fun CloudMirror.pass(table: String, rows: List<JsonObject>, cloudAfter: List<JsonObject>): Boolean {
        val owed = owed(table, rows)
        sending(table, owed)
        sent(table, owed)
        // A real pull is encoded without its nulls (SyncJson), so the answer is too.
        pulled(table, cloudAfter.map { row -> JsonObject(row.filterValues { it != JsonNull }) })
        return owed.isNotEmpty()
    }

    @Test
    fun `an unchanged phone sends once after starting and then goes quiet`() {
        val m = mirror()
        // As Postgres answers it: the same moments, written its way.
        val answer = listOf(
            SyncJson.encodeToJsonElement(
                CloudFieldChange.serializer(),
                change.copy(at = "2026-12-01T10:00:00.123+00:00", acknowledgedAt = "2026-12-01T11:00:00+00:00")
            ).jsonObject
        )
        assertEquals(
            listOf(true, false, false, false),
            List(4) { m.pass("field_changes", changes(change), answer) }
        )
    }

    @Test
    fun `an edit goes up, and only the edited row`() {
        val m = mirror()
        val other = step.copy(syncId = "s2")
        m.pullSteps(step, other)
        assertEquals(steps(ticked), m.owed("job_steps", steps(ticked, other)))
    }

    @Test
    fun `a new row goes up`() {
        val m = mirror()
        m.pullSteps()
        assertEquals(1, m.owed("job_steps", steps(step)).size)
    }

    @Test
    fun `a tick another phone wiped is sent again`() {
        val m = mirror()
        m.pullSteps(step)
        assertTrue(m.pass("job_steps", steps(ticked), steps(ticked)))
        assertFalse(m.pass("job_steps", steps(ticked), steps(step)))
        assertTrue(m.pass("job_steps", steps(ticked), steps(ticked)))
    }

    @Test
    fun `unticking goes up`() {
        val m = mirror()
        m.pullSteps(ticked)
        assertEquals(1, m.owed("job_steps", steps(step)).size)
    }

    @Test
    fun `a value the server stores differently cannot keep the loop going`() {
        val m = mirror()
        m.pullSteps(step)
        val went = List(10) { m.pass("job_steps", steps(ticked), steps(step)) }
        assertEquals(CloudMirror.MAX_SENDS, went.count { it })
        // A fresh edit is a fresh start.
        assertTrue(m.pass("job_steps", steps(ticked.copy(description = "Dig deeper")), steps(step)))
    }

    @Test
    fun `a send that failed is never given up on`() {
        val m = mirror()
        m.pullSteps(step)
        repeat(10) { assertEquals(1, m.owed("job_steps", steps(ticked)).size) }
    }

    @Test
    fun `an edit undone before the next pull still goes up`() {
        val m = mirror()
        m.pullSteps(step)
        m.sending("job_steps", steps(ticked)) // timed out, or the pull after it failed
        assertEquals(1, m.owed("job_steps", steps(step)).size)
        m.pullSteps(step)
        assertTrue(m.owed("job_steps", steps(step)).isEmpty())
    }

    @Test
    fun `another login starts from nothing`() {
        val m = mirror()
        m.pullSteps(step)
        assertTrue(m.owed("job_steps", steps(step)).isEmpty())
        m.beginPass("c/somebody-else")
        assertEquals(1, m.owed("job_steps", steps(step)).size)
    }

    @Test
    fun `numbers compare by value and nothing is taken for null`() {
        val expense = CloudExpense("c", "e1", "j", "OTHER", "Bags", 25.0)
        val mine = SyncJson.encodeToJsonElement(CloudExpense.serializer(), expense).jsonObject
        val whole = SyncJson.parseToJsonElement(mine.toString().replace("25.0", "25")).jsonObject
        assertTrue(saysNothingNew(mine, whole))
        assertFalse(saysNothingNew(mine, JsonObject(mine - "amount")))
        assertFalse(saysNothingNew(mine, JsonObject(mine + ("description" to JsonNull))))
    }

    @Test
    fun `rehiring somebody clears the leaving date even when they go up alone`() {
        val gone = CloudEmployee("c", "p1", "Sam", isActive = false, deactivatedAt = "2026-12-01T10:00:00Z")
        val back = employeePushRows(listOf(gone.copy(isActive = true, deactivatedAt = null))).single()
        assertEquals(JsonNull, back["deactivated_at"])
        // The link to a login is the office's, and is still never named.
        assertFalse("profile_id" in back)
    }

    @Test
    fun `an undecided request never mentions the decision, and a decided one names both halves`() {
        val undecided = changes(change).single()
        assertFalse("approved_at" in undecided || "rejected_at" in undecided)
        // Sent as empty text, these wiped the reason the office gave for a refusal.
        assertFalse("decided_by" in undecided || "decision_note" in undecided)
        val refused = changes(change.copy(rejectedAt = "2026-12-02T10:00:00Z", decidedBy = "Sam", decisionNote = "Too close")).single()
        assertEquals("\"Too close\"", refused["decision_note"].toString())
        val approved = changes(change.copy(approvedAt = "2026-12-02T10:00:00Z")).single()
        assertEquals(JsonNull, approved["rejected_at"])
        assertEquals(2, inSameColumnBatches(listOf(undecided, approved)).size)
    }

    @Test
    fun `every table that went up whole goes through the mirror, both ways`() {
        val source = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        listOf("employees", "expenses", "punch_list_items", "job_steps", "field_changes").forEach { table ->
            assertTrue("$table is sent without asking what the cloud holds", source.contains("pushOwed(\"$table\""))
            assertTrue("$table is pulled without being remembered", source.contains("cloudMirror.pulled(\"$table\""))
        }
        listOf("employees", "expenses", "punch_list_items", "job_steps").forEach { table ->
            assertFalse("$table goes up whole again", source.contains("upsert(\"$table\""))
        }
    }
}
