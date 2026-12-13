package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.crewSeesNotes
import com.fenceestimator.app.data.crewSeesPhone
import com.fenceestimator.app.data.crewSeesWalkthrough
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the crew's job screen shows is one answer for the company, and nobody's default may undo it. */
class CrewViewSettingsTest {
    private val start = BusinessProfile(businessName = "Ridgeline Fence")

    private fun cloud(vararg keys: Pair<String, JsonPrimitive>): CloudSettings =
        SettingsSync.json.decodeFromJsonElement(CloudSettings.serializer(), JsonObject(mapOf(*keys)))

    @Test
    fun `nobody has chosen, so everything shows and nothing is sent`() {
        assertTrue(start.crewSeesPhone && start.crewSeesNotes && start.crewSeesWalkthrough)
        assertTrue(companySnapshot(start).keys.none { it.startsWith("crew_show") })
    }

    @Test
    fun `a phone that never chose cannot send the choice back on`() {
        // Even a phone with no record of the cloud, which sends all it has.
        val sent = settingsToPush(companySnapshot(start), null)
        assertTrue(sent.keys.none { it.startsWith("crew_show") })
    }

    @Test
    fun `switching one off sends that one only`() {
        val base = companySnapshot(start)
        val sent = settingsToPush(companySnapshot(start.copy(crewShowPhone = false)), base)
        assertEquals(mapOf("crew_show_phone" to JsonPrimitive(false)), sent.toMap())
    }

    @Test
    fun `an answer from the office lands, both ways, and silence changes nothing`() {
        val off = start.mergedWith(cloud("crew_show_notes" to JsonPrimitive(false)))
        assertFalse(off.crewSeesNotes)
        assertTrue(off.crewSeesPhone)
        assertFalse(off.mergedWith(cloud()).crewSeesNotes)
        assertTrue(off.mergedWith(cloud("crew_show_notes" to JsonPrimitive(true))).crewSeesNotes)
    }

    @Test
    fun `a settings form opened earlier keeps what the office chose since`() {
        val stored = start.copy(crewShowPhone = false)
        val saved = settingsFormOver(form = start.copy(ownerName = "Dana"), opened = start, stored = stored)
        assertFalse(saved.crewSeesPhone)
        assertEquals("Dana", saved.ownerName)
    }

    @Test
    fun `the form's own switch wins over what was stored`() {
        val opened = start.copy(crewShowPhone = false)
        assertTrue(settingsFormOver(opened.copy(crewShowPhone = true), opened, opened).crewSeesPhone)
    }
}
