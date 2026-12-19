package com.fenceestimator.app.cloud

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The office's mail templates used from the phone's compose screen, by the office's rules (mail-render.mjs). */
class MailTemplatesTest {

    private val facts = MailTemplates.Facts(
        customerName = "  Dana   Ruiz ",
        companyName = "Acme Fence",
        companyPhone = "555-0100",
        jobAddress = "12 Oak St\nSpringfield",
        jobDate = "Dec 21, 2026",
        quoteTotal = "$4,250.00"
    )

    private val tpl = MailTemplate(
        id = "t1", name = "Thanks",
        subject = "Your fence with {{company_name}}",
        body = "Hi {{customer_first_name}},\nWe start at {{ job_address }} on {{job_date}}. Total {{quote_total}}.\nCall {{company_phone}}."
    )

    @Test fun `every placeholder is filled from the job and the company`() {
        val r = MailTemplates.apply(tpl, facts, subject = "", body = "")
        assertEquals("Your fence with Acme Fence", r.subject)
        assertEquals("Hi Dana,\nWe start at 12 Oak St Springfield on Dec 21, 2026. Total $4,250.00.\nCall 555-0100.", r.body)
        assertEquals(emptyList<String>(), r.missing)
    }

    @Test fun `a placeholder with nothing behind it stays visible and is named, never blanked`() {
        val r = MailTemplates.apply(tpl, MailTemplates.Facts(companyName = "Acme Fence"), subject = "", body = "")
        assertTrue(r.body, r.body.startsWith("Hi {{customer_first_name}},"))
        assertTrue(r.body.contains("{{ job_address }}"))
        assertEquals(listOf("customer_first_name", "job_address", "job_date", "quote_total", "company_phone"), r.missing)
        // Send's own check then refuses once over what is left standing.
        assertEquals(r.missing, MailText.unfilled(r.subject, r.body))
    }

    @Test fun `a typo in a template is named as a typo`() {
        val r = MailTemplates.fill("Hello {{customer_nme}} {{Customer_Name}}", facts.asMap())
        assertEquals("Hello {{customer_nme}} Dana Ruiz", r.text)
        assertEquals(listOf("customer_nme"), r.missing)
    }

    @Test fun `what was typed is kept, the body goes above it and a written subject stays`() {
        val r = MailTemplates.apply(tpl, facts, subject = "About Friday", body = "My own words")
        assertEquals("About Friday", r.subject)
        assertTrue(r.body.endsWith("Call 555-0100.\n\nMy own words"))
        assertEquals(emptyList<String>(), r.missing)
    }

    @Test fun `a subject left alone cannot be missing anything`() {
        val t = tpl.copy(subject = "{{customer_name}} quote", body = "Thanks")
        val r = MailTemplates.apply(t, MailTemplates.Facts(), subject = "Mine", body = "")
        assertEquals("Mine", r.subject)
        assertEquals(emptyList<String>(), r.missing)
        assertEquals(listOf("customer_name"), MailTemplates.apply(t, MailTemplates.Facts(), "", "").missing)
    }

    @Test fun `the subject is one line and no longer than the server takes`() {
        val t = tpl.copy(subject = "{{job_address}} " + "x".repeat(400))
        val r = MailTemplates.apply(t, facts, subject = "", body = "")
        assertTrue(!r.subject.contains('\n'))
        assertEquals(MailText.MAX_SUBJECT, r.subject.length)
    }

    @Test fun `first name is the first word, and blank stays blank`() {
        assertEquals("Dana", MailTemplates.firstNameOf("Dana Ruiz"))
        assertEquals("", MailTemplates.firstNameOf("   "))
        assertEquals("", MailTemplates.firstNameOf(null))
    }

    /** One template reads the same from the office and the phone: the same names, in the same order. */
    @Test fun `the placeholders are the office's`() {
        val js = listOf(File("../website"), File("website")).first { it.isDirectory }
            .resolve("js/lib/mail-render.mjs").readText()
        val list = js.substringAfter("export const TEMPLATE_VARS = [").substringBefore("];")
        val office = Regex("\"([a-z_]+)\"").findAll(list).map { it.groupValues[1] }.toList()
        assertEquals(office, MailTemplates.VARS)
        assertEquals(MailTemplates.VARS, MailTemplates.Facts().asMap().keys.toList())
    }

    /** The button and notes are the office's words (mailTplLabel, mailTplFilled, mailTplMissing). */
    @Test fun `the words are the office's in en, es and fr`() {
        val web = listOf(File("../website"), File("website")).first { it.isDirectory }
        val res = listOf(File("src/main/res"), File("app/src/main/res")).first { it.isDirectory }
        for ((lang, dir) in listOf("en" to "values", "es" to "values-es", "fr" to "values-fr")) {
            val js = web.resolve("js/i18n/$lang.mjs").readText()
            val xml = File(res, "$dir/strings_mail.xml").readText()
            fun str(name: String) = Regex("<string name=\"$name\">(.*?)</string>").find(xml)!!.groupValues[1]
            fun office(key: String) = Regex("$key:'([^']*)'").find(js)!!.groupValues[1].replace("%s", "%1\$s")
            assertEquals(lang, office("mailTplLabel"), str("mail_tpl_btn"))
            assertEquals(lang, office("mailTplFilled"), str("mail_tpl_filled"))
            assertEquals(lang, office("mailTplMissing"), str("mail_tpl_missing"))
        }
    }
}
