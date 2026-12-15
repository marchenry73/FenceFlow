package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FenceGeometryEngine
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateGeometry
import kotlin.math.abs
import kotlin.math.hypot

/**
 * The measurements written on a printed plan: how long each side is, how wide
 * each gate is, and where on the page each figure goes.
 *
 * The plan on the contract and on the site-plan sheet was a bare outline, so
 * an association or a permit counter had to ask for every length on it.
 *
 * Pure -- no Android, no Canvas -- so PlanLabelsTest can hold it to its rules.
 */
object PlanLabels {

    /** One figure, in the drawing's own coordinates: what it says, and the stretch it is about. */
    data class Label(
        /** The number alone. The unit is the document's language, so the caller adds it. */
        val figure: String,
        val from: FencePoint,
        val to: FencePoint,
        val isGate: Boolean,
    )

    /** A label on the page: its top-left corner and its size. */
    data class Placed(val label: Label, val left: Float, val top: Float, val width: Float, val height: Float) {
        val right get() = left + width
        val bottom get() = top + height
    }

    /** A rectangle on the page that labels must stay inside. */
    data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float)

    /**
     * Every figure [runs] can honestly carry.
     *
     * A SIDE'S LENGTH only when the drawing is what the job is measured by:
     * no scale ([pixelsPerFoot] null, a photo nobody calibrated) is no length,
     * and neither is a run quoted from typed footage, whose drawing is only a
     * sketch -- a 90 ft label beside a 100 ft price is a question nobody can
     * answer. Measured by the same engine the takeoff uses, and written in
     * whole feet like every other length the customer reads.
     *
     * A GATE'S WIDTH always, because somebody typed it: it is true whatever
     * the drawing's scale is.
     */
    fun of(runs: List<FenceRun>, pixelsPerFoot: Float?): List<Label> {
        val scale = pixelsPerFoot?.takeIf { it.isFinite() && it > 0f }
        return runs.flatMap { run ->
            val points = FenceCodec.decodePoints(run.pointsEncoded)
            val sides = if (scale == null || run.usesManualFeet || points.size < 2) emptyList()
            else FenceGeometryEngine.analyze(points, scale, run.closedLoop).segments
                // Two corners on the same spot: "0 ft" beside a dot is noise.
                .filter { it.lengthFt >= 0.5f }
                .map { Label(displayFeet(it.lengthFt), points[it.fromIndex], points[it.toIndex], isGate = false) }
            val gates = FenceCodec.decodeGates(run.gatesEncoded).mapNotNull { gate ->
                val width = displayMeasure(gate.widthFt)
                if (width.isEmpty()) return@mapNotNull null
                val span = scale?.let {
                    GateGeometry.spanFor(gate, points, run.closedLoop, it) ?: GateGeometry.standaloneSpan(gate, it)
                }
                val here = FencePoint(gate.x, gate.y)
                Label(width, span?.start ?: here, span?.end ?: here, isGate = true)
            }
            sides + gates
        }
    }

    /**
     * Puts [labels] on the page without one covering another.
     *
     * Gates first, because a width can be read nowhere else on the plan, then
     * the longest sides. Each tries both sides of its own stretch, at the
     * middle and then nearer the ends, first where it crosses no fence line
     * and then anywhere free. One that fits nowhere is LEFT OUT: a curve drawn
     * as twenty short sides would otherwise be a smear of numbers over the
     * fence it describes.
     *
     * @param toPage the drawing's coordinates to the page's.
     * @param sizeOf how wide and tall a label comes out in the font used.
     * @param lines every fence line on the plan, in the drawing's coordinates.
     */
    fun place(
        labels: List<Label>,
        lines: List<Pair<FencePoint, FencePoint>>,
        box: Box,
        toPage: (FencePoint) -> FencePoint,
        sizeOf: (Label) -> Pair<Float, Float>,
    ): List<Placed> {
        val pageLines = lines.map { (a, b) -> toPage(a) to toPage(b) }
        val order = labels.sortedWith(
            compareBy<Label> { !it.isGate }.thenByDescending { length(toPage(it.from), toPage(it.to)) }
        )
        val placed = mutableListOf<Placed>()
        for (label in order) {
            val (w, h) = sizeOf(label)
            val spots = spotsFor(toPage(label.from), toPage(label.to), w, h, if (label.isGate) GATE_GAP else GAP)
                .map { Placed(label, it.x - w / 2f, it.y - h / 2f, w, h) }
                .filter { p -> inside(p, box) && placed.none { overlap(it, p) } }
            val best = spots.firstOrNull { p -> pageLines.none { (a, b) -> crosses(a, b, p) } } ?: spots.firstOrNull()
            if (best != null) placed += best
        }
        return placed
    }

    /** Where the middle of a label [w] by [h] could go, best first. */
    private fun spotsFor(a: FencePoint, b: FencePoint, w: Float, h: Float, gap: Float): List<FencePoint> {
        val len = length(a, b)
        // No direction (a gate with no scale to lay it out by): treat it as level.
        val ux = if (len > 0f) (b.x - a.x) / len else 1f
        val uy = if (len > 0f) (b.y - a.y) / len else 0f
        // Far enough along the normal that the label's own corners clear the line.
        val off = (abs(uy) * w + abs(ux) * h) / 2f + gap
        return listOf(0.5f, 0.3f, 0.7f, 0.15f, 0.85f).flatMap { t ->
            val x = a.x + (b.x - a.x) * t
            val y = a.y + (b.y - a.y) * t
            listOf(FencePoint(x + uy * off, y - ux * off), FencePoint(x - uy * off, y + ux * off))
        }
    }

    private fun length(a: FencePoint, b: FencePoint): Float =
        hypot((b.x - a.x).toDouble(), (b.y - a.y).toDouble()).toFloat()

    private fun inside(p: Placed, box: Box): Boolean =
        p.left >= box.left && p.top >= box.top && p.right <= box.right && p.bottom <= box.bottom

    private fun overlap(a: Placed, b: Placed): Boolean =
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

    /** Whether the line [a]-[b] passes through [p]: what is left of it once clipped to the rectangle. */
    private fun crosses(a: FencePoint, b: FencePoint, p: Placed): Boolean {
        var from = 0f
        var to = 1f
        fun clip(start: Float, delta: Float, low: Float, high: Float): Boolean {
            if (delta == 0f) return start in low..high
            val t1 = (low - start) / delta
            val t2 = (high - start) / delta
            from = maxOf(from, minOf(t1, t2))
            to = minOf(to, maxOf(t1, t2))
            return from <= to
        }
        return clip(a.x, b.x - a.x, p.left, p.right) && clip(a.y, b.y - a.y, p.top, p.bottom)
    }

    /** Space between a label and the line it is about, in points. */
    private const val GAP = 3f

    /** The same for a gate, whose ring stands 5 points off its centre. */
    private const val GATE_GAP = 8f
}
