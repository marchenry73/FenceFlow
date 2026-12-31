package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.BusinessProfile
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The supplier order by text as well as by email (asked for by the owner; it
 * was email only). The same letter opens as a draft in the phone's own texting
 * app, to the number saved for the supplier.
 *
 * The rule a test can call is [canTextOrderTo]. The button itself lives in a
 * composable, so its wiring is read out of the source: one letter for both
 * buttons, no button without a number that can be dialled, and a device with
 * no texting app is told so.
 */
class SupplierOrderByTextTest {

    private fun file(vararg candidates: String): File =
        candidates.map { File(it) }.firstOrNull { it.exists() }
            ?: error("could not locate ${candidates.first()} from ${File(".").absolutePath}")

    private fun src(rel: String): String =
        file("src/main/java/com/fenceestimator/app/$rel", "app/src/main/java/com/fenceestimator/app/$rel")
            .readText().replace("\r\n", "\n")

    private fun strings(folder: String): String =
        file("src/main/res/$folder/strings.xml", "app/src/main/res/$folder/strings.xml").readText()

    @Test
    fun `a number that can be dialled gets the button, anything else does not`() {
        assertTrue(canTextOrderTo("555-010-4321"))
        assertTrue(canTextOrderTo("(555) 010-4321 ext 9"))
        assertTrue(canTextOrderTo("+1 555 010 4321"))
        assertTrue(canTextOrderTo("0104321"))
        assertFalse(canTextOrderTo(""))
        assertFalse(canTextOrderTo(null))
        assertFalse(canTextOrderTo("   "))
        assertFalse(canTextOrderTo("ask for Dana"))
        assertFalse(canTextOrderTo("ext 214"))
        assertFalse(canTextOrderTo("555-010"))
        // Ten digits in the box, but no number in it that a phone would dial.
        assertFalse(canTextOrderTo("555-010 ext 4321"))
        // Two numbers: the first is the one the draft goes to.
        assertTrue(canTextOrderTo("555-010-4321 / 555-010-9999"))
    }

    @Test
    fun `both buttons send the one letter, composed when pressed`() {
        val fields = src("ui/jobs/JobDetailBuildSections.kt")
        val order = fields.substring(fields.indexOf("internal fun OrderFields("), fields.indexOf("internal fun HoaFields("))
        assertEquals("the letter is written in one place", 1, Regex("TemplateFiller\\.fillOrderTemplate\\(").findAll(order).count())
        assertTrue(order.contains("onClick = { orderLetter = composeOrder() }"))
        assertTrue(order.contains("IntentHelpers.openSmsDraft(context, selected.phone, composeOrder())"))
        // No price can get in by this door either: the letter's only figures are the sheet's.
        assertTrue(order.contains("total = askPrice"))
    }

    @Test
    fun `a quote still out is not called accepted, and a letter the company typed is left alone`() {
        for (language in AppLanguage.values()) {
            val ours = BusinessProfile.defaultOrderTemplate(language)
            val said = if (language == AppLanguage.SPANISH) "aceptado" else "accepted"
            assertTrue(said in ours)
            assertEquals("a won job: as written", ours, BusinessProfile.orderTemplateFor(ours, won = true))
            val out = BusinessProfile.orderTemplateFor(ours, won = false)
            assertFalse("$language still says $said", said in out)
            // Only those words went: every blank to fill and the colon are still there.
            assertEquals(ours.replace(Regex(", [^:]*$said[^:]*:"), ":"), out)
            // The office's box saves Windows line ends; still our letter.
            assertEquals(out, BusinessProfile.orderTemplateFor(ours.replace("\n", "\r\n") + "\n", won = false))
            // One word changed by the company: theirs, sent as typed.
            val theirs = ours.replace("{businessName}", "Sample Fence Co.")
            assertEquals(theirs, BusinessProfile.orderTemplateFor(theirs, won = false))
        }
        val order = src("ui/jobs/JobDetailBuildSections.kt")
        assertTrue("template = BusinessProfile.orderTemplateFor(profile.orderEmailTemplate, job.isWon)," in order)
    }

    @Test
    fun `the text button is only there for a supplier with a number, and a failed draft is said`() {
        val fields = src("ui/jobs/JobDetailBuildSections.kt")
        val order = fields.substring(fields.indexOf("internal fun OrderFields("), fields.indexOf("internal fun HoaFields("))
        val gate = order.indexOf("if (selected != null && canTextOrderTo(selected.phone)) {")
        val draft = order.indexOf("IntentHelpers.openSmsDraft(")
        assertTrue("the button sits inside the gate", gate > 0 && draft > gate)
        val button = order.substring(gate)
        assertTrue(button.contains("if (!IntentHelpers.openSmsDraft("))
        assertTrue(button.contains("Toast.makeText(context, textFailed"))
        assertTrue("a full-width target of at least 48dp", button.contains("Modifier.fillMaxWidth().heightIn(min = 48.dp)"))
        // Opening a draft records nothing: the job has no "ordered" stamp on the phone.
        assertFalse(button.contains("viewModel."))
    }

    @Test
    fun `the words exist in English, Spanish and French, with the supplier's name in the button`() {
        for (folder in listOf("values", "values-es", "values-fr")) {
            val xml = strings(folder)
            val to = Regex("<string name=\"jd_text_order_to\">([^<]+)</string>").find(xml)?.groupValues?.get(1)
            val failed = Regex("<string name=\"jd_text_order_failed\">([^<]+)</string>").find(xml)?.groupValues?.get(1)
            assertTrue("$folder jd_text_order_to", to != null && to.contains("%1\$s"))
            assertTrue("$folder jd_text_order_failed", !failed.isNullOrBlank())
            // An apostrophe in a string resource must be escaped, or the build fails.
            assertFalse("$folder unescaped apostrophe", Regex("(?<!\\\\)'").containsMatchIn(to + failed))
        }
    }
}
