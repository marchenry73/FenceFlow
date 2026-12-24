package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.BusinessProfile
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A phone that has never read the company's settings never sends its own
 * factory figures over them (review, 24 Dec 2026).
 *
 * What could happen: a manager installs the app and signs in to a company
 * whose prices the office set long ago. Before the first read of the settings
 * comes back (or on a phone whose own stamp is newer than the company's row:
 * "These prices are right" pressed early, a demo's theme change, a save made
 * signed out) the phone has nothing on record of what the company holds. A
 * pull was refused whenever the phone's stamp was the newer one, so that phone
 * stayed on the factory's tax, markup and labour rate; and its first push,
 * with nothing on record, sent every one of them up as the company's. Every
 * other phone then took them as the newest.
 *
 * Now: with nothing on record the cloud's word is taken, whatever the clocks
 * say; and a push with nothing on record reads the company's row first.
 */
class NeverReadNeverOverwritesTest {

    /** The company, as the office set it. Nothing here equals a default. */
    private val company = BusinessProfile(
        businessName = "Ridgeline Fence", phone = "813-555-0142",
        defaultTaxRatePercent = 6.5, defaultMarkupPercent = 22.0, defaultLaborRatePerFt = 11.25,
        defaultMinimumJobCharge = 350.0, defaultMinimumLaborCharge = 275.0,
        defaultPostSpacingFt = 7f, feetPerDay = 140.0, overtimeAfterHours = 38.0, overtimeMultiplier = 2.0,
    )
    private val cloud: CloudSettings =
        SettingsSync.json.decodeFromJsonElement(CloudSettings.serializer(), companySnapshot(company))

    /** A phone just installed, on which somebody pressed "These prices are right". */
    private val fresh = BusinessProfile(pricesReviewed = true, updatedAt = 9_000_000_000_000L)

    private val money = listOf("tax_rate", "markup", "labor_rate", "min_job_charge", "min_labor_charge")

    @Test
    fun `what would have gone - with nothing on record every factory figure was sent`() {
        val sent = settingsToPush(companySnapshot(fresh), base = null)
        money.forEach { assertTrue("$it was in the blind push", it in sent) }
        assertEquals(JsonPrimitive(BusinessProfile().defaultMarkupPercent), sent["markup"])
        assertFalse("and it is not the company's", sent["markup"] == JsonPrimitive(22.0))
    }

    @Test
    fun `a phone with nothing on record takes the company's settings though its own stamp is newer`() {
        val next = pulledSettings(fresh, cloud, base = null, unsent = true, cloudNewer = false)
        assertEquals(22.0, next.profile.defaultMarkupPercent, 0.0)
        assertEquals(6.5, next.profile.defaultTaxRatePercent, 0.0)
        assertEquals(11.25, next.profile.defaultLaborRatePerFt, 0.0)
        assertEquals(350.0, next.profile.defaultMinimumJobCharge, 0.0)
        assertEquals("Ridgeline Fence", next.profile.businessName)
        assertEquals(38.0, next.profile.overtimeAfterHours, 0.0)
    }

    @Test
    fun `and what it then sends is only what the company did not have, never a price`() {
        val next = pulledSettings(fresh, cloud, base = null, unsent = true, cloudNewer = false)
        val sent = settingsToPush(companySnapshot(next.profile), next.base)
        money.forEach { assertFalse("$it must not be sent", it in sent) }
        assertFalse("business_name" in sent)
        // The answer somebody did give on this phone still goes up.
        assertEquals(JsonPrimitive(true), sent["prices_reviewed"])
        // Nothing sent is a value the company already holds under another figure.
        sent.forEach { (key, value) -> assertTrue("$key overwrites the company's", next.base[key] == null || next.base[key] != value) }
    }

    @Test
    fun `a new company with nothing stored still gets everything this phone holds`() {
        val typed = BusinessProfile(businessName = "New Fence Co", defaultMarkupPercent = 18.0, updatedAt = 5_000L)
        val next = pulledSettings(typed, CloudSettings(), base = null, unsent = true, cloudNewer = false)
        assertEquals(typed, next.profile)
        assertTrue(next.base.isEmpty())
        val sent = settingsToPush(companySnapshot(next.profile), next.base)
        assertEquals(JsonPrimitive(18.0), sent["markup"])
        assertEquals(JsonPrimitive("New Fence Co"), sent["business_name"])
    }

    @Test
    fun `a phone that HAS read the settings keeps its own unsent change, as before`() {
        val base = companySnapshot(company)
        val mine = company.copy(defaultMarkupPercent = 25.0, updatedAt = 9_000L)
        val next = pulledSettings(mine, cloud, base, unsent = true, cloudNewer = false)
        assertEquals(25.0, next.profile.defaultMarkupPercent, 0.0)
        assertEquals(JsonObject(mapOf("markup" to JsonPrimitive(25.0))), settingsToPush(companySnapshot(next.profile), next.base))
    }

    @Test
    fun `prices reviewed on a phone that has read the settings is still sent after a pull`() {
        val base = companySnapshot(company)
        val mine = company.copy(pricesReviewed = true, updatedAt = 9_000L)
        listOf(true, false).forEach { unsent ->
            val next = pulledSettings(mine, cloud, base, unsent = unsent, cloudNewer = true)
            assertTrue(next.profile.pricesReviewed)
            assertEquals("unsent=$unsent", JsonPrimitive(true), settingsToPush(companySnapshot(next.profile), next.base)["prices_reviewed"])
        }
        // Once the company holds it, nothing is left to say.
        val held = SettingsSync.json.decodeFromJsonElement(CloudSettings.serializer(), companySnapshot(mine))
        val next = pulledSettings(mine, held, base, unsent = false, cloudNewer = true)
        assertFalse("prices_reviewed" in settingsToPush(companySnapshot(next.profile), next.base))
    }

    /** The wiring, which needs a running app to exercise. */
    @Test
    fun `a push with nothing on record reads the company's row before it sends`() {
        val send = code("cloud/SettingsSync.kt").substringAfter("private suspend fun send(").substringBefore("private fun decodeBase(")
        val ask = send.indexOf("if (decodeBase(store.companyBase()) == null) {")
        val read = send.indexOf("from(\"company_settings\")")
        val took = send.indexOf("if (row != null) absorb(store, row)")
        val save = send.indexOf("\"save_company_settings\"")
        assertTrue("asks, reads, takes, then sends", ask in 1 until read && read < took && took < save)
        // Its own company's row and no other: never an unfiltered read.
        assertTrue("eq(\"company_id\", company)" in send.substring(read, took))
        assertTrue("checkNotNull(signedInCompany())" in send.substring(ask, read))
        assertTrue("signedInCompany is never set", "SettingsSync.signedInCompany =" in code("FenceEstimatorApp.kt"))
    }

    @Test
    fun `a pull that found an unsent edit keeps it unsent and sends what is left`() {
        val sync = code("cloud/SettingsSync.kt")
        val absorb = sync.substringAfter("private suspend fun absorb(").substringBefore("\n}\n")
        assertTrue("store.recordCompanyBase(next.base.toString(), sent = !unsent)" in absorb)
        val take = sync.substringAfter("private suspend fun take(").substringBefore("private class Absorbed")
        assertTrue("if (taken.unsent) send(store)" in take)
    }

    @Test
    fun `a visitor's theme or language change in the demo is the phone's own, never a company edit`() {
        val save = code("ui/settings/SettingsViewModel.kt").substringAfter("fun save(profile: BusinessProfile, opened: BusinessProfile)").substringBefore("fun saveTier(")
        val guest = save.substringAfter("if (guest) {").substringBefore("} else {")
        assertTrue("settingsStore.saveDevicePrefs(" in guest)
        assertFalse("settingsStore.save(" in guest)
        assertTrue("no push for a demo", save.indexOf("if (guest) { _saved.tryEmit(true); return@launch }") in 1 until save.indexOf("SettingsSync.push("))
    }

    private fun code(path: String): String {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val src = File(root, "com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
        return Regex("""/\*[\s\S]*?\*/""").replace(src, "")
            .lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }
}
