package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.ui.components.LeadSources
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Where customers come from: one list on the phone and in the office, and a close rate per source. */
class LeadSourcesTest {

    /** Unit tests run in app/, or in the project's root. */
    private fun file(path: String): File = listOf(File(path), File("../$path")).first { it.exists() }

    private fun job(id: Long, source: String, status: JobStatus = JobStatus.ACCEPTED) =
        Job(id = id, customerName = "c$id", referralSource = source, status = status)

    @Test
    fun `the phone offers the office's list, in the same stored words and the same order`() {
        val page = file("website/dashboard.html").readText()
        val list = page.substringAfter("const REFERRAL_SOURCES = [").substringBefore("];")
        val office = Regex("\\['([^']+)', '\\w+']").findAll(list).map { it.groupValues[1] }.toList()
        assertTrue("the office's list was found", office.size > 5)
        assertEquals(office, LeadSources.LISTED.map { it.first })
    }

    @Test
    fun `every label is there in the three languages`() {
        val names = { dir: String ->
            Regex("<string name=\"(\\w+)\">").findAll(file("app/src/main/res/$dir/strings_lead_source.xml").readText())
                .map { it.groupValues[1] }.toList()
        }
        assertEquals(names("values"), names("values-es"))
        assertEquals(names("values"), names("values-fr"))
    }

    @Test
    fun `spelling does not matter for a listed source, and anything else is shown as typed`() {
        assertEquals(R.string.lead_google, LeadSources.labelRes(" google  SEARCH "))
        assertEquals(R.string.lead_imported, LeadSources.labelRes("Imported"))
        assertEquals(R.string.lead_not_recorded, LeadSources.labelRes("  "))
        assertNull(LeadSources.labelRes("Home show 2026"))
        assertEquals("Home show 2026", LeadSources.tidy(" Home  show 2026 "))
    }

    @Test
    fun `one source typed three ways is one row, and a source that only brings quotes is a row too`() {
        val jobs = listOf(
            job(1, "Yard sign"), job(2, "yard sign "), job(3, "YARD  SIGN", JobStatus.SENT),
            job(4, "Lead service", JobStatus.DECLINED), job(5, "Lead service", JobStatus.SENT),
            job(6, "Facebook", JobStatus.DRAFT), job(7, "", JobStatus.COMPLETED),
            // Agreed, then cancelled: a quote that went out, not a sale.
            job(8, "Realtor").copy(cancelledAt = 1L)
        )
        val rows = leadSourceRows(jobs)
        assertEquals(listOf("yard sign", "", "lead service", "realtor"), rows.map { it.key })
        assertEquals(listOf(67, 100, 0, 0), rows.map { it.closePercent })
        assertEquals(LeadSourceRow("lead service", "Lead service", quotes = 2, won = 0, declined = 1), rows[2])
        // The same counts as the report's own "quotes sent" and "jobs won".
        assertEquals(jobs.count { it.status != JobStatus.DRAFT }, rows.sumOf { it.quotes })
        assertEquals(jobs.count { it.isWon }, rows.sumOf { it.won })
    }
}
