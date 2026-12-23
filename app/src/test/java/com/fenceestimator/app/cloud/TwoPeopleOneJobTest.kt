package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.jobHoldsUnpushedEdit
import com.fenceestimator.app.data.withBlockedReason
import com.fenceestimator.app.estimate.JobMoney
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone and the office changing the same job at the same time, in different
 * places. An owner's phone sent its whole copy, so fixing a phone number undid
 * the office's notes, date and crew; and a newer office copy replaced the
 * phone's whole row, so work typed with no signal was gone.
 */
class TwoPeopleOneJobTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val t1 = "2026-12-13T09:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!

    private val employees = mapOf("emp-1" to 1L, "emp-2" to 2L)

    /** JobSync's withCloudRefs, as a phone that sees money runs it. */
    private val refs: (CloudJob, Job) -> Job = { cloud, job ->
        when (val es = cloud.assignedEmployeeSyncId) {
            null -> job.copy(assignedEmployeeId = null)
            else -> employees[es]?.let { job.copy(assignedEmployeeId = it) } ?: job
        }
    }
    private val snap: (Job) -> JsonObject = { job ->
        jobSyncSnapshot(job, "co-1", employees.entries.firstOrNull { it.value == job.assignedEmployeeId }?.key, null)
    }

    private val before = CloudJob(
        syncId = "job-1", companyId = "co-1", customerName = "Ann", phone = "555-0100", notes = "gate code 1",
        status = "SENT", scheduledDate = "2026-12-16T13:00:00Z", assignedEmployeeSyncId = "emp-1", wastePercent = 5.0,
        calibrationPixelsPerFoot = 20f, surveyStoragePath = "co-1/job-1/old.jpg", createdAt = t0, updatedAt = t0
    )

    /** The phone's copy, in step with [before]. */
    private val inStep = refs(before, before.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }

    private fun Job.edited(at: String = "2026-12-13T08:30:00+00:00", change: Job.() -> Job) = change().copy(updatedAt = ms(at))

    private fun push(job: Job, cloud: CloudJob): JsonObject {
        // What JobSync builds: this phone's row, every column of it.
        val payload = cloud.copy(
            customerName = job.customerName, phone = job.phone, notes = job.notes, status = job.status.name,
            scheduledDate = job.scheduledDate?.let { CloudTime.format(it) }, wastePercent = job.wastePercent,
            assignedEmployeeSyncId = employees.entries.firstOrNull { it.value == job.assignedEmployeeId }?.key,
            signedAt = job.signedAt?.let { CloudTime.format(it) }, surveyStoragePath = job.surveyStoragePath,
            calibrationPixelsPerFoot = job.calibrationPixelsPerFoot, markupPercent = job.markupPercent
        )
        return ownerRowToPush(payload, job, snap(job), decodeSnapshot(job.crewBase), withCloudIds(snap(refs(cloud, cloud.mergeOnto(job))), cloud))
    }

    private fun pull(cloud: CloudJob, local: Job, keepMoney: Boolean = false) =
        pulledKeepingEdits(cloud, local, keepMoney, snap, refs)

    // ---- the phone's copy is the newer one ----

    @Test
    fun `fixing a phone number leaves what the office changed alone`() {
        val office = before.copy(notes = "gate code 2", scheduledDate = "2026-12-21T13:00:00Z", assignedEmployeeSyncId = "emp-2", status = "DECLINED")
        val sent = push(inStep.edited { copy(phone = "555-0199") }, office)
        assertEquals(JsonPrimitive("555-0199"), sent["phone"])
        listOf("notes", "scheduled_date", "assigned_employee_sync_id", "status").forEach { assertFalse(it, it in sent) }
        // The rest of the row still goes, as before.
        assertTrue("customer_name" in sent)
        assertTrue("markup_percent" in sent)
        // Planted failure: with no snapshot the old whole row goes, stale notes and all.
        assertEquals(JsonPrimitive("gate code 1"), push(inStep.copy(crewBase = null).edited { copy(phone = "1") }, office)["notes"])
    }

    @Test
    fun `the same column changed by both, the newer one stands`() {
        val sent = push(inStep.edited { copy(notes = "dog bites") }, before.copy(notes = "gate code 2"))
        assertEquals(JsonPrimitive("dog bites"), sent["notes"])
    }

    @Test
    fun `something the cloud has never had is still sent`() {
        // Held here since an earlier pull, so it is in the snapshot too.
        val signed = inStep.copy(signedAt = ms(t0)).let { it.copy(crewBase = encodeSnapshot(snap(it))) }
        assertTrue("signed_at" in push(signed.edited { copy(phone = "1") }, before))
    }

    @Test
    fun `a photo and its scale are never from two people`() {
        val sent = push(inStep.edited { copy(surveyStoragePath = "co-1/job-1/new.jpg") }, before.copy(calibrationPixelsPerFoot = 31f))
        assertEquals(JsonPrimitive("co-1/job-1/new.jpg"), sent["survey_storage_path"])
        assertTrue("calibration_pixels_per_foot" in sent)
    }

    @Test
    fun `taking the crew member off reaches the office`() {
        assertEquals(JsonNull, push(inStep.edited { copy(assignedEmployeeId = null) }, before)["assigned_employee_sync_id"])
        // Never a null when nobody was on it to begin with.
        val nobody = before.copy(assignedEmployeeSyncId = null)
        val free = refs(nobody, nobody.toLocalJob()).let { it.copy(crewBase = encodeSnapshot(snap(it))) }
        assertFalse("assigned_employee_sync_id" in push(free.edited { copy(phone = "1") }, before))
    }

    @Test
    fun `somebody hired since this phone last looked keeps the job`() {
        val office = before.copy(assignedEmployeeSyncId = "emp-new")
        val phone = inStep.edited { copy(notes = "dog bites") }
        assertFalse("assigned_employee_sync_id" in push(phone, office))
        // Planted failure: read through this phone's list, nothing had changed.
        assertEquals(JsonPrimitive("emp-1"), snap(refs(office, office.mergeOnto(phone)))["assigned_employee_sync_id"])
        assertEquals(JsonPrimitive("emp-new"), withCloudIds(snap(phone), office)["assigned_employee_sync_id"])
    }

    @Test
    fun `and is shown here once this phone knows them`() {
        val office = before.copy(assignedEmployeeSyncId = "emp-2")
        val still = inStep.copy(updatedAt = ms(t0), lastSyncedAt = ms(t0))
        val taken = refsToAdopt(still, refs(office, still), office)!!
        assertEquals(2L, taken.assignedEmployeeId)
        assertEquals(emptySet<String>(), crewChangedKeys(snap(taken), decodeSnapshot(taken.crewBase)))
        assertNull(refsToAdopt(taken, refs(office, taken), office))
        assertNull("typed on and not sent yet", refsToAdopt(still.edited { copy(assignedEmployeeId = null) }, refs(office, still), office))
    }

    @Test
    fun `a new picture does not keep the old drawing's scale`() {
        val gone = inStep.edited { copy(surveyStoragePath = null, calibrationPixelsPerFoot = null) }
        assertEquals(JsonNull, push(gone, before)["calibration_pixels_per_foot"])
        // Another phone, when the new picture arrives with no scale.
        val swapped = before.copy(surveyStoragePath = "co-1/job-1/new.jpg", calibrationPixelsPerFoot = null)
        assertNull(swapped.mergeOnto(inStep).calibrationPixelsPerFoot)
        // The same picture from a server that says nothing keeps it.
        assertEquals(20f, before.copy(calibrationPixelsPerFoot = null).mergeOnto(inStep).calibrationPixelsPerFoot)
    }

    @Test
    fun `a picture still on this phone does not take the grid's scale from another`() {
        val grid = before.copy(surveyStoragePath = null)
        val onGrid = refs(grid, grid.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        val photo = onGrid.copy(surveyImagePath = "/here.jpg", calibrationPixelsPerFoot = null)
        // Another phone sent the grid's scale back before this one's picture was up.
        val held = grid.mergeOnto(photo).let { it.copy(crewBase = encodeSnapshot(snap(it))) }
        assertNull(held.calibrationPixelsPerFoot)
        // The picture is up: its row says there is no scale.
        val sent = push(held.edited { copy(surveyStoragePath = "co-1/job-1/new.jpg") }, grid)
        assertEquals(JsonPrimitive("co-1/job-1/new.jpg"), sent["survey_storage_path"])
        assertEquals(JsonNull, sent["calibration_pixels_per_foot"])
        // A picture that stays the same sends no such thing.
        val same = inStep.copy(calibrationPixelsPerFoot = null).let { it.copy(crewBase = encodeSnapshot(snap(it))) }
        assertFalse("calibration_pixels_per_foot" in push(same.edited { copy(phone = "1") }, before.copy(calibrationPixelsPerFoot = null)))
    }

    @Test
    fun `no longer held up stays that way`() {
        val held = before.copy(blockedReason = "HOA", blockedAt = t0)
        val here = refs(held, held.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        val row = cloudRowOf(here.edited { copy(blockedReason = "", blockedAt = null) })
        val sent = ownerRowToPush(row.first, row.second, snap(row.second), decodeSnapshot(here.crewBase), snap(refs(held, held.mergeOnto(row.second))))
        assertEquals(JsonNull, sent["blocked_at"])
        assertNull(before.copy(blockedReason = "", blockedAt = null).mergeOnto(here).blockedAt)
    }

    private fun cloudRowOf(job: Job) = before.copy(blockedReason = job.blockedReason, blockedAt = null) to job

    @Test
    fun `customer told goes with the stop it was about`() {
        val held = before.copy(blockedReason = "HOA", blockedAt = t0, customerNotifiedAt = t1)
        val here = refs(held, held.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        assertEquals(ms(t1), here.customerNotifiedAt)
        // The reason is emptied on an owner's phone: the stamp leaves the cloud too.
        val cleared = here.edited { withBlockedReason("", ms(t1)) }
        val payload = before.copy(blockedReason = "", blockedAt = null, customerNotifiedAt = null)
        val sent = ownerRowToPush(payload, cleared, snap(cleared), decodeSnapshot(here.crewBase), snap(refs(held, held.mergeOnto(cleared))))
        assertEquals(JsonNull, sent["customer_notified_at"])
        assertEquals(JsonNull, sent["blocked_at"])
        // A cloud row an older app left the stamp on (no reason, no day) does not hand it back.
        val residue = before.copy(blockedReason = "", blockedAt = null, customerNotifiedAt = t1)
        assertNull(residue.mergeOnto(cleared).customerNotifiedAt)
        assertNull(residue.mergeOnto(here).customerNotifiedAt)
        // While the reason stands, the office's stamp is taken and this phone's own is kept.
        val office = before.copy(blockedReason = "HOA", blockedAt = t0, customerNotifiedAt = t1)
        assertEquals(ms(t1), office.mergeOnto(here.copy(customerNotifiedAt = null)).customerNotifiedAt)
        assertEquals(ms(t1), office.copy(customerNotifiedAt = null).mergeOnto(here).customerNotifiedAt)
        // A phone that never had the stamp sends nothing about it: the office's stays.
        val untold = before.copy(blockedReason = "HOA", blockedAt = t0)
        val never = refs(untold, untold.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        val typed = never.edited { copy(phone = "1") }
        val row = ownerRowToPush(untold.copy(phone = "1"), typed, snap(typed), decodeSnapshot(never.crewBase), snap(refs(office, office.mergeOnto(typed))))
        assertEquals(JsonPrimitive("1"), row["phone"])
        assertFalse("customer_notified_at" in row)
    }

    // ---- the office's copy is the newer one ----

    @Test
    fun `work done with no signal survives a newer office copy`() {
        val local = inStep.edited { copy(notes = "dog bites", status = JobStatus.COMPLETED) }
        val office = before.copy(phone = "555-0200", updatedAt = t1)
        val held = pull(office, local)
        assertEquals("dog bites", held.notes)
        assertEquals(JobStatus.COMPLETED, held.status)
        assertEquals("555-0200", held.phone)
        assertEquals(7L, held.id)
        // Planted failure: the merge this replaces loses both.
        assertEquals("gate code 1", office.mergeOnto(local).notes)

        // It leaves with the next push, and only it counts as changed here.
        assertTrue(held.updatedAt > ms(t1))
        assertTrue(jobHoldsUnpushedEdit(held))
        assertEquals(setOf("notes", "status"), crewChangedKeys(snap(held), decodeSnapshot(held.crewBase)))
        assertEquals(JsonPrimitive("dog bites"), push(held, office)["notes"])
    }

    @Test
    fun `the same column changed by both, the office's newer one stands`() {
        val held = pull(before.copy(notes = "gate code 2", updatedAt = t1), inStep.edited { copy(notes = "dog bites", phone = "1") })
        assertEquals("gate code 2", held.notes)
        assertEquals("1", held.phone)
    }

    @Test
    fun `a date or a crew member the office took off stays off`() {
        val office = before.copy(scheduledDate = null, assignedEmployeeSyncId = null, updatedAt = t1)
        val held = pull(office, inStep.edited { copy(notes = "dog bites") })
        assertNull(held.scheduledDate)
        assertNull(held.assignedEmployeeId)
        assertEquals("dog bites", held.notes)
    }

    @Test
    fun `an 811 date the office cleared stays cleared`() {
        val ticket = before.copy(
            locateTicketNo = "TX-1", locateDigAfter = "2026-12-10T05:00:00Z", locateExpiresAt = "2026-12-12T05:00:00Z"
        )
        val here = refs(ticket, ticket.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        // Called in again: a new number, and the new dates are not known yet.
        val office = ticket.copy(locateTicketNo = "TX-2", locateDigAfter = null, locateExpiresAt = null, updatedAt = t1)
        for (held in listOf(pull(office, here), pull(office, here.edited { copy(notes = "dog bites") }), pull(office, here, keepMoney = true))) {
            assertEquals("TX-2", held.locateTicketNo)
            assertNull("the old ticket's expiry on the new number", held.locateExpiresAt)
            assertNull(held.locateDigAfter)
        }
        // Nor does a phone that has not pulled yet send the old dates back up.
        val phone = here.edited { copy(notes = "dog bites") }
        val payload = ticket.copy(notes = phone.notes)
        val sent = ownerRowToPush(payload, phone, snap(phone), decodeSnapshot(phone.crewBase), snap(refs(office, office.mergeOnto(phone))))
        assertEquals(JsonPrimitive("dog bites"), sent["notes"])
        listOf("locate_ticket_no", "locate_dig_after", "locate_expires_at").forEach { assertFalse(it, it in sent) }
        // A date set here with no signal is still kept and still goes up.
        val set = pull(before.copy(notes = "gate code 2", updatedAt = t1), inStep.edited { copy(locateTicketNo = "TX-9", locateExpiresAt = ms(t1)) })
        assertEquals(ms(t1), set.locateExpiresAt)
        assertEquals("TX-9", set.locateTicketNo)
    }

    @Test
    fun `a job type the office set back to not set stays that way`() {
        val shop = before.copy(jobType = "COMMERCIAL")
        val here = refs(shop, shop.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        val office = shop.copy(jobType = "", updatedAt = t1)
        assertEquals("", pull(office, here).jobType)
        val phone = here.edited { copy(notes = "dog bites") }
        val sent = ownerRowToPush(shop.copy(notes = phone.notes), phone, snap(phone), decodeSnapshot(phone.crewBase), snap(refs(office, office.mergeOnto(phone))))
        assertFalse("job_type" in sent)
        // A row with no such column says nothing about it.
        assertEquals("COMMERCIAL", pull(shop.copy(jobType = null, updatedAt = t1), here).jobType)
    }

    @Test
    fun `an approval the server withdrew is gone from the phone too`() {
        val agreed = before.copy(status = "ACCEPTED", quoteApprovedAt = t0, quoteApprovedName = "Ann", acceptedTotal = 5400.0)
        val here = refs(agreed, agreed.toLocalJob()).let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
        assertTrue(JobMoney.isAccepted(here))
        // The drawing changed: the server takes the approval away and says why.
        val withdrawn = agreed.copy(quoteApprovedAt = null, quoteApprovedName = "", reapprovalRequiredAt = t1, reapprovalReason = "drawing", updatedAt = t1)
        for (money in listOf(false, true)) {
            val held = pull(withdrawn, here, keepMoney = money)
            assertNull("still reads as approved online", held.quoteApprovedAt)
            assertEquals("", held.quoteApprovedName)
            assertFalse(JobMoney.isAccepted(held))
            assertEquals(ms(t1), held.reapprovalRequiredAt)
        }
        // A drawn signature is not the server's to take away, and is still kept.
        val signed = here.copy(signedAt = ms(t0))
        assertEquals(ms(t0), pull(withdrawn, signed).signedAt)
        // Approved again, or the drawing put back: the new date arrives.
        val again = withdrawn.copy(quoteApprovedAt = "2026-12-13T10:00:00+00:00", quoteApprovedName = "Ann", reapprovalRequiredAt = null, updatedAt = "2026-12-13T10:00:00+00:00")
        assertTrue(JobMoney.isAccepted(pull(again, pull(withdrawn, here))))
    }

    @Test
    fun `a signature taken with no signal goes up with its price`() {
        val local = inStep.edited { copy(signedAt = ms("2026-12-13T08:20:00+00:00"), signedContractTotal = 3620.0, signedLinearFeet = 120f) }
        val held = pull(before.copy(notes = "gate code 2", updatedAt = t1), local)
        assertEquals(3620.0, held.signedContractTotal ?: 0.0, 0.001)
        assertEquals(120f, held.signedLinearFeet ?: 0f, 0.001f)
        // The snapshot says the cloud has no signature, so the next push sends it.
        assertFalse("signed_at" in decodeSnapshot(held.crewBase)!!)
    }

    @Test
    fun `nothing unsent, the cloud's copy is taken exactly as before`() {
        val office = before.copy(notes = "gate code 2", updatedAt = t1)
        val plain = refs(office, office.mergeOnto(inStep))
        val expected = plain.copy(crewBase = encodeSnapshot(snap(plain)))
        assertEquals(expected, pull(office, inStep))
        assertFalse(jobHoldsUnpushedEdit(pull(office, inStep)))
        // Edited, but by a build with no snapshot: nothing to tell from.
        val old = inStep.copy(crewBase = null).edited { copy(notes = "dog bites") }
        assertEquals("gate code 2", pull(office, old).notes)
    }

    @Test
    fun `both typed the same thing, nothing is left waiting`() {
        val held = pull(before.copy(notes = "same", updatedAt = t1), inStep.edited { copy(notes = "same") })
        assertFalse(jobHoldsUnpushedEdit(held))
    }

    @Test
    fun `a crew phone keeps its own prices and its field work`() {
        val local = inStep.edited { copy(locateNotes = "gas east", markupPercent = 18.0) }
        val held = pull(before.copy(notes = "gate code 2", markupPercent = 0.0, updatedAt = t1), local, keepMoney = true)
        assertEquals("gas east", held.locateNotes)
        assertEquals("gate code 2", held.notes)
        assertEquals(18.0, held.markupPercent, 0.001)
    }

    // ---- and the sync uses them ----

    @Test
    fun `the sync pushes and pulls through these`() {
        val source = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertTrue(source.contains("from(\"jobs\").update(rowOut)"))
        assertTrue(source.contains("repository.updateJobFromCloud(next)"))
        val row = SyncJson.encodeToJsonElement(CloudJob.serializer(), before).jsonObject
        assertTrue("assigned_employee_sync_id" in row)
    }
}
