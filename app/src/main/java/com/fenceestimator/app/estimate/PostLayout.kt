package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FenceGeometryEngine
import com.fenceestimator.app.geometry.FenceGeometryResult
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.geometry.GateMounting
import com.fenceestimator.app.geometry.StraightStretch
import com.fenceestimator.app.geometry.enclosesLoop
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * Where the posts go: for each straight side, the marks to make along a tape
 * laid from one end, and the sections that come out short.
 *
 * The crew's plan said how many feet and how far apart, and left the crew to
 * work out the marks around every gate. Measured by the same geometry as the
 * takeoff, broken at the same corners and gates ([StraightStretch]) and
 * divided as the engine divides ([baysIn]). It reads only: nothing here
 * changes a price or an order.
 *
 * Since engine 2026.12.31 the takeoff counts posts over these same pieces, so
 * worked out today it never comes out short of the marks. An estimate saved
 * before that keeps its lines until its drawing is changed, and its truck can
 * still be a post light: [RunLayout.short] reads the saved lines
 * ([postsOnEstimate]), which are what was ordered.
 */
object PostLayout {

    /** One mark on the tape, in feet from the start of its side. */
    data class Mark(val feet: Float, val atGate: Boolean)

    data class Side(
        val from: String,
        val to: String,
        val feet: Float,
        val marks: List<Mark>,
        /** The sections shorter than a full one, in order: the panels or rails to cut. */
        val shortSections: List<Float>,
        /** The same pieces spaced evenly, with the same posts: only for fence cut to length on site ([spacesEvenly]). */
        val even: List<EvenPiece> = emptyList(),
    )

    /** A piece of fence between two fixed posts (an end, a corner, a gate), every section [eachFt] long. */
    data class EvenPiece(val fromFt: Float, val toFt: Float, val sections: Int, val eachFt: Float)

    /**
     * Wood and chain link are cut to length on site, so a crew may space a
     * piece's posts evenly rather than leave one short section at the end;
     * the number of posts is the same. Panels (vinyl, aluminium, iron,
     * composite) and split rail come in fixed lengths, so they are not offered it.
     */
    fun spacesEvenly(type: FenceType): Boolean = type == FenceType.WOOD || type == FenceType.CHAIN_LINK

    data class RunLayout(
        val sides: List<Side>,
        val postsNeeded: Int,
        /** What the takeoff counts when it is worked out now. */
        val postsOrdered: Int,
        /** A gate here is fastened to a wall, so one of its two marks may be the wall. */
        val gateOnWall: Boolean,
        /**
         * The posts on the saved estimate for this run, an edited quantity as
         * edited. Null when it cannot say: no lines yet, or a kind of post
         * left off on purpose.
         */
        val postsSaved: Int? = null,
        /** Of [postsNeeded], the ones a joined run is billed for instead. */
        val postsOnOtherRun: Int = 0,
    ) {
        /** What this run's own lines have to cover. */
        val postsToBring: Int get() = postsNeeded - postsOnOtherRun
        /** The saved lines where there are any, else the takeoff's count of today. */
        val postsCounted: Int get() = postsSaved ?: (postsOrdered - postsOnOtherRun)
        val short: Boolean get() = postsToBring > postsCounted
    }

    /** [letters] are the points the sides are named by, for the plan to show. */
    data class Plan(val byRun: Map<Long, RunLayout>, val letters: List<Pair<FencePoint, String>>)

    /**
     * The layout of every run that can honestly have one. Left out: a drawing
     * with no scale, footage that was typed (its drawing is only a sketch),
     * the old fence coming out, and a run with no fence type yet.
     *
     * [lines] are the job's saved estimate, read for its post counts only.
     */
    fun of(runs: List<FenceRun>, pixelsPerFoot: Float?, lines: List<EstimateLineItem> = emptyList()): Plan {
        val scale = pixelsPerFoot?.takeIf { it.isFinite() && it > 0f } ?: return Plan(emptyMap(), emptyList())
        val joins = EstimateEngine.joinAdjustments(runs, scale)
        val letters = mutableListOf<Pair<FencePoint, String>>()
        // One letter per spot, so two joined runs name their shared post alike.
        fun letterAt(p: FencePoint): String =
            letters.firstOrNull { (at, _) -> hypot(at.x - p.x, at.y - p.y) <= SAME_SPOT_FT * scale }?.second
                ?: letterFor(letters.size).also { letters += p to it }

        val byRun = LinkedHashMap<Long, RunLayout>()
        for (run in runs) {
            if (run.isTeardown || run.usesManualFeet || run.fenceType == FenceType.UNIVERSAL) continue
            if (!run.postSpacingFt.isFinite() || run.postSpacingFt < MIN_SPACING_FT) continue
            val points = FenceCodec.decodePoints(run.pointsEncoded)
            val geometry = FenceGeometryEngine.analyze(points, scale, run.closedLoop)
            if (geometry.totalLinearFeet / run.postSpacingFt > MAX_BAYS) continue
            val gates = FenceCodec.decodeGates(run.gatesEncoded).filter { it.widthFt > 0f }
            val sides = StraightStretch.walk(geometry, loop = enclosesLoop(points.size, run.closedLoop))
                .filter { it.feet >= StraightStretch.MIN_PIECE_FT }
                .map { side(it, geometry, gates, points, run, ::letterAt) }
            if (sides.isEmpty()) continue
            // Neighbouring sides share the corner between them.
            val marks = sides.sumOf { it.marks.size - 1 } + if (enclosesLoop(points.size, run.closedLoop)) 0 else 1
            // The far side of this one is the wall itself, and buys no post.
            val walls = gates.count { it.mounting == GateMounting.LATCHES_TO_WALL }
            byRun[run.id] = RunLayout(
                sides = sides,
                postsNeeded = marks - walls,
                postsOrdered = EstimateEngine.explainPosts(run, scale).totalPosts,
                gateOnWall = gates.any { it.mounting == GateMounting.WALL || it.mounting == GateMounting.LATCHES_TO_WALL },
                postsSaved = postsOnEstimate(run, lines),
                postsOnOtherRun = -joins.forRun(run.syncId).totalPostsDelta,
            )
        }
        return Plan(byRun, letters)
    }

    /**
     * The posts bought for [run] on the saved estimate. A spare typed under
     * "Other items" has no role and no run, so it is not seen here; the
     * sentence asks for a look at the truck, which finds it.
     */
    private fun postsOnEstimate(run: FenceRun, lines: List<EstimateLineItem>): Int? {
        if (run.suppressedRoles.any { it in POST_ROLES }) return null
        val posts = lines.filter { it.fenceRunId == run.id && it.role in POST_ROLES }
            .sumOf { it.quantity.takeIf { q -> q.isFinite() && q > 0.0 } ?: 0.0 }
        return if (posts <= 0.0) null else ceil(posts - 1e-9).toInt()
    }

    /** With the blank post, which hangs on a wall but is still a post to bring. */
    private val POST_ROLES = SiteExtras.HOLE_ROLES + MaterialRole.BLANK_POST

    /** To the half inch: finer than a drawing is good for, and as fine as a tape is marked by hand. */
    fun toHalfInch(feet: Float): Float = (feet * 24f).roundToInt() / 24f

    /** A, B ... Z, AA, AB ... */
    internal fun letterFor(index: Int): String =
        (if (index >= 26) letterFor(index / 26 - 1) else "") + ('A' + index % 26)

    private fun side(
        stretch: StraightStretch.Walk,
        geometry: FenceGeometryResult,
        gates: List<GateMarker>,
        points: List<FencePoint>,
        run: FenceRun,
        letterAt: (FencePoint) -> String,
    ): Side {
        val openings = StraightStretch.openings(stretch, geometry, gates, points, run.closedLoop)

        val marks = mutableListOf(Mark(0f, atGate = false))
        val shorts = mutableListOf<Float>()
        val even = mutableListOf<EvenPiece>()
        fun mark(feet: Float, atGate: Boolean) {
            // Two on the same spot are one post: a gate against a corner, or two gates side by side.
            if (abs(feet - marks.last().feet) < StraightStretch.SAME_MARK_FT) {
                if (atGate) marks[marks.lastIndex] = marks.last().copy(atGate = true)
            } else marks += Mark(feet, atGate)
        }
        fun fence(from: Float, to: Float) {
            val bays = baysIn(to - from, run.postSpacingFt)
            for (k in 1 until bays) mark(from + k * run.postSpacingFt, atGate = false)
            val last = to - from - (bays - 1) * run.postSpacingFt
            if (last > StraightStretch.SAME_MARK_FT && run.postSpacingFt - last > StraightStretch.SAME_MARK_FT) {
                shorts += last
                // One section on its own has nothing to share its shortness with.
                // Nor is it offered for under an inch a section: on the tape
                // that read "3 sections of 8'" for a piece of 23' 11 1/2".
                val each = (to - from) / bays
                if (bays > 1 && spacesEvenly(run.fenceType) && run.postSpacingFt - each >= EVEN_WORTH_FT) {
                    even += EvenPiece(from, to, bays, each)
                }
            }
        }

        var cursor = 0f
        for ((opens, closes) in openings) {
            if (opens > cursor) fence(cursor, opens)
            // Two gates drawn over each other: the second starts where the first ends.
            mark(maxOf(cursor, opens), atGate = true)
            cursor = maxOf(cursor, closes)
            mark(cursor, atGate = true)
        }
        if (cursor < stretch.feet) fence(cursor, stretch.feet)
        mark(stretch.feet, atGate = false)

        return Side(
            from = letterAt(points[stretch.fromPoint]), to = letterAt(points[stretch.toPoint]),
            feet = stretch.feet, marks = marks, shortSections = shorts, even = even
        )
    }

    /**
     * The takeoff's own division (EstimateEngine.unitsToCover, with its
     * slack), written again here because the engine file may not change
     * without its version moving (tests/a251). PostLayoutTest holds the two
     * equal through [EstimateEngine.explainPosts].
     */
    private fun baysIn(feet: Float, spacingFt: Float): Int {
        if (spacingFt <= 0f) return 0
        val slack = EstimateEngine.COUNT_TOLERANCE_FT
        return ceil((if (feet > slack) feet - slack else feet) / spacingFt).roundToInt()
    }

    private const val SAME_SPOT_FT = 0.5f
    /** An inch. */
    private const val EVEN_WORTH_FT = 1f / 12f
    private const val MIN_SPACING_FT = 1f
    private const val MAX_BAYS = 500f
}
