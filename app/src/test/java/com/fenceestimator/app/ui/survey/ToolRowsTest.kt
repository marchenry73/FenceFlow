package com.fenceestimator.app.ui.survey

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Glove mode, plan item 8: the drawing tools on at most two rows.
 *
 * The split itself ([ToolRows.firstRowCount]) is plain arithmetic on measured
 * label widths; the screen's wiring is checked by reading its source, as
 * FieldChromeTest and a243 do.
 *
 * Not run against the old code: by reading, the "second row" and "right edge"
 * checks would be red there (ModeToolGroup called once, no ToolRows, the group
 * not kept clear of the view-control column).
 */
class ToolRowsTest {

    private val pad = 8f // the group's own padding, 2 x Space.xs

    @Test
    fun `everything fits one row on a wide screen, so nothing changes there`() {
        val labels = listOf(30f, 36f, 60f, 32f, 62f, 44f, 54f, 70f)
        assertEquals(labels.size, ToolRows.firstRowCount(labels, firstRowDp = 900f, groupPaddingDp = pad))
    }

    @Test
    fun `a 360dp phone keeps the first tools beside undo and redo and puts the rest on one more row`() {
        // 360dp phone: 360 - 60 (right-edge column) - 16 (padding) - 104 (undo, redo) - 16 (gaps).
        val firstRow = 164f
        // Draw, Curve, Calibrate, Gate, Mark Site, Adjust, Remove, Move View in English, roughly.
        val labels = listOf(34f, 38f, 62f, 32f, 64f, 46f, 54f, 72f)
        val n = ToolRows.firstRowCount(labels, firstRow, pad)
        // Draw (60) + Curve (64) + tick (26) + pad (8) = 158 fits; Calibrate does not.
        assertEquals(2, n)
    }

    @Test
    fun `short labels are held to Material's narrowest button`() {
        assertEquals(ToolRows.SEGMENT_MIN_DP, ToolRows.segmentWidth(10f), 0.001f)
        assertEquals(40f + ToolRows.SEGMENT_CHROME_DP, ToolRows.segmentWidth(40f), 0.001f)
        // Five 10dp labels are 5 x 58, not 5 x 36.
        val labels = List(5) { 10f }
        val exact = 5 * ToolRows.SEGMENT_MIN_DP + ToolRows.SELECTED_EXTRA_DP + pad
        assertEquals(5, ToolRows.firstRowCount(labels, exact, pad))
        assertEquals(4, ToolRows.firstRowCount(labels, exact - 0.5f, pad))
    }

    @Test
    fun `the first row is never empty, however narrow`() {
        assertEquals(1, ToolRows.firstRowCount(listOf(120f, 40f), firstRowDp = 20f, groupPaddingDp = pad))
        assertEquals(1, ToolRows.firstRowCount(listOf(40f), firstRowDp = -50f, groupPaddingDp = pad))
    }

    @Test
    fun `no tools, no rows`() {
        assertEquals(0, ToolRows.firstRowCount(emptyList(), 300f, pad))
    }

    @Test
    fun `the split keeps the order -- the first row is always a front slice`() {
        // Greedy from the front: a short tool later on never jumps ahead of a
        // long one, so the tools read in the same order across both rows.
        val labels = listOf(30f, 120f, 20f)
        assertEquals(1, ToolRows.firstRowCount(labels, 150f, pad))
    }

    // ------------------------------------------------------------- the wiring

    private fun screen(): String {
        val rel = "src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt"
        val f = listOf(File(rel), File("app/$rel")).firstOrNull { it.isFile }
            ?: error("could not locate SurveyDrawScreen.kt from ${File(".").absolutePath}")
        return f.readText().replace("\r\n", "\n")
    }

    private fun code(src: String): String = src
        .replace(Regex("\"\"\"[\\s\\S]*?\"\"\""), "\"\"")
        .replace(Regex("\"(?:\\\\.|[^\"\\\\\n])*\""), "\"\"")
        .replace(Regex("/\\*[\\s\\S]*?\\*/"), " ")
        .replace(Regex("(?m)(^|[^:])//[^\n]*"), "$1 ")

    private fun topCenter(): String {
        val raw = screen()
        val at = raw.indexOf("// TOP-CENTER:")
        val end = raw.indexOf("// TOP-END:", at)
        assertTrue("the TOP-CENTER / TOP-END band comments are gone -- move this guard", at >= 0 && end > at)
        return code(raw.substring(at, end))
    }

    @Test
    fun `the tools are split by ToolRows into a first row and one second row`() {
        val band = topCenter()
        assertTrue("the bar no longer asks ToolRows where to split", band.contains("ToolRows.firstRowCount("))
        assertEquals(
            "the band must draw the tools as exactly two groups: beside undo/redo, and one row under",
            2, Regex("ModeToolGroup\\(").findAll(band).count()
        )
        assertTrue("the first row is not a front slice of the tools", band.contains("visibleModes.take(onFirstRow)"))
        assertTrue("the second row is not the rest of the tools", band.contains("visibleModes.drop(onFirstRow)"))
    }

    @Test
    fun `the top group keeps clear of the view-control column at the right edge`() {
        val raw = screen()
        val at = raw.indexOf("// TOP-CENTER:")
        // The group's modifier is ahead of the bar; look at the first Column after the band comment.
        val column = code(raw.substring(at, raw.indexOf(") {", raw.indexOf("Column(", at))))
        assertTrue(
            "the top group no longer reserves the right edge, so Redo or the second tool row sits under " +
                "the full-screen and Layers buttons, which are drawn on top",
            column.contains("end = FieldChrome.target + Space.sm")
        )
    }
}
