package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The measurements on a printed plan: which figures it may carry, and that none covers another. */
class PlanLabelsTest {

    private fun run(
        points: List<FencePoint> = emptyList(),
        gates: List<GateMarker> = emptyList(),
        closed: Boolean = false,
        typedFeet: Float? = null,
    ) = FenceRun(
        jobId = 1, fenceType = FenceType.VINYL,
        pointsEncoded = FenceCodec.encodePoints(points), gatesEncoded = FenceCodec.encodeGates(gates),
        closedLoop = closed, manualLinearFeet = typedFeet,
    )

    private fun pts(vararg xy: Pair<Float, Float>) = xy.map { FencePoint(it.first, it.second) }

    /** 60 ft by 40 ft at 20 units a foot, with a 3.5 ft gate in the middle of the first side. */
    private val yard = run(
        points = pts(0f to 0f, 1200f to 0f, 1200f to 800f, 0f to 800f),
        gates = listOf(GateMarker(600f, 0f, widthFt = 3.5f)), closed = true,
    )

    private fun figures(runs: List<FenceRun>, scale: Float?) =
        PlanLabels.of(runs, scale).map { (if (it.isGate) "gate " else "") + it.figure }

    // ---- which figures ----

    @Test
    fun `every side carries its length, the closing one too, and a gate its width as typed`() {
        assertEquals(listOf("60", "40", "60", "40", "gate 3.5"), figures(listOf(yard), 20f))
        assertEquals("an open run has no closing side", listOf("60", "40", "60", "gate 3.5"),
            figures(listOf(yard.copy(closedLoop = false)), 20f))
    }

    @Test
    fun `no scale is no length, but a typed gate width is still true`() {
        assertEquals(listOf("gate 3.5"), figures(listOf(yard), null))
        assertEquals(listOf("gate 3.5"), figures(listOf(yard), 0f))
        assertEquals(listOf("gate 3.5"), figures(listOf(yard), Float.NaN))
    }

    @Test
    fun `a run quoted from typed footage does not get its sketch's lengths`() {
        assertEquals(listOf("gate 3.5"), figures(listOf(yard.copy(manualLinearFeet = 210f)), 20f))
    }

    @Test
    fun `a side of no length and a gate of no width are left alone`() {
        val run = run(points = pts(0f to 0f, 0f to 0f, 200f to 0f), gates = listOf(GateMarker(100f, 0f, widthFt = 0f)))
        assertEquals(listOf("10"), figures(listOf(run), 20f))
    }

    @Test
    fun `a gate sold on its own has its width on the plan`() {
        val label = PlanLabels.of(listOf(run(gates = listOf(GateMarker(500f, 500f, widthFt = 12f)))), 20f).single()
        assertEquals("12", label.figure)
        assertEquals(FencePoint(380f, 500f), label.from)
        assertEquals(FencePoint(620f, 500f), label.to)
    }

    // ---- where they go ----

    private fun linesOf(run: FenceRun): List<Pair<FencePoint, FencePoint>> {
        val p = FenceCodec.decodePoints(run.pointsEncoded)
        return p.indices.mapNotNull { i ->
            if (i < p.lastIndex) p[i] to p[i + 1] else if (run.closedLoop) p[i] to p[0] else null
        }
    }

    /** Drawn the way the contract draws it: fitted to 516 by 220 points, text about 9 points tall. */
    private fun placedOn(run: FenceRun): Pair<PlanLabels.Box, List<PlanLabels.Placed>> {
        val fit = PlanExtent.fit(FenceCodec.decodePoints(run.pointsEncoded), emptyList(), 516f, 220f)!!.atLeast(120f, 48f)
        val box = PlanLabels.Box(0f, 0f, fit.drawnW, fit.drawnH)
        return box to PlanLabels.place(
            PlanLabels.of(listOf(run), 20f), linesOf(run), box,
            toPage = { FencePoint((it.x - fit.minX) * fit.scale, (it.y - fit.minY) * fit.scale) },
            sizeOf = { it.figure.length * 5f + 14f to 11f },
        )
    }

    private fun check(run: FenceRun): List<PlanLabels.Placed> {
        val (box, placed) = placedOn(run)
        placed.forEachIndexed { i, a ->
            assertTrue("$a is off the plan", a.left >= box.left && a.top >= box.top && a.right <= box.right && a.bottom <= box.bottom)
            placed.drop(i + 1).forEach { b ->
                assertFalse("$a covers $b", a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
            }
        }
        return placed
    }

    @Test
    fun `an ordinary yard has every figure, none on another, none on a line`() {
        val placed = check(yard)
        assertEquals(5, placed.size)
        // Every line here is level or upright, so a figure is clear of one when
        // it stands wholly to one side of it.
        val fit = PlanExtent.fit(FenceCodec.decodePoints(yard.pointsEncoded), emptyList(), 516f, 220f)!!
        for (p in placed) {
            for (y in listOf(0f, 800f).map { (it - fit.minY) * fit.scale })
                assertTrue("$p is on a fence line", p.bottom < y || p.top > y)
            for (x in listOf(0f, 1200f).map { (it - fit.minX) * fit.scale })
                assertTrue("$p is on a fence line", p.right < x || p.left > x)
        }
    }

    @Test
    fun `one straight side still shows its length`() {
        assertEquals(listOf("100"), check(run(points = pts(0f to 0f, 2000f to 0f))).map { it.label.figure })
        assertEquals(listOf("100"), check(run(points = pts(0f to 0f, 0f to 2000f))).map { it.label.figure })
    }

    @Test
    fun `more ground round a plan keeps its scale and its middle, and leaves a big plan alone`() {
        val upright = PlanExtent.fit(pts(0f to 0f, 0f to 2000f), emptyList(), 516f, 220f)!!
        assertTrue("too narrow for a length beside it: ${upright.drawnW}", upright.drawnW < 30f)
        val wide = upright.atLeast(120f, 48f)
        assertEquals(120f, wide.drawnW, 0.01f)
        assertEquals(upright.drawnH, wide.drawnH, 0.01f)
        assertEquals(upright.scale, wide.scale, 0f)
        assertEquals("the fence stands in the middle", 60f, (0f - wide.minX) * wide.scale, 0.01f)
        val yardFit = PlanExtent.fit(FenceCodec.decodePoints(yard.pointsEncoded), emptyList(), 516f, 220f)!!
        assertEquals(yardFit, yardFit.atLeast(120f, 48f))
        assertTrue("the plan on paper is given that ground", pdf().contains(")?.atLeast(PLAN_MIN_W, PLAN_MIN_H) ?: return null"))
    }

    @Test
    fun `a curve of many short sides leaves figures out rather than piling them up`() {
        val curve = (0..40).map { i ->
            val a = Math.PI * i / 40
            FencePoint((1000 + 1000 * Math.cos(a)).toFloat(), (1000 * Math.sin(a)).toFloat())
        }
        val placed = check(run(points = curve, gates = listOf(GateMarker(1000f, 1000f, widthFt = 4f))))
        assertTrue("some are shown", placed.size > 3)
        assertTrue("not all forty", placed.size < 40)
        assertTrue("the gate's width is never the one left out", placed.any { it.label.isGate })
    }

    // ---- the documents ----

    private fun pdf(): String =
        listOf("src", "app/src").map { File("$it/main/java/com/fenceestimator/app/estimate/PdfExporter.kt") }
            .first { it.isFile }.readText().replace("\r\n", "\n")

    @Test
    fun `both ways of drawing the plan write the figures, and the key goes under both`() {
        val body = pdf().substringAfter("private fun drawPlanned(").substringBefore("private fun drawFigures(")
        assertEquals("on the photo and on the bare plan", 2, body.split("drawFigures(canvas, planned,").size - 1)
        assertTrue("the key is drawn before the photo branch returns",
            body.indexOf("drawPlanKey(") in 0 until body.indexOf("return"))
    }

    @Test
    fun `the old fence is drawn and described as the old fence`() {
        val src = pdf()
        assertTrue(src.contains("val line = planLine(run.isTeardown)"))
        assertTrue(src.contains("if (run.isTeardown) labels.oldFenceOut(type) else type"))
        assertTrue("its own length, which linearFeet leaves out",
            src.contains("if (run.isTeardown) EstimateEngine.teardownLinearFeet(job, listOf(run))"))
    }
}
