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
 * One company's unsent work and settings never go to another company.
 *
 * 21 Dec 2026: a phone still holding one company's unsent settings signed in as
 * another. The wipe was rightly refused, but the settings were sent anyway and
 * blanked the second company's phone, email and licence. The background sync
 * had the same gap for jobs.
 */
class OneCompanysDataStaysItsOwnTest {

    @Test
    fun `a phone exchanges data only with the company its data belongs to`() {
        assertTrue(phoneMayExchange("A", "A"))
        assertFalse(phoneMayExchange("A", "B"))
        assertFalse(phoneMayExchange(DataOwnership.GUEST_DEMO_OWNER, "B"))
        assertFalse(phoneMayExchange("A", null))
        assertFalse(phoneMayExchange(null, null))
    }

    @Test
    fun `work nobody has claimed yet still joins the company that signs in`() {
        assertTrue(phoneMayExchange(null, "B"))
    }

    @Test
    fun `what happened - one company's unsent blanks would have been sent to another`() {
        // The phone knew company A's phone number, and A's owner cleared it unsent.
        val a = BusinessProfile(businessName = "A", phone = "555-0100", updatedAt = 1_000L)
        val base = companySnapshot(a)
        val mine = a.copy(phone = "", updatedAt = 9_000L)
        val b = CloudSettings(businessName = "B", phone = "555-0199")

        val next = pulledSettings(mine, b, base, unsent = true, cloudNewer = false)!!
        // This is the push the gate has to stop: nothing in the merge can tell
        // whose settings they were.
        assertEquals(JsonPrimitive(""), settingsToPush(companySnapshot(next.profile), next.base)["phone"])
        assertFalse(phoneMayExchange("A", "B"))
    }

    @Test
    fun `a phone that never read the company's settings sends no empty ones`() {
        val sent = settingsToPush(companySnapshot(BusinessProfile(defaultMarkupPercent = 12.0)), base = null)
        listOf("business_name", "phone", "email", "license_number", "owner_name").forEach {
            assertFalse(it, it in sent)
        }
        assertEquals(12.0, sent["markup"].toString().toDouble(), 0.0)
    }

    @Test
    fun `nor on the push after that one`() {
        // What send() records once the first push has landed.
        val mine = companySnapshot(BusinessProfile())
        val known = settingsToPush(mine, base = null)
        assertTrue(settingsToPush(mine, known).isEmpty())
    }

    @Test
    fun `clearing a setting this phone had read still goes`() {
        val had = BusinessProfile(phone = "555-0100")
        val sent = settingsToPush(companySnapshot(had.copy(phone = "")), companySnapshot(had))
        assertEquals(JsonObject(mapOf("phone" to JsonPrimitive(""))), sent)
    }

    /** The wiring, which needs a running app to exercise. */
    @Test
    fun `every path that moves company data asks first`() {
        assertAsksBefore("cloud/AutoSync.kt", "private suspend fun runSync()", "mutex.withLock")
        assertAsksBefore("cloud/SettingsSync.kt", "private suspend fun send(", "save_company_settings\"")
        assertAsksBefore("cloud/SettingsSync.kt", "private suspend fun take(", "from(\"company_settings\")")
        assertAsksBefore("ui/account/AccountViewModel.kt", "fun syncJobs()", "JobSync.sync(")
        assertAsksBefore("ui/account/AccountViewModel.kt", "fun recalculateTotals()", "JobSync.sync(")
        assertTrue("SettingsSync.mayExchange is never set", "SettingsSync.mayExchange =" in code("FenceEstimatorApp.kt"))
    }

    private fun assertAsksBefore(file: String, start: String, moves: String) {
        val body = code(file).substringAfter(start, "")
        assertTrue("$start not found in $file", body.isNotEmpty())
        val at = body.indexOf(moves)
        assertTrue("$moves not found after $start in $file", at > 0)
        assertTrue("$file: $start moves data without asking whose it is", "mayExchange" in body.substring(0, at))
    }

    private fun code(path: String): String {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val src = File(root, "com/fenceestimator/app/$path").readText()
        return Regex("""/\*[\s\S]*?\*/""").replace(src, "")
            .lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }
}
