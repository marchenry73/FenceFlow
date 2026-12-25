package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The job screen's "Open quote page" is the company looking at the quote, not
 * the customer: it must carry quote.html's `office=1` mark so the page does not
 * tell quote-view the phone's language (r130), or the owner checking a Spanish
 * customer's quote on an English phone turns her next automatic letters English.
 * The link that is shared or emailed stays hers, unmarked.
 */
class PhoneOpensTheQuoteAsTheOfficeTest {

    private fun source(p: String) = listOf(File(p), File("../$p")).first { it.exists() }.readText()

    @Test
    fun `the company's own look carries the office mark`() {
        assertEquals(
            "https://fenceflowapp.com/quote.html?t=abc&office=1",
            QuoteOutboxRules.officeQuoteUrl(QuoteOutboxRules.quoteUrl("abc")),
        )
        assertEquals("https://x.test/q?office=1", QuoteOutboxRules.officeQuoteUrl("https://x.test/q"))
    }

    @Test
    fun `the customer's link is unchanged`() {
        assertFalse("office" in QuoteOutboxRules.quoteUrl("abc"))
    }

    @Test
    fun `Open quote page opens the marked link, and only that button does`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt")
        val label = screen.indexOf("R.string.jd_open_quote_page")
        assertTrue(label > 0)
        // The button's onClick sits just above its label.
        val button = screen.substring(screen.lastIndexOf("OutlinedButton(", label), label)
        assertTrue(button.contains("QuoteOutboxRules.officeQuoteUrl(url)"))
        assertFalse(button.contains("android.net.Uri.parse(url)"))
        // Sharing, texting and emailing the link never add the mark.
        assertEquals(1, Regex("officeQuoteUrl\\(").findAll(screen).count())
    }

    @Test
    fun `the quote page knows the mark the phone sends`() {
        val page = source("website/quote.html")
        assertTrue(page.contains("get('office') === '1'"))
        assertTrue(page.contains("const READER_LANG = office ? '' : '&lang='+LANG;"))
    }
}
