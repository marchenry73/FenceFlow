package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

/** The same hours are not signed off and paid twice without a word. */
class ShiftReviewTest {

    private val sunday = LocalDate.of(2026, 11, 8)
    private val midnight = sunday.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    private fun hour(h: Int) = midnight + h * 3_600_000L

    private val ana = Employee(id = 1, name = "Ana", hourlyRate = 20.0)
    private val job = Job(id = 1)

    private fun shift(name: String, from: Int, to: Int?, who: Long? = 1) = TimeEntry(
        syncId = name, jobId = 1, employeeId = who, startedAt = hour(from), endedAt = to?.let(::hour), hourlyRate = 20.0,
    )

    private fun flagged(vararg shifts: TimeEntry) = ShiftReview.overlaps(shifts.toList()).keys

    @Test
    fun `every short shift inside a long one is found, not only the first`() {
        assertEquals(
            setOf("long", "a", "b"),
            flagged(shift("b", 10, 11), shift("long", 7, 17), shift("after", 18, 19), shift("a", 8, 9)),
        )
    }

    @Test
    fun `the other shift is named`() {
        val found = ShiftReview.overlaps(listOf(shift("a", 7, 12), shift("b", 11, 15)))
        assertEquals("b", found["a"]?.syncId)
        assertEquals("a", found["b"]?.syncId)
    }

    @Test
    fun `back to back, two people, nobody, a running clock and a shift sent back are not overlaps`() {
        val a = shift("a", 7, 12)
        for (other in listOf(
            shift("b", 12, 15), shift("b", 8, 15, who = 2), shift("b", 8, null), shift("b", 8, 15).copy(rejectedAt = 1L),
        )) assertTrue(flagged(a, other).isEmpty())
        assertTrue(flagged(shift("a", 7, 12, who = null), shift("b", 8, 15, who = null)).isEmpty())
    }

    @Test
    fun `only shifts with nothing to look at are approved together`() {
        val good = shift("good", 7, 15)
        val rest = listOf(
            shift("long", 24, 39), shift("twice", 50, 55), shift("nobody", 60, 62, who = null),
            shift("stranger", 60, 62, who = 99), shift("no job", 64, 65).copy(jobId = 9),
            shift("corrected", 66, 67).copy(correctedAt = 1L), shift("disputed", 68, 69).copy(correctionDisputedAt = 1L),
            shift("blocked", 70, 71).copy(syncBlockedReason = "SERVER_REJECTED"), shift("own", 72, 73, who = 2),
            shift("running", 80, null), shift("done", 82, 83).copy(approvedAt = 1L),
        )
        val signed = shift("signed", 54, 58).copy(approvedAt = 1L)
        val clean = ShiftReview.clean(
            rest + good, ShiftReview.overlaps(rest + good + signed), listOf(ana, Employee(id = 2, name = "Me")), listOf(job),
        ) { it.employeeId == 2L }
        assertEquals(listOf("good"), clean.map { it.syncId })
    }

    @Test
    fun `the payroll window counts paid shifts that overlap, also over the week's edge`() {
        fun count(vararg shifts: TimeEntry) = PayrollFile.build(
            listOf(sunday), shifts.toList(), listOf(ana), listOf(job), emptyMap(), 40.0, 1.5,
        ).overlapping
        val a = shift("a", 7, 12).copy(approvedAt = 1L)
        assertEquals(2, count(a, shift("b", 11, 15).copy(approvedAt = 1L)))
        assertEquals(0, count(a, shift("b", 11, 15)))
        assertEquals(1, count(shift("a", 1, 6).copy(approvedAt = 1L), shift("saturday", -4, 2).copy(approvedAt = 1L)))
    }
}
