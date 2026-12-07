package com.fenceestimator.app.geometry

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

/**
 * SETTING A CORNER TO AN EXACT ANGLE, after it has been drawn.
 *
 * [snapDrawPoint] already locks a point to a square corner WHILE it is being
 * placed, and says so ("Square to the last side"). This is the other half: the
 * corner is already down, in the wrong place, and the person wants it exact --
 * either square, or at an angle they have been given and can type, which is
 * how a surveyed lot line arrives ("the back corner is 112 degrees").
 *
 * WHAT MOVES. Everything AFTER the corner swings about it, rigidly. No segment
 * changes length, so the footage is identical to the pixel before and after --
 * which matters, because footage is what the labour rate and most of the
 * material list are priced from, and a tool that quietly lengthened a side
 * while straightening a corner would move the price without saying so.
 *
 * WHAT DOES CHANGE IS THE COUNT. A bend of
 * [FenceGeometryEngine.CORNER_ANGLE_THRESHOLD_DEGREES] or more is a corner
 * post; below it the vertex is a line post. So squaring a lazy 6-degree bend
 * turns a line post into a corner post, and on a panel fence it also splits
 * one straight stretch into two, which changes the panel count. That is
 * correct -- it is what the fence will actually be -- but it is a price
 * change, so this returns the angle before as well as after and the caller can
 * say what happened.
 *
 * THE ANGLE IS NOT MEASURED TWICE. The turn here is measured exactly as
 * [FenceGeometryEngine.analyze] measures a bend inside a run -- the heading
 * INTO the vertex against the heading OUT of it, normalised to +/-180 -- so
 * asking for 90 produces a vertex that analyze itself calls 90. The tests read
 * analyze's own numbers rather than repeating this arithmetic, because two
 * copies of one rule agree with each other whether or not the rule is right.
 */
object CornerAngle {

    /** A square corner. */
    const val SQUARE_DEGREES = 90f

    /**
     * The widest turn that can be asked for. 180 degrees is the fence folding
     * back along itself -- two sides lying on one line, no corner at all and a
     * post count nobody could build from -- so it is refused rather than
     * rounded to something else.
     */
    const val MAX_DEGREES = 180f

    /** Why a corner could not be set. Said out loud rather than returned as a silent no-op. */
    enum class Refusal {
        /** There is no vertex at that position. */
        NO_SUCH_VERTEX,

        /** The first and last points of an open run are ends, not corners: nothing turns there. */
        AN_END_NOT_A_CORNER,

        /**
         * A closed loop has no tail to swing. Rotating everything after one
         * vertex would pull the last point off the first and silently open the
         * loop, changing the footage and the post count together.
         */
        CLOSED_LOOP,

        /** A side with no length has no heading, so there is no angle to set. */
        NO_HEADING,

        /** Not a real angle, or not one a fence can turn through: NaN, negative, or 180 and over. */
        OUT_OF_RANGE,
    }

    sealed interface Outcome {
        /**
         * @param points the whole run, with everything after the corner swung about it.
         * @param gates the run's gates, each still on the side it was on.
         * @param gatesMoved false when no gate had to move, so the caller can leave the
         *   stored gate string byte-for-byte as it was rather than re-encoding it.
         * @param turnBeforeDegrees what the corner was, as analyze would have read it.
         * @param turnAfterDegrees what it now is -- the angle that was asked for.
         */
        data class Set(
            val points: List<FencePoint>,
            val gates: List<GateMarker>,
            val gatesMoved: Boolean,
            val turnBeforeDegrees: Float,
            val turnAfterDegrees: Float
        ) : Outcome

        data class Refused(val why: Refusal) : Outcome
    }

    /**
     * Swing the tail of [points] about the vertex at [index] so the fence
     * turns exactly [degrees] there.
     *
     * [closedLoop] is the run's own flag and is refused outright -- see
     * [Refusal.CLOSED_LOOP].
     *
     * WHICH WAY IT BENDS is kept: a corner that turned left still turns left,
     * because the alternative is a one-tap action that flips a fence across
     * the garden. A vertex that is dead straight has no side to keep, so it
     * bends the one way this has to pick; the caller offers the result for
     * inspection and it can be undone like any other edit.
     */
    fun setTurn(
        points: List<FencePoint>,
        index: Int,
        degrees: Float,
        closedLoop: Boolean,
        gates: List<GateMarker> = emptyList()
    ): Outcome {
        if (closedLoop) return Outcome.Refused(Refusal.CLOSED_LOOP)
        if (index !in points.indices) return Outcome.Refused(Refusal.NO_SUCH_VERTEX)
        if (points.size < 3) return Outcome.Refused(Refusal.AN_END_NOT_A_CORNER)
        if (index == 0 || index == points.size - 1) return Outcome.Refused(Refusal.AN_END_NOT_A_CORNER)
        if (!degrees.isFinite() || degrees < 0f || degrees >= MAX_DEGREES) {
            return Outcome.Refused(Refusal.OUT_OF_RANGE)
        }

        val prev = points[index - 1]
        val curr = points[index]
        val next = points[index + 1]
        if (prev.x == curr.x && prev.y == curr.y) return Outcome.Refused(Refusal.NO_HEADING)
        if (curr.x == next.x && curr.y == next.y) return Outcome.Refused(Refusal.NO_HEADING)

        val angleIn = atan2((curr.y - prev.y).toDouble(), (curr.x - prev.x).toDouble())
        val angleOut = atan2((next.y - curr.y).toDouble(), (next.x - curr.x).toDouble())
        var turnRad = angleOut - angleIn
        while (turnRad > PI) turnRad -= 2 * PI
        while (turnRad < -PI) turnRad += 2 * PI

        val before = Math.toDegrees(abs(turnRad)).toFloat()
        if (!before.isFinite()) return Outcome.Refused(Refusal.NO_HEADING)

        // Keep the side it already bends to; a straight vertex has none.
        val side = if (turnRad < 0.0) -1.0 else 1.0
        val wantRad = Math.toRadians(degrees.toDouble()) * side
        val swing = wantRad - turnRad

        val moved = points.mapIndexed { i, p ->
            if (i <= index) p else rotateAbout(p, curr, swing)
        }

        // THE GATES COME WITH THE FENCE.
        //
        // A gate is stored as a loose absolute point near the line, not as a
        // position along a side -- GateSpan.kt says exactly that, and
        // GateGeometry.segmentIndexFor decides which side it belongs to by
        // proximity. Leave a gate at its old coordinates while its side
        // swings away and it ends up feet off the fence, it can be re-matched
        // to a different side, and the opening it cuts moves: gate width
        // comes off the billable fence footage and gate hardware is a line
        // item, so a corner correction would quietly move the price.
        //
        // Every side from [index] on rotates rigidly about `curr` (side
        // [index] has `curr` as one of its own ends), and every earlier side
        // is untouched. So a gate travels exactly when its side is [index] or
        // later, by the same swing about the same pivot -- which leaves it on
        // its side AND the same distance along it. A gate the matcher places
        // on no side at all (NO_SEGMENT, -1) has no fence to travel with and
        // is left alone; -1 is below every valid index, so one test covers it.
        val movedGates = gates.map { gate ->
            if (GateGeometry.segmentIndexFor(gate, points, closedLoop) < index) gate
            else {
                val at = rotateAbout(FencePoint(gate.x, gate.y), curr, swing)
                gate.copy(x = at.x, y = at.y)
            }
        }

        return Outcome.Set(moved, movedGates, movedGates != gates, before, degrees)
    }

    /** [p] swung [radians] about [about]. Rigid: the distance to [about] is untouched. */
    private fun rotateAbout(p: FencePoint, about: FencePoint, radians: Double): FencePoint {
        val dx = (p.x - about.x).toDouble()
        val dy = (p.y - about.y).toDouble()
        val c = cos(radians)
        val s = sin(radians)
        return FencePoint(
            (about.x + dx * c - dy * s).toFloat(),
            (about.y + dx * s + dy * c).toFloat()
        )
    }
}
