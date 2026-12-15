package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A review request written on the phone went out with nowhere to leave the review. */
class ReviewLinkTest {

    @Test
    fun `the office's link is the one used`() {
        assertEquals("https://g.page/r/abc", reviewLinkFor(" https://g.page/r/abc ", "Thanks! https://old.example/x"))
    }

    @Test
    fun `without one, a link typed anywhere in the saved wording is found`() {
        // Only wording that BEGAN with the link used to count.
        assertEquals("https://g.page/r/abc", reviewLinkFor("", "Please review us: https://g.page/r/abc. Thank you!"))
        assertEquals("", reviewLinkFor("", "Hi {customerName}, a quick review would mean a lot."))
        assertEquals("", reviewLinkFor("ask Cal", ""))
    }

    @Test
    fun `the screen warns on a message with no link, and keeps what was typed`() {
        assertTrue(hasWebAddress("see https://a.b"))
        assertFalse(hasWebAddress("see our page"))
        val screen = listOf("src/main/java", "app/src/main/java").map { File("$it/com/fenceestimator/app/ui/jobs/JobDetailMoreSections.kt") }
            .first { it.isFile }.readText()
        assertTrue(screen.contains("val body = typed ?: TemplateFiller.fillReviewTemplate("))
        assertTrue(screen.contains("R.string.jd_review_no_link"))
    }
}
