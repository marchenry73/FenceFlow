package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The neighbour split has to add up.
 *
 * Two people stand in a yard with one contract and one readout. Each reads
 * their own line off it. If the lines come to a dollar less than the total
 * they both signed, the readout has not helped them split a bill -- it has
 * started an argument about which of them is being overcharged, and the
 * contractor is the one who has to settle it.
 *
 * So the assertion with a delta of zero is the whole test, and it is why
 * [EstimateEngine.splitByRun] rounds each side and then hands the residual
 * to the largest. The planted failure at the bottom shows the obvious
 * implementation -- round each side and stop -- missing the total, which is
 * the mistake this arrangement exists to avoid rather than a hypothetical.
 *
 * The second thing pinned here is that none of this touches the price.
 * [EstimateEngine.computeTotals] does not call [EstimateEngine.splitByRun]
 * and never sees it; the brief was explicit that the contract total must not
 * move, and `the contract total is the same figure before and after` is that
 * requirement as a test rather than as an intention.
 */
class SideSplitSumsTest {

    private fun job(
        markup: Double = 20.0,
        tax: Double = 8.25,
        discount: Double = 0.0,
        minimum: Double = 0.0,
    ) = Job(
        customerName = "Neighbour split",
        laborRatePerFt = 12.0, laborFlatFee = 250.0,
        taxRatePercent = tax, markupPercent = markup,
        discountPercent = discount, minimumJobCharge = minimum,
    )

    private fun run(id: Long) = FenceRun(id = id, jobId = 1, fenceType = FenceType.VINYL)

    private fun item(runId: Long?, total: Double) = EstimateLineItem(
        jobId = 1, fenceRunId = runId, description = "line",
        quantity = 1.0, unitPrice = total, taxable = true,
    )

    private fun totalsFor(j: Job, items: List<EstimateLineItem>, feet: Float, runs: List<FenceRun>) =
        EstimateEngine.computeTotals(j, items, feet, emptyList(), runs)


    /**
     * The parts sum to the whole, counted in cents.
     *
     * CENTS, not doubles, and the distinction is not pedantry. Three sides of
     * a $2,898.68 job come to 966.22 + 966.23 + 966.23, and adding those three
     * doubles gives 2898.6800000000003 -- so a bit-equality assertion fails on
     * a split that is, in every sense anybody is paid in, exactly right. The
     * figure each neighbour is asked for is a number of cents; the guarantee
     * worth making and testing is that those add up, and binary dust below the
     * cent is not a thing the readout can either show or be wrong about.
     *
     * This replaced `assertEquals(total, shares.sum(), 0.0)`, which caught
     * exactly that dust on the first run. Rounding the sum instead would have
     * hidden a real off-by-a-cent just as effectively, which is why the
     * comparison moved to integers rather than growing a delta.
     */
    private fun assertSumsToTheCent(total: Double, sides: List<EstimateEngine.SideShare>) {
        fun cents(v: Double) = Math.round(v * 100.0)
        assertEquals(
            "the sides must come to the contract total, to the cent",
            cents(total), sides.sumOf { cents(it.share) }
        )
    }

    // ---- the one that matters -------------------------------------------

    @Test
    fun `the sides add up to the contract total exactly`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 1840.55), item(2, 923.10), item(null, 115.00))
        val t = totalsFor(job(), items, 220f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)

        assertEquals(2, sides.size)
        // Delta zero, deliberately. "Within a cent" is the bug.
        assertSumsToTheCent(t.grandTotal, sides)
    }

    @Test
    fun `three sides of a total that does not divide evenly still add up`() {
        // $100 three equal ways is 33.333..., which rounds to three x 33.33
        // and leaves a cent behind. This is the case the residual exists for,
        // and the total is 100 rather than 300 on purpose: 300 divides
        // cleanly and would have passed with the residual removed.
        val runs = listOf(run(1), run(2), run(3))
        val items = emptyList<EstimateLineItem>()
        val j = Job(
            customerName = "x", taxRatePercent = 0.0, markupPercent = 0.0,
            laborFlatFee = 100.0, laborRatePerFt = 0.0,
        )
        val t = totalsFor(j, items, 0f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)

        assertEquals(100.0, t.grandTotal, 0.0)
        assertEquals(3, sides.size)
        assertSumsToTheCent(t.grandTotal, sides)
        // Two sides at 33.33 and one at 33.34 -- not three equal figures,
        // because three equal figures cannot come to a hundred dollars.
        assertEquals(listOf(33.33, 33.33, 33.34), sides.map { it.share }.sorted())
    }

    @Test
    fun `an awkward total across three uneven sides still adds up`() {
        val runs = listOf(run(1), run(2), run(3))
        val items = listOf(item(1, 333.33), item(2, 333.33), item(3, 333.34))
        val t = totalsFor(job(markup = 17.0, tax = 6.35), items, 97f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)
        assertSumsToTheCent(t.grandTotal, sides)
        // And every side is a figure that can be read off a phone.
        sides.forEach { assertEquals(it.share, EstimateEngine.roundToCents(it.share), 0.0) }
    }

    // ---- it does not change the price -----------------------------------

    @Test
    fun `the contract total is the same figure before and after the split`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 2400.0), item(2, 600.0))
        val j = job()
        val before = totalsFor(j, items, 300f, runs).grandTotal
        EstimateEngine.splitByRun(runs, items, totalsFor(j, items, 300f, runs))
        val after = totalsFor(j, items, 300f, runs).grandTotal
        assertEquals(before, after, 0.0)
    }

    // ---- the proportion is the takeoff ----------------------------------

    @Test
    fun `the side with four times the materials carries about four times the price`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 4000.0), item(2, 1000.0))
        val t = totalsFor(job(), items, 400f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t).associateBy { it.runId }

        val big = sides.getValue(1L).share
        val small = sides.getValue(2L).share
        assertEquals(4.0, big / small, 0.001)
        assertEquals(t.grandTotal, big + small, 0.0)
        // And the readout can say where the proportion came from.
        assertEquals(4000.0, sides.getValue(1L).ownMaterials, 0.0)
        assertEquals(1000.0, sides.getValue(2L).ownMaterials, 0.0)
    }

    @Test
    fun `a job drawn but not priced splits equally rather than reading as free`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(null, 0.0))
        // Labour alone, no materials on either side.
        val t = totalsFor(job(), items, 100f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)

        assertTrue("there is a price to split", t.grandTotal > 0.0)
        assertSumsToTheCent(t.grandTotal, sides)
        assertEquals(sides[0].share, sides[1].share, 0.01)
    }

    // ---- the edges -------------------------------------------------------

    @Test
    fun `one side is not a split and is not offered as one`() {
        val runs = listOf(run(1))
        val items = listOf(item(1, 900.0))
        val t = totalsFor(job(), items, 90f, runs)
        assertTrue(EstimateEngine.splitByRun(runs, items, t).isEmpty())
        assertTrue(EstimateEngine.splitByRun(emptyList(), items, t).isEmpty())
    }

    @Test
    fun `a discount deeper than the materials never hands a side a negative share`() {
        // The reason the whole total is allocated rather than the materials
        // being handed out and the remainder shared: at a 90% discount the
        // grand total falls far below the sum of the line items, and
        // subtract-then-share would make one side's figure negative.
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 5000.0), item(2, 500.0))
        val t = totalsFor(job(discount = 90.0), items, 550f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)

        assertTrue("the discount really is deeper than the materials", t.grandTotal < 5500.0)
        sides.forEach { assertTrue("no side may be negative: ${it.share}", it.share >= 0.0) }
        assertSumsToTheCent(t.grandTotal, sides)
    }

    @Test
    fun `a job floored at its minimum charge still splits to the floor`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 10.0), item(2, 5.0))
        val t = totalsFor(job(minimum = 750.0), items, 3f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)
        assertEquals(750.0, t.grandTotal, 0.0)
        assertSumsToTheCent(750.0, sides)
    }

    @Test
    fun `a credit typed as a line item does not push a neighbour above the total`() {
        val runs = listOf(run(1), run(2))
        val items = listOf(item(1, 2000.0), item(2, -300.0))
        val t = totalsFor(job(), items, 170f, runs)
        val sides = EstimateEngine.splitByRun(runs, items, t)
        sides.forEach {
            assertTrue("no side above the total: ${it.share}", it.share <= t.grandTotal + 0.0001)
            assertTrue("no side below zero: ${it.share}", it.share >= 0.0)
        }
        assertSumsToTheCent(t.grandTotal, sides)
    }

    // ---- planted failure -------------------------------------------------

    @Test
    fun `rounding each side and stopping misses the total -- planted failure`() {
        // The implementation anybody would write first, and the reason
        // splitByRun carries a residual. If this ever starts summing
        // correctly on its own, the test above has stopped proving anything
        // and this case needs a sharper total.
        // $100 three ways: 33.333... rounds to 33.33 and three of those is
        // 99.99. A cent short, every time, on the most ordinary split there
        // is. ($300 three ways would have hidden it -- 100.00 each -- which
        // is how a test like this comes to pass while the bug stands.)
        val grand = 100.0
        val naive = (1..3).map { EstimateEngine.roundToCents(grand / 3.0) }
        assertEquals(33.33, naive[0], 0.0)
        assertTrue("the naive split must miss the total", naive.sum() != grand)

        // And with the residual, as splitByRun does it. Counted in cents for
        // the reason assertSumsToTheCent gives: this particular sum happens to
        // land bit-exactly on 100.0, and a test that passes by luck of the
        // binary representation is a test that will fail on a different total
        // for a reason that has nothing to do with the split being wrong.
        val residual = EstimateEngine.roundToCents(grand - naive.sum())
        val cents = naive.sumOf { Math.round(it * 100.0) } + Math.round(residual * 100.0)
        assertEquals(10000L, cents)
    }
}
