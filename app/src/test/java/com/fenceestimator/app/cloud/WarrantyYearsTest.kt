package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.WarrantyPeriod
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant

/**
 * Plan item A8, first part: the contract's warranty is the company's own.
 *
 * The office sets "Workmanship warranty (years)" (company_settings key
 * quote_warranty_years) and the customer's quote page shows it; the phone's
 * contract printed "one year" whatever was set.
 */
class WarrantyYearsTest {

    @Test
    fun `the stored value is read as the quote page reads it, a whole number from 1 to 50`() {
        assertEquals(5, WarrantyPeriod.yearsOf(JsonPrimitive(5)))
        assertEquals(5, WarrantyPeriod.yearsOf(JsonPrimitive(5.0)))
        assertEquals(1, WarrantyPeriod.yearsOf(JsonPrimitive(1)))
        assertEquals(50, WarrantyPeriod.yearsOf(JsonPrimitive(50)))
        for (notSet in listOf(JsonPrimitive(0), JsonPrimitive(51), JsonPrimitive(-2), JsonPrimitive(2.5),
            JsonPrimitive("5"), JsonPrimitive(true), JsonNull, null)) {
            assertNull("$notSet", WarrantyPeriod.yearsOf(notSet))
        }
    }

    @Test
    fun `a contract not yet signed, or signed from tonight's app on, takes the company's years`() {
        assertEquals(Instant.parse("2026-12-23T00:00:00Z").toEpochMilli(), WarrantyPeriod.COMPANY_YEARS_SINCE)
        val after = WarrantyPeriod.COMPANY_YEARS_SINCE + 1
        val before = WarrantyPeriod.COMPANY_YEARS_SINCE - 1
        assertEquals(5, WarrantyPeriod.yearsFor(5, null))
        assertEquals(5, WarrantyPeriod.yearsFor(5, after))
        assertEquals("signed on the old paper: it keeps printing one year", 1, WarrantyPeriod.yearsFor(5, before))
        assertEquals(1, WarrantyPeriod.yearsFor(null, null))
        assertEquals(1, WarrantyPeriod.yearsFor(0, null))
        assertEquals(1, WarrantyPeriod.yearsFor(99, null))
    }

    @Test
    fun `the words fill the contract's sentence in each language`() {
        assertEquals("one year", WarrantyPeriod.words(1, AppLanguage.ENGLISH))
        assertEquals("5 years", WarrantyPeriod.words(5, AppLanguage.ENGLISH))
        assertEquals("un año", WarrantyPeriod.words(1, AppLanguage.SPANISH))
        assertEquals("5 años", WarrantyPeriod.words(5, AppLanguage.SPANISH))
        assertEquals("un an", WarrantyPeriod.words(1, AppLanguage.FRENCH))
        assertEquals("5 ans", WarrantyPeriod.words(5, AppLanguage.FRENCH))
    }

    @Test
    fun `the pull takes the office's years, absent keeps the phone's, an emptied box is not set`() {
        val phone = BusinessProfile(warrantyYears = 3)
        assertEquals(5, phone.mergedWith(CloudSettings(warrantyYears = JsonPrimitive(5))).warrantyYears)
        assertEquals(3, phone.mergedWith(CloudSettings()).warrantyYears)
        assertNull(phone.mergedWith(CloudSettings(warrantyYears = JsonPrimitive(0))).warrantyYears)
    }

    @Test
    fun `a value the phone cannot read does not fail the whole settings read`() {
        val row = """{"markup":12.5,"quote_warranty_years":"five"}"""
        val read = SettingsSync.json.decodeFromString(CloudSettings.serializer(), row)
        assertEquals(12.5, read.markup!!, 0.0)
        assertNull(BusinessProfile().mergedWith(read).warrantyYears)
        val good = SettingsSync.json.decodeFromString(CloudSettings.serializer(), """{"quote_warranty_years":10}""")
        assertEquals(10, BusinessProfile().mergedWith(good).warrantyYears)
    }

    @Test
    fun `never pushed, and the settings screen's save keeps what was pulled`() {
        val withYears = BusinessProfile(warrantyYears = 7)
        assertFalse("quote_warranty_years" in companySnapshot(withYears).keys)
        // Pulled while the form was open: the form's copy of the profile is older.
        val opened = BusinessProfile(warrantyYears = 2)
        val stored = BusinessProfile(warrantyYears = 7)
        assertEquals(7, settingsFormOver(opened, opened, stored).warrantyYears)
    }

    @Test
    fun `the contract fills its period from the company's years and the signing date`() {
        val pdf = listOf(File("src/main/java/com/fenceestimator/app/estimate/PdfExporter.kt"),
            File("app/src/main/java/com/fenceestimator/app/estimate/PdfExporter.kt")).first { it.isFile }.readText()
        assertTrue(pdf.contains("WarrantyPeriod.yearsFor(business.warrantyYears, job.signedAt)"))
        assertFalse("the hard-coded year", pdf.contains("pick(\"one year\""))
    }
}
