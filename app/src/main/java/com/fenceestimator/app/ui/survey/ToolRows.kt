package com.fenceestimator.app.ui.survey

/**
 * GLOVE MODE: THE DRAWING TOOLS ON AT MOST TWO ROWS.
 *
 * The tools (Draw, Curve, Calibrate, Gate, Mark Site, Adjust, Remove, Move
 * View...) were one sideways-scrolling row beside Undo and Redo. On a 360dp
 * phone that row showed two or three tools; the rest sat off the end of a
 * scroll nobody knows is there, and scrolling a strip with a glove on is the
 * gesture that fails first.
 *
 * Now the first row takes as many tools as fit beside Undo and Redo, in their
 * order, and the rest go on ONE second row under it. Never a third: every row
 * is canvas the fence is drawn on. If the second row still cannot hold the
 * rest (a narrow phone in a long language) it scrolls, as the single row did.
 * On a tablet everything fits the first row and nothing changes.
 *
 * Widths are measured by the screen (the label's own text, in the segment's
 * own style) and handed in as plain numbers, so the split is testable here.
 */
internal object ToolRows {
    /** A segment's sides: 12dp padding each side plus its 1dp borders (Material's text-button padding). */
    const val SEGMENT_CHROME_DP = 26f

    /** Material's narrowest button, which a segment with a short label is held to. */
    const val SEGMENT_MIN_DP = 58f

    /** The tick the selected segment shows: 18dp icon and 8dp spacing. Only one segment has it. */
    const val SELECTED_EXTRA_DP = 26f

    /** One segment's width for a label this wide. */
    fun segmentWidth(labelDp: Float): Float = maxOf(labelDp + SEGMENT_CHROME_DP, SEGMENT_MIN_DP)

    /**
     * How many tools, from the front, go on the first row: as many as fit in
     * [firstRowDp]. At least one when there are any, so the first row is never
     * an empty bar holding only Undo and Redo; the rest are the second row.
     */
    fun firstRowCount(labelDps: List<Float>, firstRowDp: Float, groupPaddingDp: Float): Int {
        if (labelDps.isEmpty()) return 0
        var used = SELECTED_EXTRA_DP + groupPaddingDp
        labelDps.forEachIndexed { i, w ->
            used += segmentWidth(w)
            if (used > firstRowDp) return maxOf(1, i)
        }
        return labelDps.size
    }
}
