package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.NO_MONEY_HERE
import com.fenceestimator.app.data.clockAfter
import com.fenceestimator.app.data.editClock
import com.fenceestimator.app.data.jobHoldsUnpushedEdit
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * One person, one phone, a weak signal. What this phone sent itself a moment
 * ago must not be taken for somebody else's change, and an edit must count as
 * one even when the phone's clock runs behind the server's.
 */
class OwnEditsAreNotSomebodyElsesTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val t1 = "2026-12-13T09:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!

    private val snap: (Job) -> JsonObject = { JsonObject(jobSyncSnapshot(it, "co-1", null, null) + jobMoneySnapshot(it)) }
    private val refs: (CloudJob, Job) -> Job = { _, job -> job }

    private val before = CloudJob(
        syncId = "job-1", companyId = "co-1", customerName = "Ann", phone = "555-0100", notes = "gate",
        status = "SENT", markupPercent = 10.0, createdAt = t0, updatedAt = t0
    )
    private val inStep = before.toLocalJob().let { it.copy(id = 7).withSnapshot(snap(it), keepMoney = false) }

    private fun pull(cloud: CloudJob, local: Job) = pulledKeepingEdits(cloud, local, false, snap, refs)
    private fun credited(job: Job, sent: Job, cloud: CloudJob) =
        job.creditingOwnSend(ownSend(snap(sent).keys, snap(sent)), snap(cloud.toLocalJob()))

    // ---- a phone whose clock is slow ----

    @Test
    fun `an edit on a phone with a slow clock still counts as one`() {
        val slow = ms(t0) - 180_000
        val edited = inStep.copy(notes = "gate code 1", updatedAt = editClock(inStep, now = slow))
        assertTrue(jobHoldsUnpushedEdit(edited))
        assertTrue("the push compares with the cloud's clock", edited.updatedAt > before.updatedAtMillis())
        assertEquals("gate code 1", pull(before.copy(phone = "1", updatedAt = t1), edited).notes)
        // Planted failure: the device clock alone, and the note is gone.
        val old = edited.copy(updatedAt = slow)
        assertFalse(jobHoldsUnpushedEdit(old))
        assertEquals("gate", pull(before.copy(phone = "1", updatedAt = t1), old).notes)
    }

    @Test
    fun `a right clock is used as it is, and every edit moves it on`() {
        assertEquals(ms(t1), editClock(inStep, now = ms(t1)))
        val first = inStep.copy(updatedAt = editClock(inStep, now = 1L))
        assertTrue(editClock(first, now = 1L) > first.updatedAt)
        assertEquals(50L, editClock(Job(updatedAt = 5L), now = 50L))
    }

    @Test
    fun `every local edit of a job goes through that clock`() {
        val source = File("src/main/java/com/fenceestimator/app/data/Repository.kt").readText()
        // updateJob, editJob, the signature, and a person's jobs handed to somebody else.
        assertEquals(4, Regex("updatedAt = editClock\\(").findAll(source).count())
        assertTrue("change(now)?.let { it.copy(updatedAt = editClock(now)) }" in source)
        // A fence, a tier and a catalog price are judged by the same comparison.
        assertEquals(101L, clockAfter(carried = 100L, now = 5L))
        assertEquals(500L, clockAfter(carried = 100L, now = 500L))
        listOf("run.copy(updatedAt = clockAfter(", "tier.copy(updatedAt = clockAfter(", "item.copy(lastUpdated = clockAfter(",
            "run.copy(updatedAt = clockAfter(run.updatedAt, now))", "photo.copy(deletedAt = now, updatedAt = clockAfter(")
            .forEach { assertTrue(it, it in source) }
        // Or the place a picture was stored never reaches another device.
        val uploader = File("src/main/java/com/fenceestimator/app/cloud/JobFileUploader.kt").readText()
        assertTrue("storagePath = remote, updatedAt = com.fenceestimator.app.data.clockAfter(photo.updatedAt)" in uploader)
        assertFalse(Regex("(job|signed)\\.copy\\([^\\n]*updatedAt = System\\.currentTimeMillis").containsMatchIn(source))
    }

    // ---- typed on while the push was out, or after its reply was lost ----

    @Test
    fun `typing on during a push leaves no note about two people`() {
        val sent = inStep.copy(notes = "gate code")
        val typedOn = sent.copy(notes = "gate code 1", updatedAt = ms(t1) + 1)
        val cloud = before.copy(notes = "gate code", updatedAt = t1)
        fun lost(job: Job) = lostInClash(
            snapshotBase(job), snap(cloud.mergeOnto(job)), JsonObject(snap(cloud.mergeOnto(job)) + ("notes" to snap(job)["notes"]!!))
        )
        assertEquals("planted failure", mapOf("notes" to "gate code"), lost(typedOn))
        assertTrue(lost(credited(typedOn, sent, cloud)).isEmpty())
    }

    @Test
    fun `typing on after a lost reply is not undone by this phone's own earlier words`() {
        val sent = inStep.copy(notes = "gate code")
        val typedOn = sent.copy(notes = "gate code 1", updatedAt = ms(t0) + 5)
        val cloud = before.copy(notes = "gate code", updatedAt = t1)
        assertEquals("planted failure", "gate code", pull(cloud, typedOn).notes)
        assertEquals("gate code 1", pull(cloud, credited(typedOn, sent, cloud)).notes)
    }

    @Test
    fun `what somebody else changed is still theirs`() {
        val sent = inStep.copy(notes = "gate code")
        val typedOn = sent.copy(notes = "gate code 1", updatedAt = ms(t0) + 5)
        // Never landed, and the office wrote its own; the phone number is the office's too.
        val office = before.copy(notes = "dog bites", phone = "555-0200", updatedAt = t1)
        val after = credited(typedOn, sent, office)
        assertEquals("dog bites", pull(office, after).notes)
        assertEquals("555-0200", pull(office, after).phone)
        assertEquals(decodeSnapshot(typedOn.crewBase), decodeSnapshot(after.crewBase))
    }

    @Test
    fun `a new job whose first reply was lost keeps what was typed since`() {
        val made = Job(id = 7, syncId = "job-1", customerName = "Ann", updatedAt = ms(t0))
        val typedOn = made.copy(phone = "555-0199", updatedAt = ms(t0) + 5)
        val cloud = SyncJson.decodeFromJsonElement(
            CloudJob.serializer(),
            JsonObject(snap(made) + SyncJson.encodeToJsonElement(CloudJob.serializer(), CloudJob("job-1", "co-1", updatedAt = t1))
                .let { it as JsonObject }.filterKeys { it in setOf("sync_id", "company_id", "updated_at") })
        )
        assertEquals("planted failure", "", pull(cloud, typedOn).phone)
        assertEquals("555-0199", pull(cloud, credited(typedOn, made, cloud)).phone)
    }

    @Test
    fun `rates nobody may see, or nobody remembers, stay that way`() {
        val hidden = inStep.copy(moneyBase = NO_MONEY_HERE)
        assertEquals(NO_MONEY_HERE, credited(hidden, hidden.copy(notes = "x"), before.copy(notes = "x")).moneyBase)
        val unknown = inStep.copy(moneyBase = null)
        assertEquals(null, credited(unknown, unknown.copy(notes = "x"), before.copy(notes = "x")).moneyBase)
        // Pulled by a build with no snapshots: nothing to credit it to.
        val old = inStep.copy(crewBase = null, moneyBase = null)
        assertEquals(old, credited(old, old.copy(notes = "x"), before.copy(notes = "x")))
    }

    @Test
    fun `the sync remembers each send before it goes, and credits it before comparing`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertEquals("insert, crew door, owner's update", 3, Regex("sentRows\\[job\\.syncId\\] = ownSend\\(").findAll(sync).count())
        val credit = sync.indexOf("val localJobs = jobsAsRead.map { creditLanded(it, cloudBySyncId[it.syncId]) }")
        assertTrue(credit > 0 && credit < sync.indexOf("for (job in localJobs) {"))
        // The pull reads the rows again, so the credit has to be on disk.
        assertTrue(sync.contains("it.copy(crewBase = credited.crewBase, moneyBase = credited.moneyBase)"))
    }
}
