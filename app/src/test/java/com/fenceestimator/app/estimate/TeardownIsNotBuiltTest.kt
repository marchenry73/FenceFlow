package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/**
 * THE OLD FENCE IS NOT BUILT, SO NOBODY IS PAID TO BUILD IT AND NO HOURS ARE
 * BOOKED TO BUILD IT.
 *
 * `isTeardown` on a run means that run is the fence coming OUT. The engine
 * already says so and already acts on it: [EstimateEngine.linearFeet] is
 * `runs.filterNot { it.isTeardown }`, [EstimateEngine.teardownLinearFeet] is
 * the other half, and the comment beside the teardown warning in
 * `computeTotals` states the rule outright -- "isTeardown on a run only takes
 * that footage OUT of the new fence (linearFeet excludes it) and feeds
 * teardownLinearFeet."
 *
 * Two places measure footage for themselves and neither applied it:
 *
 *  - [CrewPay] sums `builtFeet(run)` over every run. The function is called
 *    builtFeet and its own documentation says "the job's built footage" and
 *    "a share of what the crew put in the ground". A teardown run is neither.
 *    So a PER_FOOT crew member was paid their rate on the fence they REMOVED
 *    as well as the one they installed -- on the common job that replaces a
 *    fence with one the same length, exactly double.
 *
 *  - [DurationEstimator] adds every run's footage to `feet` and then charges
 *    it at the install rate, weighted by the fence TYPE's build factor. So the
 *    old fence was scheduled as if the crew were building it, on top of the
 *    teardown hours the same footage already earned.
 *
 * The customer-facing quote page already gets this right and says why:
 * `installTotals` in website/quote.html skips `r.teardown`, because counting
 * it "double-counted every job that replaces a fence with one the same length,
 * and told the customer they were getting twice the fence they are". The phone
 * was the surface still doing it.
 *
 * ABSOLUTE FIGURES, NOT AGREEMENT. Every check below pins a number worked out
 * by hand from the default rates, rather than asserting that two
 * implementations match. Two copies of a rule routed through one definition
 * agree with each other whether or not the rule is right, and this file would
 * then pass while paying for a fence nobody built. The PLANTED FAILURE cases
 * compute what the unfiltered sum gives and assert it is NOT the answer.
 *
 * WHAT WAS WATCHED FAILING, honestly: twelve of the fourteen checks below
 * were red against the old code and named the wrong figure -- 240 ft of pay
 * for 120 ft of fence, 12.2 hours booked against a 6.6 hour job, a torn-out
 * corner counted as a post to set. The two that were already green are
 * controls, not catches: the teardown charge switched off, and the fallback
 * to the new fence's length when no teardown run was ever drawn. Both of
 * those would go red if this change broke them, which is the whole reason
 * they are here, but neither of them caught anything.
 */
class TeardownIsNotBuiltTest {

    private val pxPerFoot = 10f

    /** A straight drawn run: 1000 px at 10 px/ft is 100 ft. */
    private fun drawn(feetWanted: Float, teardown: Boolean = false): FenceRun = FenceRun(
        jobId = 1,
        fenceType = FenceType.VINYL,
        isTeardown = teardown,
        pointsEncoded = FenceCodec.encodePoints(
            listOf(FencePoint(0f, 0f), FencePoint(feetWanted * pxPerFoot, 0f))
        )
    )

    /** A run quoted by typing its length, with no drawing. */
    private fun typed(feet: Float, teardown: Boolean = false): FenceRun =
        FenceRun(jobId = 1, fenceType = FenceType.VINYL, isTeardown = teardown, manualLinearFeet = feet)

    private fun job(teardownEnabled: Boolean = false, teardownFeet: Double = 0.0) = Job(
        id = 1,
        customerName = "Test",
        calibrationPixelsPerFoot = pxPerFoot,
        teardownEnabled = teardownEnabled,
        teardownFeet = teardownFeet
    )

    // =====================================================================
    // Crew pay by the foot.
    // =====================================================================

    @Test
    fun `a crew member is not paid by the foot for the fence they took out`() {
        val employee = Employee(payType = PayType.PER_FOOT, perFootRate = 5.0)
        // The commonest teardown job there is: 120 ft out, 120 ft back in.
        val runs = listOf(typed(120f), typed(120f, teardown = true))

        val pay = CrewPay.forJob(employee, emptyList(), runs, pxPerFoot)

        assertEquals("only the fence that went in is paid for", 120.0, pay.feet, 0.0001)
        assertEquals("120 ft at \$5/ft", 600.0, pay.amount, 0.0001)
    }

    @Test
    fun `PLANTED FAILURE -- counting the old fence doubles this crew member's pay`() {
        val employee = Employee(payType = PayType.PER_FOOT, perFootRate = 5.0)
        val runs = listOf(typed(120f), typed(120f, teardown = true))

        val pay = CrewPay.forJob(employee, emptyList(), runs, pxPerFoot)

        // What the unfiltered sum gave, worked out here rather than taken from
        // the code, so this case is not satisfied by the bug returning.
        val everyRun = 120.0 + 120.0
        assertEquals(240.0, everyRun, 0.0001)
        assertNotEquals("the old fence must not be in the footage", everyRun, pay.feet, 0.0001)
        assertNotEquals("nor in the money", everyRun * 5.0, pay.amount, 0.0001)
    }

    @Test
    fun `a job that is only a teardown pays nothing by the foot`() {
        val employee = Employee(payType = PayType.PER_FOOT, perFootRate = 5.0)

        val pay = CrewPay.forJob(employee, emptyList(), listOf(typed(200f, teardown = true)), pxPerFoot)

        assertEquals("there is no new fence to be paid a foot of", 0.0, pay.feet, 0.0001)
        assertEquals(0.0, pay.amount, 0.0001)
    }

    @Test
    fun `a drawn teardown run is excluded too, not just a typed one`() {
        val employee = Employee(payType = PayType.PER_FOOT, perFootRate = 2.0)
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val pay = CrewPay.forJob(employee, emptyList(), runs, pxPerFoot)

        assertEquals(100.0, pay.feet, 0.01)
        assertEquals(200.0, pay.amount, 0.01)
    }

    // =====================================================================
    // How long the job should take.
    // =====================================================================

    /**
     * Hand-worked from the defaults: feetPerDay 125, installHoursPerDay 7
     * (8 hour day less 1 hour of breaks), setupHours 1, vinyl's type factor 1.
     *
     *   100 ft of new fence: (100 / 125) * 7 * 1.0 = 5.6 install hours
     *   plus setup                                 = 1.0
     *   total                                      = 6.6
     *
     * With the old fence counted as fence to build it was (200 / 125) * 7 =
     * 11.2 plus setup, i.e. 12.2 -- nearly a full extra day booked against
     * a fence that was being removed.
     */
    @Test
    fun `the old fence earns no install hours`() {
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val result = DurationEstimator.estimate(job(), runs, pxPerFoot)

        assertEquals("the footage is the new fence's", 100.0, result.feet, 0.01)
        assertEquals("(100/125)*7", 5.6, result.fenceHours, 0.01)
        assertEquals("plus one hour of setup", 6.6, result.totalHours, 0.01)
    }

    @Test
    fun `PLANTED FAILURE -- scheduling the old fence as fence to build`() {
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val result = DurationEstimator.estimate(job(), runs, pxPerFoot)

        // Both runs at the install rate, worked out here by hand.
        val bothRuns = (200.0 / 125.0) * 7.0 + 1.0
        assertEquals(12.2, bothRuns, 0.01)
        assertNotEquals("the old fence must not be scheduled as a build", bothRuns, result.totalHours, 0.01)
    }

    @Test
    fun `a teardown run's corners and gates are not built either`() {
        // An L of two 50 ft legs, as a teardown run: one corner, which would
        // otherwise add hoursPerCorner to a corner post nobody is setting.
        val teardownL = FenceRun(
            jobId = 1,
            fenceType = FenceType.VINYL,
            isTeardown = true,
            pointsEncoded = FenceCodec.encodePoints(
                listOf(FencePoint(0f, 0f), FencePoint(500f, 0f), FencePoint(500f, 500f))
            )
        )
        val runs = listOf(drawn(100f), teardownL)

        val result = DurationEstimator.estimate(job(), runs, pxPerFoot)

        assertEquals("the teardown L's corner is not a corner to set", 0, result.corners)
        assertEquals(0.0, result.cornerHours, 0.0001)
    }

    /**
     * Taking the old fence OUT is still work, and still costs hours -- this
     * change moves which footage pays for it, not whether it is paid for.
     *
     * The precedence mirrors the money's, in computeTotals: the typed teardown
     * length first, then the drawn old fence itself, and the new fence's
     * footage only as the last guess when nothing better exists. Schedule and
     * price reading the same footage for the same work is the whole point --
     * the alternative is a job quoted for one teardown and scheduled for a
     * different one.
     */
    @Test
    fun `the teardown hours follow the old fence's own length`() {
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val result = DurationEstimator.estimate(job(teardownEnabled = true), runs, pxPerFoot)

        // The drawn old fence is 100 ft, at 0.02 hours a foot.
        assertEquals("the drawn teardown run's own 100 ft", 2.0, result.teardownHours, 0.01)
        assertEquals("5.6 install + 1.0 setup + 2.0 teardown", 8.6, result.totalHours, 0.01)
    }

    @Test
    fun `a typed teardown length wins over the drawn one, as it does for the price`() {
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val result = DurationEstimator.estimate(
            job(teardownEnabled = true, teardownFeet = 50.0), runs, pxPerFoot
        )

        assertEquals("50 typed feet at 0.02 h/ft", 1.0, result.teardownHours, 0.01)
    }

    @Test
    fun `with no teardown run drawn, the teardown still falls back to the new fence`() {
        // What every job meant before a teardown run could be drawn: the old
        // fence runs along the new one, so its length is the new one's.
        val runs = listOf(drawn(100f))

        val result = DurationEstimator.estimate(job(teardownEnabled = true), runs, pxPerFoot)

        assertEquals("100 ft of new fence as the last guess", 2.0, result.teardownHours, 0.01)
    }

    @Test
    fun `teardown hours are still nothing when the charge is switched off`() {
        val runs = listOf(drawn(100f), drawn(100f, teardown = true))

        val result = DurationEstimator.estimate(job(teardownEnabled = false), runs, pxPerFoot)

        assertEquals(0.0, result.teardownHours, 0.0001)
    }

    /**
     * A TEARDOWN WITH NOTHING GOING BACK IN is a real job -- the customer
     * who just wants the old fence gone -- and it is the one shape the old
     * gate got right by accident, because the install footage it read
     * included the teardown run. Once that footage excludes it, a gate on
     * install feet alone would return no work at all for a job that is
     * several hours of it.
     */
    @Test
    fun `a job that is only a teardown is still scheduled for the teardown`() {
        val runs = listOf(drawn(200f, teardown = true))

        val result = DurationEstimator.estimate(job(teardownEnabled = true), runs, pxPerFoot)

        assertEquals("nothing is being built", 0.0, result.feet, 0.01)
        assertEquals("so no install hours either", 0.0, result.fenceHours, 0.01)
        assertEquals("200 ft out at 0.02 h/ft", 4.0, result.teardownHours, 0.01)
        assertEquals("setup plus the teardown", 5.0, result.totalHours, 0.01)
    }

    @Test
    fun `a job with nothing counted on it is no hours at all`() {
        // The other side of that gate: a teardown run and no charge for it.
        // Nothing is built and nothing is billed, so the answer is zero
        // rather than a bare setup hour with nothing after it. The estimate
        // is the sum of its named parts or it is nothing.
        val runs = listOf(drawn(200f, teardown = true))

        val result = DurationEstimator.estimate(job(teardownEnabled = false), runs, pxPerFoot)

        assertEquals(0.0, result.totalHours, 0.0001)
    }

    // =====================================================================
    // The rule these two now follow is the engine's own.
    // =====================================================================

    /**
     * Pinned at a FIGURE first and only then compared, because a comparison on
     * its own would pass if both sides were wrong together -- which is exactly
     * the state this file was written to end.
     */
    @Test
    fun `all three agree with the engine on the same runs`() {
        val runs = listOf(typed(120f), typed(120f, teardown = true))
        val j = job()

        val engine = EstimateEngine.linearFeet(j, runs)
        assertEquals("the engine's own install footage", 120.0f, engine, 0.01f)

        val pay = CrewPay.forJob(
            Employee(payType = PayType.PER_FOOT, perFootRate = 1.0), emptyList(), runs, pxPerFoot
        )
        assertEquals(120.0, pay.feet, 0.01)

        val duration = DurationEstimator.estimate(j, runs, pxPerFoot)
        assertEquals(120.0, duration.feet, 0.01)
    }
}
