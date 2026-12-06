package com.fenceestimator.app.geometry

import com.fenceestimator.app.estimate.DrawingScale

/**
 * MAKING A SECOND SIDE THE SAME SHAPE AS ONE ALREADY DRAWN.
 *
 * A yard often has two or three sides built identically -- the two long runs
 * either side of a pool, the matching returns on a rectangular back garden --
 * and tracing each one again by hand is both slower and less faithful than
 * copying the first. This is the geometry half of that.
 *
 * THE COPY IS PLACED BESIDE THE ORIGINAL, NOT ON TOP OF IT. Two sides at the
 * same coordinates cannot be told apart on the canvas, and the next drag would
 * take whichever one the hit test happened to pick -- so the person would
 * think they were moving the copy while in fact they were moving the side they
 * had just spent a minute getting right.
 *
 * RIGID. Every point moves by the same vector, so no segment changes length
 * and the copy measures exactly what the original measures. That matters
 * because footage is what the labour rate and most of the material come off:
 * a copy that was a foot longer than the side it was copied from would bill a
 * foot of fence nobody is building.
 *
 * GATES MOVE WITH IT. A gate is stored as a loose ABSOLUTE point, not as an
 * offset along its side ([GateGeometry.segmentIndexFor] works out which side
 * it belongs to by proximity), so geometry that moves the fence and leaves the
 * gates behind leaves them hanging off the new fence -- and a gate's width
 * comes off billable fence footage while its hardware is a line item, so that
 * moves the price with no edit anybody made. The same trap was found and fixed
 * in [CornerAngle]; this is the second place it applies.
 *
 * PURE, with no [com.fenceestimator.app.data.Repository]: the identity of a
 * copied row -- its own sync id, its cleared joints, its label and sort order
 * -- is the view model's business, and the data loss that hides behind getting
 * that wrong is written up in FenceRunListViewModel.duplicateRun. What is here
 * is only the shape, so it can be held to a test with no database in the loop.
 */
object RunCopy {

    /**
     * How far the copy sits from the original, as a share of the original's
     * longer side. A share rather than a fixed distance so the gap reads the
     * same whether the side is a 10 ft return or a 300 ft boundary.
     */
    const val STEP_FRACTION = 0.15f

    /**
     * The smallest offset, in the drawing's own units: three feet at the
     * grid's fixed scale -- the same "under this it is a nudge, not a move"
     * figure SurveyViewModel.MIN_REPORTABLE_FEET uses for footage. Without a
     * floor, a very short side would be copied almost exactly on top of
     * itself, which is the one outcome this placement exists to avoid.
     */
    const val MIN_STEP_UNITS = 3f * DrawingScale.PIXELS_PER_FOOT_GRID

    /** The same shape, moved: what a copied side is drawn from. */
    data class Copied(val points: List<FencePoint>, val gates: List<GateMarker>)

    /**
     * How far [points] should be moved so the copy is clearly a second side.
     *
     * Measured off the bounding box rather than the run's length, so an L and
     * a straight line of the same reach are offset the same amount.
     */
    fun stepFor(points: List<FencePoint>): Float {
        if (points.isEmpty()) return MIN_STEP_UNITS
        val xs = points.map { it.x }
        val ys = points.map { it.y }
        val longer = maxOf(xs.max() - xs.min(), ys.max() - ys.min())
        if (!longer.isFinite()) return MIN_STEP_UNITS
        return maxOf(longer * STEP_FRACTION, MIN_STEP_UNITS)
    }

    /**
     * [points] and [gates] copied and moved clear of the original, or null
     * when there is nothing to copy.
     *
     * Null rather than an empty copy for a side with no drawing on it: a row
     * with no points is a side somebody has created and not yet traced, and
     * copying it would put a second empty row on the job for no benefit.
     */
    fun beside(
        points: List<FencePoint>,
        gates: List<GateMarker> = emptyList(),
    ): Copied? {
        if (points.isEmpty()) return null
        if (points.any { !it.x.isFinite() || !it.y.isFinite() }) return null
        val step = stepFor(points)
        if (!step.isFinite() || step <= 0f) return null
        return Copied(
            points = points.map { FencePoint(it.x + step, it.y + step) },
            // THE SAME VECTOR, because a gate is an absolute point and not
            // an offset along its side. Moving the fence and leaving the
            // gates where they were hangs them in the garden beside the new
            // fence, and GateGeometry then hands them to whichever side
            // happens to be nearest -- which is money, not cosmetics: a
            // gate's width comes off billable fence footage and its
            // hardware is a line item.
            gates = gates.map { it.copy(x = it.x + step, y = it.y + step) },
        )
    }

    /**
     * A name for the copy that is not already taken.
     *
     * Follows the side list's own wording ("Back (copy)") so the two screens
     * do not name the same action's result differently, and follows
     * [RunSplit.splitLabel]'s shape for making it unique -- which the side
     * list does NOT do, so copying twice there gives two rows reading "Back
     * (copy)". Numbering from the second one keeps the common case clean.
     */
    fun copyLabel(original: String, taken: List<String>): String {
        val stem = original.trim().ifBlank { "Side" }
        val lower = taken.map { it.trim().lowercase() }.toSet()
        val first = "$stem (copy)"
        if (!lower.contains(first.lowercase())) return first
        // From two, so the common case stays "Back (copy)" rather than
        // "Back (copy 1)". The same shape as RunSplit.splitLabel.
        var n = 2
        while (lower.contains("$stem (copy $n)".lowercase())) n++
        return "$stem (copy $n)"
    }
}
