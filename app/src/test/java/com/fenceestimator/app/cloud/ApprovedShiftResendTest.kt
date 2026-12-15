package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.TimeEntry
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant

/**
 * docs/SAVE_FAILURES.md F5: a crew phone re-sent every finished shift of its
 * own on every pass, insert-only, WITH the office's approval it had pulled
 * down. `guard_time_entry_approval` refuses any INSERT carrying a decision
 * from somebody without APPROVE_TIME, before ON CONFLICT is consulted, so
 * every approved shift failed every sync and the phone reported hours the
 * cloud already held as not sent.
 *
 * The trigger lets an insert through when approved_at and rejected_at are null
 * and approved_by is empty. These tests hold the row a crew phone sends to
 * exactly that, and keep the decision on the row for a phone that may decide,
 * or whose permissions are not known yet (a manager's offline decision on a
 * shift the cloud never held travels only on this insert).
 */
class ApprovedShiftResendTest {

    private val start = Instant.parse("2026-12-10T13:00:00Z").toEpochMilli()
    private val end = Instant.parse("2026-12-10T21:00:00Z").toEpochMilli()
    private val approved = Instant.parse("2026-12-11T15:00:00Z").toEpochMilli()

    private fun approvedShift() = TimeEntry(
        syncId = "shift-9", jobId = 1L, employeeId = 3L,
        startedAt = start, endedAt = end, hourlyRate = 20.0, notes = "back run",
        approvedAt = approved, approvedBy = "office@example.test", reviewNote = "ok"
    )

    private fun rejectedShift() = approvedShift().copy(
        approvedAt = null, approvedBy = "", rejectedAt = approved, reviewNote = "lunch"
    )

    private fun json(entry: TimeEntry, withDecision: Boolean) = cloudJson.encodeToJsonElement(
        CloudTimeEntryPush.serializer(),
        entry.toInsertRow("co-1", "job-1", "emp-1", withDecision)
    ).jsonObject

    /** The trigger's own pass-through test for an INSERT, in Kotlin. */
    private fun triggerLetsThroughWithoutApproveTime(row: kotlinx.serialization.json.JsonObject): Boolean {
        val approvedAt = row["approved_at"]?.jsonPrimitive?.content
        val approvedBy = row["approved_by"]?.jsonPrimitive?.content.orEmpty()
        val rejectedAt = row["rejected_at"]?.jsonPrimitive?.content
        return approvedAt == null && approvedBy.isEmpty() && rejectedAt == null
    }

    @Test
    fun `a crew phone's approved shift goes up in a shape the trigger accepts`() {
        val row = json(approvedShift(), withDecision = false)
        assertTrue(triggerLetsThroughWithoutApproveTime(row))
        // The work itself is all still there.
        assertEquals(Instant.ofEpochMilli(start).toString(), row["started_at"]?.jsonPrimitive?.content)
        assertEquals(Instant.ofEpochMilli(end).toString(), row["ended_at"]?.jsonPrimitive?.content)
        assertEquals("emp-1", row["employee_sync_id"]?.jsonPrimitive?.content)
        assertEquals("back run", row["notes"]?.jsonPrimitive?.content)
    }

    @Test
    fun `a crew phone's rejected shift too, and the office's note stays home`() {
        val row = json(rejectedShift(), withDecision = false)
        assertTrue(triggerLetsThroughWithoutApproveTime(row))
        assertEquals("", row["review_note"]?.jsonPrimitive?.content.orEmpty())
    }

    // Planted: the row as it was sent before the fix is exactly what the
    // trigger refuses -- the test above would catch the fault coming back.
    @Test
    fun `with the decision on, the same shift is the refused shape`() {
        assertFalse(triggerLetsThroughWithoutApproveTime(json(approvedShift(), withDecision = true)))
        assertFalse(triggerLetsThroughWithoutApproveTime(json(rejectedShift(), withDecision = true)))
    }

    @Test
    fun `a phone that may decide still carries its decision`() {
        val row = json(approvedShift(), withDecision = true)
        assertEquals(CloudTime.format(approved), row["approved_at"]?.jsonPrimitive?.content)
        assertEquals("office@example.test", row["approved_by"]?.jsonPrimitive?.content)
        assertEquals("ok", row["review_note"]?.jsonPrimitive?.content)
    }

    @Test
    fun `only a known no leaves the decision out`() {
        assertTrue(sendsDecisionOnInsert(true))
        assertTrue("not known yet must not throw an offline decision away", sendsDecisionOnInsert(null))
        assertFalse(sendsDecisionOnInsert(false))
    }

    @Test
    fun `the session's answer`() {
        // Signed in, access read: the permission itself.
        val crew = SessionState(signedIn = true, accessKnown = true, role = UserRole.CREW)
        assertEquals(false, mayApproveTimeFor(crew))
        assertEquals(crew.canApproveTime, mayApproveTimeFor(crew))
        val owner = SessionState(signedIn = true, accessKnown = true, role = UserRole.OWNER)
        assertEquals(true, mayApproveTimeFor(owner))
        // Signed in, not read yet: unknown, not "no".
        assertNull(mayApproveTimeFor(SessionState(signedIn = true, accessKnown = false, role = UserRole.CREW)))
    }

    @Test
    fun `the sync hands the answer all the way to the row`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        assertTrue(sync.contains("pushTimeEntries(repository, companyId, employeePayScope, mayApproveTime)"))
        assertTrue(sync.contains("val withDecision = sendsDecisionOnInsert(mayApproveTime)"))
        assertTrue(sync.contains("resolveEmployeeSyncId(entry, employeeSyncById), withDecision"))
        val auto = File("src/main/java/com/fenceestimator/app/cloud/AutoSync.kt").readText()
        assertTrue(auto.contains("val mayApproveTime = mayApproveTimeFor(session.state.value)"))
        assertEquals(
            "both pushAll calls in AutoSync must pass mayApproveTime",
            2, Regex("""EntitySync\.pushAll\([^)]*mayApproveTime""").findAll(auto).count()
        )
    }
}
