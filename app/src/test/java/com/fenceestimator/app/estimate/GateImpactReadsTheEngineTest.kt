package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.geometry.GateMounting
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The gate readout reports the engine's figures. It does not work them out
 * again.
 *
 * That was the explicit requirement, and the reason for it is that the gate
 * rules are not a formula. A wall-mounted gate takes a blank post and no
 * concrete, because nothing is set in the ground. A line gate of the same
 * width takes concrete. A vinyl gate takes a stiffener; a chain-link one
 * takes a frame kit. All of that already lives in the engine beside the
 * owner's reasoning, and a readout that derived "two posts and two bags" from
 * the gate's width would be a second opinion -- right on the common case,
 * wrong on the ones the rules exist for, and wrong in a place a contractor
 * would read as the explanation of the quote they are about to sign.
 *
 * So the strongest test here is not a table of expected counts. It is that
 * the readout and the takeoff, asked about the same run, produce the same
 * numbers -- `the readout and the takeoff agree about the same run` below.
 * Numbers typed into a test would pass just as happily against a readout with
 * its own arithmetic.
 */
class GateImpactReadsTheEngineTest {

    /** 20 px to the foot, the scale the other engine tests use. */
    private val scale = 20f

    private fun runWith(
        gates: List<GateMarker>,
        fenceFt: Float = 50f,
        type: FenceType = FenceType.VINYL,
        suppressed: String = "",
    ) = FenceRun(
        id = 1, jobId = 1, fenceType = type,
        pointsEncoded = FenceCodec.encodePoints(
            listOf(FencePoint(0f, 0f), FencePoint(fenceFt * scale, 0f))
        ),
        gatesEncoded = FenceCodec.encodeGates(gates),
        suppressedRolesCsv = suppressed,
    )

    private fun gate(widthFt: Float, mounting: GateMounting, atFt: Float = 10f) =
        GateMarker(atFt * scale, 0f, widthFt, mounting)

    // ---- the one that would catch a second formula ----------------------

    /**
     * Roles only a gate can produce.
     *
     * The posts are deliberately NOT in here. A takeoff's END_POST count is
     * the gate area's latch post AND the posts where the fence line itself
     * terminates (computePostCounts, which is run-level and knows nothing
     * about gates); comparing those two totals would be comparing a gate's
     * share against a figure that is not only the gate's. Concrete is out for
     * its own reason -- wholeBags rounds it up across the whole run.
     */
    private val GATE_ONLY = setOf(
        MaterialRole.GATE_PANEL, MaterialRole.GATE_FRAME_KIT,
        MaterialRole.HINGE_SET, MaterialRole.LATCH, MaterialRole.HANDLE,
    )

    @Test
    fun `the readout and the takeoff agree about the same run`() {
        // Two gates, one of them 12 ft -- wide enough that the engine adds a
        // second hinge set. A readout with its own "one hinge set per gate"
        // formula passes every other test in this file and fails this one.
        val run = runWith(
            gates = listOf(gate(4f, GateMounting.LINE, 2f), gate(12f, GateMounting.LINE, 20f)),
            fenceFt = 40f,
        )
        // Waste at zero, so applyWaste is a no-op and the two are comparable.
        val takeoff = EstimateEngine.suggestQuantities(run, scale, wastePercent = 0.0)
        val impacts = EstimateEngine.gateImpacts(run, scale)

        fun totals(rows: List<QtyEntry>) =
            rows.filter { it.role in GATE_ONLY }
                .groupBy { it.role }
                .mapValues { (_, r) -> r.sumOf { it.quantity } }

        val fromTakeoff = totals(takeoff.entries)
        val fromReadout = totals(impacts.flatMap { it.entries })

        assertTrue("a run with two gates should have produced gate rows", fromReadout.isNotEmpty())
        // The same roles, at the same counts, both ways round -- so neither a
        // missing row nor an invented one passes.
        assertEquals(fromTakeoff.keys, fromReadout.keys)
        fromReadout.forEach { (role, qty) ->
            assertEquals(
                "readout and takeoff disagree about $role",
                fromTakeoff.getValue(role), qty, 0.0001
            )
        }
        // The 12 ft gate's second hinge set is the figure that proves this is
        // read and not recomputed: three sets across two gates, not two.
        assertEquals(3.0, fromReadout.getValue(MaterialRole.HINGE_SET), 0.0)

        // Everything else the readout names, the takeoff bills at least as
        // much of. It may bill more -- the fence line has posts of its own --
        // but it must never bill less than the gates alone asked for.
        val billed = takeoff.entries.groupBy { it.role }
            .mapValues { (_, r) -> r.sumOf { it.quantity } }
        impacts.flatMap { it.entries }.groupBy { it.role }
            .mapValues { (_, r) -> r.sumOf { it.quantity } }
            .forEach { (role, qty) ->
                assertTrue(
                    "the readout claims $qty of $role and the takeoff bills ${billed[role]}",
                    (billed[role] ?: 0.0) >= qty - 0.0001
                )
            }
    }

    @Test
    fun `a wall gate and a line gate of one width do not take the same materials`() {
        // THE PLANTED FAILURE, as a real case rather than a replaced string:
        // any readout keyed on the gate's width alone must give these two the
        // same answer, and the engine does not. A wall gate is bolted to a
        // wall -- nothing is set in the ground, so no concrete.
        val line = EstimateEngine.gateImpacts(runWith(listOf(gate(5f, GateMounting.LINE))), scale)
        val wall = EstimateEngine.gateImpacts(runWith(listOf(gate(5f, GateMounting.WALL))), scale)

        fun concrete(impacts: List<EstimateEngine.GateImpact>) =
            impacts.flatMap { it.entries }
                .filter { it.role == MaterialRole.CONCRETE_BAG }
                .sumOf { it.quantity }

        assertEquals(5f, line.single().widthFt, 0f)
        assertEquals(5f, wall.single().widthFt, 0f)

        // THE FIGURES ARE NOT WHOLE BAGS PER POST, and that is the point.
        // GATE_HINGE_BAGS is 1.5 and GATE_LATCH_BAGS is 1.0: the hinge post
        // carries the gate's whole weight and takes a bigger footing than the
        // post it closes against. So a line gate sets both and comes to 2.5,
        // and a wall gate bolts its hinge side to the wall and sets only the
        // latch post, at 1.0.
        //
        // This test reached these two numbers by being wrong twice. It first
        // asserted 0.0 for the wall gate, read straight off gateAreaEntries'
        // "nothing is set in the ground, so no concrete" -- but the latch post
        // still stands in the fence line. Then it asserted 2.0 for the line
        // gate, because two posts obviously take two bags. The engine said 1.0
        // and 2.5 and the engine was right both times.
        //
        // Which is the argument for item 7, arrived at the hard way rather
        // than taken on faith: a readout that recomputed these from the gate's
        // width would have been written by someone making exactly the two
        // assumptions above, and it would have been wrong on every gate in the
        // app while looking perfectly reasonable on screen.
        assertEquals("a line gate sets the hinge post and the latch post", 2.5, concrete(line), 0.0)
        assertEquals("a wall gate sets only the latch post", 1.0, concrete(wall), 0.0)
        assertTrue("the two mountings must not cost the same", concrete(line) > concrete(wall))
        // And the formula anybody would reach for first matches neither.
        val naivePerGate = 2.0
        assertTrue(naivePerGate != concrete(line) && naivePerGate != concrete(wall))
    }

    // ---- shape -----------------------------------------------------------

    @Test
    fun `one row per gate, carrying the width and the mounting it was drawn with`() {
        val gates = listOf(
            gate(3f, GateMounting.WALL, 2f),
            gate(5f, GateMounting.LINE, 20f),
            gate(12f, GateMounting.LINE, 38f),
        )
        val impacts = EstimateEngine.gateImpacts(runWith(gates, fenceFt = 60f), scale)
        assertEquals(3, impacts.size)
        assertEquals(listOf(3f, 5f, 12f), impacts.map { it.widthFt })
        assertEquals(
            listOf(GateMounting.WALL, GateMounting.LINE, GateMounting.LINE),
            impacts.map { it.mounting }
        )
        // Every gate did something, or the readout would print a bare heading.
        impacts.forEach { assertTrue("gate ${it.widthFt} added nothing", it.entries.isNotEmpty()) }
    }

    @Test
    fun `a run with no gates has no readout`() {
        assertTrue(EstimateEngine.gateImpacts(runWith(emptyList()), scale).isEmpty())
    }

    @Test
    fun `a role the job is not buying is not reported as added`() {
        // suppressedRoles is how an estimator takes a line off the quote for
        // good. The gate did not add what the job is not buying, and a
        // readout that said otherwise would be explaining a charge that is
        // not on the estimate.
        val plain = EstimateEngine.gateImpacts(runWith(listOf(gate(5f, GateMounting.LINE))), scale)
        val roles = plain.flatMap { it.entries }.map { it.role }.toSet()
        assertTrue("expected concrete on a line gate to suppress", MaterialRole.CONCRETE_BAG in roles)

        val suppressed = EstimateEngine.gateImpacts(
            runWith(listOf(gate(5f, GateMounting.LINE)), suppressed = MaterialRole.CONCRETE_BAG.name),
            scale,
        )
        assertTrue(
            "a suppressed role must not appear in the readout",
            suppressed.flatMap { it.entries }.none { it.role == MaterialRole.CONCRETE_BAG }
        )
        // ...and the rest of the gate is still reported.
        assertTrue(suppressed.single().entries.isNotEmpty())
    }

    @Test
    fun `a standalone gate with no fence line still reports its own hardware`() {
        // A gate sale with nothing drawn either side of it. The latch post has
        // no fence to connect to, which the engine already accounts for, and
        // the hardware is really on the truck either way.
        val run = FenceRun(
            id = 1, jobId = 1, fenceType = FenceType.VINYL,
            pointsEncoded = "",
            gatesEncoded = FenceCodec.encodeGates(listOf(gate(4f, GateMounting.LINE, 0f))),
        )
        val impacts = EstimateEngine.gateImpacts(run, scale)
        assertEquals(1, impacts.size)
        assertTrue(impacts.single().entries.isNotEmpty())
    }
}
