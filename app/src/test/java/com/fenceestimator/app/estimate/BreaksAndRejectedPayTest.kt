package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * One rule for an unpaid break, and one answer for a shift that was sent back.
 *
 * THE RULE, confirmed by the owner on 3 Dec 2026 and the same rule the office
 * already applies: **an unpaid break is subtracted from payable hours
 * everywhere** -- this phone, the office's Pay tab and the payroll CSV. A
 * recorded break of 30 minutes on an 8-hour shift pays 7.5 h, on every
 * surface, with no surface rounding or flooring it differently.
 *
 * Its two edges, which are where a second copy of the arithmetic would drift:
 *
 *  - A shift with NO break recorded subtracts NOTHING. That is not the same
 *    claim as a recorded break of zero: [TimeEntry.breakMinutes] is nullable
 *    precisely so that every shift worked before the column existed does not
 *    assert "no break was taken". `breakMinutes ?: 0` is the spelling that
 *    would destroy that distinction, and the office keeps the same `||0` out
 *    of its own call sites for the same reason.
 *  - A break LONGER than the shift floors at zero and never goes negative.
 *    A hand-typed break, or an end time later corrected downwards past it,
 *    would otherwise subtract from somebody else's pay inside a summed figure.
 *
 * THE SENT-BACK SHIFT: a rejected shift is excluded from pay AND from the
 * estimated-pay figure. [TimeEntry.payableHours] already gated on approval,
 * so [TimeEntry.laborCost] and CrewPay were right; [TimeEntry.claimedCost] --
 * the "what this is worth if approved" figure on the review screen -- was
 * not, and went on pricing a shift that had already been sent back.
 *
 * What this test is for is AGREEMENT. Four Kotlin paths turn a shift into
 * money, and they are checked against each other here rather than each one
 * against a number typed into a test: a figure computed twice is a figure
 * that will eventually be computed two ways.
 */
class BreaksAndRejectedPayTest {

    private val hour = 3_600_000L
    private val start = 1_700_000_000_000L

    private fun shift(
        hours: Double = 8.0,
        breakMinutes: Int? = null,
        approved: Boolean = true,
        rejected: Boolean = false,
        rate: Double = 25.0,
        employeeId: Long? = 0L,
    ) = TimeEntry(
        jobId = 1,
        employeeId = employeeId,
        startedAt = start,
        endedAt = start + (hours * hour).toLong(),
        hourlyRate = rate,
        breakMinutes = breakMinutes,
        // A recorded break has the two clocks behind it, as the crew member's
        // Start/End Break would have written them.
        breakStartedAt = breakMinutes?.let { start + hour },
        breakEndedAt = breakMinutes?.let { start + hour + it * 60_000L },
        approvedAt = if (approved) start + 9 * hour else null,
        rejectedAt = if (rejected) start + 9 * hour else null,
    )

    // ---- the rule ------------------------------------------------------

    @Test
    fun `a recorded break comes off the payable hours`() {
        val s = shift(hours = 8.0, breakMinutes = 30)
        assertEquals(8.0, s.hours, 0.001)          // the clock is untouched
        assertEquals(0.5, s.breakHours, 0.001)
        assertEquals(7.5, s.paidHours, 0.001)
        assertEquals(7.5, s.payableHours, 0.001)
        assertEquals(187.5, s.laborCost, 0.001)    // 7.5 h x $25
    }

    @Test
    fun `no break recorded subtracts nothing -- a null is not a zero`() {
        val s = shift(hours = 8.0, breakMinutes = null)
        assertEquals(0.0, s.breakHours, 0.0)
        assertEquals(8.0, s.payableHours, 0.001)
        assertEquals(200.0, s.laborCost, 0.001)
        // And the distinction itself is still readable, which is the whole
        // reason the column is nullable.
        assertEquals(false, s.hasRecordedBreak)
        assertEquals(true, shift(breakMinutes = 0).hasRecordedBreak)
    }

    @Test
    fun `a break longer than the shift pays nothing and never pays less than nothing`() {
        val s = shift(hours = 2.0, breakMinutes = 300)  // 5 h break on a 2 h shift
        assertEquals(0.0, s.paidHours, 0.0)
        assertEquals(0.0, s.payableHours, 0.0)
        assertEquals(0.0, s.laborCost, 0.0)
        assertTrue("payable hours must never go negative", s.payableHours >= 0.0)
    }

    // ---- the four paths agree ------------------------------------------

    @Test
    fun `every Kotlin path that turns a shift into money subtracts the same break`() {
        val worked = 8.0
        val breakMin = 45
        val rate = 32.0
        val s = shift(hours = worked, breakMinutes = breakMin, rate = rate)
        val employee = Employee(name = "Crew", payType = PayType.HOURLY, hourlyRate = rate)

        // 1. the shift's own payable hours
        val expectedHours = worked - breakMin / 60.0
        assertEquals(expectedHours, s.payableHours, 0.001)

        // 2. the shift's job cost
        assertEquals(expectedHours * rate, s.laborCost, 0.001)

        // 3. the reviewer's "if I approve this" figure, on the same hours
        assertEquals(expectedHours * rate, s.claimedCost, 0.001)

        // 4. the crew member's own pay card, through CrewPay -- which buckets
        //    by week and applies overtime, so it is asked for a week that is
        //    nowhere near the threshold and must land on the same figure.
        val earnings = CrewPay.forJob(
            employee = employee,
            timeEntries = listOf(s),
            runs = emptyList(),
            pixelsPerFoot = 10f,
        )
        assertEquals(expectedHours, earnings.hours, 0.001)
        assertEquals(expectedHours * rate, earnings.amount, 0.001)

        // Said as agreement rather than as four separate numbers: this is what
        // the test exists to hold.
        assertEquals(s.laborCost, earnings.amount, 0.001)
        assertEquals(s.laborCost, s.claimedCost, 0.001)
    }

    @Test
    fun `the paths would disagree if one of them read the raw clock -- planted failure`() {
        // The bug this closed: the phone showed 8.0 h x rate while the office
        // paid 7.5 h. Spelled out so the agreement above cannot be satisfied
        // by every path being wrong in the same way.
        val s = shift(hours = 8.0, breakMinutes = 30, rate = 25.0)
        val rawClockPay = s.hours * s.hourlyRate       // what it used to do
        assertEquals(200.0, rawClockPay, 0.001)
        assertNotEquals(rawClockPay, s.laborCost, 0.001)
        assertEquals(187.5, s.laborCost, 0.001)
    }

    // ---- a shift that was sent back ------------------------------------

    @Test
    fun `a rejected shift is excluded from pay and from the estimated figure`() {
        val rejected = shift(hours = 8.0, breakMinutes = 30, approved = false, rejected = true)
        assertTrue(rejected.isRejected)
        assertEquals(0.0, rejected.payableHours, 0.0)
        assertEquals(0.0, rejected.laborCost, 0.0)
        // The one that was wrong: the review screen priced a sent-back shift
        // as though approving it were still the pending decision.
        assertEquals(0.0, rejected.claimedCost, 0.0)
    }

    @Test
    fun `a rejected shift reaches the crew pay card as neither paid nor pending`() {
        val employee = Employee(name = "Crew", payType = PayType.HOURLY, hourlyRate = 25.0)
        val earnings = CrewPay.forJob(
            employee = employee,
            timeEntries = listOf(shift(hours = 8.0, approved = false, rejected = true)),
            runs = emptyList(),
            pixelsPerFoot = 10f,
        )
        assertEquals(0.0, earnings.hours, 0.0)
        assertEquals(0.0, earnings.amount, 0.0)
        // Not sitting in "waiting on a manager" either -- it has been answered.
        assertEquals(0.0, earnings.hoursAwaitingApproval, 0.0)
    }

    @Test
    fun `a pending shift still shows the reviewer what approving it would cost`() {
        // The counterweight to the rejection rule: the figure must survive for
        // the shift that is actually awaiting a decision, or the person
        // approving it is deciding blind.
        val pending = shift(hours = 8.0, breakMinutes = 30, approved = false)
        assertTrue(pending.isAwaitingApproval)
        assertEquals(0.0, pending.payableHours, 0.0)
        assertEquals(187.5, pending.claimedCost, 0.001)
    }
}
