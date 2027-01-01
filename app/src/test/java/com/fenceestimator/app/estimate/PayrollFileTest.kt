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

    // After the cutover (PAY_BY_COMPLETION_SINCE, Sunday 3 Jan 2027).
    private val janSunday = LocalDate.of(2027, 1, 10)

    @Test
    fun `a job completed the week after its last shift is paid in the week it was completed`() {
        val done = at(janSunday.plusWeeks(1).plusDays(1), 9)
        val job = Job(id = 1, status = JobStatus.COMPLETED, completedAt = done, updatedAt = done)
        val shifts = listOf(shift(2, janSunday.plusDays(4), rate = 0.0))
        val runs = mapOf(1L to listOf(run(1, 100f)))
        val shiftWeek = build(shifts, jobs = listOf(job), runs = runs, weeks = listOf(janSunday)).rows.single()
        assertEquals(0.0, shiftWeek.pay, 1e-9)
        val doneWeek = build(shifts, jobs = listOf(job), runs = runs, weeks = listOf(janSunday.plusWeeks(1))).rows.single()
        assertEquals(800.0, doneWeek.pay, 1e-9)
    }

    @Test
    fun `a later edit does not move a finished job nobody clocked on into another week`() {
        val job = Job(
            id = 1, status = JobStatus.COMPLETED, assignedEmployeeId = 2,
            completedAt = at(janSunday.plusDays(2), 9), updatedAt = at(janSunday.plusWeeks(3).plusDays(1), 9),
        )
        val runs = mapOf(1L to listOf(run(1, 100f)))
        val weeks = (0L..3L).map { janSunday.plusWeeks(it) }
        val rows = build(emptyList(), jobs = listOf(job), runs = runs, weeks = weeks).rows
        assertEquals(listOf(janSunday to 800.0), rows.map { it.weekOf to it.pay })
    }

    @Test
    fun `work done before the cutover keeps the week it was already paid in`() {
        val lastShift = LocalDate.of(2026, 12, 29)
        val job = Job(id = 1, status = JobStatus.COMPLETED, completedAt = at(janSunday.plusDays(1), 9))
        val shifts = listOf(shift(2, lastShift, rate = 0.0))
        val runs = mapOf(1L to listOf(run(1, 100f)))
        val old = CrewOvertime.weekStart(at(lastShift, 12))
        val rows = build(shifts, jobs = listOf(job), runs = runs, weeks = listOf(old, janSunday)).rows
        assertEquals(listOf(old to 800.0), rows.filter { it.pay > 0.0 }.map { it.weekOf to it.pay })
    }

    @Test
    fun `before the cutover too, an edit does not pay a job nobody clocked on a second time`() {
        val done = LocalDate.of(2026, 12, 10)
        val edited = LocalDate.of(2027, 1, 15)
        val job = Job(
            id = 1, status = JobStatus.COMPLETED, assignedEmployeeId = 2,
            completedAt = at(done, 9), updatedAt = at(edited, 9),
        )
        val runs = mapOf(1L to listOf(run(1, 100f)))
        val doneWeek = CrewOvertime.weekStart(at(done, 12))
        val editWeek = CrewOvertime.weekStart(at(edited, 12))
        val rows = build(emptyList(), jobs = listOf(job), runs = runs, weeks = listOf(doneWeek, editWeek)).rows
        assertEquals(listOf(doneWeek to 800.0), rows.map { it.weekOf to it.pay })
        // Somebody who did clock on it keeps their last shift's week until the cutover.
        assertEquals(at(done, 9) - 1, PayrollFile.footEarnedAt(at(done, 9), at(done, 9) - 1, at(edited, 9)))
        // No finish day either (before r47): only the edit is left.
        assertEquals(at(edited, 9), PayrollFile.footEarnedAt(null, null, at(edited, 9)))
    }

    private val hundredFeet = mapOf(1L to listOf(run(1, 100f)))
    private fun notes(sheet: PayrollFile.Sheet) = listOf(sheet.datedEarlier, sheet.datedByEdit, sheet.datedByCompletion)

    @Test
    fun `a credit the finish moved out of the edit's week is named there, for four weeks`() {
        val done = LocalDate.of(2026, 12, 18)
        val doneWeek = CrewOvertime.weekStart(at(done, 9))
        fun sheet(edited: LocalDate, vararg weeks: LocalDate) = build(
            emptyList(), runs = hundredFeet, weeks = weeks.toList(),
            jobs = listOf(
                Job(
                    id = 1, status = JobStatus.COMPLETED, assignedEmployeeId = 2, customerName = "Smith",
                    completedAt = at(done, 9), updatedAt = at(edited, 9),
                )
            ),
        )
        val monday = LocalDate.of(2026, 12, 21)
        val named = sheet(monday, doneWeek.plusWeeks(1))
        assertTrue("nothing to pay in the edit's week", named.rows.isEmpty())
        assertEquals(
            listOf(emptyList(), emptyList(), listOf(PayrollFile.FootNote("Fay", "Smith", 800.0, doneWeek))), notes(named)
        )
        // Paid in a week of this file, or nothing to do with these weeks: not named.
        assertTrue(notes(sheet(monday, doneWeek, doneWeek.plusWeeks(1))).all { it.isEmpty() })
        assertTrue(notes(sheet(monday, doneWeek)).all { it.isEmpty() })
        // Four weeks and no longer.
        assertEquals(1, sheet(done.plusDays(28), doneWeek.plusWeeks(4)).datedByCompletion.size)
        val late = done.plusDays(29)
        assertTrue(sheet(late, CrewOvertime.weekStart(at(late, 9))).datedByCompletion.isEmpty())
    }

    @Test
    fun `a credit with no finish day is in the file and named`() {
        val job = Job(
            id = 1, status = JobStatus.COMPLETED, assignedEmployeeId = 2, customerName = "Smith",
            updatedAt = at(sunday.plusDays(3), 9),
        )
        val sheet = build(emptyList(), jobs = listOf(job), runs = hundredFeet)
        assertEquals(800.0, sheet.pay, 1e-9)
        assertEquals(listOf(emptyList(), listOf(PayrollFile.FootNote("Fay", "Smith", 800.0, sunday)), emptyList()), notes(sheet))
        // Nothing to pay (no footage), or another week: nothing to check.
        assertTrue(notes(build(emptyList(), jobs = listOf(job))).all { it.isEmpty() })
        assertTrue(
            notes(build(emptyList(), jobs = listOf(job), runs = hundredFeet, weeks = listOf(sunday.plusWeeks(1)))).all { it.isEmpty() }
        )
    }

    @Test
    fun `work after the first finish is named in the week it was done`() {
        val back = janSunday.plusWeeks(2)
        val job = Job(
            id = 1, status = JobStatus.COMPLETED, customerName = "Smith",
            completedAt = at(janSunday.plusDays(2), 18), updatedAt = at(back.plusDays(2), 9),
        )
        val shifts = listOf(shift(2, janSunday.plusDays(1), rate = 0.0), shift(2, back.plusDays(1), rate = 0.0))
        fun sheet(vararg weeks: LocalDate) = build(shifts, jobs = listOf(job), runs = hundredFeet, weeks = weeks.toList())
        assertEquals(
            listOf(listOf(PayrollFile.FootNote("Fay", "Smith", 800.0, janSunday)), emptyList(), emptyList()), notes(sheet(back))
        )
        assertTrue(notes(sheet(janSunday)).all { it.isEmpty() })
        assertTrue(notes(sheet(janSunday, back)).all { it.isEmpty() })
        // Finished the week after the last shift: that is simply when it is paid.
        val later = job.copy(completedAt = at(back.plusWeeks(1).plusDays(1), 9))
        assertTrue(notes(build(shifts, jobs = listOf(later), runs = hundredFeet, weeks = listOf(back))).all { it.isEmpty() })
    }

    @Test
    fun `a job finished after its last shift's week was filed is named in the week it was finished`() {
        // Worked Wednesday 30 December, marked finished Tuesday 5 January: paid by the shift's
        // week, whose file was made on Monday 4 January without it.
        val worked = LocalDate.of(2026, 12, 30)
        val workedWeek = CrewOvertime.weekStart(at(worked, 9))
        val done = LocalDate.of(2027, 1, 5)
        val doneWeek = CrewOvertime.weekStart(at(done, 9))
        val job = Job(
            id = 1, status = JobStatus.COMPLETED, customerName = "Smith", completedAt = at(done, 9), updatedAt = at(done, 9),
        )
        fun sheet(vararg weeks: LocalDate) =
            build(listOf(shift(2, worked, rate = 0.0)), jobs = listOf(job), runs = hundredFeet, weeks = weeks.toList())
        val later = sheet(doneWeek)
        assertTrue(later.rows.isEmpty())
        assertEquals(listOf(PayrollFile.FootNote("Fay", "Smith", 800.0, workedWeek)), later.finishedLater)
        assertTrue("said once", notes(later).all { it.isEmpty() })
        assertEquals(800.0, sheet(workedWeek).pay, 1e-9)
        assertTrue("paid in this file", sheet(workedWeek, doneWeek).finishedLater.isEmpty())
        assertTrue("another week", sheet(doneWeek.plusWeeks(1)).finishedLater.isEmpty())
        val dialog = java.io.File("src/main/java/com/fenceestimator/app/ui/employees/PayrollDialog.kt").readText()
        assertTrue("FootWarning(R.string.payroll_finished_later, sheet.finishedLater, dates)" in dialog)
    }

    @Test
    fun `the three notes say what the office's say, in every language, and are on the screen`() {
        val names = mapOf(
            "payrollDatedEarlier" to "payroll_dated_earlier", "payrollDatedByEdit" to "payroll_dated_by_edit",
            "payrollDatedByCompletion" to "payroll_dated_by_completion",
        )
        val dialog = java.io.File("src/main/java/com/fenceestimator/app/ui/employees/PayrollDialog.kt").readText()
        for ((lang, folder) in listOf("en" to "values", "es" to "values-es", "fr" to "values-fr")) {
            val office = java.io.File("../website/js/i18n/$lang.mjs").readText()
            val phone = java.io.File("src/main/res/$folder/strings.xml").readText()
            for ((theirs, ours) in names) {
                val said = Regex("""\b$theirs:'([^']+)'""").find(office)!!.groupValues[1]
                val here = Regex("""name="$ours">([^<]+)<""").find(phone)!!.groupValues[1]
                assertEquals("$lang $ours", said.replace("%s", "%1\$s"), here)
            }
        }
        names.values.forEach { assertTrue(it, "FootWarning(R.string.$it, " in dialog) }
        val page = java.io.File("../website/dashboard.html").readText()
        assertTrue("the office's four weeks", "new Date(c.wasDatedAt) - new Date(c.finishedAt) <= 28 * 864e5" in page)
    }

    @Test
    fun `the cutover is the office's`() {
        val lib = java.io.File("../website/js/lib/pay.mjs").readText()
        val since = Regex("""PAY_BY_COMPLETION_SINCE = '([^']+)'""").find(lib)!!.groupValues[1]
        assertEquals(java.time.Instant.parse(since).toEpochMilli(), PayrollFile.PAY_BY_COMPLETION_SINCE)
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
