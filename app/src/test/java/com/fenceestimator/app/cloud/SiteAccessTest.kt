package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.SchemaV62
import com.fenceestimator.app.ui.customers.CustomerEntry
import com.fenceestimator.app.ui.customers.nextJobFor
import com.fenceestimator.app.ui.jobs.jobMatchesQuery
import com.fenceestimator.app.ui.jobs.newPricedJob
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The gate code and the second phone (r118). A column the server does not have
 * gets the whole job refused, so until the server has named them nothing about
 * them may leave the phone.
 */
class SiteAccessTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val t1 = "2026-12-13T09:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!

    private val snap: (Job) -> JsonObject = { jobSyncSnapshot(it, "co-1", null, null) }
    private val refs: (CloudJob, Job) -> Job = { _, job -> job }

    /** As a server without r118 sends it. */
    private val old = CloudJob(syncId = "job-1", companyId = "co-1", customerName = "Ann", createdAt = t0, updatedAt = t0)
    private val known = old.copy(siteAccess = "", secondPhone = "")

    private fun inStep(cloud: CloudJob) = cloud.toLocalJob().let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }
    private fun Job.edited(change: Job.() -> Job) = change().copy(updatedAt = ms("2026-12-13T08:30:00+00:00"))

    @Test
    fun `a server without the columns is never sent them`() {
        val here = inStep(old).edited { copy(notes = "dog bites") }
        val sent = snap(here)
        assertFalse("site_access" in sent)
        assertFalse("second_phone" in sent)
        // Nor for a job started here before anything has been heard.
        assertNull(newPricedJob(BusinessProfile(), emptyList()).siteAccess)
    }

    @Test
    fun `the first word of the server is taken though no clock moved`() {
        val here = inStep(old)
        assertNull("nothing new, nothing written", officeFactsToAdopt(here, old))
        val heard = officeFactsToAdopt(here, known)!!
        assertEquals("", heard.siteAccess)
        assertEquals("", heard.secondPhone)
        assertEquals(here.updatedAt, heard.updatedAt)
        assertNull("once", officeFactsToAdopt(heard, known))
        assertEquals("it is not an edit", emptySet<String>(), crewChangedKeys(snap(heard), decodeSnapshot(heard.crewBase)))

        // So a code typed after that outlives a newer office copy of the job.
        val typed = heard.edited { copy(siteAccess = "4411") }
        val held = pulledKeepingEdits(known.copy(notes = "x", updatedAt = t1), typed, false, snap, refs)
        assertEquals("4411", held.siteAccess)
        assertEquals("x", held.notes)
        // Planted failure: left out of the snapshot, the server's blank wins.
        val bare = typed.copy(crewBase = here.crewBase)
        assertEquals("", pulledKeepingEdits(known.copy(updatedAt = t1), bare, false, snap, refs).siteAccess)
    }

    @Test
    fun `a crew phone updated after the code was typed still gets it`() {
        // The old version took the job, clock and all, and knew nothing of the code.
        val here = inStep(old).copy(cancellationRetained = 50.0)
        val cloud = known.copy(siteAccess = "4411", secondPhone = "555-0199")
        for (scope in listOf(MoneyScope.DENIED, MoneyScope.UNKNOWN)) {
            val heard = quietFactsToAdopt(here, cloud, scope) { error("the crew's view names nobody") }!!
            assertEquals("4411", heard.siteAccess)
            assertEquals("555-0199", heard.secondPhone)
            assertEquals(here.updatedAt, heard.updatedAt)
            // The crew's view does not carry this, and its silence empties nothing.
            assertEquals(50.0, heard.cancellationRetained)
            assertEquals("no edit of this phone's", emptySet<String>(), crewChangedKeys(snap(heard), decodeSnapshot(heard.crewBase)))
            assertNull("once", quietFactsToAdopt(heard, cloud, scope) { heard })
            assertNull("a server without them", quietFactsToAdopt(here, old, scope) { here })
        }
        assertEquals("4411", quietFactsToAdopt(inStep(old), cloud, MoneyScope.ALLOWED) { inStep(old) }!!.siteAccess)
        // The pull asks on every phone, not only on one that may see money.
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertTrue(Regex("""else if \(cloudJob\.syncId !in pushedThisPass\) \{[^}]*quietFactsToAdopt\(local, cloudJob, scope\)""").containsMatchIn(sync))
    }

    @Test
    fun `typed here it goes up, emptied here it goes up empty`() {
        val here = inStep(known.copy(siteAccess = "1234")).edited { copy(siteAccess = "", secondPhone = "Anna 555-0199") }
        val cloud = known.copy(siteAccess = "1234")
        val payload = cloud.copy(siteAccess = here.siteAccess, secondPhone = here.secondPhone)
        val sent = ownerRowToPush(payload, here, snap(here), decodeSnapshot(here.crewBase), snap(cloud.mergeOnto(here)))
        assertEquals(JsonPrimitive(""), sent["site_access"])
        assertEquals(JsonPrimitive("Anna 555-0199"), sent["second_phone"])
    }

    @Test
    fun `emptied in the office it is emptied here, and a silent server empties nothing`() {
        val here = inStep(known.copy(siteAccess = "1234"))
        assertEquals("", known.copy(updatedAt = t1).mergeOnto(here).siteAccess)
        assertEquals("", known.copy(updatedAt = t1).mergeOnto(here, keepMoney = true).siteAccess)
        assertEquals("1234", old.copy(updatedAt = t1).mergeOnto(here).siteAccess)
    }

    @Test
    fun `a crew phone does not send them`() {
        val row = buildCrewSaveJobPayload(known.copy(siteAccess = "1234"), onlyKeys = setOf("site_access", "second_phone"))
        assertEquals(setOf("sync_id"), row.keys)
    }

    @Test
    fun `two people changing the code are told`() {
        val base = snap(inStep(known))
        val lost = JsonObject(base + ("site_access" to JsonPrimitive("1")))
        val stands = JsonObject(base + ("site_access" to JsonPrimitive("2")))
        assertEquals(mapOf("site_access" to "1"), lostInClash(base, lost, stands))
    }

    @Test
    fun `the next job for a customer brings the number, and the code only with the address`() {
        val a = Job(id = 1, customerName = "Ann", address = "1 Oak St", siteAccess = "4411", secondPhone = "555-0199")
        val new = newPricedJob(BusinessProfile(), emptyList(), siteAccess = true)
        nextJobFor(CustomerEntry(listOf(a)), new).let {
            assertEquals("4411", it.siteAccess)
            assertEquals("555-0199", it.secondPhone)
        }
        // Two addresses: no telling whose gate it is.
        nextJobFor(CustomerEntry(listOf(a, a.copy(id = 2, address = "9 Elm St"))), new).let {
            assertEquals("", it.siteAccess)
            assertEquals("555-0199", it.secondPhone)
        }
        // A server that keeps neither gets neither.
        assertNull(nextJobFor(CustomerEntry(listOf(a)), newPricedJob(BusinessProfile(), emptyList())).siteAccess)
    }

    @Test
    fun `a search finds the second number`() {
        val job = Job(phone = "555-0100", secondPhone = "Anna (305) 555-0199")
        assertTrue(jobMatchesQuery(job, "305-555-0199"))
        assertFalse(jobMatchesQuery(Job(phone = "555-0100"), "0199"))
    }

    @Test
    fun `the phone's own upgrade adds both, empty`() {
        // And the reason a quote was lost (LostReasonsTest), in the same version.
        assertEquals(
            listOf("siteAccess", "secondPhone", "lostReason").map { "ALTER TABLE `jobs` ADD COLUMN `$it` TEXT" },
            SchemaV62.MIGRATION_61_62_STATEMENTS
        )
    }

    @Test
    fun `the crew screen shows the code whatever the company hides`() {
        val source = File("src/main/java/com/fenceestimator/app/ui/crew/CrewJobScreen.kt").readText()
        // Except to somebody who is no longer on the job and only keeps a copy of it.
        assertTrue(source.contains("val kept = currentJob.accessEndedAt != null"))
        assertTrue(source.contains("if (!kept && !currentJob.siteAccess.isNullOrBlank()) {"))
        assertEquals("shown in one place", 1, Regex("""siteAccess\.isNullOrBlank""").findAll(source).count())
        assertTrue(source.contains("if (crewProfile.crewSeesPhone && !currentJob.secondPhone.isNullOrBlank())"))
    }
}
