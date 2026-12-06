package com.fenceestimator.app.geometry

import kotlin.math.hypot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A COPIED SIDE HAS TO BE THE SAME FENCE, GATES AND ALL.
 *
 * [RunCopy.beside] moves a copy of a side clear of the original. Two things
 * can go wrong with that, and one of them has already been found once in this
 * project.
 *
 * THE GATES. A gate is stored as a loose ABSOLUTE point, and which side it
 * belongs to is worked out by proximity ([GateGeometry.segmentIndexFor]). So
 * geometry that moves the fence and leaves the gates where they were leaves
 * them hanging in the garden beside the new fence. That is money, not
 * cosmetics: a gate's width comes off billable fence footage and its hardware
 * is a line item, so the price moves with no edit anybody made. The identical
 * trap was found in [CornerAngle] while building the corner tool; this is the
 * second place the same stored shape bites.
 *
 * THE LENGTH. The copy must measure exactly what the original measures, to
 * the pixel, because footage is what the labour rate and most of the material
 * come off. A rigid translation gives that for free -- which is why the copy
 * is a translation and not anything cleverer.
 *
 * WHAT WAS WATCHED FAILING. [RunCopy.beside] was written first moving the
 * POINTS only and handing the gates back untouched, and [RunCopy.copyLabel]
 * was written first always answering "(copy)". The five cases marked CAUGHT
 * went red against that code -- a gate 60 units out on the first, 85 on the
 * second, and two rows both called "Back (copy)" on the last two. The cases
 * marked CONTROL were green against it and are not counted: they pin the half
 * of the contract that was already right, and a fix that broke them would be
 * no fix.
 *
 * Every figure here was worked out from the inputs by hand and checked
 * independently before the code ran.
 */
class RunCopyTest {

    // An L: 300 units out, 200 up. Bounding box 300 x 200, so the offset is
    // 300 * 0.15 = 45 -- under the 60-unit floor, so 60 is what it gets.
    private val ell = listOf(
        FencePoint(0f, 0f),
        FencePoint(300f, 0f),
        FencePoint(300f, 200f),
    )

    /** Shortest distance from [p] to the fence line through [pts]. */
    private fun offFence(p: FencePoint, pts: List<FencePoint>): Float {
        var best = Float.MAX_VALUE
        for (i in 0 until pts.size - 1) {
            val a = pts[i]
            val b = pts[i + 1]
            val dx = b.x - a.x
            val dy = b.y - a.y
            val len2 = dx * dx + dy * dy
            val t = if (len2 == 0f) 0f else
                (((p.x - a.x) * dx + (p.y - a.y) * dy) / len2).coerceIn(0f, 1f)
            best = minOf(best, hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)))
        }
        return best
    }

    private fun lengths(pts: List<FencePoint>): List<Float> =
        (0 until pts.size - 1).map { hypot(pts[it + 1].x - pts[it].x, pts[it + 1].y - pts[it].y) }

    // ------------------------------------------------------------------
    // CAUGHT: the gates, and the name.
    // ------------------------------------------------------------------

    @Test
    fun `a gate on the fence is still on the fence after the copy`() {
        // Dead on the first wall, 150 units along.
        val gate = GateMarker(150f, 0f, 4f)
        assertEquals("the gate starts ON the fence", 0f, offFence(gate.toPoint(), ell), 0.001f)

        val copy = RunCopy.beside(ell, listOf(gate))
            ?: throw AssertionError("an L with a gate on it is copyable")
        assertEquals(
            "the copied gate is off the copied fence by this many units",
            0f, offFence(copy.gates.single().toPoint(), copy.points), 0.001f
        )
    }

    @Test
    fun `a gate off the fence keeps exactly its offset`() {
        // 25 units into the garden -- a drive gate set back off the line.
        val gate = GateMarker(150f, -25f, 10f)
        assertEquals("25 units off to begin with", 25f, offFence(gate.toPoint(), ell), 0.001f)

        val copy = RunCopy.beside(ell, listOf(gate))
            ?: throw AssertionError("copyable")
        assertEquals(
            "still 25 units off, because the whole drawing moved together",
            25f, offFence(copy.gates.single().toPoint(), copy.points), 0.001f
        )
    }

    @Test
    fun `every gate moves by the same vector as the fence`() {
        val gates = listOf(
            GateMarker(150f, 0f, 4f),
            GateMarker(300f, 120f, 12f, GateMounting.LINE_TO_WALL, GateSwing.OUT),
        )
        val copy = RunCopy.beside(ell, gates) ?: throw AssertionError("copyable")

        // The step is 60, so everything moves by (60, 60).
        assertEquals("first gate x", 210f, copy.gates[0].x, 0.001f)
        assertEquals("first gate y", 60f, copy.gates[0].y, 0.001f)
        assertEquals("second gate x", 360f, copy.gates[1].x, 0.001f)
        assertEquals("second gate y", 180f, copy.gates[1].y, 0.001f)

        // And nothing about the gate itself was re-decided on the way.
        assertEquals("width is the gate's own", 12f, copy.gates[1].widthFt, 0.001f)
        assertEquals("mounting kept", GateMounting.LINE_TO_WALL, copy.gates[1].mounting)
        assertEquals("swing kept", GateSwing.OUT, copy.gates[1].swing)
    }

    @Test
    fun `a second copy is not named the same as the first`() {
        // Two rows reading "Back (copy)" is what the side list does today, and
        // it is unusable: the picker shows two identical names and the quote
        // prints two identical sides.
        assertEquals(
            "Back (copy 2)",
            RunCopy.copyLabel("Back", listOf("Back", "Back (copy)")),
        )
    }

    @Test
    fun `and a third is not named the same as the second`() {
        assertEquals(
            "Back (copy 3)",
            RunCopy.copyLabel("Back", listOf("Back", "Back (copy)", "Back (copy 2)")),
        )
    }

    // ------------------------------------------------------------------
    // CONTROLS: right before the gates were carried too, kept so they
    // cannot regress.
    // ------------------------------------------------------------------

    @Test
    fun `the copy measures exactly what the original measures`() {
        // The whole reason the copy is a rigid translation. A copy a foot
        // longer than its original bills a foot of fence nobody is building.
        val copy = RunCopy.beside(ell) ?: throw AssertionError("copyable")
        assertEquals("same number of walls", lengths(ell).size, lengths(copy.points).size)
        lengths(ell).zip(lengths(copy.points)).forEachIndexed { i, (was, now) ->
            assertEquals("wall $i is the same length", was, now, 0.0001f)
        }
    }

    @Test
    fun `a short side is still moved clear of itself`() {
        // 100 units long: a share of it would be 15, which would copy the side
        // nearly on top of itself. The floor is what stops that.
        val short = listOf(FencePoint(0f, 0f), FencePoint(100f, 0f))
        assertEquals("the floor, not the share", RunCopy.MIN_STEP_UNITS, RunCopy.stepFor(short), 0.001f)
    }

    @Test
    fun `a long side is moved in proportion to itself`() {
        // 1000 units: a share of it is 150, well above the floor.
        val long = listOf(FencePoint(0f, 0f), FencePoint(1000f, 0f))
        assertEquals("the share, not the floor", 150f, RunCopy.stepFor(long), 0.001f)
    }

    @Test
    fun `a side with nothing drawn on it is not copyable`() {
        assertNull("no points at all", RunCopy.beside(emptyList()))
        assertNull(
            "a point that is not a number",
            RunCopy.beside(listOf(FencePoint(0f, 0f), FencePoint(Float.NaN, 0f))),
        )
        assertNull(
            "a point at infinity",
            RunCopy.beside(listOf(FencePoint(0f, 0f), FencePoint(Float.POSITIVE_INFINITY, 0f))),
        )
    }

    @Test
    fun `the first copy reads simply as a copy`() {
        assertEquals("Back (copy)", RunCopy.copyLabel("Back", listOf("Back")))
    }

    @Test
    fun `a side with no name still gets one`() {
        assertEquals("Side (copy)", RunCopy.copyLabel("   ", emptyList()))
    }

    @Test
    fun `the copy does not land on top of the original`() {
        val copy = RunCopy.beside(ell) ?: throw AssertionError("copyable")
        ell.zip(copy.points).forEach { (was, now) ->
            assertNotEquals("a copied point sits exactly on the original", was, now)
        }
        assertTrue(
            "and it is at least the floor away",
            hypot(copy.points[0].x - ell[0].x, copy.points[0].y - ell[0].y) >= RunCopy.MIN_STEP_UNITS,
        )
    }

    private fun GateMarker.toPoint() = FencePoint(x, y)
}
