package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.BusinessProfile
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The office and a phone both change the company's settings.
 *
 * The phone used to send every setting it held on every save, so changing the
 * review message put last week's markup back over the office's, and a save
 * made with no signal was never sent again.
 */
class TwoPeopleOneSettingTest {

    /** Nothing here equals a default, so a value that came from nowhere shows. */
    private val start = BusinessProfile(
        businessName = "Ridgeline Fence", ownerName = "Dana", phone = "813-555-0142",
        email = "dana@ridgeline.example", licenseNumber = "L-1",
        defaultTaxRatePercent = 6.5, defaultMarkupPercent = 12.0, defaultLaborRatePerFt = 11.25,
        defaultMinimumJobCharge = 150.0, defaultMinimumLaborCharge = 175.0, defaultGateRatePerFt = 45.0,
        defaultPostSpacingFt = 8f, defaultConcreteBagsPerPost = 2f, feetPerDay = 140.0,
        overtimeAfterHours = 38.0, overtimeMultiplier = 2.0,
        reviewRequestTemplate = "Old words", updatedAt = 1_000L
    )
    private val base = companySnapshot(start)

    private fun office(blob: String): CloudSettings = cloudJson.decodeFromString(CloudSettings.serializer(), blob)

    /** The whole cloud row with some keys changed by the office. */
    private fun rowWith(vararg changed: Pair<String, JsonPrimitive>): CloudSettings =
        office(JsonObject(base + changed).toString())

    private fun pull(
        local: BusinessProfile, cloud: CloudSettings, base: JsonObject? = this.base,
        unsent: Boolean = false, cloudNewer: Boolean = true
    ) = pulledSettings(local, cloud, base, unsent, cloudNewer)

    @Test
    fun `saving one setting sends that one only`() {
        val sent = settingsToPush(companySnapshot(start.copy(reviewRequestTemplate = "New words")), base)
        assertEquals(setOf("review_template"), sent.keys)
    }

    @Test
    fun `control - the whole copy did carry the old markup`() {
        // What every push sent before, and still sends when nothing is known.
        val sent = settingsToPush(companySnapshot(start.copy(reviewRequestTemplate = "New words")), null)
        assertEquals(JsonPrimitive(12.0), sent["markup"])
        assertTrue(sent.size > 15)
    }

    @Test
    fun `saving with nothing changed sends nothing`() {
        assertTrue(settingsToPush(companySnapshot(start), base).isEmpty())
    }

    @Test
    fun `a setting the cloud never had is still sent`() {
        val sent = settingsToPush(companySnapshot(start), JsonObject(base - "feet_per_day"))
        assertEquals(setOf("feet_per_day"), sent.keys)
    }

    @Test
    fun `a snapshot read back from the phone equals itself`() {
        // Kept as text. 6f or 15.0 written another way would look changed.
        val back = SettingsSync.json.parseToJsonElement(base.toString()) as JsonObject
        assertTrue(settingsToPush(companySnapshot(start), back).isEmpty())
    }

    @Test
    fun `what each side changed is kept`() {
        val mine = start.copy(reviewRequestTemplate = "New words")
        val next = pull(mine, rowWith("markup" to JsonPrimitive(20.0)), unsent = true)
        assertEquals("New words", next.profile.reviewRequestTemplate)
        assertEquals(20.0, next.profile.defaultMarkupPercent, 0.0)
        // And only this phone's own change is left to send.
        assertEquals(setOf("review_template"), settingsToPush(companySnapshot(next.profile), next.base).keys)
    }

    @Test
    fun `both changed the same one - the newer stands`() {
        val mine = start.copy(defaultMarkupPercent = 18.0)
        val row = rowWith("markup" to JsonPrimitive(20.0))
        assertEquals(20.0, pull(mine, row, unsent = true, cloudNewer = true).profile.defaultMarkupPercent, 0.0)
        assertEquals(18.0, pull(mine, row, unsent = true, cloudNewer = false).profile.defaultMarkupPercent, 0.0)
    }

    @Test
    fun `a newer row that did not touch my setting does not undo it`() {
        val mine = start.copy(defaultMarkupPercent = 18.0)
        val next = pull(mine, rowWith("phone" to JsonPrimitive("1")), unsent = true)
        assertEquals(18.0, next.profile.defaultMarkupPercent, 0.0)
        assertEquals("1", next.profile.phone)
    }

    @Test
    fun `a phone whose clock runs ahead still takes the office's change`() {
        val next = pull(start, rowWith("labor_rate" to JsonPrimitive(14.0)), cloudNewer = false)
        assertEquals(14.0, next.profile.defaultLaborRatePerFt, 0.0)
    }

    @Test
    fun `my overtime rule survives a pull that says nothing of it`() {
        val mine = start.copy(overtimeAfterHours = 44.0)
        val cloud = office(JsonObject(base - "ot_after_hours").toString())
        assertEquals(44.0, pull(mine, cloud, unsent = true).profile.overtimeAfterHours, 0.0)
    }

    @Test
    fun `the first pull takes what the cloud says and knows only that`() {
        val next = pull(start, office("""{"markup":20}"""), base = null)
        assertEquals(20.0, next.profile.defaultMarkupPercent, 0.0)
        assertEquals(11.25, next.profile.defaultLaborRatePerFt, 0.0)
        assertEquals("only what the cloud said is known", setOf("markup"), next.base.keys)
        // Review, 24 Dec: also when this phone's own stamp is the newer one. That
        // pull used to be refused (null) for good; see NeverReadNeverOverwritesTest.
        val ahead = pull(start, rowWith("markup" to JsonPrimitive(20.0)), base = null, cloudNewer = false)
        assertEquals(20.0, ahead.profile.defaultMarkupPercent, 0.0)
    }

    @Test
    fun `a settings screen opened before the office's change does not undo it`() {
        val stored = start.copy(defaultMarkupPercent = 20.0, defaultGateRatePerFt = 60.0)
        val saved = settingsFormOver(start.copy(phone = "new"), opened = start, stored = stored)
        assertEquals("new", saved.phone)
        assertEquals(20.0, saved.defaultMarkupPercent, 0.0)
        assertEquals(60.0, saved.defaultGateRatePerFt, 0.0)
    }

    @Test
    fun `the settings screen still saves what only lives on this phone`() {
        val form = start.copy(contractTerms = "My terms", autoLockMinutes = 5, workdayHours = 9.0, phone = "")
        val saved = settingsFormOver(form, opened = start, stored = start)
        assertEquals(form, saved)
    }

    @Test
    fun `words cleared with no signal stay cleared`() {
        val next = pull(start.copy(reviewRequestTemplate = "", updatedAt = 2_000L), rowWith(), unsent = true)
        assertEquals("", next.profile.reviewRequestTemplate)
        assertEquals(JsonPrimitive(""), settingsToPush(companySnapshot(next.profile), next.base)["review_template"])
    }
}
