package com.fenceestimator.app.ui.jobs

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Product plan S1: one "Send quote" button on the Quote tab opens the four
 * ways of sending (text the link, open the quote page, email, send later).
 * The paths under them are unchanged; what has already happened to the quote
 * (emailed on, waiting for signal) stays on show while they are folded.
 */
class SendQuoteFoldTest {
    private val root = listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
        .first { it.isDirectory }
    private val res = root.resolve("../../../../res").normalize()
    private val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()

    private fun between(from: String, to: String): String {
        val a = screen.indexOf(from)
        val b = screen.indexOf(to, a + 1)
        assertTrue("cannot find $from", a > 0)
        assertTrue("cannot find $to after $from", b > a)
        return screen.substring(a, b)
    }

    private val sendItem get() = between("item(key = SECTION_SEND_QUOTE)", "item(key = \"email-quote\")")
    private val emailItem get() = between("item(key = \"email-quote\")", "item(key = \"crew-and-inventory\")")

    @Test
    fun `the send item starts with the one toggle, and the text and page buttons sit behind it`() {
        val item = sendItem
        val toggle = item.indexOf("SendQuoteToggle(open = sendOpen")
        val fold = item.indexOf("if (sendOpen) {")
        assertTrue("the toggle is in the send item", toggle > 0)
        assertTrue("the choices are folded after it", fold > toggle)
        assertTrue("texting the link is inside the fold", item.indexOf("openSmsDraft(") > fold)
        assertTrue("the quote page is inside the fold", item.indexOf("jd_open_quote_page") > fold)
    }

    @Test
    fun `email and send later are folded, their outcomes are not`() {
        val item = emailItem
        assertEquals("email and send later, each behind the fold", 2, Regex("""if \(sendOpen\) OutlinedButton\(""").findAll(item).count())
        assertFalse("nothing else in the email item is wrapped in the fold", "if (sendOpen) {" in item)
        assertTrue("the email button is one of them",
            item.indexOf("if (sendOpen) OutlinedButton(") < item.indexOf("QuoteEmailApi.send("))
        assertTrue("send later is the other",
            item.lastIndexOf("if (sendOpen) OutlinedButton(") < item.indexOf("onClick = { scheduleOpen = true }"))
        assertTrue("'emailed on' still shows", "R.string.jd_quote_emailed_at" in item)
        assertTrue("'waiting for signal' still shows", "R.string.quote_outbox_waiting" in item)
    }

    /**
     * The bar's Send quote scrolls to the toggle and opens the choices, so it
     * does not land on a shut button; it still sends nothing itself.
     */
    @Test
    fun `the fold is kept per job, and the bar scrolls to it and opens it`() {
        assertTrue(Regex("""var sendOpen by rememberSaveable\(currentJob\.syncId\)""").containsMatchIn(screen))
        assertTrue(Regex("""onSendQuote = \{ scrollTo\(SECTION_SEND_QUOTE\) \}""").containsMatchIn(screen))
        val scroll = screen.substring(screen.indexOf("fun scrollTo(key: String)"), screen.indexOf("listState.animateScrollToItem(index)"))
        assertTrue("arriving at the send section shows its choices",
            "if (key == SECTION_SEND_QUOTE) sendOpen = true" in scroll)
        assertTrue("only once the section is known to be on this login's screen",
            scroll.indexOf("if (index < 0) return") < scroll.indexOf("sendOpen = true"))
    }

    /**
     * A second press while the first email is still on its way sent two
     * letters with two payment links. The press is refused and the button is
     * dead until the send has ended, however it ended.
     */
    @Test
    fun `the email button takes one press at a time`() {
        val item = emailItem
        val button = item.substring(item.indexOf("if (sendOpen) OutlinedButton("), item.indexOf("Icon(Icons.Filled.Email"))
        assertTrue("dead while sending", "enabled = !quoteEmailBusy" in button)
        val refuse = button.indexOf("if (quoteEmailBusy) return@OutlinedButton")
        val take = button.indexOf("quoteEmailBusy = true")
        val launch = button.indexOf("scope.launch {")
        assertTrue("a press while busy is refused before anything starts", refuse in 1 until take)
        assertTrue("busy is taken before the coroutine starts, not inside it", take < launch)
        assertTrue("freed when the send ends, sent, failed or cancelled",
            "}.invokeOnCompletion { quoteEmailBusy = false }" in button)
        assertTrue("kept by the screen, not by a list item that can scroll away",
            Regex("""var quoteEmailBusy by remember\(currentJob\.syncId\)""").containsMatchIn(screen.substringBefore("LazyColumn(")))
    }

    @Test
    fun `with no phone on the job the first choice says share, not text`() {
        assertTrue(Regex("""if \(j\.phone\.isBlank\(\)\) R\.string\.jd_send_quote_share else R\.string\.jd_send_quote_text""")
            .containsMatchIn(sendItem))
    }

    @Test
    fun `the new words are in every language`() {
        listOf("values", "values-es", "values-fr").forEach { dir ->
            val xml = File(res, "$dir/strings.xml").readText()
            listOf("jd_send_quote_text", "jd_send_quote_share", "jd_send_quote_shown", "jd_send_quote_hidden").forEach {
                assertTrue("$it missing in $dir", "name=\"$it\"" in xml)
            }
        }
    }
}
