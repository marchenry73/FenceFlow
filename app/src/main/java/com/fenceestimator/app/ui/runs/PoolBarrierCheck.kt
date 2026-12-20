package com.fenceestimator.app.ui.runs

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.WoodStyle
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.GateSwing

/**
 * "Pool fence check" (owner's ideas list, phone drawing 10): what the drawing
 * already says against the common US pool barrier rule (IRC Appendix G /
 * ISPSC 305), before the quote goes out. Reads only; writes nothing.
 *
 * Two kinds of answer. [Result.problems] are what the drawing itself breaks
 * (a side under 4 ft, open rails, a picket gap a child's head goes through, a
 * gate that opens toward the pool). [Result.toCheck] are what the drawing
 * cannot know (chain link mesh size, whether a panel is a pool-code panel,
 * which face the rails are on). The window adds the rules that are never on
 * a drawing (self-closing gates, latch height, ground gap, things to climb).
 *
 * ASSUMPTIONS, said in the window: the pool is inside the fence, so a gate
 * that opens OUT of the property opens away from the pool; the town's code
 * decides and may ask for more. Teardown sides are the old fence and are left
 * out.
 */
internal object PoolBarrierCheck {

    /** Lowest a pool barrier may be, ground to top. */
    const val MIN_HEIGHT_FT = 4f

    /** A 4 in sphere must not pass between pickets. */
    const val MAX_GAP_IN = 4f

    /**
     * Picket gap allowed when the horizontal rails are less than 45 in apart
     * (they must then face the pool too). A wood fence with three rails, or
     * any wood fence under about 7 1/2 ft, has them closer than that, so wood
     * is held to this on the safe side.
     */
    const val MAX_GAP_CLOSE_RAILS_IN = 1.75f

    enum class Kind {
        /** [Finding.value] = the side's height in ft. */
        TOO_LOW,
        /** Height not set on the side: cannot be judged. */
        HEIGHT_UNKNOWN,
        /** Split rail: open rails, a ladder. */
        OPEN_RAILS,
        /** [Finding.value] = the gap in inches, [Finding.limit] the most allowed. */
        GAP_TOO_WIDE,
        /** [Finding.count] gates on the side open into the yard, toward the pool. */
        GATE_OPENS_IN,
        /** [Finding.count] gates on the side swing both ways. */
        GATE_OPENS_BOTH,
        /** Chain link: mesh 2 1/4 in at most (1 3/4 in with slats). */
        CHAIN_LINK_MESH,
        /** Panels or pickets: gaps under 4 in, a pool-code panel. */
        PANEL_GAPS,
        /** Wood: the rails go on the pool side, never as a ladder outside. */
        RAILS_POOL_SIDE
    }

    data class Finding(
        val kind: Kind,
        val sides: List<String>,
        val value: Float? = null,
        val limit: Float? = null,
        val count: Int = 0
    )

    data class Result(
        /** Sides read (teardown sides left out). */
        val sides: Int,
        val gates: Int,
        val problems: List<Finding>,
        val toCheck: List<Finding>
    )

    /** [untitled] names a side with no label, as the card does. */
    fun check(runs: List<FenceRun>, untitled: String): Result {
        val fence = runs.filter { !it.isTeardown }.sortedBy { it.sortOrder }
        val problems = ArrayList<Finding>()
        val heightUnknown = ArrayList<String>()
        val mesh = ArrayList<String>()
        val panels = ArrayList<String>()
        val rails = ArrayList<String>()
        var gates = 0

        for (run in fence) {
            val name = run.label.ifBlank { untitled }
            if (run.fenceType == FenceType.SPLIT_RAIL) {
                problems += Finding(Kind.OPEN_RAILS, listOf(name))
            } else {
                val high = run.shownHeightFt
                when {
                    high <= 0f -> heightUnknown += name
                    // A hundredth under is a typed 4 read back as a Float, not a short fence.
                    high < MIN_HEIGHT_FT - 0.01f -> problems += Finding(Kind.TOO_LOW, listOf(name), value = high, limit = MIN_HEIGHT_FT)
                }
                when (run.fenceType) {
                    FenceType.CHAIN_LINK -> mesh += name
                    FenceType.WOOD -> {
                        val gap = if (run.woodStyle == WoodStyle.SPACED_PICKET && run.picketGapIn.isFinite()) run.picketGapIn else 0f
                        if (gap > MAX_GAP_CLOSE_RAILS_IN + 0.001f) {
                            problems += Finding(Kind.GAP_TOO_WIDE, listOf(name), value = gap, limit = MAX_GAP_CLOSE_RAILS_IN)
                        }
                        rails += name
                    }
                    else -> panels += name
                }
            }

            val drawn = FenceCodec.decodeGates(run.gatesEncoded)
            gates += drawn.size
            val opensIn = drawn.count { it.swing == GateSwing.IN }
            val opensBoth = drawn.count { it.swing == GateSwing.BOTH }
            if (opensIn > 0) problems += Finding(Kind.GATE_OPENS_IN, listOf(name), count = opensIn)
            if (opensBoth > 0) problems += Finding(Kind.GATE_OPENS_BOTH, listOf(name), count = opensBoth)
        }

        val toCheck = buildList {
            if (heightUnknown.isNotEmpty()) add(Finding(Kind.HEIGHT_UNKNOWN, heightUnknown))
            if (mesh.isNotEmpty()) add(Finding(Kind.CHAIN_LINK_MESH, mesh))
            if (panels.isNotEmpty()) add(Finding(Kind.PANEL_GAPS, panels))
            if (rails.isNotEmpty()) add(Finding(Kind.RAILS_POOL_SIDE, rails))
        }
        return Result(sides = fence.size, gates = gates, problems = problems, toCheck = toCheck)
    }
}
