package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/** The phone's payroll file pays what the office's payroll.csv pays. */
class PayrollFileTest {

    private val sunday = LocalDate.of(2026, 11, 8)
    private fun at(day: LocalDate, hour: Int): Long =
        LocalDateTime.of(day, java.time.LocalTime.of(hour, 0)).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

    private val cal = Employee(id = 1, name = "Cal", hourlyRate = 20.0)
    private val feet = Employee(id = 2, name = "Fay", payType = PayType.PER_FOOT, perFootRate = 8.0)

    private fun shift(
        who: Long?, day: LocalDate, hours: Int = 10, rate: Double = 20.0, job: Long = 1,
        breakMinutes: Int? = null, approved: Boolean = true,
    ) = TimeEntry(
        jobId = job, employeeId = who, startedAt = at(day, 7), endedAt = at(day, 7) + hours * 3_600_000L,
        hourlyRate = rate, breakMinutes = breakMinutes, approvedAt = if (approved) 1L else null,
    )

    private fun build(
        shifts: List<TimeEntry>, people: List<Employee> = listOf(cal, feet), jobs: List<Job> = emptyList(),
        runs: Map<Long, List<FenceRun>> = emptyMap(), weeks: List<LocalDate> = listOf(sunday),
        after: Double = 40.0, times: Double = 1.5,
    ) = PayrollFile.build(weeks, shifts, people, jobs, runs, after, times)

    private fun run(job: Long, length: Float, teardown: Boolean = false) =
        FenceRun(jobId = job, fenceType = FenceType.VINYL, manualLinearFeet = length, isTeardown = teardown)

    @Test
    fun `a week over the limit pays overtime on paid hours, not on the clock`() {
        // Five days of 10 hours with a half-hour break: 47.5 paid, 7.5 of them overtime.
        val row = build((1L..5L).map { shift(1, sunday.plusDays(it), breakMinutes = 30) }).rows.single()
        assertEquals(47.5, row.hours, 1e-9)
        assertEquals(7.5, row.overtime, 1e-9)
        assertEquals(40 * 20.0 + 7.5 * 30.0, row.pay, 1e-9)
        assertEquals(5, row.shifts)
    }

    @Test
    fun `the company's own overtime rule is used, and a zero is not a rule`() {
        val week = (1L..4L).map { shift(1, sunday.plusDays(it)) }
        assertEquals(30 * 20.0 + 10 * 40.0, build(week, after = 30.0, times = 2.0).pay, 1e-9)
        assertEquals(40 * 20.0, build(week, after = 0.0, times = 0.0).pay, 1e-9)
    }

    @Test
    fun `two weeks of forty hours are two lines without overtime`() {
        val next = sunday.plusWeeks(1)
        val both = (1L..4L).flatMap { listOf(shift(1, sunday.plusDays(it)), shift(1, next.plusDays(it))) }
        val sheet = build(both, weeks = listOf(sunday, next))
        assertEquals(listOf(next, sunday), sheet.rows.map { it.weekOf })
        assertEquals(0.0, sheet.rows.sumOf { it.overtime }, 1e-9)
        assertEquals(1, sheet.people)
        assertEquals(1600.0, sheet.pay, 1e-9)
    }

    @Test
    fun `two people with the same name are not added together`() {
        val other = cal.copy(id = 3)
        val shifts = (1L..3L).flatMap { listOf(shift(1, sunday.plusDays(it)), shift(3, sunday.plusDays(it))) }
        val sheet = build(shifts, people = listOf(cal, other))
        assertEquals(listOf(30.0, 30.0), sheet.rows.map { it.hours })
        assertEquals(0.0, sheet.rows.sumOf { it.overtime }, 1e-9)
    }

    @Test
    fun `only approved shifts are paid, and what is left out is counted`() {
        val day = sunday.plusDays(1)
        val sheet = build(
            listOf(
                shift(1, day),
                shift(1, day, approved = false),
                shift(1, day, approved = false).copy(rejectedAt = 5L),
                shift(1, day).copy(rejectedAt = 5L),
                shift(1, day, approved = false).copy(endedAt = null),
                shift(null, day),
                shift(99, day),
                shift(1, sunday.minusDays(1)),
            )
        )
        assertEquals(10.0, sheet.rows.single().hours, 1e-9)
        assertEquals(1, sheet.waiting)
        assertEquals(2, sheet.nobody)
    }

    @Test
    fun `a different rate on one shift is weighted by its hours`() {
        val row = build(listOf(shift(1, sunday, hours = 9), shift(1, sunday.plusDays(1), hours = 1, rate = 40.0))).rows.single()
        assertEquals(22.0, row.rate, 1e-9)
        assertEquals(220.0, row.pay, 1e-9)
    }

    @Test
    fun `per-foot pay is the share of the finished fence, in the week of their own last shift`() {
        val jobs = listOf(Job(id = 1, status = JobStatus.COMPLETED), Job(id = 2, status = JobStatus.ACCEPTED))
        val runs = mapOf(1L to listOf(run(1, 200f), run(1, 150f, teardown = true)), 2L to listOf(run(2, 500f)))
        val second = feet.copy(id = 4, name = "Gus", perFootRate = 5.0)
        val shifts = listOf(
            shift(2, sunday.minusDays(2), rate = 0.0), shift(2, sunday.plusDays(1), rate = 0.0),
            shift(4, sunday.minusDays(2), rate = 0.0), shift(2, sunday.plusDays(2), rate = 0.0, job = 2),
        )
        val row = build(shifts, listOf(feet, second), jobs, runs).rows.single()
        assertEquals(listOf("Fay", 8.0, 800.0), listOf(row.who, row.rate, row.pay))
        assertTrue(row.perFoot)
        assertEquals(20.0, row.hours, 1e-9)
        val before = build(shifts, listOf(feet, second), jobs, runs, weeks = listOf(sunday.minusWeeks(1)))
        assertEquals(mapOf("Fay" to 0.0, "Gus" to 500.0), before.rows.associate { it.who to it.pay })
    }

    @Test
    fun `a finished job nobody clocked on pays the per-foot person it is assigned to`() {
        val job = Job(id = 1, status = JobStatus.COMPLETED, assignedEmployeeId = 2, updatedAt = at(sunday.plusDays(3), 9))
        val row = build(emptyList(), jobs = listOf(job), runs = mapOf(1L to listOf(run(1, 100f)))).rows.single()
        assertEquals(0, row.shifts)
        assertEquals(800.0, row.pay, 1e-9)
    }

    @Test
    fun `the periods are whole weeks that are over, except this week`() {
        val now = at(sunday.plusDays(3), 12)
        fun weeks(p: PayrollFile.Period) = p.weekStarts(now)
        assertEquals(listOf(sunday), weeks(PayrollFile.Period.THIS_WEEK))
        assertEquals(listOf(sunday.minusWeeks(1)), weeks(PayrollFile.Period.LAST_WEEK))
        assertEquals(listOf(sunday.minusWeeks(2), sunday.minusWeeks(1)), weeks(PayrollFile.Period.LAST_TWO_WEEKS))
        assertEquals(sunday.minusWeeks(4), weeks(PayrollFile.Period.LAST_FOUR_WEEKS).first())
        assertEquals(sunday.minusWeeks(1), weeks(PayrollFile.Period.LAST_FOUR_WEEKS).last())
    }

    @Test
    fun `the file has the office's columns, and no rate is blank, not zero`() {
        val none = Employee(id = 5, name = "=Nia, B")
        val sheet = build(
            listOf(shift(1, sunday, hours = 8), shift(5, sunday, hours = 8, rate = 0.0)), people = listOf(cal, none)
        )
        assertTrue(sheet.someoneHasNoRate)
        assertEquals(
            "﻿Crew member,Week beginning,Pay type,Approved shifts,Paid hours,Rate,Overtime hours,Pay\r\n" +
                "\"'=Nia, B\",2026-11-08,HOURLY,1,8.00,,,\r\n" +
                "Cal,2026-11-08,HOURLY,1,8.00,20.00,,160.00\r\n",
            PayrollFile.csv(sheet)
        )
        assertFalse(build(listOf(shift(1, sunday))).someoneHasNoRate)
    }

    @Test
    fun `the headings are the office file's headings`() {
        val page = java.io.File("../website/dashboard.html").readText()
        val heads = Regex("""downloadCsv\('payroll\.csv',\s*\[([^\]]*)]""").find(page)!!.groupValues[1]
        assertEquals(Regex("'([^']*)'").findAll(heads).map { it.groupValues[1] }.toList(), PayrollFile.HEADER)
    }
}
