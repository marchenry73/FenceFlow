package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Two people change the same thing on one job. One of them has to give way,
 * and until now nobody was told: the job gets a note with what was not kept.
 */
class ClashNoteTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val t1 = "2026-12-13T09:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!

    private val snap: (Job) -> JsonObject = { JsonObject(jobSyncSnapshot(it, "co-1", null, null) + jobMoneySnapshot(it)) }
    private val refs: (CloudJob, Job) -> Job = { _, job -> job }

    private val before = CloudJob(
        syncId = "job-1", companyId = "co-1", customerName = "Ann", phone = "555-0100", notes = "gate code 1",
        status = "SENT", markupPercent = 10.0, createdAt = t0, updatedAt = t0
    )
    private val inStep = before.toLocalJob().let { it.copy(id = 7, updatedAt = ms(t0)).withSnapshot(snap(it), keepMoney = false) }
    private fun Job.edited(change: Job.() -> Job) = change().copy(updatedAt = ms("2026-12-13T08:30:00+00:00"))

    /** What JobSync compares when the office's copy is the newer one. */
    private fun lostOnPull(office: CloudJob, local: Job): Map<String, String?> =
        lostInClash(snapshotBase(local), snap(local), snap(pulledKeepingEdits(office, local, false, snap, refs)))

    /** What JobSync compares when the phone's copy is the newer one. */
    private fun lostOnPush(office: CloudJob, local: Job, sent: Map<String, kotlinx.serialization.json.JsonElement>): Map<String, String?> {
        val says = snap(office.mergeOnto(local))
        return lostInClash(snapshotBase(local), says, JsonObject(says + sent))
    }

    @Test
    fun `the phone's note gave way to the office's, and the note says what it was`() {
        val local = inStep.edited { copy(notes = "dog bites", phone = "555-0199") }
        // The phone number was changed here only, so it is kept and not news.
        assertEquals(mapOf("notes" to "dog bites"), lostOnPull(before.copy(notes = "gate code 2", updatedAt = t1), local))
    }

    @Test
    fun `the office's note gave way to the phone's`() {
        val local = inStep.edited { copy(notes = "dog bites") }
        val office = before.copy(notes = "gate code 2", phone = "555-0200")
        assertEquals(mapOf("notes" to "gate code 2"), lostOnPush(office, local, mapOf("notes" to JsonPrimitive("dog bites"))))
    }

    @Test
    fun `nothing is said when nothing was lost`() {
        // Different fields, the same words typed twice, only one side changed, and no snapshot.
        assertTrue(lostOnPull(before.copy(phone = "1", updatedAt = t1), inStep.edited { copy(notes = "dog bites") }).isEmpty())
        assertTrue(lostOnPull(before.copy(notes = "same", updatedAt = t1), inStep.edited { copy(notes = "same") }).isEmpty())
        assertTrue(lostOnPush(before, inStep.edited { copy(notes = "x") }, mapOf("notes" to JsonPrimitive("x"))).isEmpty())
        assertTrue(lostInClash(null, snap(inStep), snap(inStep.copy(notes = "x"))).isEmpty())
        // Both took the crew member off: one says nothing, the other says null.
        val base = JsonObject(mapOf("assigned_employee_sync_id" to JsonPrimitive("emp-1")))
        assertTrue(lostInClash(base, JsonObject(emptyMap()), JsonObject(mapOf("assigned_employee_sync_id" to JsonNull))).isEmpty())
    }

    @Test
    fun `a rate is named and its figure never written, because crew can read the note`() {
        val lost = lostOnPull(before.copy(markupPercent = 25.0, updatedAt = t1), inStep.edited { copy(markupPercent = 18.5) })
        assertEquals(mapOf("markup_percent" to null), lost)
        val note = clashNoteFor(7, lost, ClashNote.PLAIN)!!
        assertTrue(note.summary.endsWith("markup percent"))
        assertFalse("18.5" in note.summary + note.detail)
        assertFalse("25" in note.summary + note.detail)
        // Every money column in the list, not only this one.
        CLASH_COLUMNS.filter { it in MONEY_KEYS }.forEach { key ->
            val one = { v: String -> JsonObject(mapOf(key to JsonPrimitive(v))) }
            assertEquals(key, mapOf(key to null), lostInClash(one("1"), one("2"), one("3")))
        }
        // A job with no remembered rates: nobody can tell who changed one.
        val old = inStep.copy(moneyBase = null).edited { copy(markupPercent = 18.5, notes = "x") }
        assertTrue(lostOnPull(before.copy(markupPercent = 25.0, updatedAt = t1), old).isEmpty())
    }

    @Test
    fun `a figure the app worked out, or a job that got further, is no clash`() {
        fun row(vararg pairs: Pair<String, Any>) = JsonObject(pairs.associate { (k, v) ->
            k to if (v is Boolean) JsonPrimitive(v) else JsonPrimitive(v.toString())
        })
        fun deposit(amount: Int, auto: Boolean) = row("deposit_amount" to amount, "deposit_is_auto" to auto)
        assertTrue(lostInClash(deposit(1, true), deposit(2, true), deposit(3, true)).isEmpty())
        assertEquals(setOf("deposit_amount"), lostInClash(deposit(1, true), deposit(2, false), deposit(3, false)).keys)
        fun status(s: String) = row("status" to s)
        assertTrue(lostInClash(status("DRAFT"), status("SENT"), status("ACCEPTED")).isEmpty())
        // Finished here, put back to Accepted there: somebody should know. The same for a no.
        assertEquals(mapOf("status" to "COMPLETED"), lostInClash(status("SENT"), status("COMPLETED"), status("ACCEPTED")))
        assertEquals(mapOf("status" to "DECLINED"), lostInClash(status("SENT"), status("DECLINED"), status("ACCEPTED")))
    }

    @Test
    fun `the note is a report on the right job, and none is written for nothing`() {
        assertNull(clashNoteFor(7, emptyMap(), ClashNote.PLAIN))
        val note = clashNoteFor(7, mapOf("notes" to "dog bites", "assigned_employee_sync_id" to "emp-1"), ClashNote.PLAIN)!!
        assertEquals(7L, note.jobId)
        // A request would tell the office that a crew is standing waiting.
        assertFalse(note.isRequest)
        assertEquals("notes: dog bites", note.detail)
        assertTrue("assigned employee sync id" in note.summary)
    }

    @Test
    fun `the sync says so in all three places, and every column has a name in the app`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertEquals(3, Regex("tellOfClash\\((job|local), lostInClash\\(").findAll(sync).count())
        val auto = File("src/main/java/com/fenceestimator/app/cloud/AutoSync.kt").readText()
        CLASH_COLUMNS.forEach { assertTrue(it, "\"$it\" -> context.getString(" in auto) }
        listOf("values", "values-es", "values-fr").forEach {
            val words = File("src/main/res/$it/strings.xml").readText()
            assertTrue(it, "name=\"sync_clash_summary\"" in words && "name=\"sync_clash_date\"" in words)
        }
    }
}
