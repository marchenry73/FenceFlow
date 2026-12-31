package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialCategory
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.geometry.CurvedRun
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.geometry.GateMounting
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A panel cannot bend around a corner.
 *
 * The count was taken once over the whole run: `ceil(netFeet / panelWidth)`.
 * Drawn as one polyline, an L of 35 ft and 35 ft in 8 ft panels came out at
 * nine panels and ten posts -- because 70 / 8 is 8.75. On the ground each leg
 * needs its own whole panels: five and five, ten panels, and eleven posts with
 * one of them standing in the corner. The same L drawn as TWO JOINED RUNS
 * already priced that way, so the app answered the same question two
 * different ways depending on how the owner happened to draw it, and the
 * cheaper answer was the one that leaves the crew a panel short.
 *
 * The threshold is the whole safety of this. A curve is built as a chain of
 * short straight segments, every vertex turning only a few degrees, and
 * counting PER SEGMENT rather than per straight stretch would buy a panel for
 * each of them -- a 50 ft bow priced as twenty panels. Segments join into one
 * stretch through anything under
 * [com.fenceestimator.app.geometry.FenceGeometryEngine.CORNER_ANGLE_THRESHOLD_DEGREES],
 * which is the same 15 degrees that decides a corner post, so the two cannot
 * disagree about where a corner is.
 */
class LShapePanelCountTest {

    private val ppf = 20f

    /** 20 px/ft, so 700 px is 35 ft: the brief's own example. */
    private fun lShape(
        panelWidth: Float = 8f,
        type: FenceType = FenceType.VINYL,
        gates: List<GateMarker> = emptyList()
    ) = FenceRun(
        jobId = 1, fenceType = type,
        panelWidthFt = panelWidth, postSpacingFt = panelWidth,
        pointsEncoded = FenceCodec.encodePoints(
            listOf(FencePoint(0f, 0f), FencePoint(700f, 0f), FencePoint(700f, 700f))
        ),
        gatesEncoded = FenceCodec.encodeGates(gates)
    )

    private fun panels(run: FenceRun): Double =
        EstimateEngine.suggestQuantities(run, ppf).entries
            .filter { it.role == MaterialRole.PANEL }
            .sumOf { it.quantity }

    private fun posts(run: FenceRun): Int = EstimateEngine.explainPosts(run, ppf).totalPosts

    @Test
    fun `an L of 35 and 35 feet in 8 foot panels needs ten panels, not nine`() {
        // 70 / 8 = 8.75 -> nine panels for the run as one length. Five a leg
        // is ten, and the tenth is the one the crew would have driven back for.
        assertEquals("one polyline L, 8 ft panels", 10.0, panels(lShape()), 0.001)
    }

    @Test
    fun `that same L stands on eleven posts, one of them the corner`() {
        // Ten bays, plus one to finish an open run. The corner post is not an
        // extra -- it is one of the eleven, standing in a particular place.
        assertEquals("one polyline L, 8 ft spacing", 11, posts(lShape()))
        val w = EstimateEngine.explainPosts(lShape(), ppf)
        assertEquals("bays", 10, w.bays)
        assertEquals("corners", 1, w.cornerPosts)
        assertEquals("ends", 2, w.endPosts)
    }

    @Test
    fun `the polyline L prices as the same L drawn as two joined runs`() {
        // The brief's test of the whole item: "whether drawn as one polyline or
        // two joined runs". Two legs of 35 ft, their touching ends joined, were
        // always counted a leg at a time -- five panels and six posts each,
        // less the one post the joint shares. That answer is the right one;
        // this asserts the polyline now gives it too.
        val joint = "11111111-2222-4333-8444-555555555555"
        val legA = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(FencePoint(0f, 0f), FencePoint(700f, 0f))
            ),
            endJoint = joint, sortOrder = 0
        )
        val legB = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(FencePoint(700f, 0f), FencePoint(700f, 700f))
            ),
            startJoint = joint, sortOrder = 1
        )
        val adj = EstimateEngine.joinAdjustments(listOf(legA, legB), ppf)
        val jointedPanels = panels(legA) + panels(legB)
        val jointedPosts =
            EstimateEngine.explainPosts(legA, ppf, adj.forRun(legA.syncId)).totalPosts +
                EstimateEngine.explainPosts(legB, ppf, adj.forRun(legB.syncId)).totalPosts

        assertEquals("two joined legs, panels", 10.0, jointedPanels, 0.001)
        assertEquals("two joined legs, posts", 11, jointedPosts)
        assertEquals("one polyline must match two joined runs: panels", jointedPanels, panels(lShape()), 0.001)
        assertEquals("one polyline must match two joined runs: posts", jointedPosts, posts(lShape()))
    }

    @Test
    fun `a gate comes off the leg it stands on, not off the other one`() {
        // An 8 ft gate halfway along the first leg. That leg has 27 ft of
        // fence left and needs four panels; the far leg is untouched and needs
        // five. Taken off the run as one length instead, 62 ft came to eight.
        val gated = lShape(gates = listOf(GateMarker(350f, 0f, 8f, GateMounting.LINE)))
        assertEquals("gate on the near leg only", 9.0, panels(gated), 0.001)
        assertTrue(
            "a gate must not buy MORE panel than the same L with no gate",
            panels(gated) < panels(lShape())
        )
    }

    @Test
    fun `a curve is one straight stretch, not one panel per segment`() {
        // THE control for the whole change. CurvedRunTest pins that a bow
        // contains no vertex sharp enough to be a corner; so a bow is one
        // stretch, and its count must be the count over its own length. Count
        // per SEGMENT instead and this reads twenty-odd panels for a 50 ft
        // curve, which is the way this fix goes wrong if the threshold is
        // dropped.
        val pts = CurvedRun.through(FencePoint(0f, 0f), FencePoint(500f, 900f), FencePoint(1000f, 0f))
        val curved = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            pointsEncoded = FenceCodec.encodePoints(pts)
        )
        val lengthFt = CurvedRun.length(pts) / ppf
        val overTheWholeLength = kotlin.math.ceil((lengthFt - 0.001f) / 8f).toInt()
        assertEquals(
            "a curve of ${"%.1f".format(lengthFt)} ft must cost $overTheWholeLength panels, not one a segment",
            overTheWholeLength.toDouble(), panels(curved), 0.001
        )
        assertTrue("the curve must have plenty of segments to get this wrong", pts.size > 6)
    }

    @Test
    fun `a 14 point 9 degree bend does not split the count and a 15 point 1 does`() {
        // The two fixtures corner-14-9-degrees and corner-15-1-degrees, asked
        // about panels instead of posts. 100 ft then 103.58 ft at 6 ft panels:
        // as one stretch that is 34 panels, as two it is 17 + 18 = 35. A bend
        // the engine already calls a line vertex must not buy the 35th.
        fun bendTo(y: Float) = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 6f, postSpacingFt = 6f,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(FencePoint(0f, 0f), FencePoint(2000f, 0f), FencePoint(4000f, y))
            )
        )
        assertEquals("14.9 degrees is a line vertex: one stretch", 34.0, panels(bendTo(532f)), 0.001)
        assertEquals("15.1 degrees is a corner: two stretches", 35.0, panels(bendTo(540f)), 0.001)
    }

    @Test
    fun `a loop that starts partway along a side still has four sides`() {
        // Walking a closed shape from a point that is NOT a corner starts in
        // the middle of a side and ends in the middle of the same one, so the
        // sides come out as 50, 80, 80, 80 and 30 -- and the 50 and the 30 are
        // one 80 ft side. Counted as two it buys ceil(50/8) + ceil(30/8) =
        // 7 + 4 = 11 panels for a side that needs 10, and an 80 ft square
        // comes to 41 panels and 41 posts for a shape with four sides.
        //
        // NOT A TEST THAT WAS WATCHED FAILING, and it cannot be: 320 ft read
        // as one length is also 40 panels, so it passed before this change
        // for the wrong reason. Its teeth come from the other direction --
        // dropping the merge in StraightStretch.split turns it red at 41.
        val ring = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            closedLoop = true,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(
                    FencePoint(600f, 0f), FencePoint(1600f, 0f), FencePoint(1600f, 1600f),
                    FencePoint(0f, 1600f), FencePoint(0f, 0f)
                )
            )
        )
        assertEquals("an 80 ft square in 8 ft panels", 40.0, panels(ring), 0.001)
        assertEquals("and 40 posts, not 41", 40, posts(ring))
        val w = EstimateEngine.explainPosts(ring, ppf)
        assertEquals("four sides, however the walk started", 4, w.stretchCount)
        assertEquals("four corners", 4, w.cornerPosts)
        assertEquals("a closed loop has no free end", 0, w.endPosts)
    }

    @Test
    fun `a straight two point run is counted exactly as before`() {
        val straight = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(FencePoint(0f, 0f), FencePoint(1600f, 0f))
            )
        )
        // 80 ft, 8 ft panels: ten panels and eleven posts, with or without
        // stretches -- one stretch IS the run.
        assertEquals(10.0, panels(straight), 0.001)
        assertEquals(11, posts(straight))
    }

    @Test
    fun `typed footage keeps the whole-run count, having no corners to measure`() {
        // A typed 70 ft with "1 corner" says there is a corner but not where
        // it is. Splitting that into two 35 ft legs would be inventing the
        // drawing. It stays nine panels, and the asymmetry with the drawn L is
        // deliberate: the drawing is the only thing that knows the legs.
        val typed = FenceRun(
            jobId = 1, fenceType = FenceType.VINYL, panelWidthFt = 8f, postSpacingFt = 8f,
            manualLinearFeet = 70f, manualCornerCount = 1
        )
        assertEquals(9.0, panels(typed), 0.001)
        assertEquals(10, posts(typed))
    }

    @Test
    fun `every type of L stands on eleven posts, and the rails do not move`() {
        // The owner's decision, 31 Dec 2026 (engine 2026.12.31): the crew's
        // layout needed one more post than the estimate ordered. Rails are cut
        // to length, so the off-cut goes round the corner: 70 ft is still nine
        // bays of rail.
        for (type in listOf(FenceType.WOOD, FenceType.COMPOSITE, FenceType.CHAIN_LINK, FenceType.SPLIT_RAIL)) {
            assertEquals("$type L, 8 ft spacing", 11, posts(lShape(type = type)))
        }
        val wood = lShape(type = FenceType.WOOD)
        val rails = EstimateEngine.suggestQuantities(wood, ppf).entries
            .filter { it.role == MaterialRole.WOOD_RAIL }.sumOf { it.quantity }
        assertEquals(9.0 * wood.woodRailCount, rails, 0.001)
    }

    @Test
    fun `typed wood is still one length`() {
        val typed = FenceRun(
            jobId = 1, fenceType = FenceType.WOOD, postSpacingFt = 8f, manualLinearFeet = 70f, manualCornerCount = 1
        )
        assertEquals(10, posts(typed))
    }

    @Test
    fun `panels recounted at the catalog's own width are still counted leg by leg`() {
        // buildLineItems re-counts PANEL at the width the catalog actually
        // stocks, because a count taken at the spec'd width and an item picked
        // at the nearest available width used to disagree and leave the job
        // short. That re-count read the run as one length, so it quietly
        // undid this fix wherever the catalog's width differs from the spec:
        // right in the takeoff, wrong on the bill.
        //
        // Spec'd 8 ft, stocked 10 ft. 70 / 10 = 7 as one length; four panels
        // a leg is eight.
        val run = lShape()
        val built = EstimateEngine.buildLineItems(
            jobId = 1, fenceRunId = 1, run = run,
            suggestions = EstimateEngine.suggestQuantities(run, ppf),
            catalog = listOf(
                MaterialItem(
                    name = "Panel 10ft", category = MaterialCategory.PANEL,
                    role = MaterialRole.PANEL, fenceType = FenceType.VINYL,
                    unit = "each", unitPrice = 90.0, coversFt = 10f, isActive = true
                )
            ),
            preferredManufacturerId = null
        )
        val qty = built.items.filter { it.role == MaterialRole.PANEL }.sumOf { it.quantity }
        assertEquals("re-counted at 10 ft, leg by leg", 8.0, qty, 0.001)
    }
}
