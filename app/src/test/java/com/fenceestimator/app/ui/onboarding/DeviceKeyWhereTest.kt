package com.fenceestimator.app.ui.onboarding

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A tablet asked the owner for a device key and he did not know where one is
 * made: the phone said only "ask your office". The key screen now names the
 * office's own tab and panel, in the office's own words, so the two cannot
 * drift apart without this going red.
 */
class DeviceKeyWhereTest {
    @Test
    fun `the key screen says where in the office a key is made, in the office's words, in every language`() {
        val screen = java.io.File("src/main/java/com/fenceestimator/app/ui/onboarding/ServiceBlocked.kt").readText()
        assertTrue("shown under the key line", "R.string.svc_device_key_where" in screen)
        for ((lang, folder) in listOf("en" to "values", "es" to "values-es", "fr" to "values-fr")) {
            val office = java.io.File("../website/js/i18n/$lang.mjs").readText()
            val phone = java.io.File("src/main/res/$folder/strings.xml").readText()
            val here = Regex("""name="svc_device_key_where">([^<]+)<""").find(phone)?.groupValues?.get(1)
            assertTrue("$lang has svc_device_key_where", here != null)
            for (key in listOf("tabTeam", "dkHead")) {
                val said = Regex("""\b$key:'([^']+)'""").find(office)!!.groupValues[1]
                assertTrue("$lang names the office's \"$said\"", said in here!!)
            }
            assertTrue("$lang names the site", "fenceflowapp.com" in here!!)
        }
    }

    /**
     * The first wording ended "An owner is never asked for one". That was r8's
     * rule; r60 took the owner's exemption away, the office's own switch says
     * "This applies to your own owner logins too", and the owner himself was
     * the one asked. The line may not promise what the server does not do.
     */
    @Test
    fun `the key screen does not tell an owner he is never asked, because since r60 he is`() {
        val claim = java.io.File("../supabase_r60_device_lock_strict.sql").readLines()
            .map { it.substringBefore("--") }.joinToString("\n")
        assertTrue("r60 still defines claim_device", "function public.claim_device" in claim)
        assertFalse("claim_device exempts no role", Regex("""distinct from 'OWNER'""").containsMatchIn(claim))
        val officeSays = java.io.File("../website/js/i18n/en.mjs").readText()
        assertTrue("the office says owners too", "applies to your own owner logins too" in officeSays)
        val promises = mapOf("values" to listOf("never"), "values-es" to listOf("nunca"), "values-fr" to listOf("jamais"))
        val browser = mapOf("values" to "browser", "values-es" to "navegador", "values-fr" to "navigateur")
        for ((folder, words) in promises) {
            val phone = java.io.File("src/main/res/$folder/strings.xml").readText()
            val here = Regex("""name="svc_device_key_where">([^<]+)<""").find(phone)!!.groupValues[1].lowercase()
            for (w in words) assertFalse("$folder: no \"$w\"", w in here)
            assertTrue("$folder: the office is reached from a browser, no phone needed", browser.getValue(folder) in here)
        }
    }
}
