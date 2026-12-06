package com.fenceestimator.app.estimate

import com.fenceestimator.app.geometry.FencePoint
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A PLAN FITTED ONTO A PAGE, AND THE PADDING THAT KEEPS A STRAIGHT FENCE FROM
 * BEING DRAWN AS A LINE OF NOTHING.
 *
 * [PlanExtent.fit] turns "here is the fence and here is how much room there
 * is" into a scale and an offset. The arithmetic was inline in PdfExporter's
 * export(), where nothing could reach it; it is here so the standalone
 * site-plan export and the plan on the contract can share one answer instead
 * of two that drift.
 *
 * THE PART THAT MATTERS IS THE PADDING, and it is not decoration. The pad is
 * ONE figure taken from the LARGER of the two extents and applied to both
 * axes. A dead-straight fence -- one side of a yard, the commonest shape
 * there is -- has no height at all, so an axis padded by its own extent is
 * padded by nothing, and the plan is fitted into a box zero points tall.
 *
 * WHAT WAS WATCHED FAILING. fit() was written first with the padding computed
 * per axis, which is the tidier-looking thing to write:
 *
 *     val padX = 0.06f * (maxX - minX)
 *     val padY = 0.06f * (maxY - minY)
 *
 * FOUR cases went red against it. A straight fence came back 0 points tall.
 * The L-shape and the tall narrow lot came back at the wrong width -- 330 and
 * 27.5 against 313.22 and 48.125 -- which is the same mistake showing up as a
 * plan drawn at the wrong size rather than as one not drawn at all. The
 * fourth was written as a CONTROL about uniform scaling and went red too; it
 * is named for what it actually pins now, and the surprise is noted on it
 * rather than tidied away.
 *
 * The cases marked CARRIED OVER passed against that first version. They are
 * the other half of the contract -- a bound, and the null cases -- that a
 * padding change must not break either. They are not counted as finding
 * anything.
 *
 * THE TWO STRUCTURAL TESTS AT THE BOTTOM are a different kind of thing and
 * were not watched failing: they describe the shape the refactor created, so
 * there was no earlier code for them to fail against. They were proved with
 * mutations that COMPILE, which is the only kind worth running on a test that
 * reads source text:
 *
 *   - a second PlanExtent.fit() call added to exportSitePlan
 *       -> "both documents ... go through the same two steps" red
 *   - JobMoney.depositAsked() read inside exportSitePlan
 *       -> "the site plan sheet carries no money" red
 *
 * PdfExporter.kt was restored byte-identical afterwards.
 *
 * Every figure here was worked out from the inputs by hand before the code
 * ran. The pad is 6% of the larger extent, so a 300-unit-wide fence pads to
 * 18 a side and a box 336 wide.
 */
class PlanFitTest {

    private val maxW = 500f
    private val maxH = 220f

    private fun fit(points: List<FencePoint>, w: Float = maxW, h: Float = maxH) =
        PlanExtent.fit(points, emptyList(), w, h)

    private fun pts(vararg xy: Pair<Float, Float>) = xy.map { FencePoint(it.first, it.second) }

    // ------------------------------------------------------------------
    // CAUGHT: the padding is one figure, from the larger extent.
    // ------------------------------------------------------------------

    @Test
    fun `a dead straight fence is not fitted into a box with no height`() {
        // 300 wide, 0 tall. The pad is 6% of 300 = 18, on all four sides, so
        // the box is 336 by 36 -- not 336 by 0.
        val f = fit(pts(0f to 0f, 300f to 0f))
            ?: throw AssertionError("a straight fence is still a fence")
        assertEquals("left edge padded", -18f, f.minX, 0.001f)
        assertEquals("top edge padded too, which is the whole point", -18f, f.minY, 0.001f)
        assertTrue("a plan 0 points tall is not a plan", f.drawnH > 1f)
        assertEquals("box 336 wide against 500 of room", 1.488095f, f.scale, 0.00001f)
        assertEquals("drawn width", 500f, f.drawnW, 0.01f)
        assertEquals("drawn height", 53.57143f, f.drawnH, 0.01f)
    }

    @Test
    fun `an L shaped lot is fitted to the taller side`() {
        // 300 by 200, pad 18 -> 336 by 236. 500/336 = 1.4881, 220/236 =
        // 0.9322, so height is the binding constraint and the scale is
        // 0.9322. Per-axis padding gives 336 by 224 and a width of 330.
        val f = fit(pts(0f to 0f, 300f to 0f, 300f to 200f))
            ?: throw AssertionError("an L is something to draw")
        assertEquals("scale", 0.932203f, f.scale, 0.00001f)
        assertEquals("drawn width", 313.22034f, f.drawnW, 0.01f)
        assertEquals("fills the height it was given", 220f, f.drawnH, 0.01f)
    }

    @Test
    fun `a tall narrow lot keeps its width`() {
        // 50 by 400. The pad comes from 400, not 50, so it is 24 a side and
        // the box is 98 by 448 -- not 56 by 448. Scale 220/448 = 0.49107,
        // width 48.125. Per-axis padding draws it 27.5 wide: the same lot,
        // drawn at nearly half the width, on a document somebody measures.
        val f = fit(pts(0f to 0f, 50f to 0f, 50f to 400f, 0f to 400f))
            ?: throw AssertionError("a narrow lot is a lot")
        assertEquals("scale", 0.491071f, f.scale, 0.00001f)
        assertEquals("drawn width", 48.125f, f.drawnW, 0.01f)
        assertEquals("drawn height", 220f, f.drawnH, 0.01f)
    }

    // ------------------------------------------------------------------
    // CARRIED OVER: true before the padding was fixed as well.
    // ------------------------------------------------------------------

    @Test
    fun `CARRIED OVER -- the plan never draws larger than the room it was given`() {
        val offenders = mutableListOf<String>()
        val shapes = mapOf(
            "straight" to pts(0f to 0f, 300f to 0f),
            "L" to pts(0f to 0f, 300f to 0f, 300f to 200f),
            "narrow" to pts(0f to 0f, 50f to 0f, 50f to 400f),
            "huge" to pts(0f to 0f, 9000f to 0f, 9000f to 7000f),
            "tiny" to pts(0f to 0f, 2f to 0f, 2f to 1f),
        )
        for ((name, p) in shapes) {
            for ((w, h) in listOf(500f to 220f, 180f to 90f, 1000f to 1000f)) {
                val f = PlanExtent.fit(p, emptyList(), w, h) ?: continue
                if (f.drawnW > w + 0.01f || f.drawnH > h + 0.01f) {
                    offenders.add("$name in ${w}x$h -> ${f.drawnW}x${f.drawnH}")
                }
            }
        }
        assertEquals(
            "these overflow the space they were given: " + offenders.joinToString("; "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `the padded lot keeps its shape, and the shape says how it was padded`() {
        // This one was WRITTEN as a control -- "one scale for both axes, so
        // the lot keeps its shape" -- and it went red anyway, which is worth
        // recording rather than quietly moving. Two scales would indeed draw
        // a different lot, and stage 1 did use one scale; but the ratio a
        // uniform pad produces is itself a fact about the padding. The L is
        // 300 by 200, padded to 336 by 236, so the drawn rectangle carries
        // 1.4237. Per-axis padding gives 336 by 224 and a ratio of 1.5: the
        // lot drawn squarer than it is, on a page somebody holds against a
        // fence.
        val f = fit(pts(0f to 0f, 300f to 0f, 300f to 200f))!!
        assertEquals(
            "aspect preserved",
            336f / 236f,
            f.drawnW / f.drawnH,
            0.001f
        )
    }

    @Test
    fun `CARRIED OVER -- nothing to draw gives no fit`() {
        assertNull("no points", fit(emptyList()))
        assertNull("one point is a box with no size", fit(pts(40f to 40f)))
        assertNull("the same point twice is still one point", fit(pts(7f to 7f, 7f to 7f)))
    }

    // ------------------------------------------------------------------
    // ONE ROUTINE, which is the thing the refactor bought and the thing a
    // future edit would quietly undo.
    // ------------------------------------------------------------------

    private fun source(path: String): String =
        listOf(
            File("src/main/java/com/fenceestimator/app/$path"),
            File("app/src/main/java/com/fenceestimator/app/$path"),
        ).first { it.isFile }.readText()

    @Test
    fun `both documents that carry a plan go through the same two steps`() {
        // THE RULE, NOT THE SPELLING. PlanExtentTest pins the exact text of
        // two lines in PdfExporter, which is what broke when the locals here
        // were renamed even though the behaviour was identical -- the same
        // trap the brief records against a24 and a72. This pins the structure
        // instead: whatever the variables are called, there is ONE place that
        // chooses between the photo and the bare geometry, ONE place that
        // fits the plan, and both documents reach them.
        //
        // Re-inline either and the contract and the site-plan sheet start
        // drawing the same lot two ways, which is two different claims about
        // where the fence goes.
        val pdf = source("estimate/PdfExporter.kt")

        // Plain substring counts rather than regexes: the thing being counted
        // is a literal call, and a regex here only adds escaping to get wrong.
        fun times(needle: String) = pdf.split(needle).size - 1

        assertEquals(
            "PlanExtent.fit is called from more than one place in PdfExporter",
            1, times("PlanExtent.fit(")
        )
        assertEquals(
            "the photo-or-geometry choice is made in more than one place",
            1, times("PlanExtent.hasSomethingToDraw")
        )
        assertEquals(
            "the standalone gate spans are worked out in more than one place",
            1, times("PlanExtent.standaloneGateSpans(")
        )

        // Declared once, called by each of the two documents.
        assertEquals(
            "planPlan should be declared once and called by both documents",
            3, times("planPlan(")
        )
        assertTrue(
            "the standalone site-plan export is gone",
            pdf.contains("fun exportSitePlan(")
        )
        assertTrue(
            "the site-plan sheet no longer measures its own plan",
            pdf.contains("val planned = planPlan(job, runs, maxW, maxH, maxH)")
        )
    }

    @Test
    fun `the site plan sheet carries no money`() {
        // The whole reason the sheet exists. If it ever starts printing a
        // figure, it stops being the thing somebody can hand to an HOA or a
        // permit counter, and the button offering it becomes a way to leak
        // the customer's price.
        val pdf = source("estimate/PdfExporter.kt")
        val at = pdf.indexOf("fun exportSitePlan(")
        assertTrue("exportSitePlan not found", at > 0)
        val body = pdf.substring(at, pdf.indexOf("fun shareUri(", at))
        for (forbidden in listOf(
            "currency.format", "totals.", "billable", "depositAsked",
            "grandTotal", "JobMoney.",
        )) {
            assertTrue(
                "the site plan sheet reads $forbidden, so it is no longer price-free",
                !body.contains(forbidden)
            )
        }
    }

    @Test
    fun `CARRIED OVER -- no room on the page means no plan`() {
        val p = pts(0f to 0f, 300f to 0f, 300f to 200f)
        assertNull("no width", PlanExtent.fit(p, emptyList(), 0f, 220f))
        assertNull("no height", PlanExtent.fit(p, emptyList(), 500f, 0f))
        assertNull("negative width", PlanExtent.fit(p, emptyList(), -10f, 220f))
    }
}
