package com.fenceestimator.app.geometry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A CORNER SET TO AN EXACT ANGLE IS STILL THE SAME LENGTH OF FENCE.
 *
 * [CornerAngle.setTurn] swings everything after a corner about it. Two things
 * have to be true of that, and both are money:
 *
 *  - the footage must not move, to the pixel, because the labour rate and most
 *    of the material list are priced from it. A tool that straightened a
 *    corner and quietly lengthened the side would change the price with
 *    nothing on screen to say so;
 *  - the post COUNT must move when it should. A bend of
 *    [FenceGeometryEngine.CORNER_ANGLE_THRESHOLD_DEGREES] or more is a corner
 *    post and below it a line post, so squaring a lazy six-degree bend turns
 *    one into the other -- and on a panel fence it splits a straight stretch
 *    in two, changing the panel count. Correct, and a price change, so it has
 *    to be the engine that agrees it happened.
 *
 * EVERY ANGLE AND EVERY FOOTAGE BELOW IS READ BACK OUT OF
 * [FenceGeometryEngine.analyze], never out of [CornerAngle]'s own arithmetic,
 * and the figures are worked out by hand from the coordinates rather than
 * copied from a first run. Asking the same formula twice gets the same answer
 * whether or not the answer is right; this file is only worth having if the
 * engine is the one being asked.
 *
 * WHAT WAS WATCHED FAILING: nothing, and the brief asks me to say so rather
 * than count it. [CornerAngle] is new, so there is no old behaviour for these
 * to be red against -- a test written against a function that does not exist
 * yet is a compile error, not a failing test. What they have instead is teeth
 * from the other side: the identity case below asserts the engine's reading
 * actually MOVES (83.48 degrees to 90), so none of this would pass if setTurn
 * returned its input unchanged, and the footage cases would catch it rotating
 * about the wrong point. The wiring onto the drawing screen IS watched failing,
 * in its own file.
 */
class CornerAngleTest {

    private val pxPerFoot = 10f

    /**
     * An L whose second leg is 6.5 degrees off square -- the ordinary case,
     * a corner walked out by eye.
     *
     *   (0,0) -> (350,0)    350 px = 35.0 ft exactly
     *   (350,0) -> (390,350) sqrt(40^2 + 350^2) = sqrt(124100) = 352.27829 px
     *                        = 35.227829 ft
     *   total                70.227829 ft
     *   turn at (350,0)      atan(350/40) = 83.4805 degrees
     */
    private val offSquareL = listOf(FencePoint(0f, 0f), FencePoint(350f, 0f), FencePoint(390f, 350f))

    /**
     * A bend too shallow to be a corner at all.
     *
     *   (0,0) -> (350,0)     35.0 ft
     *   (350,0) -> (450,10)  sqrt(100^2 + 10^2) = sqrt(10100) = 100.498756 px
     *                        = 10.0498756 ft
     *   total                45.0498756 ft
     *   turn at (350,0)      atan(10/100) = 5.710593 degrees -- a LINE post
     */
    private val lazyBend = listOf(FencePoint(0f, 0f), FencePoint(350f, 0f), FencePoint(450f, 10f))

    private fun read(points: List<FencePoint>, closedLoop: Boolean = false) =
        FenceGeometryEngine.analyze(points, pxPerFoot, closedLoop)

    private fun set(points: List<FencePoint>, index: Int, degrees: Float, closedLoop: Boolean = false) =
        CornerAngle.setTurn(points, index, degrees, closedLoop)

    private fun setOrFail(points: List<FencePoint>, index: Int, degrees: Float): CornerAngle.Outcome.Set =
        set(points, index, degrees) as? CornerAngle.Outcome.Set
            ?: throw AssertionError("refused: " + set(points, index, degrees))

    // ------------------------------------------------------------------
    // What the engine reads before anything is touched.
    // ------------------------------------------------------------------

    @Test
    fun `the engine reads the drawn corner as it was walked out`() {
        val g = read(offSquareL)
        assertEquals("35 ft and 35.2278 ft", 70.2278f, g.totalLinearFeet, 0.001f)
        assertEquals("6.5 degrees off square", 83.4805f, g.vertices[1].turnDegrees, 0.01f)
        assertEquals("steep enough to be a corner post already", 1, g.cornerCount)
    }

    // ------------------------------------------------------------------
    // Squaring it.
    // ------------------------------------------------------------------

    @Test
    fun `squaring a corner makes it exactly square, by the engine's own reading`() {
        val out = setOrFail(offSquareL, 1, CornerAngle.SQUARE_DEGREES)
        val g = read(out.points)

        assertEquals("the engine calls it square", 90.0f, g.vertices[1].turnDegrees, 0.01f)
        assertEquals("and reports what it was", 83.4805f, out.turnBeforeDegrees, 0.01f)
        assertEquals("and what it asked for", 90.0f, out.turnAfterDegrees, 0.0001f)
    }

    @Test
    fun `squaring a corner does not move one foot of fence`() {
        val before = read(offSquareL)
        val after = read(setOrFail(offSquareL, 1, CornerAngle.SQUARE_DEGREES).points)

        assertEquals("the figure it was, worked out by hand", 70.2278f, before.totalLinearFeet, 0.001f)
        assertEquals("and the same figure after", 70.2278f, after.totalLinearFeet, 0.001f)
        assertEquals("each side keeps its own length too", 35.0f, after.segments[0].lengthFt, 0.001f)
        assertEquals(35.2278f, after.segments[1].lengthFt, 0.001f)
    }

    /**
     * TEETH. Everything above would also pass if setTurn handed its input
     * straight back, because the L was nearly square to begin with. This says
     * outright that the engine's reading moves, and by how much.
     */
    @Test
    fun `the corner actually moves -- this is not the identity`() {
        val out = setOrFail(offSquareL, 1, CornerAngle.SQUARE_DEGREES)

        assertNotEquals("the points are not the ones that went in", offSquareL, out.points)
        assertNotEquals(
            "and the engine does not read the same angle it did before",
            read(offSquareL).vertices[1].turnDegrees, read(out.points).vertices[1].turnDegrees, 1.0f
        )
        // Where the far point lands: the second leg now runs straight down
        // from the corner, so it sits directly below it at its own length.
        assertEquals("straight below the corner", 350.0f, out.points[2].x, 0.5f)
        assertEquals("at the leg's own 352.28 px", 352.28f, out.points[2].y, 0.5f)
    }

    // ------------------------------------------------------------------
    // The post count, which is the money.
    // ------------------------------------------------------------------

    @Test
    fun `squaring a lazy bend turns a line post into a corner post`() {
        val before = read(lazyBend)
        assertEquals("5.7 degrees is not a corner", 5.7106f, before.vertices[1].turnDegrees, 0.01f)
        assertEquals(0, before.cornerCount)
        assertEquals("it is a line post today", 1, before.lineVertexCount)

        val after = read(setOrFail(lazyBend, 1, CornerAngle.SQUARE_DEGREES).points)

        assertEquals("now it is a corner post, which costs more", 1, after.cornerCount)
        assertEquals(0, after.lineVertexCount)
        assertEquals("and the footage is untouched", 45.0499f, after.totalLinearFeet, 0.001f)
        assertEquals("as it was", 45.0499f, before.totalLinearFeet, 0.001f)
    }

    @Test
    fun `straightening a corner takes the corner post away`() {
        val after = read(setOrFail(offSquareL, 1, 0f).points)

        assertEquals("dead straight", 0.0f, after.vertices[1].turnDegrees, 0.01f)
        assertEquals("so no corner post", 0, after.cornerCount)
        assertEquals("a line post instead", 1, after.lineVertexCount)
        assertEquals("and still the same fence to build", 70.2278f, after.totalLinearFeet, 0.001f)
    }

    // ------------------------------------------------------------------
    // A typed angle, which is how a surveyed lot line arrives.
    // ------------------------------------------------------------------

    @Test
    fun `a typed angle is the angle the engine then reads`() {
        listOf(45f, 112f, 135f, 15f, 1f).forEach { want ->
            val g = read(setOrFail(offSquareL, 1, want).points)
            assertEquals("asked for $want", want, g.vertices[1].turnDegrees, 0.01f)
            assertEquals("and $want never changes the footage", 70.2278f, g.totalLinearFeet, 0.001f)
        }
    }

    @Test
    fun `a hair over the threshold is a corner post and a hair under is not`() {
        // Not a rule this file invents -- CORNER_ANGLE_THRESHOLD_DEGREES is
        // the engine's, and this pins that setTurn lands accurately enough to
        // fall the right side of it.
        //
        // Deliberately not asserted AT 15.0: a float rotation can land a
        // ten-thousandth of a degree either side of the threshold, so a case
        // sitting exactly on it would be flaky rather than informative. A
        // tenth of a degree each way is far inside the accuracy this needs and
        // still fails if setTurn is out by anything that matters.
        assertEquals(15f, FenceGeometryEngine.CORNER_ANGLE_THRESHOLD_DEGREES, 0.0001f)
        assertEquals(1, read(setOrFail(lazyBend, 1, 15.1f).points).cornerCount)
        assertEquals(0, read(setOrFail(lazyBend, 1, 14.9f).points).cornerCount)
    }

    // ------------------------------------------------------------------
    // Which way it bends.
    // ------------------------------------------------------------------

    @Test
    fun `a corner that turned one way still turns that way`() {
        // The same L mirrored: the second leg heads up the screen instead of
        // down. A one-tap square that flipped the fence across the garden
        // would be worse than leaving the corner crooked.
        val mirrored = listOf(FencePoint(0f, 0f), FencePoint(350f, 0f), FencePoint(390f, -350f))

        val out = setOrFail(mirrored, 1, CornerAngle.SQUARE_DEGREES)

        assertEquals("square either way", 90.0f, read(out.points).vertices[1].turnDegrees, 0.01f)
        assertTrue("still on the side it was drawn on", out.points[2].y < 0f)
        assertEquals("straight above the corner now", 350.0f, out.points[2].x, 0.5f)
    }

    @Test
    fun `only the fence after the corner moves`() {
        val out = setOrFail(offSquareL, 1, CornerAngle.SQUARE_DEGREES)

        assertEquals("the start is where it was", offSquareL[0], out.points[0])
        assertEquals("and so is the corner itself", offSquareL[1], out.points[1])
        assertEquals("the run is still the same number of points", offSquareL.size, out.points.size)
    }

    @Test
    fun `a longer run swings its whole tail, keeping every length`() {
        val run = listOf(
            FencePoint(0f, 0f), FencePoint(350f, 0f),
            FencePoint(390f, 350f), FencePoint(390f, 700f), FencePoint(100f, 700f)
        )
        val before = read(run)
        val after = read(setOrFail(run, 1, CornerAngle.SQUARE_DEGREES).points)

        assertEquals("square at the corner asked for", 90.0f, after.vertices[1].turnDegrees, 0.01f)
        assertEquals("the whole run is the same length", before.totalLinearFeet, after.totalLinearFeet, 0.001f)
        before.segments.indices.forEach { i ->
            assertEquals(
                "side $i keeps its length",
                before.segments[i].lengthFt, after.segments[i].lengthFt, 0.001f
            )
        }
        assertEquals(
            "and every corner past it keeps its own angle",
            before.vertices[2].turnDegrees, after.vertices[2].turnDegrees, 0.01f
        )
        assertEquals(
            before.vertices[3].turnDegrees, after.vertices[3].turnDegrees, 0.01f
        )
    }

    // ------------------------------------------------------------------
    // What it refuses, out loud.
    // ------------------------------------------------------------------

    @Test
    fun `a closed loop is refused, because swinging its tail would open it`() {
        val loop = listOf(
            FencePoint(0f, 0f), FencePoint(350f, 0f),
            FencePoint(350f, 350f), FencePoint(0f, 350f)
        )
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.CLOSED_LOOP),
            set(loop, 1, 90f, closedLoop = true)
        )
    }

    @Test
    fun `the two ends of a run are ends, not corners`() {
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.AN_END_NOT_A_CORNER),
            set(offSquareL, 0, 90f)
        )
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.AN_END_NOT_A_CORNER),
            set(offSquareL, 2, 90f)
        )
    }

    @Test
    fun `a straight run has no corner to set`() {
        val straight = listOf(FencePoint(0f, 0f), FencePoint(350f, 0f))
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.AN_END_NOT_A_CORNER),
            set(straight, 1, 90f)
        )
    }

    @Test
    fun `a vertex that is not there is refused rather than guessed at`() {
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.NO_SUCH_VERTEX),
            set(offSquareL, 9, 90f)
        )
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.NO_SUCH_VERTEX),
            set(offSquareL, -1, 90f)
        )
    }

    @Test
    fun `an angle a fence cannot turn through is refused`() {
        listOf(180f, 181f, 360f, -1f, Float.NaN, Float.POSITIVE_INFINITY).forEach { bad ->
            assertEquals(
                "$bad is not an angle a corner can be set to",
                CornerAngle.Outcome.Refused(CornerAngle.Refusal.OUT_OF_RANGE),
                set(offSquareL, 1, bad)
            )
        }
    }

    @Test
    fun `a side with no length has no heading to turn from`() {
        val doubled = listOf(FencePoint(0f, 0f), FencePoint(0f, 0f), FencePoint(390f, 350f))
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.NO_HEADING),
            set(doubled, 1, 90f)
        )
        val doubledAfter = listOf(FencePoint(0f, 0f), FencePoint(350f, 0f), FencePoint(350f, 0f))
        assertEquals(
            CornerAngle.Outcome.Refused(CornerAngle.Refusal.NO_HEADING),
            set(doubledAfter, 1, 90f)
        )
    }

    // ------------------------------------------------------------------
    // THE GATES HAVE TO COME WITH THE FENCE.
    //
    // A gate is not stored as a position along a side. GateSpan.kt says so in
    // its own words: "A gate is stored as a loose point near the line rather
    // than as a position along it, so the first job is finding which run of
    // fence it belongs to". That job is GateGeometry.segmentIndexFor, and it
    // picks the NEAREST side.
    //
    // So a one-tap square that swings the tail of a run and leaves the gates
    // at their old coordinates does not merely look wrong. The gate is now
    // feet away from the fence; which side it belongs to is decided by
    // proximity and can change; and the opening it cuts in the fence is
    // priced -- gate hardware is a line item and the gate's width comes off
    // the billable fence footage. Moving a corner would then move the money
    // with nothing on screen saying it had.
    //
    // SideLength.kt already took this seriously enough to carry gates along
    // with the side they sit on (followSide, and the gatesMoved flag that
    // lets the caller leave the stored string byte-for-byte alone). The same
    // standard applies here.
    //
    // THESE WERE WATCHED FAILING, which the cases above could not be: the
    // gate parameter was plumbed through setTurn first, returning the gates
    // untouched, so THREE of these four went red for the real reason -- the
    // gate sat at 370.0 where the swung side wanted 350.0, and at 390.0 where
    // it wanted 330.1293 -- rather than failing to compile.
    //
    // The fourth, the gate BEFORE the corner, passed against that same broken
    // code and is a control rather than a catch: an implementation that moves
    // no gate at all satisfies it. It is kept because the thing it pins is
    // real -- an earlier gate must not be re-encoded, which is what lets the
    // caller leave the stored string byte-for-byte alone -- but it is not
    // counted as one of the failures this fix was watched to cure.
    // ------------------------------------------------------------------

    private fun gate(x: Float, y: Float, widthFt: Float = 3f) = GateMarker(x, y, widthFt)

    /**
     * How far [g] sits off the fence, in pixels, and which side the run says
     * it is on -- both read out of [GateGeometry], the matcher the pricing
     * engines use, rather than measured here.
     */
    private fun offFence(g: GateMarker, points: List<FencePoint>): Pair<Float, Int> {
        val span = GateGeometry.spanFor(g, points, false, pxPerFoot)
            ?: throw AssertionError("the engine could not place this gate at all")
        val dx = g.x - span.centre.x
        val dy = g.y - span.centre.y
        return Math.hypot(dx.toDouble(), dy.toDouble()).toFloat() to span.segmentIndex
    }

    @Test
    fun `a gate on the swinging side travels with it`() {
        // Midpoint of side 1, which runs (350,0) -> (390,350).
        val g = gate(370f, 175f)
        val (wasOff, wasOn) = offFence(g, offSquareL)
        assertEquals("drawn exactly on its side", 0f, wasOff, 0.001f)
        assertEquals("the engine puts it on side 1", 1, wasOn)

        val out = CornerAngle.setTurn(offSquareL, 1, CornerAngle.SQUARE_DEGREES, false, listOf(g))
            as? CornerAngle.Outcome.Set ?: throw AssertionError("refused")
        val moved = out.gates.single()

        // Rotating (370,175) about (350,0) by the 6.5198 degrees this corner
        // was off square. Worked out from the coordinates, not read back.
        assertEquals("swung with its side", 350.0f, moved.x, 0.001f)
        assertEquals("swung with its side", 176.1391f, moved.y, 0.001f)

        val (nowOff, nowOn) = offFence(moved, out.points)
        assertEquals("STILL ON THE FENCE -- off by 2 ft if it were left behind", 0f, nowOff, 0.001f)
        assertEquals("and still on the same side of the run", 1, nowOn)
        assertTrue("and the run says a gate moved", out.gatesMoved)
    }

    @Test
    fun `a gate well down the tail travels too, rigidly`() {
        // Four points, so there is a side entirely beyond the corner: side 2
        // runs (390,350) -> (390,700) and both its ends swing.
        val run = listOf(
            FencePoint(0f, 0f), FencePoint(350f, 0f),
            FencePoint(390f, 350f), FencePoint(390f, 700f)
        )
        val g = gate(390f, 525f)
        assertEquals("drawn on side 2", 2, offFence(g, run).second)

        val out = CornerAngle.setTurn(run, 1, CornerAngle.SQUARE_DEGREES, false, listOf(g))
            as? CornerAngle.Outcome.Set ?: throw AssertionError("refused")
        val moved = out.gates.single()

        // (390,525) rotated about (350,0) by the same 6.5198 degrees.
        assertEquals("swung about the corner", 330.1293f, moved.x, 0.001f)
        assertEquals("swung about the corner", 526.1465f, moved.y, 0.001f)

        val (nowOff, nowOn) = offFence(moved, out.points)
        assertEquals("on the fence -- nearly 6 ft off if left behind", 0f, nowOff, 0.001f)
        assertEquals("on the side it was drawn on", 2, nowOn)

        // Rigid: a swing is not allowed to stretch the fence under the gate.
        val before = read(run).totalLinearFeet
        assertEquals("the footage did not move either", before, read(out.points).totalLinearFeet, 0.001f)
    }

    @Test
    fun `a gate before the corner is left exactly where it was`() {
        // Side 0 runs (0,0) -> (350,0). Both its ends are fixed, so nothing
        // about this gate may change -- and the caller is told nothing moved,
        // so it can leave the stored gate string byte-for-byte alone.
        val g = gate(175f, 0f)
        val out = CornerAngle.setTurn(offSquareL, 1, CornerAngle.SQUARE_DEGREES, false, listOf(g))
            as? CornerAngle.Outcome.Set ?: throw AssertionError("refused")

        assertEquals("not re-encoded, not nudged", g, out.gates.single())
        assertEquals("nothing to report", false, out.gatesMoved)
        assertEquals("still on side 0", 0, offFence(out.gates.single(), out.points).second)
    }

    @Test
    fun `the gates do not change where the corner lands`() {
        // The points are the fence. Carrying gates must not feed back into
        // them: same angle, same footage, same coordinates, gates or no gates.
        val withNone = setOrFail(offSquareL, 1, CornerAngle.SQUARE_DEGREES)
        val withSome = CornerAngle.setTurn(
            offSquareL, 1, CornerAngle.SQUARE_DEGREES, false,
            listOf(gate(370f, 175f), gate(175f, 0f))
        ) as? CornerAngle.Outcome.Set ?: throw AssertionError("refused")

        assertEquals("the same fence either way", withNone.points, withSome.points)
        assertEquals("both gates still there", 2, withSome.gates.size)
        assertTrue("and one of them moved", withSome.gatesMoved)
    }
}
