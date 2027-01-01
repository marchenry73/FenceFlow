package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The office engine version is compared as numbers, not as a string. */
class EngineVersionTest {
    @Test fun `two-digit patch sorts after one-digit`() {
        assertTrue(engineVersionIsNewer("2026.09.10", "2026.09.9"))
        assertFalse(engineVersionIsNewer("2026.09.9", "2026.09.10"))
    }
    @Test fun `equal is not newer`() {
        assertFalse(engineVersionIsNewer("2026.09.1", "2026.09.1"))
    }
    /** What the sync does and what the estimate screen says are one rule. */
    @Test fun `a total the sync holds back is said on the estimate`() {
        assertTrue(officePriceStands("OFFICE", "2026.12.31", ours = "2026.12.7"))
        assertFalse("caught up", officePriceStands("OFFICE", "2026.12.31", ours = "2026.12.31"))
        assertFalse("a phone priced it", officePriceStands("PHONE", "2026.12.31", ours = "2026.12.7"))
        assertFalse("nobody noted which", officePriceStands("OFFICE", " ", ours = "2026.12.7"))
        fun src(path: String) = java.io.File("src/main/java/com/fenceestimator/app/$path").readText()
        assertTrue("officeEngineIsNewer = officePriceStands(cloudJob.pricedBy.orEmpty(), officeEngine)" in src("cloud/JobSync.kt"))
        val screen = src("ui/estimate/EstimateScreen.kt")
        assertTrue("officePriceHold(currentJob.pricedBy, currentJob.pricingEngineVersion, currentJob.quoteSentAt != null)" in screen)
        assertTrue("R.string.est_office_price_stands" in screen && "R.string.est_office_price_sent" in screen)
    }
    /** The sync writes over an office total only while the quote has not gone out. */
    @Test fun `a sent quote keeps the office's price whatever the version, and is said as that`() {
        assertEquals(OfficePriceHold.QUOTE_SENT, officePriceHold("OFFICE", "2026.12.7", quoteSent = true, ours = "2026.12.31"))
        assertEquals("updating would not help", OfficePriceHold.QUOTE_SENT, officePriceHold("OFFICE", "2027.1.9", quoteSent = true, ours = "2026.12.31"))
        assertEquals(OfficePriceHold.NEWER_APP, officePriceHold("OFFICE", "2027.1.9", quoteSent = false, ours = "2026.12.31"))
        assertEquals(OfficePriceHold.NONE, officePriceHold("OFFICE", "2026.12.31", quoteSent = false, ours = "2026.12.31"))
        assertEquals(OfficePriceHold.NONE, officePriceHold("PHONE", "2027.1.9", quoteSent = true, ours = "2026.12.31"))
        val sync = java.io.File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertTrue("if (cloudJob.quoteSentAt == null) {" in sync.substringAfter("officePriced -> {"))
    }
    /** Pricing moves no clock on the server, so the pull has to take who priced it by itself. */
    @Test fun `who priced the job last reaches the phone though its clock stood still`() {
        val t0 = "2026-12-30T10:00:00+00:00"
        val before = CloudJob(syncId = "job-1", companyId = "co-1", customerName = "Ann", createdAt = t0, updatedAt = t0)
        val here = before.toLocalJob().copy(id = 7)
        fun heard(local: com.fenceestimator.app.data.Job, cloud: CloudJob, scope: MoneyScope = MoneyScope.ALLOWED) =
            quietFactsToAdopt(local, cloud, scope) { local }
        val office = before.copy(pricedBy = "OFFICE", pricedAt = "2026-12-31T10:00:00+00:00", pricingEngineVersion = "2027.1.9")
        val told = heard(here, office)!!
        assertEquals(OfficePriceHold.NEWER_APP, officePriceHold(told.pricedBy, told.pricingEngineVersion, quoteSent = false, ours = "2026.12.31"))
        assertEquals("not an edit", here.updatedAt, told.updatedAt)
        assertEquals("once", null, heard(told, office))
        // Priced again by a phone: the office's price no longer stands, and is not said to.
        val phone = office.copy(pricedBy = "APP", pricedAt = "2026-12-31T11:00:00+00:00", pricingEngineVersion = "2026.12.31")
        val again = heard(told, phone)!!
        assertEquals(OfficePriceHold.NONE, officePriceHold(again.pricedBy, again.pricingEngineVersion, quoteSent = true, ours = "2026.12.31"))
        assertEquals("a blank empties nothing", null, heard(told, before.copy(pricedBy = "", pricingEngineVersion = "")))
        assertEquals("not for a phone that may not see money", null, heard(here, office, MoneyScope.DENIED))
    }
    @Test fun `missing components count as zero and junk does not throw`() {
        assertTrue(engineVersionIsNewer("2026.10", "2026.09.1"))
        assertFalse(engineVersionIsNewer("", "2026.09.1"))
        assertFalse(engineVersionIsNewer("garbage", "2026.09.1"))
    }
}
