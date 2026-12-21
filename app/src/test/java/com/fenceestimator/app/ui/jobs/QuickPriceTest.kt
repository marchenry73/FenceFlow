package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.BuildTemplate
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.data.SeedData
import com.fenceestimator.app.estimate.DrawingScale
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.RunningPrice
import com.fenceestimator.app.geometry.FenceCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Product plan S4: Quick price from Home. The figure must be the app's own
 * estimate of the same fence, never a second formula.
 */
class QuickPriceTest {

    private val buildable = FenceType.values().filter { it != FenceType.UNIVERSAL }

    private fun basis(
        catalog: List<com.fenceestimator.app.data.MaterialItem> = SeedData.materialItems(),
        templates: List<BuildTemplate> = emptyList(),
        defaults: BusinessProfile = BusinessProfile(defaultLaborRatePerFt = 12.0, defaultMarkupPercent = 20.0)
    ) = QuickPrice.Basis(
        job = newPricedJob(defaults, SeedData.pricingTiers()),
        catalog = catalog,
        templates = templates,
        defaults = defaults
    )

    private fun input(
        feet: Float? = 120f,
        type: FenceType = FenceType.VINYL,
        height: Float? = 6f,
        gates: Int = 0,
        gateWidth: Float? = 4f
    ) = QuickPrice.Input(feet, type, height, gates, gateWidth)

    @Test
    fun `the quick price is the estimate of the same side typed in on the job`() {
        // The Estimate screen's "type the feet" side: the same spec, the same
        // gates, footage typed instead of drawn. Priced by the engine on its own.
        val b = basis()
        for (type in buildable) for (gates in 0..2) for (feet in listOf(37f, 120f, 333.5f)) {
            val d = QuickPrice.draft(input(feet = feet, type = type, gates = gates), b)
            assertNotNull("$type $gates $feet", d)
            d!!
            val typed: FenceRun = d.run.copy(pointsEncoded = "", manualLinearFeet = feet)
            val ppf = d.job.calibrationPixelsPerFoot!!
            val lines = EstimateEngine.buildLineItems(
                0L, 0L, typed,
                EstimateEngine.suggestQuantities(typed, ppf, d.job.wastePercent),
                b.catalog.filter { it.isActive }, d.job.preferredManufacturerId
            ).items
            val expected = EstimateEngine.computeTotals(
                d.job, lines, EstimateEngine.linearFeet(d.job, listOf(typed)), emptyList(), listOf(typed)
            ).grandTotal
            assertEquals("$type, $gates gates, $feet ft", expected, d.total, 0.0)
            assertEquals("$type, $gates gates, $feet ft: the same lines", lines.map { it.description to it.quantity }, d.lines.map { it.description to it.quantity })
        }
    }

    @Test
    fun `the saved side shows the same figure on the drawing screen`() {
        val b = basis()
        for (type in buildable) {
            val d = QuickPrice.draft(input(type = type, gates = 1), b)!!
            val shown = RunningPrice.of(d.job, listOf(d.run), d.lines, emptyList())
            assertNotNull(type.name, shown)
            assertEquals(type.name, d.total, shown!!.amount, 0.0)
            assertFalse(type.name, d.noMaterials)
        }
    }

    @Test
    fun `the drawn side measures exactly the feet typed and stays on the grid`() {
        val b = basis()
        for (feet in listOf(1f, 8f, 79.5f, 80f, 120f, 399f, 1250f, 4000f, 5000f)) {
            val d = QuickPrice.draft(input(feet = feet, type = FenceType.WOOD), b)!!
            assertEquals("$feet", feet, EstimateEngine.linearFeet(d.job, listOf(d.run)), 0.01f)
            val pts = FenceCodec.decodePoints(d.run.pointsEncoded)
            assertEquals(2, pts.size)
            pts.forEach {
                assertTrue("$feet inside the grid", it.x >= 0f && it.x <= DrawingScale.GRID_CANVAS_SIZE)
            }
            // The job carries its grid's own scale, so phone and office measure alike.
            assertEquals(DrawingScale.unitsPerFoot(d.job.gridExtentFt), d.job.calibrationPixelsPerFoot!!, 0f)
            assertFalse(DrawingScale.gridScaleIsCustom(d.job))
            assertTrue(d.job.gridExtentFt >= feet)
        }
    }

    @Test
    fun `gates sit on the line, are charged, and come off the fence footage`() {
        val b = basis()
        val none = QuickPrice.draft(input(feet = 100f, gates = 0), b)!!
        val two = QuickPrice.draft(input(feet = 100f, gates = 2, gateWidth = 5f), b)!!
        val gates = FenceCodec.decodeGates(two.run.gatesEncoded)
        assertEquals(2, gates.size)
        val pts = FenceCodec.decodePoints(two.run.pointsEncoded)
        gates.forEach {
            assertEquals(pts[0].y, it.y, 0f)
            assertTrue(it.x > pts[0].x && it.x < pts[1].x)
            assertEquals(5f, it.widthFt, 0f)
        }
        val totals = EstimateEngine.computeTotals(
            two.job, two.lines, EstimateEngine.linearFeet(two.job, listOf(two.run)), emptyList(), listOf(two.run)
        )
        assertEquals(10.0, totals.gateFeet, 0.0)
        assertTrue(two.lines.any { it.role == MaterialRole.HINGE_SET })
        assertTrue(none.lines.none { it.role == MaterialRole.HINGE_SET })
    }

    @Test
    fun `wide gates never overlap each other or run past an end`() {
        val b = basis()
        // 2 x 20 ft on 41 ft: centring each gate on a third of the line would
        // overlap them by several feet.
        for ((feet, gates, width) in listOf(Triple(41f, 2, 20f), Triple(100f, 10, 9.5f), Triple(7f, 1, 4f), Triple(300f, 3, 4f))) {
            val d = QuickPrice.draft(input(feet = feet, gates = gates, gateWidth = width), b)!!
            val ppf = d.job.calibrationPixelsPerFoot!!
            val pts = FenceCodec.decodePoints(d.run.pointsEncoded)
            val spans = FenceCodec.decodeGates(d.run.gatesEncoded)
                .map { (it.x - it.widthFt * ppf / 2f) to (it.x + it.widthFt * ppf / 2f) }
                .sortedBy { it.first }
            assertEquals(gates, spans.size)
            val edges = listOf(pts[0].x) + spans.flatMap { listOf(it.first, it.second) } + listOf(pts[1].x)
            // fence, gate, fence, gate, ..., fence: every piece of fence the same length, none negative.
            val pieces = edges.chunked(2).map { (a, z) -> (z - a) / ppf }
            pieces.forEach { assertEquals("$feet/$gates/$width", pieces.first(), it, 0.01f) }
            assertTrue("$feet/$gates/$width", pieces.first() > 0f)
        }
    }

    @Test
    fun `height goes where the type keeps it`() {
        val b = basis()
        assertEquals(4f, QuickPrice.draft(input(type = FenceType.VINYL, height = 4f), b)!!.run.panelHeightFt, 0f)
        val chain = QuickPrice.draft(input(type = FenceType.CHAIN_LINK, height = 5f), b)!!.run
        assertEquals(5f, chain.fabricHeightFt, 0f)
        assertEquals(5f, chain.shownHeightFt, 0f)
        // Split rail has no height: any box, even an empty one, is fine.
        assertNotNull(QuickPrice.draft(input(type = FenceType.SPLIT_RAIL, height = null), b))
    }

    @Test
    fun `a side starts as Add Fence Run starts one`() {
        val d = QuickPrice.draft(input(type = FenceType.CHAIN_LINK), basis())!!
        assertEquals(10f, d.run.postSpacingFt, 0f)
        val vinyl = QuickPrice.draft(
            input(type = FenceType.VINYL),
            basis(defaults = BusinessProfile(defaultPanelWidthFt = 8f, defaultPostSpacingFt = 6f))
        )!!
        assertEquals("a post at every panel edge", 8f, vinyl.run.postSpacingFt, 0f)
    }

    @Test
    fun `the company's own default template is used, a shipped one is not`() {
        val shipped = BuildTemplate(syncId = "s", companyId = null, isDefault = true, fenceType = FenceType.WOOD, postSpacingFt = 7f)
        val own = BuildTemplate(syncId = "o", companyId = "c", isDefault = true, fenceType = FenceType.WOOD, postSpacingFt = 6f)
        val notDefault = BuildTemplate(syncId = "n", companyId = "c", isDefault = false, fenceType = FenceType.WOOD, postSpacingFt = 5f)
        assertNull(QuickPrice.templateFor(FenceType.WOOD, listOf(shipped, notDefault)))
        assertEquals(own, QuickPrice.templateFor(FenceType.WOOD, listOf(shipped, notDefault, own)))
        assertNull(QuickPrice.templateFor(FenceType.VINYL, listOf(own)))

        val d = QuickPrice.draft(input(type = FenceType.WOOD, height = 8f), basis(templates = listOf(shipped, own)))!!
        assertEquals(6f, d.run.postSpacingFt, 0f)
        assertEquals("o", d.run.buildTemplateSyncId)
        assertEquals("the typed height wins over the template's", 8f, d.run.panelHeightFt, 0f)
    }

    @Test
    fun `an unpriced catalog says so instead of passing labour off as the price`() {
        val unpriced = SeedData.materialItems().map { it.copy(unitPrice = 0.0) }
        val d = QuickPrice.draft(input(), basis(catalog = unpriced))!!
        assertTrue(d.noMaterials)
        assertTrue(d.lines.isEmpty())
        assertTrue(QuickPrice.draft(input(), basis(catalog = emptyList()))!!.noMaterials)
    }

    @Test
    fun `what cannot be priced is refused before any price is shown`() {
        val b = basis()
        fun refused(i: QuickPrice.Input, p: QuickPrice.Problem) {
            assertTrue("$i", p in QuickPrice.problems(i))
            assertNull("$i", QuickPrice.draft(i, b))
        }
        refused(input(feet = null), QuickPrice.Problem.FEET)
        refused(input(feet = 0f), QuickPrice.Problem.FEET)
        refused(input(feet = 0.5f), QuickPrice.Problem.FEET)
        refused(input(feet = 5001f), QuickPrice.Problem.FEET)
        refused(input(height = null), QuickPrice.Problem.HEIGHT)
        refused(input(height = 1f), QuickPrice.Problem.HEIGHT)
        refused(input(height = 13f), QuickPrice.Problem.HEIGHT)
        refused(input(gates = 1, gateWidth = null), QuickPrice.Problem.GATE_WIDTH)
        refused(input(gates = 1, gateWidth = 1f), QuickPrice.Problem.GATE_WIDTH)
        refused(input(gates = 1, gateWidth = 21f), QuickPrice.Problem.GATE_WIDTH)
        refused(input(feet = 10f, gates = 2, gateWidth = 5f), QuickPrice.Problem.GATES_TOO_WIDE)
        // No gates: the gate width box is not read at all.
        assertTrue(QuickPrice.problems(input(gates = 0, gateWidth = null)).isEmpty())
    }

    @Test
    fun `typed numbers are read as every other footage box reads them`() {
        assertEquals(120.5f, QuickPrice.number("120.5")!!, 0f)
        assertEquals(120.5f, QuickPrice.number(" 120,5 ")!!, 0f)
        assertEquals("a thousands comma is not a decimal mark", 1250f, QuickPrice.number("1,250")!!, 0f)
        assertNull(QuickPrice.number("-5"))
        assertNull(QuickPrice.number(""))
        assertNull(QuickPrice.number("12 ft"))
        assertNull(QuickPrice.number("NaN"))
        assertNull(QuickPrice.number("Infinity"))
    }

    @Test
    fun `the grid is the smallest standard size with room around the side`() {
        assertEquals(100f, QuickPrice.gridExtentFor(60f), 0f)
        assertEquals(200f, QuickPrice.gridExtentFor(120f), 0f)
        assertEquals(400f, QuickPrice.gridExtentFor(300f), 0f)
        assertEquals(10000f, QuickPrice.gridExtentFor(5000f), 0f)
    }
}
