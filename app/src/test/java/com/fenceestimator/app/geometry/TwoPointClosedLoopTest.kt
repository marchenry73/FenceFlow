package com.fenceestimator.app.geometry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Two points cannot enclose anything, so a run of two points with the closed
 * loop box ticked is the straight line it looks like -- not a lap out and
 * back.
 *
 * WHY THIS IS A MONEY TEST. `closedLoop` was read raw: `segmentCount = if
 * (closedLoop) n else n - 1`. With two points that is two segments over one
 * physical side, so a 35ft run was measured as 70ft and priced as 70ft of
 * fence, posts and labour. The same arithmetic also skipped the endpoint
 * branch, so both ends were classified by turn angle instead -- and the turn
 * at each one is 180 degrees against a 15 degree threshold, which is a corner
 * post. A two-point fence was therefore quoted with two corner posts and no
 * end posts, both of them wrong, on top of double the footage.
 *
 * The phone's checkbox has no point-count gate on it (SurveyDrawScreen's
 * Checkbox is enabled on `editable` alone), so this is reachable by drawing
 * two points and ticking the box -- in either order.
 *
 * NOT A GOAL: three collinear points marked closed still measure the line
 * twice. Three points is a legitimate triangle in general, the degenerate
 * case is a drawing the user actually made, and `>= 3` is the rule already
 * applied by SurveyViewModel, SurveyDrawScreen and the web office. Matching
 * the established rule keeps the two pricing engines in step; inventing an
 * area test here would not.
 */
class TwoPointClosedLoopTest {

    private fun p(x: Float, y: Float) = FencePoint(x, y)

    /** Two points, 350 pixels apart, at 10 pixels per foot: 35 feet of fence. */
    private val twoPoints = listOf(p(0f, 0f), p(350f, 0f))
    private val pxPerFt = 10f

    /** A real loop, for the control that must not move. */
    private val rectangle = listOf(p(0f, 0f), p(400f, 0f), p(400f, 300f), p(0f, 300f))

    // --- The defect itself ------------------------------------------------

    @Test
    fun `a two point run marked closed measures one side, not two`() {
        val result = FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = true)
        assertEquals(
            "two points enclose nothing, so there is one side to measure",
            1,
            result.segments.size
        )
        assertEquals(
            "35ft of fence must not be billed as 70ft",
            35f,
            result.totalLinearFeet,
            0.01f
        )
    }

    @Test
    fun `a two point run marked closed has two end posts and no corners`() {
        val result = FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = true)
        assertEquals("both ends are ends", 2, result.endCount)
        assertEquals(
            "the 180 degree turn at each end is not a corner post",
            0,
            result.cornerCount
        )
        assertEquals(0, result.lineVertexCount)
    }

    @Test
    fun `ticking the box on two points changes nothing at all`() {
        // The strongest form of the claim: not merely "the numbers look
        // right", but that the flag is inert on two points. Every field of
        // the result is compared, so a future field that reads the raw flag
        // fails here too.
        val closed = FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = true)
        val open = FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = false)
        assertEquals(open.totalLinearFeet, closed.totalLinearFeet, 0f)
        assertEquals(open.segments, closed.segments)
        assertEquals(open.vertices, closed.vertices)
        assertEquals(open.cornerCount, closed.cornerCount)
        assertEquals(open.endCount, closed.endCount)
        assertEquals(open.lineVertexCount, closed.lineVertexCount)
    }

    @Test
    fun `pixelLength does not walk a two point run twice`() {
        // The scale calibration reads this one. Doubling it here halves the
        // pixels-per-foot for the whole drawing, which misprices every other
        // run and gate on the same image, not just this run.
        assertEquals(
            350f,
            FenceGeometryEngine.pixelLength(twoPoints, closedLoop = true),
            0.01f
        )
    }

    // --- The same assumption in the derived counts -------------------------

    @Test
    fun `the side count agrees with the takeoff for a two point loop`() {
        // sideCount's own KDoc promises "the same count analyze uses". If
        // only analyze were fixed, the plan would offer two tappable sides
        // over one priced side and that promise would be false.
        assertEquals(1, sideCount(2, closedLoop = true))
        assertEquals(
            FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = true).segments.size,
            sideCount(twoPoints.size, closedLoop = true)
        )
    }

    @Test
    fun `the second side of a two point loop is not a closing side`() {
        // There is no closing side, because side 0 already ends where the run
        // began. Reporting one puts a dimension label on a fence that is not
        // there.
        assertFalse(isClosingSide(2, index = 1, closedLoop = true))
    }

    @Test
    fun `RunSplit counts one segment for a two point loop`() {
        assertEquals(1, RunSplit.segmentCount(twoPoints, closedLoop = true))
    }

    @Test
    fun `the plan draws one stretch of fence for a two point loop`() {
        val pieces = GateGeometry.fencePieces(twoPoints, closedLoop = true, spans = emptyList())
        assertEquals(
            "the second piece would be the same fence drawn back over itself",
            1,
            pieces.size
        )
    }

    // --- Cutting one in half ----------------------------------------------

    @Test
    fun `cutting a two point loop does not grow the fence`() {
        // RunSplit.plan's own KDoc: "The perimeter is the same either way,
        // which is what keeps the price the same across a cut that was only
        // meant to change a height." A cut is routinely used to give half a
        // run a different height, so this sum landing wrong moves money on a
        // job nobody thinks they have re-measured.
        val plan = RunSplit.plan(
            points = twoPoints,
            gates = emptyList(),
            closedLoop = true,
            atFeet = 15f,
            pixelsPerFoot = pxPerFt
        )
        assertTrue("the cut is 15ft into a 35ft run; it must be allowed", plan.ok)
        assertEquals(
            "35ft cut in two is still 35ft of fence",
            35f,
            plan.firstFeet + plan.secondFeet,
            0.01f
        )
        assertEquals(15f, plan.firstFeet, 0.01f)
        assertEquals(20f, plan.secondFeet, 0.01f)
    }

    @Test
    fun `the far piece of a cut two point loop is a plain two point run`() {
        val plan = RunSplit.plan(twoPoints, emptyList(), closedLoop = true, atFeet = 15f, pixelsPerFoot = pxPerFt)
        assertEquals("the cut point and the far end, and nothing invented", 2, plan.second.size)
        assertEquals(twoPoints[1], plan.second.last())
    }

    @Test
    fun `cutting a two point loop near its far end is refused`() {
        // HONEST SCOPE. This was written expecting the corner-snap branch to
        // append the first point and hand back a second copy of the whole
        // fence. It passed before the fix, for a reason that is not the one in
        // the name it first carried: plan() refuses `atFeet > total -
        // MIN_PIECE_FT` (0.5ft) before any snapping happens, and the snap
        // window is VERTEX_SNAP_FT (0.25ft), so the corner branch cannot be
        // reached from either end of a two-point run. That is what RunSplit's
        // own comment means by "MIN_PIECE_FT is wider than VERTEX_SNAP_FT".
        //
        // Kept because it pins the refusal, which is the behaviour that makes
        // those two branches unreachable. Not counted as cover for them: only
        // the mid-cut branch was ever reachable here, and only that one was
        // watched failing.
        val plan = RunSplit.plan(
            twoPoints, emptyList(), closedLoop = true,
            atFeet = 35f - RunSplit.VERTEX_SNAP_FT / 2f, pixelsPerFoot = pxPerFt
        )
        assertEquals(
            "there is nothing on the far side of the far end",
            RunSplit.Refusal.TOO_SHORT,
            plan.refusal
        )
    }

    @Test
    fun `cutting a real loop still carries its closing stretch`() {
        // The control for the three sites above: a four point loop cut once
        // is ONE line, so the far piece must end back at the first point and
        // the two pieces must still sum to the 140ft perimeter.
        val plan = RunSplit.plan(rectangle, emptyList(), closedLoop = true, atFeet = 20f, pixelsPerFoot = pxPerFt)
        assertTrue(plan.ok)
        assertEquals(rectangle[0], plan.second.last())
        assertEquals(140f, plan.firstFeet + plan.secondFeet, 0.01f)
    }

    // --- Controls that must NOT move ---------------------------------------

    @Test
    fun `a real four point loop is untouched`() {
        // Written to fail if the guard is pointed the wrong way -- a fix that
        // simply stopped honouring closedLoop would pass every test above and
        // under-measure every real loop by one whole side.
        val result = FenceGeometryEngine.analyze(rectangle, pxPerFt, closedLoop = true)
        assertEquals(4, result.segments.size)
        assertEquals(140f, result.totalLinearFeet, 0.01f)
        assertEquals(4, result.cornerCount)
        assertEquals(0, result.endCount)
        assertEquals(4, sideCount(4, closedLoop = true))
        assertTrue(isClosingSide(4, index = 3, closedLoop = true))
        assertEquals(4, RunSplit.segmentCount(rectangle, closedLoop = true))
        assertEquals(
            4,
            GateGeometry.fencePieces(rectangle, closedLoop = true, spans = emptyList()).size
        )
    }

    @Test
    fun `a three point loop is a triangle and keeps its three sides`() {
        // The boundary. 3 is the smallest point count that can enclose
        // anything, so the guard must admit it: an off-by-one in the
        // predicate would turn every triangular enclosure into an open run
        // and lose a side.
        val triangle = listOf(p(0f, 0f), p(300f, 0f), p(0f, 400f))
        val result = FenceGeometryEngine.analyze(triangle, pxPerFt, closedLoop = true)
        assertEquals(3, result.segments.size)
        // 30 + 50 + 40
        assertEquals(120f, result.totalLinearFeet, 0.01f)
        assertEquals(0, result.endCount)
        assertEquals(3, sideCount(3, closedLoop = true))
    }

    @Test
    fun `an ordinary two point run is still an ordinary two point run`() {
        val result = FenceGeometryEngine.analyze(twoPoints, pxPerFt, closedLoop = false)
        assertEquals(1, result.segments.size)
        assertEquals(35f, result.totalLinearFeet, 0.01f)
        assertEquals(2, result.endCount)
    }
}
