package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.DataExporter
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.data.TimeEntry
import java.time.LocalDate
import java.util.Locale

/**
 * The payroll file, made on the phone: one line per person per week.
 *
 * The same rows, columns and arithmetic as the office's payroll.csv
 * (`payWeekRows` in website/dashboard.html, `perFootCredits` in
 * website/js/lib/pay.mjs), so a bookkeeper handed either file reads the same
 * figures. Whole weeks only: overtime is a weekly rule, and half a week would
 * give an overtime figure that is wrong rather than partial.
 */
object PayrollFile {

    /** Pay periods to choose from. Weeks run Sunday to Saturday. */
    enum class Period(private val firstWeekBack: Long, private val weeks: Int) {
        LAST_WEEK(1, 1), LAST_TWO_WEEKS(2, 2), LAST_FOUR_WEEKS(4, 4), THIS_WEEK(0, 1);

        /** The Sundays this period's weeks start on, oldest first. */
        fun weekStarts(now: Long): List<LocalDate> {
            val first = CrewOvertime.weekStart(now).minusWeeks(firstWeekBack)
            return List(weeks) { first.plusWeeks(it.toLong()) }
        }
    }

    data class Row(
        val employeeId: Long,
        val who: String,
        val weekOf: LocalDate,
        val perFoot: Boolean,
        val shifts: Int,
        /** Paid hours: the clock less unpaid breaks. Overtime included. */
        val hours: Double,
        val overtime: Double,
        /** Zero is "nobody has set one". */
        val rate: Double,
        val pay: Double,
    )

    data class Sheet(
        val rows: List<Row>,
        /** Finished shifts of these weeks that nobody has approved or sent back yet. */
        val waiting: Int,
        /** Approved shifts of these weeks with nobody's name on them. They pay no one. */
        val nobody: Int,
        /** Paid shifts of these weeks that overlap another paid shift of the same person. */
        val overlapping: Int = 0,
        /** In no row: paid by the job's first finish, an earlier week, though they worked on it again in these. */
        val datedEarlier: List<FootNote> = emptyList(),
        /** In a row, but only by the day the job was last edited, which can move. */
        val datedByEdit: List<FootNote> = emptyList(),
        /** In no row: an edit in these weeks used to date it here, the finish now dates it outside them. */
        val datedByCompletion: List<FootNote> = emptyList(),
        /**
         * In no row: the job was finished in these weeks, but the credit goes by
         * their last shift, an earlier week. That week's file, made before the
         * finish, has not got it. The office names these from the files it
         * noted down (payrollInNoFile); the phone keeps no such list.
         */
        val finishedLater: List<FootNote> = emptyList(),
    ) {
        val hours: Double get() = rows.sumOf { it.hours }
        val pay: Double get() = rows.sumOf { it.pay }
        val people: Int get() = rows.map { it.employeeId }.distinct().size
        val someoneHasNoRate: Boolean get() = rows.any { it.rate <= 0.0 }
    }

    /** A per-foot credit to check by hand: nothing records which files were paid. */
    data class FootNote(val who: String, val customer: String, val pay: Double, val weekOf: LocalDate)

    private class Bucket {
        var shifts = 0
        var hours = 0.0
        var ratedHours = 0.0
        var ratedPay = 0.0
        var footPay = 0.0
    }

    fun build(
        weeks: List<LocalDate>,
        shifts: List<TimeEntry>,
        employees: List<Employee>,
        jobs: List<Job>,
        runsByJob: Map<Long, List<FenceRun>>,
        overtimeAfterHours: Double,
        overtimeMultiplier: Double,
    ): Sheet {
        val wanted = weeks.toSet()
        val people = employees.associateBy { it.id }
        val inWeeks = shifts.filter { CrewOvertime.weekStart(it.startedAt) in wanted }
        fun isPayable(t: TimeEntry) = t.endedAt != null && t.isApproved && t.rejectedAt == null
        val (named, nobody) = inWeeks.filter(::isPayable).partition { people.containsKey(it.employeeId) }
        // Against every paid shift, not only these weeks': one can run past Saturday midnight.
        val twice = ShiftReview.overlaps(shifts.filter(::isPayable))

        // By the person, not by their name: two people called Mike are two
        // people, and adding their weeks up invents overtime.
        val buckets = LinkedHashMap<Pair<Long, LocalDate>, Bucket>()
        fun bucket(person: Long, week: LocalDate) = buckets.getOrPut(person to week) { Bucket() }

        for (t in named) {
            val b = bucket(t.employeeId!!, CrewOvertime.weekStart(t.startedAt))
            b.shifts++
            b.hours += t.paidHours
            if (t.hourlyRate > 0.0) {
                b.ratedHours += t.paidHours
                b.ratedPay += t.paidHours * t.hourlyRate
            }
        }
        val credits = footCredits(shifts, people, jobs, runsByJob)
        for (credit in credits) {
            if (credit.week in wanted) bucket(credit.employeeId, credit.week).footPay += credit.pay
        }
        // The office export's three notes, by the same rules (exportPayroll in
        // dashboard.html), and finishedLater, which is the phone's own.
        fun notes(which: (FootCredit) -> Boolean) = credits.filter { it.pay > 0.0 && which(it) }
            .map { FootNote(people.getValue(it.employeeId).name, it.customer, it.pay, it.week) }
        fun leftFor(credit: FootCredit, at: Long): Boolean {
            val week = CrewOvertime.weekStart(at)
            return week in wanted && credit.week !in wanted && credit.week < week
        }

        val afterHours = CrewOvertime.afterHoursOf(overtimeAfterHours)
        val multiplier = CrewOvertime.multiplierOf(overtimeMultiplier)
        val rows = buckets.map { (key, b) ->
            val person = people.getValue(key.first)
            val perFoot = person.payType == PayType.PER_FOOT
            val (regular, overtime) = CrewOvertime.split(b.hours, afterHours)
            // Rates can differ between shifts: weighted by hours, so one short
            // shift cannot swing the week.
            val rate = when {
                perFoot -> person.perFootRate
                b.ratedHours > 0.0 -> b.ratedPay / b.ratedHours
                else -> 0.0
            }
            Row(
                employeeId = person.id, who = person.name, weekOf = key.second, perFoot = perFoot,
                shifts = b.shifts, hours = b.hours, overtime = overtime, rate = rate,
                pay = if (perFoot) b.footPay else regular * rate + overtime * rate * multiplier,
            )
        }.sortedWith(compareByDescending<Row> { it.weekOf }.thenBy { it.who.lowercase() }.thenBy { it.employeeId })

        return Sheet(
            rows, waiting = inWeeks.count { it.isAwaitingApproval }, nobody = nobody.size,
            overlapping = named.count { it.syncId in twice },
            datedEarlier = notes { c -> c.lastShiftEnd != null && leftFor(c, c.lastShiftEnd) },
            datedByEdit = notes { it.week in wanted && it.datedByEdit },
            datedByCompletion = notes { c -> c.wasDatedAt != null && leftFor(c, c.wasDatedAt) },
            finishedLater = notes { c -> c.lastShiftEnd != null && c.completedAt != null && leftFor(c, c.completedAt) },
        )
    }

    private class FootCredit(
        val employeeId: Long, val customer: String, val earnedAt: Long, val pay: Double,
        val lastShiftEnd: Long?, val completedAt: Long?, updatedAt: Long,
    ) {
        val week: LocalDate = CrewOvertime.weekStart(earnedAt)
        val datedByEdit = lastShiftEnd == null && completedAt == null

        /**
         * The edit that dated this credit before the completion did, for four
         * weeks after the finish: a file made by the old rule may have left it
         * for that later week, where it no longer is.
         */
        val wasDatedAt: Long? = updatedAt.takeIf {
            lastShiftEnd == null && completedAt != null && completedAt < PAY_BY_COMPLETION_SINCE &&
                it - completedAt in 1..EDIT_NAMED_FOR_MS
        }
    }

    /** The office's 28 days. */
    private const val EDIT_NAMED_FOR_MS = 28 * 86_400_000L

    /**
     * From this moment a per-foot credit is paid in the week the job was
     * completed, the office's rule (`perFootCredits` in website/js/lib/pay.mjs,
     * same date). Move both to the Sunday the release goes out.
     *
     * Before, it was dated by the worker's last shift, else the job's last
     * edit: a job marked done the week after its last shift landed in a week
     * already exported (in no file), and a job nobody clocked on moved to a new
     * week with every edit (in two files). Jobs finished before r47 (no
     * completedAt) and work or completion before this date keep the old rule:
     * they may already have been paid from the week it gave them.
     *
     * That is for somebody who clocked on the job. With no shift of theirs the
     * old date was the last edit, no week worth keeping (each edit paid the
     * credit again), so the completion dates it whenever the job has one.
     */
    internal val PAY_BY_COMPLETION_SINCE: Long = java.time.Instant.parse("2027-01-03T00:00:00Z").toEpochMilli()

    internal fun footEarnedAt(completedAt: Long?, lastShiftEnd: Long?, updatedAt: Long): Long = when {
        lastShiftEnd == null -> completedAt ?: updatedAt
        completedAt != null && completedAt >= PAY_BY_COMPLETION_SINCE &&
            lastShiftEnd >= PAY_BY_COMPLETION_SINCE -> completedAt
        else -> lastShiftEnd
    }

    /**
     * One credit per per-foot worker per finished job, dated by [footEarnedAt]:
     * the job's completion, or (before the cutover) their own last shift on it,
     * or the job when nobody clocked on and it goes to the person it is
     * assigned to.
     */
    private fun footCredits(
        shifts: List<TimeEntry>,
        people: Map<Long, Employee>,
        jobs: List<Job>,
        runsByJob: Map<Long, List<FenceRun>>,
    ): List<FootCredit> {
        val shiftsByJob = shifts.filter { it.employeeId != null && it.endedAt != null && !it.isRejected }
            .groupBy { it.jobId }
        return jobs.filter { it.status == JobStatus.COMPLETED }.flatMap { job ->
            val worked = shiftsByJob[job.id].orEmpty()
            val crew = worked.mapNotNull { it.employeeId }.distinct().ifEmpty { listOfNotNull(job.assignedEmployeeId) }
                .mapNotNull { people[it] }.filter { it.payType == PayType.PER_FOOT }
            if (crew.isEmpty()) return@flatMap emptyList<FootCredit>()
            val feet = CrewPay.jobBuiltFeet(
                runsByJob[job.id].orEmpty(),
                job.calibrationPixelsPerFoot ?: DrawingScale.PIXELS_PER_FOOT_GRID,
            )
            crew.map { person ->
                val lastShiftEnd = worked.filter { it.employeeId == person.id }.maxOfOrNull { it.endedAt!! }
                FootCredit(
                    employeeId = person.id,
                    customer = job.customerName,
                    earnedAt = footEarnedAt(job.completedAt, lastShiftEnd, job.updatedAt),
                    pay = CrewPay.perFootPay(feet, crew.size, person.perFootRate, jobCompleted = true),
                    lastShiftEnd = lastShiftEnd, completedAt = job.completedAt, updatedAt = job.updatedAt,
                )
            }
        }
    }

    internal val HEADER = listOf(
        "Crew member", "Week beginning", "Pay type", "Approved shifts", "Paid hours", "Rate", "Overtime hours", "Pay"
    )

    /**
     * No total and no note inside the file: it is the one export that gets
     * imported, and a text row arrives in the bookkeeper's software as a crew
     * member who earned nothing. A blank rate and pay is "no rate on file",
     * which is not the same as having earned $0.00.
     */
    fun csv(sheet: Sheet): String {
        fun figure(value: Double) = String.format(Locale.US, "%.2f", value)
        val lines = sheet.rows.map { r ->
            listOf(
                r.who, r.weekOf.toString(), r.payTypeName, r.shifts.toString(), figure(r.hours),
                if (r.rate > 0.0) figure(r.rate) else "",
                if (r.overtime > 0.0) figure(r.overtime) else "",
                if (r.rate > 0.0) figure(r.pay) else "",
            )
        }
        // The mark in front tells Excel the accents are UTF-8.
        return "﻿" + (listOf(HEADER) + lines)
            .joinToString("") { row -> row.joinToString(",") { DataExporter.escape(it) } + "\r\n" }
    }

    private val Row.payTypeName: String get() = (if (perFoot) PayType.PER_FOOT else PayType.HOURLY).name
}
