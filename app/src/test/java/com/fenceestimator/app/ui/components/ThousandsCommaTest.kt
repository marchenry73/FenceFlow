package com.fenceestimator.app.ui.components

import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.ui.catalog.HeightEntry
import com.fenceestimator.app.ui.catalog.coversRefusal
import com.fenceestimator.app.ui.catalog.parseHeightEntry
import com.fenceestimator.app.ui.survey.SurveyViewModel
import com.fenceestimator.app.ui.survey.SurveyViewModel.NumberRefusal
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * `1,250` is one thousand two hundred and fifty, in every box.
 *
 * [typedAmount] already knew that. Record payment and Record refund still wrote
 * $1.25, because the box turned the comma into a dot before the reader saw it,
 * and the estimate's line items, footage and drawing windows had readers of
 * their own.
 */
class ThousandsCommaTest {

    @Test fun `a line item's price and quantity`() {
        for ((text, n) in listOf("1,250" to 1250.0, "1,250.50" to 1250.5, "8,5" to 8.5, "-1,250" to -1250.0, "0" to 0.0))
            assertEquals(text, n, SurveyViewModel.readFiniteAmount(text).value!!, 1e-9)
    }

    @Test fun `a measured distance`() {
        for ((text, n) in listOf("1,250" to 1250f, "8,5" to 8.5f, "5.25" to 5.25f))
            assertEquals(text, n, SurveyViewModel.readPositiveMeasure(text).value!!, 1e-4f)
    }

    @Test fun `a payment box keeps the comma for the reader`() {
        for ((keys, n) in listOf("1,250" to 1250.0, "$1,250.50" to 1250.5, "8,5" to 8.5))
            assertEquals(keys, n, typedAmount(amountKeys(keys))!!, 1e-9)
    }

    @Test fun `a fence's total feet`() {
        assertEquals(1250f, typedFeet("1,250")!!, 1e-4f)
        assertEquals(124.5f, typedFeet("124,5")!!, 1e-4f)
        for (none in listOf("", " ", "125 ft", "-5", "NaN")) assertNull(none, typedFeet(none))
    }

    /** No thousand starts with a zero, so `0,125` is an eighth and not 125. */
    @Test fun `a leading zero makes the comma a decimal mark`() {
        for ((text, n) in listOf("0,125" to 0.125, "0,5" to 0.5, "100,000" to 100000.0)) {
            assertEquals(text, n, typedAmount(text)!!, 1e-9)
            assertEquals(text, n, SurveyViewModel.readFiniteAmount(text).value!!, 1e-9)
        }
        assertNull(typedAmount("0,125.50"))
    }

    @Test fun `each mistake still gets its own sentence`() {
        assertEquals(NumberRefusal.BLANK, SurveyViewModel.readPositiveMeasure(" ").refusal)
        assertEquals(NumberRefusal.NOT_A_NUMBER, SurveyViewModel.readPositiveMeasure("5ft").refusal)
        assertEquals(NumberRefusal.NOT_A_NUMBER, SurveyViewModel.readPositiveMeasure("1,25,0.5").refusal)
        assertEquals(NumberRefusal.NOT_FINITE, SurveyViewModel.readPositiveMeasure("Infinity").refusal)
        assertEquals(NumberRefusal.NOT_POSITIVE, SurveyViewModel.readPositiveMeasure("-5").refusal)
        assertEquals(NumberRefusal.NOT_FINITE, SurveyViewModel.readFiniteAmount("NaN").refusal)
        assertNull(SurveyViewModel.readFiniteAmount("12,50").refusal)
    }

    /**
     * The boxes themselves are composables no unit test can type into, so this
     * reads the source: a box that swaps the comma for a dot on the way in
     * defeats whichever reader comes after it.
     */
    @Test fun `no money or footage box swaps the comma before it is read`() {
        val swap = "replace(',', '.')"
        val files = ui.walk().filter { it.extension == "kt" && it.name != "TypedAmount.kt" }.toList()
        assertTrue("only ${files.size} screens found", files.size > 30)
        for (file in files) {
            val lines = file.readLines().map { it.substringBefore("//") }
            val bad = lines.withIndex().filter { swap in it.value }.map { it.index + 1 }
            assertTrue("${file.name} swaps the comma on line(s) $bad", bad.isEmpty())
        }
    }

    @Test fun `a panel width that cannot be read is refused, not saved as no width`() {
        for (role in listOf(MaterialRole.PANEL, MaterialRole.CHAIN_FABRIC, MaterialRole.LINE_POST)) {
            assertEquals(NumberRefusal.NOT_A_NUMBER, coversRefusal(role, "6ft"))
            for (fine in listOf("", " ", "6", "7,5")) assertNull("$role $fine", coversRefusal(role, fine))
        }
        assertEquals(NumberRefusal.NOT_POSITIVE, coversRefusal(MaterialRole.PANEL, "0"))
        assertEquals(NumberRefusal.NOT_POSITIVE, coversRefusal(MaterialRole.CHAIN_FABRIC, "0"))
        assertNull(coversRefusal(MaterialRole.LINE_POST, "0"))
    }

    @Test fun `a row height follows the same comma rule`() {
        assertEquals(4.5f, (parseHeightEntry("4,5") as HeightEntry.Feet).feet, 1e-4f)
        // It used to be saved as a 1.25 ft fence.
        assertEquals(HeightEntry.NotAHeight, parseHeightEntry("1,250"))
        assertEquals(HeightEntry.Blank, parseHeightEntry(" "))
    }

    @Test fun `an empty box is not a mistake, a scribble is`() {
        for (fine in listOf("", " ", "99", "$99", "1,250", "0")) assertFalse(fine, isUnreadable(fine))
        for (bad in listOf("99/mo", "abc", "-5", "1.2.3")) assertTrue(bad, isUnreadable(bad))
    }

    private val ui: File = listOf("src/main", "app/src/main")
        .map { File("$it/java/com/fenceestimator/app/ui") }
        .first { it.isDirectory }
}
