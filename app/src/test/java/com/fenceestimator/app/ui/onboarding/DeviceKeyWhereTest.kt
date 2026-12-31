package com.fenceestimator.app.ui.onboarding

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
}
