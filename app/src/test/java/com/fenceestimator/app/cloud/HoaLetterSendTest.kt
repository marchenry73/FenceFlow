package com.fenceestimator.app.cloud

import com.fenceestimator.app.cloud.HoaLetterSend.CustomerButton
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The homeowner's copy of the HOA letter, sent from the phone (owner's ask: the wording to the customer's email). */
class HoaLetterSendTest {

    private fun source(p: String) = listOf(File(p), File("../$p")).first { it.exists() }.readText()

    @Test
    fun `the button is offered only to a login that may see the customer's email, and is off without one`() {
        assertEquals(CustomerButton.READY, HoaLetterSend.customerButton("ann@example.com", true))
        assertEquals(CustomerButton.NO_ADDRESS, HoaLetterSend.customerButton("   ", true))
        assertEquals(CustomerButton.HIDDEN, HoaLetterSend.customerButton("ann@example.com", false))
        assertEquals(CustomerButton.HIDDEN, HoaLetterSend.customerButton("", false))
    }

    @Test
    fun `it reports the address the server used, and says so when the phone showed another`() {
        assertEquals("ann@example.com", HoaLetterSend.sentTo("old@example.com", " ann@example.com "))
        assertEquals("old@example.com", HoaLetterSend.sentTo(" old@example.com", ""))
        assertTrue(HoaLetterSend.wentElsewhere("old@example.com", "ann@example.com"))
        assertFalse(HoaLetterSend.wentElsewhere("Ann@Example.com ", "ann@example.com"))
        // The server said nothing: no claim that it went elsewhere.
        assertFalse(HoaLetterSend.wentElsewhere("ann@example.com", "  "))
    }

    @Test
    fun `the server's answer for the customer's copy is read as sent to the customer`() {
        val r = HoaLetterApi.answer("""{"sent":true,"to":"ann@example.com","recipient":"customer","pdf_attached":true}""")
        assertEquals(HoaLetterApi.Result.Sent("ann@example.com", "customer", true), r)
    }

    @Test
    fun `a refusal is the server's own sentence, and garbage is a plain failure`() {
        val refused = HoaLetterApi.answer("""{"error":"This job has no customer email address to send to."}""")
        assertEquals(HoaLetterApi.Result.Failed("This job has no customer email address to send to."), refused)
        assertTrue(HoaLetterApi.answer("<html>502</html>") is HoaLetterApi.Result.Failed)
        assertTrue(HoaLetterApi.answer("""{"sent":false}""") is HoaLetterApi.Result.Failed)
    }

    @Test
    fun `the phone asks for the customer with the word hoa-letter sends to the job's own email`() {
        assertEquals("customer", HoaLetterApi.Recipient.CUSTOMER.wire)
        val fn = source("supabase/functions/hoa-letter/index.ts")
        assertTrue(fn.contains("const toHoa = recipient === \"hoa\";"))
        assertTrue(fn.contains("(toHoa ? job.hoa_email : job.email)"))
    }

    @Test
    fun `the screen sends the customer's copy and every new line is in english, spanish and french`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailBuildSections.kt")
        assertTrue(screen.contains("hoaConfirming = HoaLetterApi.Recipient.CUSTOMER"))
        assertTrue(screen.contains("viewModel.sendHoaLetter(job.syncId, who, shown)"))
        // The send runs in the view model (HoaLetterSenderTest), for whichever address was confirmed.
        val vm = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailViewModel.kt")
        assertTrue(vm.contains("HoaLetterApi.send(jobSyncId = syncId, recipient = who)"))
        val names = Regex("""<string name="([a-z_]+)">""")
        val en = source("app/src/main/res/values/strings_hoa_customer.xml")
        val keys = names.findAll(en).map { it.groupValues[1] }.toSet()
        assertEquals(7, keys.size)
        for (lang in listOf("es", "fr")) {
            val other = source("app/src/main/res/values-$lang/strings_hoa_customer.xml")
            assertEquals(lang, keys, names.findAll(other).map { it.groupValues[1] }.toSet())
            for (k in listOf("hoa_cust_confirm", "hoa_cust_sent", "hoa_sent_elsewhere")) {
                assertTrue("$lang $k", Regex("name=\"$k\">[^<]*%1\\\$s").containsMatchIn(other))
            }
        }
    }
}
