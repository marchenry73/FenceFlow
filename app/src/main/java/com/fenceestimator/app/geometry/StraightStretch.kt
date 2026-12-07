package com.fenceestimator.app.geometry

/**
 * The straight stretches a drawn run divides into, and which stretch each of
 * its segments belongs to.
 *
 * [lengthsFt] is in drawing order. [stretchOfSegment] is indexed by segment,
 * so `stretchOfSegment[3]` is the stretch the fourth segment is part of --
 * which is how a gate, known only by the segment it stands on, finds the
 * stretch its opening comes out of.
 */
data class StretchSplit(
    val lengthsFt: List<Float>,
    val stretchOfSegment: List<Int>
)

/**
 * Where one straight run of fence ends and the next begins.
 *
 * A panel, a bay and a rail are all rigid: none of them bends round a corner.
 * So a count of them is taken stretch by stretch, not once over the whole
 * run -- 35 ft and 35 ft in 8 ft panels is five and five, which is ten, where
 * the 70 ft read as one length is nine. The missing one is found on the day,
 * with the crew standing there.
 *
 * A STRETCH IS NOT A SEGMENT, and that distinction is the whole safety of
 * this. A curve is drawn as a chain of short straight segments
 * ([CurvedRun.through]) turning a few degrees at a time; counting per segment
 * would buy a panel for every one of them and price a 50 ft bow as twenty
 * panels. Segments run on through any vertex the engine calls a LINE vertex
 * and break only at a CORNER -- the same
 * [FenceGeometryEngine.CORNER_ANGLE_THRESHOLD_DEGREES] that decides whether
 * that vertex gets a corner post. One threshold, so the post count and the
 * panel count cannot disagree about where a corner is.
 *
 * Mirrored by `straightStretches` in
 * `supabase/functions/_shared/pricing/geometry.ts`. Both or neither.
 */
object StraightStretch {

    /**
     * Splits a run's segments into straight stretches.
     *
     * Empty for a run with no drawing -- typed footage has a corner COUNT but
     * no corner anywhere in particular, and inventing two equal legs from one
     * typed total would be making the drawing up. The caller falls back to the
     * whole-run figure there.
     */
    fun split(geometry: FenceGeometryResult): StretchSplit {
        val segments = geometry.segments
        if (segments.isEmpty()) return StretchSplit(emptyList(), emptyList())

        val vertices = geometry.vertices
        val lengths = mutableListOf<Float>()
        val owner = IntArray(segments.size)
        var accumulated = 0f
        var current = 0

        for (i in segments.indices) {
            // Float, and added in segment order, because the TypeScript engine
            // adds the same float32s in the same order. A sum that differs in
            // the last bit is a count that differs by one panel at a boundary.
            accumulated += segments[i].lengthFt
            owner[i] = current
            val turnsHere = vertices.getOrNull(segments[i].toIndex)?.kind != VertexKind.LINE
            if (i == segments.lastIndex || turnsHere) {
                lengths.add(accumulated)
                accumulated = 0f
                current++
            }
        }

        // A CLOSED LOOP WHOSE FIRST VERTEX IS STRAIGHT. Walking from point 0
        // starts in the middle of a stretch and ends in the middle of the same
        // one, so the walk writes it down as two pieces -- the first and the
        // last. They are one piece of fence and have to be counted as one, or
        // a four-sided yard whose first corner happens to be a gentle bend
        // buys a panel for each half of a side it never had.
        val startsStraight = vertices.firstOrNull()?.kind == VertexKind.LINE
        val wrapsRound = segments.last().toIndex == 0
        if (startsStraight && wrapsRound && lengths.size > 1) {
            val tail = lengths.removeAt(lengths.lastIndex)
            lengths[0] = lengths[0] + tail
            val tailIndex = current - 1
            for (i in owner.indices) if (owner[i] == tailIndex) owner[i] = 0
        }

        return StretchSplit(lengths, owner.toList())
    }

    /**
     * The same stretches with each gate's opening taken out of the stretch the
     * gate actually stands on.
     *
     * Taking every gate off the run as one total -- which is what the net
     * footage does, and all it can do -- lets a gate on the near leg shorten
     * the far one. At a panel each that is a panel the job does not buy and
     * the crew cannot build with.
     *
     * A gate wider than the stretch it stands on empties that stretch and the
     * excess stops there rather than eating into the next one: an opening too
     * wide for the side it is on is a drawing to fix, not an arithmetic to
     * spread. The run's own net footage is clamped at zero the same way.
     */
    fun netOfGates(
        geometry: FenceGeometryResult,
        gates: List<GateMarker>,
        points: List<FencePoint>,
        closedLoop: Boolean
    ): List<Float> {
        val split = split(geometry)
        if (split.lengthsFt.isEmpty()) return emptyList()
        val out = split.lengthsFt.toMutableList()
        for (gate in gates) {
            if (gate.widthFt <= 0f) continue
            val segment = GateGeometry.segmentIndexFor(gate, points, closedLoop)
            val stretch = split.stretchOfSegment.getOrNull(segment) ?: continue
            out[stretch] = (out[stretch] - gate.widthFt).coerceAtLeast(0f)
        }
        return out
    }
}
