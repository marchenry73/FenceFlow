package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The height somebody reads is the height being built.
 *
 * Chain link keeps its height in fabricHeightFt, and panelHeightFt is never
 * empty (it starts at 6), so every place that printed the panel's called a 4 ft
 * chain link fence 6 ft: contract, association letter, supplier order, crew.
 * And a 4.5 ft fence was "5 ft" on the contract and "4 ft" on the crew's phone.
 *
 * The website's half is tests/a669-a-chain-link-fence-is-as-tall-as-its-fabric.
 */
class FenceHeightOnPaperTest {

    private fun run(type: FenceType, panel: Float = 6f, fabric: Float = 4f) =
        FenceRun(jobId = 1, fenceType = type, panelHeightFt = panel, fabricHeightFt = fabric)

    @Test
    fun `chain link is as tall as its fabric, everything else as its panel`() {
        assertEquals(4f, run(FenceType.CHAIN_LINK).shownHeightFt, 0f)
        FenceType.values().filter { it != FenceType.CHAIN_LINK }.forEach {
            assertEquals("$it", 6f, run(it).shownHeightFt, 0f)
        }
    }

    @Test
    fun `a column that holds no height gives way to the other, and two give none`() {
        assertEquals(6f, run(FenceType.CHAIN_LINK, fabric = 0f).shownHeightFt, 0f)
        assertEquals(4f, run(FenceType.VINYL, panel = Float.NaN).shownHeightFt, 0f)
        assertEquals(0f, run(FenceType.CHAIN_LINK, panel = -1f, fabric = 0f).shownHeightFt, 0f)
    }

    @Test
    fun `a measurement is written as it was typed`() {
        assertEquals("6", displayMeasure(6f))
        assertEquals("4.5", displayMeasure(4.5f))
        assertEquals("7.75", displayMeasure(7.75f))
        assertEquals("10", displayMeasure(10f))
        assertEquals("a float's own dust is not a measurement", "5.6", displayMeasure(5.6f))
        listOf(0f, -2f, Float.NaN, Float.POSITIVE_INFINITY).forEach { assertEquals("", displayMeasure(it)) }
    }

    private fun source(path: String): String =
        listOf("src", "app/src").map { File("$it/main/java/com/fenceestimator/app/$path") }
            .first { it.isFile }.readText()

    /** Each of these shows a height to a person. The engine and the editors keep the raw columns. */
    @Test
    fun `nothing that shows a height reads the panel's column by itself`() {
        listOf(
            "estimate/PdfExporter.kt", "ui/crew/CrewFencePlanScreen.kt", "ui/crew/CrewJobScreen.kt",
            "ui/crew/PullSheetViewModel.kt", "ui/jobs/JobDetailBuildSections.kt",
            "ui/survey/SurveyDrawScreen.kt", "ui/runs/SideTypesCard.kt",
        ).forEach { path ->
            val src = source(path)
            assertTrue("$path no longer shows a height", src.contains("shownHeightFt"))
            assertFalse("$path reads the panel's height for every type", Regex("""\w\.panelHeightFt""").containsMatchIn(src))
        }
    }

    @Test
    fun `the crew's post spacing and gate widths keep their half feet`() {
        val plan = source("ui/crew/CrewFencePlanScreen.kt")
        assertTrue(plan.contains("displayMeasure(run.postSpacingFt)"))
        assertTrue(plan.contains("displayMeasure(it.widthFt)"))
        assertFalse(source("ui/crew/CrewJobScreen.kt").contains("postSpacingFt.toInt()"))
    }
}
