package com.fenceestimator.app.cloud

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * "Emails left today" on the phone (the owner's list; the office's Mail page
 * had it, the phone's compose screen did not). The numbers are worked out the
 * office's way from my_mail_allowance(); the line is read beside the letter,
 * never before a send, and is said in all three languages.
 */
class MailAllowanceOnThePhoneTest {

    private fun answer(s: String) = Json.parseToJsonElement(s)

    @Test fun a_company_that_never_sent_has_the_whole_day() {
        val a = MailAllowance.from(answer(
            """{"hour_cap":60,"day_cap":300,"smtp_hour":0,"smtp_day":0,"resend_hour":0,"resend_day":0}"""
        ))!!
        assertEquals(MailAllowance(dayLeft = 300, dayCap = 300, hourLeft = 60), a)
        assertTrue("60 this hour is tighter than 300 today, as the office says it", a.hourIsTighter)
    }

    @Test fun the_provider_in_use_is_the_one_with_sends_on_it() {
        val a = MailAllowance.from(answer(
            """{"hour_cap":60,"day_cap":300,"smtp_hour":2,"smtp_day":290,"resend_hour":5,"resend_day":12}"""
        ))!!
        assertEquals(10L, a.dayLeft)
        assertEquals(55L, a.hourLeft)
        assertFalse("the day is what will stop the next send", a.hourIsTighter)
    }

    @Test fun never_a_minus_number() {
        val a = MailAllowance.from(answer(
            """{"hour_cap":60,"day_cap":300,"smtp_hour":70,"smtp_day":320,"resend_hour":0,"resend_day":0}"""
        ))!!
        assertEquals(0L, a.dayLeft)
        assertEquals(0L, a.hourLeft)
        assertFalse(a.hourIsTighter)
    }

    @Test fun anything_that_is_not_the_answer_shows_no_line() {
        assertNull(MailAllowance.from(null))
        assertNull(MailAllowance.from(JsonNull))
        assertNull(MailAllowance.from(answer("[]")))
        assertNull(MailAllowance.from(answer("""{"message":"Sending company email is not switched on for your account."}""")))
        assertNull(MailAllowance.from(answer("""{"day_cap":0,"hour_cap":60}""")))
        assertNull(MailAllowance.from(answer("""{"day_cap":"lots"}""")))
    }

    private fun file(vararg candidates: String): File =
        candidates.map { File(it) }.firstOrNull { it.exists() }
            ?: error("could not locate ${candidates.first()} from ${File(".").absolutePath}")

    private fun main(rel: String): String =
        file("src/main/$rel", "app/src/main/$rel").readText().replace("\r\n", "\n")

    @Test fun the_compose_screen_reads_it_apart_from_sending_and_shows_it() {
        val api = main("java/com/fenceestimator/app/cloud/MailApi.kt")
        assertTrue(api.contains("rpc(\"my_mail_allowance\")"))
        val vm = main("java/com/fenceestimator/app/ui/mail/MailViewModels.kt")
        assertTrue("its own launch, so a slow answer never holds the letter or the send",
            vm.contains("viewModelScope.launch { allowance = MailApi.allowance() }"))
        assertTrue("a signed-out phone (the demo) never asks",
            api.contains("suspend fun allowance(): MailAllowance? = if (myId == null) null else"))
        val screen = main("java/com/fenceestimator/app/ui/mail/MailComposeScreen.kt")
        assertTrue(screen.contains("MailAllowanceLine(vm.allowance)"))
        val line = main("java/com/fenceestimator/app/ui/components/MailAllowanceLine.kt")
        assertTrue(line.contains("R.string.mail_allowance_hour") && line.contains("R.string.mail_allowance_day"))
    }

    @Test fun the_job_screen_send_dialog_shows_it_too() {
        // Same mail-send function, same allowance: the blocked-job notice, the
        // review request, the project update and the order letter show the line.
        val dialog = main("java/com/fenceestimator/app/ui/components/MailReviewDialog.kt")
        assertTrue(dialog.contains("MailAllowanceLine(readAgain = allowanceRead)"))
        assertTrue("read again after a send that did not go",
            dialog.contains("if (result !is AppMailApi.Result.Sent) allowanceRead++"))
        val line = main("java/com/fenceestimator/app/ui/components/MailAllowanceLine.kt")
        assertTrue(line.contains("LaunchedEffect(readAgain) { allowance = MailApi.allowance() }"))
    }

    @Test fun the_line_only_reads_it_never_sends() {
        // It holds the LaunchedEffect MailReviewGateTest keeps out of the dialog,
        // so it must never hold a send either.
        val code = main("java/com/fenceestimator/app/ui/components/MailAllowanceLine.kt")
            .lines().filterNot { it.trim().startsWith("*") || it.trim().startsWith("/") || it.trim().startsWith("//") }
            .joinToString("\n")
        assertFalse(Regex("""\bsend\w*\(""", RegexOption.IGNORE_CASE).containsMatchIn(code))
        assertFalse(code.contains("AppMailApi"))
        assertTrue(code.contains("MailApi.allowance()"))
    }

    @Test fun said_in_every_language_with_every_number() {
        for (folder in listOf("values", "values-es", "values-fr")) {
            val xml = main("res/$folder/strings_mail.xml")
            val day = Regex("""name="mail_allowance_day">([^<]+)<""").find(xml)?.groupValues?.get(1)
            val hour = Regex("""name="mail_allowance_hour">([^<]+)<""").find(xml)?.groupValues?.get(1)
            assertTrue("$folder day", day != null && "%1\$d" in day && "%2\$d" in day)
            assertTrue("$folder hour", hour != null && "%1\$d" in hour && "%2\$d" in hour && "%3\$d" in hour)
        }
    }
}
