package com.fenceestimator.app.estimate

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * ONE KEPT-MARGIN RULE, PINNED TO ABSOLUTE FIGURES.
 *
 * What the job keeps after materials, and whether that is thin, used to be
 * worked out in TWO places that nothing compared: a
 * LOW_KEPT_THRESHOLD_PERCENT of 35 in [EstimateEngine], which raised the
 * warn_low_kept warning, and a bare `35.0` in EstimateScreen, which tinted
 * the kept figure amber -- each with its own transcription of the division.
 * They agreed by coincidence. Move one and the contractor gets an amber
 * figure with no warning beside it, or a warning beside a figure in the
 * ordinary colour, and no way to tell which the app means. The sticky money
 * strip would have been a third copy.
 *
 * THE POINT OF THIS FILE IS THAT UNIFYING A RULE CAN HIDE IT. Routing both
 * callers through one definition turns any test that compared them into
 * A == A, which keeps passing while the rule itself is wrong. So nothing here
 * compares the callers. Every case below pins an ABSOLUTE figure -- a
 * threshold of 35, a percentage, a number of dollars -- worked out from the
 * inputs by hand before the code ran, so the file still has teeth when there
 * is only one copy left to test.
 *
 * WHAT WAS WATCHED FAILING. [JobMoney.keptMargin] is new, so no test of it
 * could have gone red before it existed, and this file does not pretend
 * otherwise. Instead the finished rule was mutated back, one piece at a time,
 * and each mutation was watched turning a named case below red:
 *
 *   - the floor put back to the engine's old `> 0.0`
 *       -> "float dust on a nominal zero", alone
 *   - the threshold moved from 35 to 40
 *       -> "thin means under thirty five percent", "a margin exactly on the
 *          threshold is not thin", and "the real starting-list job"
 *   - the comparison loosened from `<` to `<=`
 *       -> "a margin exactly on the threshold is not thin", alone
 *   - tax subtracted from the kept side as well
 *       -> "tax comes off the price and off nothing else", and "the real
 *          starting-list job"
 *
 * Every one was caught, and the list above is what the run reported rather
 * than what was expected of it: two of the four were predicted to trip fewer
 * cases than they did. The real starting-list job turns out to be the
 * load-bearing one -- it is the only case that catches BOTH a threshold moved
 * off 35 and tax counted twice, because it is the only case with real tax on
 * it sitting a few points above the line. The cases marked CARRIED OVER are the behaviour the
 * two old copies already had, kept so the unification cannot quietly change
 * what a priced job reports; they are not counted as finding anything.
 */
class KeptMarginTest {

    private fun margin(grandTotal: Double, tax: Double, materials: Double) =
        JobMoney.keptMargin(grandTotal, tax, materials)

    // ------------------------------------------------------------------
    // The threshold itself, as a figure rather than as whatever the code says.
    // ------------------------------------------------------------------

    @Test
    fun `thin means under thirty five percent of the price, net of tax`() {
        // The figure the owner's rule names. Pinned here as a literal so that
        // unifying the two old copies cannot leave the number free to drift:
        // with one definition left, a test that only checked the callers agree
        // would be comparing a thing to itself.
        assertEquals(35.0, JobMoney.LOW_KEPT_THRESHOLD_PERCENT, 0.0)
    }

    @Test
    fun `a margin exactly on the threshold is not thin`() {
        // 10000 priced, no tax, 6500 of materials: 3500 kept, which is 35.0%
        // of 10000 exactly in binary floating point as well as on paper. The
        // rule is "under 35", so this job is NOT flagged -- and that is the
        // case a `<=` would break.
        val m = margin(10_000.0, 0.0, 6_500.0)
        assertEquals("kept", 3_500.0, m.kept, 0.0)
        assertEquals("percent", 35.0, m.percent, 0.0)
        assertFalse("exactly on the line is not under it", m.thin)
    }

    @Test
    fun `a hair under the threshold is thin`() {
        // The same job with one more cent of materials: 3499.99 kept, which is
        // 34.9999% -- the other side of the same line, so the pair together
        // fix where the line is rather than only that there is one.
        val m = margin(10_000.0, 0.0, 6_500.01)
        assertEquals("kept", 3_499.99, m.kept, 0.000001)
        assertTrue("under the line", m.thin)
    }

    @Test
    fun `a thirty percent job is thin, and says so by how much`() {
        val m = margin(10_000.0, 0.0, 7_000.0)
        assertEquals("kept", 3_000.0, m.kept, 0.0)
        assertEquals("percent", 30.0, m.percent, 0.0)
        assertTrue(m.thin)
    }

    // ------------------------------------------------------------------
    // Tax is a passthrough. It is the one input it is easy to count twice.
    // ------------------------------------------------------------------

    @Test
    fun `tax comes off the price and off nothing else`() {
        // 1070 charged, of which 70 is tax, 600 of materials.
        //   price net of tax  1000
        //   kept              1000 - 600 = 400, which is 40%
        // Subtract the tax from the kept side as well and kept reads 330,
        // 33% -- under the threshold, so an ordinary job would start warning
        // that it is barely profitable. That is the mutation this case caught.
        val m = margin(1_070.0, 70.0, 600.0)
        assertEquals("price net of tax", 1_000.0, m.priceExTax, 0.0)
        assertEquals("kept", 400.0, m.kept, 0.0)
        assertEquals("percent", 40.0, m.percent, 0.0)
        assertFalse(m.thin)
    }

    @Test
    fun `the real starting-list job keeps its eight hundred of labour`() {
        // The job NoMaterialsWarningTest measures: 1286.85 of materials plus
        // 90.08 of tax plus 800 of labour, 2176.93 in total.
        //   price net of tax  2176.93 - 90.08 = 2086.85
        //   kept              2086.85 - 1286.85 = 800.00, the labour exactly
        //   percent           800 / 2086.85 * 100 = 38.335...
        // An ordinary, healthy job, and it must not be flagged. It is here
        // because the figures are real: if the arithmetic ever starts
        // counting the labour charge as a cost again -- which is what made a
        // 1%-markup job read "2% profit margin" forever -- kept drops to zero
        // on this job and the percentage with it.
        val m = margin(2_176.93, 90.08, 1_286.85)
        assertEquals("kept is the labour charge", 800.0, m.kept, 0.000001)
        assertEquals("percent", 38.3352900, m.percent, 0.00001)
        assertFalse("a healthy job is not flagged", m.thin)
        assertTrue(m.worthShowing)
    }

    // ------------------------------------------------------------------
    // No price. The one case where the two old copies actually disagreed.
    // ------------------------------------------------------------------

    @Test
    fun `float dust on a nominal zero is an unpriced job, not a margin`() {
        // THE DISAGREEMENT THAT WAS THERE. The engine's guard was
        // `priceExTax > 0.0` and the screen's was `> 0.005`. On a job whose
        // price is a nominal zero carrying float dust, the engine divided by
        // the dust and warned about a percentage pulled out of it, while the
        // screen showed nothing at all. Both are now the screen's guard, so
        // an unpriced job reads as unpriced on both halves.
        //
        // Jobs with real money on them cannot reach this: totals are exact to
        // the cent, so no genuine price lands under half a cent.
        val m = margin(0.001, 0.0, 0.0)
        assertFalse("not worth putting in front of anybody", m.worthShowing)
        assertEquals("no percentage invented", 0.0, m.percent, 0.0)
        assertFalse("and no price is not a thin margin", m.thin)
    }

    @Test
    fun `a job with no price at all reports nothing rather than zero percent`() {
        val m = margin(0.0, 0.0, 0.0)
        assertFalse(m.worthShowing)
        assertFalse(m.thin)
        assertEquals(0.0, m.percent, 0.0)
    }

    // ------------------------------------------------------------------
    // CARRIED OVER: what the two old copies already did, kept so that
    // unifying them cannot change it.
    // ------------------------------------------------------------------

    @Test
    fun `CARRIED OVER -- materials above the price is a loss, and it is thin`() {
        // 1000 priced against 1500 of materials: 500 out of pocket, -50%.
        // Negative, not clamped: a job losing money should read as losing
        // money, and it is certainly thin.
        val m = margin(1_000.0, 0.0, 1_500.0)
        assertEquals("kept", -500.0, m.kept, 0.0)
        assertEquals("percent", -50.0, m.percent, 0.0)
        assertTrue(m.thin)
        assertTrue("there is a real price here, so it is shown", m.worthShowing)
    }

    @Test
    fun `CARRIED OVER -- a job with no materials keeps all of it`() {
        // What the engine already did, and what keeps
        // NoMaterialsWarningTest's "the old warnings are silent" case honest:
        // with no materials priced, 100% is kept and warn_low_kept must stay
        // quiet. The warning that fires on such a job is warn_no_materials,
        // which is a different problem and says so.
        val m = margin(2_000.0, 0.0, 0.0)
        assertEquals("percent", 100.0, m.percent, 0.0)
        assertFalse(m.thin)
    }

    @Test
    fun `CARRIED OVER -- the percentage is of the price, not of the materials`() {
        // Doubling the price with materials unchanged must raise the share
        // kept, not leave it alone. The old screen and the old engine both
        // divided by the price; a copy that divided by materials would pass
        // every single-job case above.
        val lean = margin(10_000.0, 0.0, 7_000.0)
        val fat = margin(20_000.0, 0.0, 7_000.0)
        assertTrue(
            "kept share rose from ${lean.percent} to ${fat.percent}",
            fat.percent > lean.percent
        )
        assertEquals("and lands where the arithmetic says", 65.0, fat.percent, 0.0)
    }
}
