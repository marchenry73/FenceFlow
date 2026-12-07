package com.fenceestimator.app.estimate

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * THE EDGE RULER'S TICKS HAVE TO BE COUNTABLE, AND THERE HAVE TO BE FEW
 * ENOUGH OF THEM TO DRAW.
 *
 * [DrawingFit.edgeRulerStepUnits] answers one question: how far apart to put
 * the ticks down the top and left edges of the drawing. Two things can go
 * wrong with that answer, and one of them has already cost this project a
 * hung frame.
 *
 * TOO MANY TICKS. `drawGrid` carries the same bound
 * (MAX_GRID_LINES_PER_AXIS) and its comment records why: "0.5ft of spacing on
 * an extent zoomed out several times over would ask this loop for millions of
 * lines and hang the frame -- not a hypothetical once both inputs are
 * genuinely unbounded". The ruler reads those same two unbounded inputs -- a
 * per-job scale that can be typed in, and a zoom with no ceiling -- so it is
 * the same hazard in a second place. And it is not only the pathological
 * case: an ordinary 8000-unit drawing at 20 units per foot wants a tick every
 * foot, which is 400 of them across one axis.
 *
 * TICKS OFF ROUND FEET. A grid widened to an arbitrary step is still a grid;
 * a RULER whose ticks fall every 1.37 ft is not a ruler at all, because the
 * only thing a tick is for is counting in feet. So this widens to the next
 * ROUND step -- the 1, 2, 5, 10, 20, 50, 100 ... that
 * [DrawingFit.niceGridStepFt] already hands out and `SurveyFitTest` already
 * tests -- rather than dividing the width by the budget the way drawGrid
 * does. That difference is deliberate, and it is pinned below.
 *
 * WHAT WAS WATCHED FAILING: the bound. The function was written first WITHOUT
 * it -- the step chosen purely from the minimum on-screen gap -- and the four
 * cases marked CAUGHT went red against that code, two of them asking for 400
 * ticks where 200 is the ceiling. The null cases and the two invariants were
 * green against that same code: they are marked as controls and are not
 * counted, because they pin what must not regress rather than what was fixed.
 *
 * Every figure asserted here was worked out from the inputs by hand, not read
 * back off a first run.
 */
class EdgeRulerStepTest {

    // An ordinary job: the drawing's own 8000-unit content space, at the
    // grid's default 20 units per foot, drawn at 1:1 zoom.
    private val contentW = 8000
    private val pxPerFt = 20f
    private val minGapPx = 12f
    private val maxTicks = 200

    private fun step(
        contentW: Int = this.contentW,
        pxPerFt: Float = this.pxPerFt,
        scale: Float = 1f,
        minGapPx: Float = this.minGapPx,
        maxTicks: Int = this.maxTicks,
    ): Float? = DrawingFit.edgeRulerStepUnits(contentW, pxPerFt, scale, minGapPx, maxTicks)

    /** True when [ft] is one of 1, 2, 5, 10, 20, 50, 100, 200, 500 ... */
    private fun isRoundStep(ft: Float): Boolean {
        if (!ft.isFinite() || ft <= 0f) return false
        val magnitude = 10.0.pow(floor(log10(ft.toDouble())))
        return listOf(1.0, 2.0, 5.0).any { abs(ft - it * magnitude) <= it * magnitude * 1e-4 }
    }

    // ------------------------------------------------------------------
    // CAUGHT: the bound.
    // ------------------------------------------------------------------

    @Test
    fun `an ordinary drawing does not ask for four hundred ticks`() {
        // A tick every foot across 8000 units at 20 units/ft is 400 ticks.
        // The ceiling is 200, and the next round step up from 1 ft is 2 ft,
        // which comes to 200 exactly -- so that is the answer, rather than
        // 8000/200 arrived at by division.
        val s = step() ?: throw AssertionError("there is a scale and a width, so there is a ruler")
        assertEquals("two feet, at 20 units per foot", 40f, s, 0.001f)
        assertEquals("which is the ceiling exactly, not over it", 200f, contentW / s, 0.5f)
    }

    @Test
    fun `the pathological scale from drawGrid's comment is bounded too`() {
        // A scale typed in small enough that a foot is a thousandth of a unit.
        // Unbounded, the gap rule alone gives a 20-unit step and 400 ticks.
        val s = step(pxPerFt = 0.001f) ?: throw AssertionError("a tiny scale is still a scale")
        assertTrue(
            "asked for ${contentW / s} ticks against a ceiling of $maxTicks",
            contentW / s <= maxTicks
        )
        assertTrue("and the ticks are still on round feet", isRoundStep(s / 0.001f))
    }

    @Test
    fun `no combination of scale and zoom gets past the ceiling`() {
        val offenders = mutableListOf<String>()
        listOf(0.001f, 0.01f, 0.5f, 1f, 20f, 400f, 10_000f).forEach { px ->
            listOf(0.01f, 0.1f, 1f, 4f, 50f).forEach { zoom ->
                val s = step(pxPerFt = px, scale = zoom) ?: return@forEach
                val ticks = contentW / s
                if (ticks > maxTicks) offenders.add("pxPerFt=$px zoom=$zoom -> $ticks ticks")
            }
        }
        assertEquals(
            "these ask for more ticks than the ceiling allows: " + offenders.joinToString("; "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `a narrow budget widens the step rather than dropping ticks`() {
        // A budget of 10 across 8000 units needs at least 800 units a tick;
        // at 20 units/ft that is 40 ft, and the round step at or above 40
        // is 50.
        val s = step(maxTicks = 10) ?: throw AssertionError("a small budget is still a budget")
        assertEquals("fifty feet", 1000f, s, 0.001f)
        assertTrue("within the budget", contentW / s <= 10)
    }

    // ------------------------------------------------------------------
    // CONTROLS: true before the bound as well, kept so they cannot regress.
    // ------------------------------------------------------------------

    @Test
    fun `the ticks never crowd closer on screen than they are allowed to`() {
        // Widening only ever opens the gap, so this held before the bound too.
        // It is here because it is the OTHER half of the contract: a bound
        // implemented by narrowing would satisfy every case above and leave
        // the ruler unreadable.
        val offenders = mutableListOf<String>()
        listOf(0.001f, 0.5f, 1f, 20f, 400f).forEach { px ->
            listOf(0.01f, 1f, 4f, 50f).forEach { zoom ->
                val s = step(pxPerFt = px, scale = zoom) ?: return@forEach
                val gap = s * zoom
                if (gap < minGapPx - 0.001f) offenders.add("pxPerFt=$px zoom=$zoom -> ${gap}px")
            }
        }
        assertEquals(
            "these put ticks closer together than $minGapPx px: " + offenders.joinToString("; "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `every answer is a round number of feet`() {
        // What makes it a ruler rather than a lattice -- and what distinguishes
        // this from drawGrid's own widening, which divides the width by the
        // budget and lands wherever that falls.
        val offenders = mutableListOf<String>()
        listOf(0.001f, 0.5f, 1f, 20f, 400f).forEach { px ->
            listOf(0.01f, 1f, 4f, 50f).forEach { zoom ->
                val s = step(pxPerFt = px, scale = zoom) ?: return@forEach
                val ft = s / px
                if (!isRoundStep(ft)) offenders.add("pxPerFt=$px zoom=$zoom -> $ft ft")
            }
        }
        assertEquals(
            "these ticks do not fall on round feet: " + offenders.joinToString("; "),
            emptyList<String>(), offenders
        )
    }

    @Test
    fun `no scale means no ruler, rather than a decoration that looks measured`() {
        // A ruler drawn without a scale is the worst of the three outcomes --
        // worse than no ruler at all, because it invites somebody to count it.
        assertNull("no scale", step(pxPerFt = 0f))
        assertNull("negative scale", step(pxPerFt = -20f))
        assertNull("not a number", step(pxPerFt = Float.NaN))
        assertNull("infinite", step(pxPerFt = Float.POSITIVE_INFINITY))
    }

    @Test
    fun `nothing to draw on gives no answer either`() {
        assertNull("no width", step(contentW = 0))
        assertNull("negative width", step(contentW = -100))
        assertNull("no zoom", step(scale = 0f))
        assertNull("zoom not a number", step(scale = Float.NaN))
        assertNull("infinite zoom", step(scale = Float.POSITIVE_INFINITY))
        assertNull("no gap allowed", step(minGapPx = 0f))
        assertNull("gap not a number", step(minGapPx = Float.NaN))
        assertNull("no budget", step(maxTicks = 0))
    }

    @Test
    fun `zoomed out, the step opens up instead of the ticks merging`() {
        // At a fiftieth of the zoom a foot is 0.4 px on screen, so a 12 px
        // minimum gap wants 30 ft; the round step at or above 30 is 50.
        val s = step(scale = 0.02f) ?: throw AssertionError("a small zoom is still a zoom")
        assertEquals("fifty feet at 20 units per foot", 1000f, s, 0.001f)
    }
}
