package com.fenceestimator.app.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TypedAmountTest {
    private fun reads(text: String, amount: Double) = assertEquals(text, amount, typedAmount(text)!!, 1e-9)

    @Test fun `the ways people write a rate`() {
        reads("25", 25.0); reads(" 25.5 ", 25.5); reads("25,5", 25.5); reads(".5", 0.5); reads("8.", 8.0)
        reads("\$25", 25.0); reads("15%", 15.0); reads("0", 0.0)
    }

    @Test fun `a thousands comma is not a decimal point`() {
        reads("1,250", 1250.0); reads("\$1,250.50", 1250.5); reads("12,500,000", 12500000.0); reads("1.250,50", 1250.5)
    }

    @Test fun `an empty box is none`() { reads("", 0.0); reads("   ", 0.0) }

    @Test fun `anything else is refused, never zero`() {
        for (bad in listOf("25/hr", "abc", "-5", "1.2.3", "$", "%", "1e5", "NaN", "Infinity", "5f", "1,25,0.5", "12 50", "."))
            assertNull(bad, typedAmount(bad))
    }

    @Test fun `the general number box reads the same way, and allows a minus`() {
        for ((text, n) in listOf("1,250" to 1250f, "8,5" to 8.5f, "" to 0f, "-5" to -5f, "15%" to 15f, "1." to 1f))
            assertEquals(text, n, draftNumber(text)!!, 1e-4f)
        for (bad in listOf("8ft", "-", "--5", "1.2.3")) assertNull(bad, draftNumber(bad))
    }
}
