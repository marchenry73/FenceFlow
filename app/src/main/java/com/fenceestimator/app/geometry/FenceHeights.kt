package com.fenceestimator.app.geometry

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * HOW TALL EACH SIDE IS, SAID ON THE DRAWING ITSELF.
 *
 * A job with a 6 ft boundary and a 4 ft pool side is the ordinary case, and
 * the height is not a detail: it decides the panel, the post length, the rail
 * count and the concrete, and at a joint between two heights it decides which
 * side is billed for the shared post (the taller one). Until now the drawing
 * said nothing about it -- the height lived on the side's own spec screen, so
 * the one picture somebody checks before pricing could not be checked for the
 * commonest spec mistake there is.
 *
 * WHAT A HEIGHT SPLIT IS. Not a thing inside one run: a run has ONE height,
 * and RunSplit cuts a run in two by distance precisely so each half can have
 * its own. So a height change is always a JOINT between two runs, and
 * [JointMarker] already knows which run ends meet at each one. This reads the
 * heights off those ends and says when they disagree -- it does not work out
 * which side is billed for the post, which is EstimateEngine's business and
 * deliberately not duplicated here.
 */
object FenceHeights {

    /**
     * A height written the way a fencer says it: "6'", "4.5'".
     *
     * Null for a height that is not a measurement, so nothing is drawn rather
     * than a label that looks measured -- the same answer the edge ruler gives
     * when there is no scale behind it.
     */
    fun label(heightFt: Float): String? {
        if (!heightFt.isFinite() || heightFt <= 0f) return null
        val tenths = (heightFt * 10f).roundToInt()
        // A height that rounds away to nothing is not a measurement
        // either, and "0'" on a drawing reads as a fault.
        if (tenths <= 0) return null
        // WHOLE FEET, WHICH IS ALMOST EVERY FENCE. Nobody writes six foot
        // fence as "6.0'", and a label nobody writes is one people
        // stop reading -- this one exists to be checked against a spec
        // before pricing, so it has to read the way the spec does.
        //
        // The decimal separator is a literal dot in every language. A foot
        // mark is a symbol rather than prose, 4.5' is how the trade writes
        // it, and formatting through the locale would also make this
        // function's tests depend on the machine they run on.
        if (tenths % 10 == 0) return "${tenths / 10}'"
        return "${tenths / 10}.${tenths % 10}'"
    }

    /**
     * The distinct heights meeting at a joint, lowest first, or null when they
     * all agree.
     *
     * Null rather than a one-element list for the ordinary joint: the caller's
     * question is "is there anything to mark here", and a joint where both
     * sides are 6 ft needs no mark at all.
     *
     * [heightOf] is given the run's sync id, because that is what [JoinEnd]
     * carries. An end whose run cannot be found is skipped rather than guessed
     * at -- a joint half of whose members are missing is not evidence of a
     * height change.
     */
    fun splitAt(ends: List<JoinEnd>, heightOf: (String) -> Float?): List<Float>? {
        val heights = ends.mapNotNull { heightOf(it.runId) }
            .filter { it.isFinite() && it > 0f }
            .sorted()
        if (heights.isEmpty()) return null

        // DEDUPED HERE, not by the caller. Two 6 ft sides meeting is the
        // ordinary joint and must not be marked: the mark means "the fence
        // changes height here", so marking every joint would make the one
        // that matters invisible. By tolerance rather than equality
        // because a height that has been through a float arrives as
        // 5.9999995, and a caller left to remember that would mark two
        // identical sides as a change.
        val distinct = mutableListOf(heights.first())
        for (h in heights.drop(1)) {
            if (differ(distinct.last(), h)) distinct.add(h)
        }
        if (distinct.size < 2) return null
        return distinct
    }

    /** True when two heights differ by enough to be a different fence. */
    fun differ(a: Float, b: Float): Boolean = abs(a - b) > 0.05f
}
