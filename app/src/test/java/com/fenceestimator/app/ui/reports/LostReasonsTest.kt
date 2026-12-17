package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CloudJob
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.buildCrewSaveJobPayload
import com.fenceestimator.app.cloud.crewChangedKeys
import com.fenceestimator.app.cloud.decodeSnapshot
import com.fenceestimator.app.cloud.encodeSnapshot
import com.fenceestimator.app.cloud.jobSyncSnapshot
import com.fenceestimator.app.cloud.mergeOnto
import com.fenceestimator.app.cloud.officeFactsToAdopt
import com.fenceestimator.app.cloud.ownerRowToPush
import com.fenceestimator.app.cloud.toLocalJob
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.ui.components.LostReasons
import com.fenceestimator.app.ui.jobs.asksWhyLost
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Why a quote was lost (r119): one list on the phone and in the office, a count
 * per reason, and nothing sent to a server that does not keep it.
 */
class LostReasonsTest {

    /** Unit tests run in app/, or in the project's root. */
    private fun file(path: String): File = listOf(File(path), File("../$path")).first { it.exists() }

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val old = CloudJob(syncId = "job-1", companyId = "co-1", customerName = "Ann", createdAt = t0, updatedAt = t0)
    private fun snap(job: Job) = jobSyncSnapshot(job, "co-1", null, null)
    private fun inStep(cloud: CloudJob) = cloud.toLocalJob().let { it.copy(id = 7, crewBase = encodeSnapshot(snap(it))) }

    private fun job(id: Long, reason: String?, status: JobStatus = JobStatus.DECLINED) =
        Job(id = id, customerName = "c$id", lostReason = reason, status = status)

    @Test
    fun `the phone offers the office's list, in the same stored words and the same order`() {
        val lib = file("website/js/lib/lost-reasons.mjs").readText()
        val list = lib.substringAfter("export const LOST_REASONS = [").substringBefore("];")
        val office = Regex("\\['([^']+)', '\\w+']").findAll(list).map { it.groupValues[1] }.toList()
        assertTrue("the office's list was found", office.size > 5)
        assertEquals(office, LostReasons.LISTED.map { it.first })
    }

    @Test
    fun `every label is there in the three languages`() {
        val names = { dir: String ->
            Regex("<string name=\"(\\w+)\">").findAll(file("app/src/main/res/$dir/strings_lost_reason.xml").readText())
                .map { it.groupValues[1] }.toList()
        }
        assertEquals(names("values"), names("values-es"))
        assertEquals(names("values"), names("values-fr"))
        assertEquals(R.string.lost_price, LostReasons.labelRes(" price  TOO high"))
        assertEquals(R.string.lost_not_recorded, LostReasons.labelRes(""))
        assertNull("a newer list's word is shown as it is", LostReasons.labelRes("Moved away"))
    }

    @Test
    fun `declined jobs are counted per reason, and the ones without a reason come last`() {
        val rows = lostReasonRows(
            listOf(
                job(1, ""), job(2, ""), job(3, ""), job(4, "Price too high"), job(5, "price too high "),
                job(6, "Postponed"), job(7, null),
                // Won after all, or still out: an old reason does not count.
                job(8, "Price too high", JobStatus.ACCEPTED), job(9, "Postponed", JobStatus.SENT)
            )
        )!!
        assertEquals(listOf("price too high" to 2, "postponed" to 1, "" to 4), rows.map { it.key to it.jobs.size })
    }

    @Test
    fun `a server that keeps no reasons gives no chart, not a chart of blanks`() {
        assertNull(lostReasonRows(listOf(job(1, null), job(2, null))))
        assertNull(lostReasonRows(emptyList()))
        assertEquals("kept, and nothing declined", emptyList<LostReasonRow>(), lostReasonRows(listOf(job(1, "", JobStatus.SENT))))
    }

    @Test
    fun `it is sent only once the server has named it, and never by a crew phone`() {
        val here = inStep(old)
        assertFalse("lost_reason" in snap(here))
        val known = old.copy(lostReason = "")
        val heard = officeFactsToAdopt(here, known)!!
        assertEquals("", heard.lostReason)
        assertEquals("no clock moved", here.updatedAt, heard.updatedAt)
        assertEquals("it is not an edit", emptySet<String>(), crewChangedKeys(snap(heard), decodeSnapshot(heard.crewBase)))
        assertNull("once", officeFactsToAdopt(heard, known))

        val picked = heard.copy(lostReason = "Postponed", updatedAt = CloudTime.parseMillis(t0)!! + 1000)
        val sent = ownerRowToPush(
            known.copy(lostReason = "Postponed"), picked, snap(picked), decodeSnapshot(picked.crewBase), snap(known.mergeOnto(picked))
        )
        assertEquals(JsonPrimitive("Postponed"), sent["lost_reason"])
        assertEquals(setOf("sync_id"), buildCrewSaveJobPayload(known.copy(lostReason = "x"), onlyKeys = setOf("lost_reason")).keys)
    }

    @Test
    fun `the choice is there on a declined job only, for who may edit it and once the server keeps it`() {
        assertTrue(asksWhyLost(job(1, ""), mayEdit = true))
        assertFalse(asksWhyLost(job(1, ""), mayEdit = false))
        assertFalse(asksWhyLost(job(1, null), mayEdit = true))
        assertFalse(asksWhyLost(job(1, "Postponed", JobStatus.SENT), mayEdit = true))
        // The demo may look and change nothing.
        val status = file("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailMoreSections.kt").readText()
        assertTrue(status.contains("if (asksWhyLost(job, mayEdit = fullControl && editable)) {"))
    }

    @Test
    fun `taken back in the office it is taken back here, and a silent server empties nothing`() {
        val here = inStep(old.copy(lostReason = "Postponed"))
        assertEquals("", old.copy(lostReason = "").mergeOnto(here).lostReason)
        assertEquals("Postponed", old.mergeOnto(here).lostReason)
    }
}
