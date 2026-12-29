package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.data.cancelledAfterOrdering
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.ui.components.LeadSources
import com.fenceestimator.app.ui.components.LostReasons

/*
 * The parts of the report that go job by job or person by person. Plain
 * functions: what they say about money is checked in JobReportTest.
 */

/** Whose price and materials the profit counts: won, or cancelled after ordering for the part kept. */
internal val Job.countsAsSale: Boolean get() = isWon || cancelledAfterOrdering

/** What one job brings in and what it cost. The office's is job_costing(). */
data class JobProfitRow(
    val name: String,
    val contract: Double,
    val materials: Double,
    val labor: Double,
    val other: Double,
    /** Nothing costed on a job that has a price: the profit reads too high. */
    val noMaterials: Boolean = false,
    /** Only the company's own selling prices known: the profit reads too low. */
    val sellPrices: Boolean = false,
    /** Hours waiting for approval, which cost nothing until then. */
    val pendingHours: Double = 0.0,
    /** Approved hours with no hourly rate on them. */
    val unratedHours: Double = 0.0
) {
    val cost: Double get() = materials + labor + other
    val profit: Double get() = contract - cost
    /** Null when there is no contract to take a share of. */
    val marginPercent: Double? get() = if (contract > 0.0) profit / contract * 100 else null
}

/**
 * One row per job behind the report's profit, least profitable first.
 *
 * The rows add up to [ReportTotals.profit]. That is why a job nobody bought is
 * here when hours or expenses were spent on it: the total takes those off too.
 */
fun jobProfitRows(
    jobs: List<Job>,
    contracts: Map<Long, Double>,
    lines: Map<Long, List<EstimateLineItem>>,
    times: List<TimeEntry>,
    expenses: List<Expense>,
    untitled: String
): List<JobProfitRow> {
    val timesOf = times.groupBy { it.jobId }
    val expensesOf = expenses.groupBy { it.jobId }
    return jobs.mapNotNull { job ->
        val sold = job.countsAsSale
        val shifts = timesOf[job.id].orEmpty()
        val bought = if (sold) lines[job.id].orEmpty() else emptyList()
        val row = JobProfitRow(
            name = job.customerName.ifBlank { untitled },
            contract = if (sold) contracts[job.id] ?: 0.0 else 0.0,
            materials = bought.sumOf { it.lineTotal },
            labor = shifts.sumOf { it.laborCost },
            other = expensesOf[job.id].orEmpty().sumOf { it.amount },
            pendingHours = shifts.filter { it.approvedAt == null && it.rejectedAt == null }.sumOf { it.paidHours },
            unratedHours = shifts.filter { it.hourlyRate <= 0.0 }.sumOf { it.payableHours }
        )
        if (!sold && row.cost == 0.0) null
        else row.copy(
            noMaterials = row.contract > 0.0 && row.materials == 0.0,
            sellPrices = row.materials > 0.0 && bought.none { it.isSupplierPriced }
        )
    }.sortedBy { it.profit }
}

/** One lead source: how many quotes went out to it, and how many became work. */
data class LeadSourceRow(
    val key: String,
    /** As stored, for the label. Blank when nothing was recorded. */
    val source: String,
    val quotes: Int,
    val won: Int,
    val declined: Int
) {
    val closePercent: Int get() = if (quotes > 0) Math.round(won * 100.0 / quotes).toInt() else 0
}

/**
 * Quotes and wins per lead source, counted like the report's own "quotes sent"
 * and "jobs won", so the rows add up to them. A source that brings quotes and
 * no work is a row too: that is the one to stop paying for.
 */
fun leadSourceRows(jobs: List<Job>): List<LeadSourceRow> =
    jobs.filter { it.status != JobStatus.DRAFT }
        .groupBy { LeadSources.key(it.referralSource) }
        .map { (key, of) ->
            LeadSourceRow(
                key = key, source = LeadSources.tidy(of.first().referralSource), quotes = of.size,
                won = of.count { it.isWon }, declined = of.count { it.status == JobStatus.DECLINED }
            )
        }
        .sortedWith(compareByDescending<LeadSourceRow> { it.won }.thenByDescending { it.quotes }.thenBy { it.key })

/** Quotes sent, as the report counts them: every job past a draft. */
fun quotesSentOf(jobs: List<Job>): Int = jobs.count { it.status != JobStatus.DRAFT }

/**
 * The jobs the quote figures count: this phone's jobs, plus the declined ones
 * put away in the trash ([com.fenceestimator.app.cloud.DeclinedAway]), which
 * are no longer on the phone. A job in both (put back between the two reads)
 * counts once, as the phone's. Anything in [away] not declined is ignored, as
 * in the office (website/js/lib/declined-away.mjs).
 */
fun quoteHistoryJobs(live: List<Job>, away: List<Job>): List<Job> {
    val held = live.map { it.syncId }.toSet()
    val back = away.filter { it.status == JobStatus.DECLINED && it.syncId !in held }.distinctBy { it.syncId }
    return if (back.isEmpty()) live else live + back
}

/** Declined jobs lost for one reason. [reason] is as stored, blank when nothing was picked. */
data class LostReasonRow(val key: String, val reason: String, val jobs: List<Job>)

/**
 * Declined jobs by why they were lost, the most common first and the ones
 * without a reason last. Null while the server does not keep reasons (r119):
 * then "Not recorded" would blame people for a box they never had.
 */
fun lostReasonRows(jobs: List<Job>): List<LostReasonRow>? {
    if (jobs.all { it.lostReason == null }) return null
    return jobs.filter { it.status == JobStatus.DECLINED }
        .groupBy { LostReasons.key(it.lostReason.orEmpty()) }
        .map { (key, of) -> LostReasonRow(key, of.first().lostReason.orEmpty().trim(), of) }
        .sortedWith(compareBy<LostReasonRow> { it.key.isEmpty() }.thenByDescending { it.jobs.size }.thenBy { it.key })
}

/**
 * Whole days a balance has been open: from the sign-off, else the scheduled
 * day, else the day the job was made. The office's ar_aging() counts the same.
 */
fun daysOut(job: Job, now: Long): Int {
    val since = job.finalSignOffAt ?: job.scheduledDate ?: job.createdAt
    return ((now - since) / 86_400_000L).coerceAtLeast(0L).toInt()
}

/** One signed-off job behind the feet-per-hour figure. */
data class FeetPerHourRow(val name: String, val feet: Double, val hours: Double)

/**
 * [perHour] is null when no job has both feet and an hour on the clock: no
 * figure, not zero. [jobs] are the ones it is worked out from; [thin] the ones
 * left out for having under an hour clocked.
 */
data class FeetPerHour(
    val rows: List<FeetPerHourRow> = emptyList(),
    val perHour: Double? = null,
    val jobs: Int = 0,
    val thin: Int = 0
)

/**
 * Feet per crew hour, as the office's hoursVsEstimate() counts it: the feet
 * of the jobs signed off in the period ([installed]; [feetOf] without
 * teardown) over every finished shift clocked on those same jobs, breaks off,
 * refused ones out, whenever they were worked. A job with under [minHours]
 * clocked has an incomplete time record, so it is left out and counted in
 * [FeetPerHour.thin]: five minutes on a 400 ft job is not a fast crew.
 */
fun feetPerCrewHour(
    installed: List<Job>,
    feetOf: Map<Long, Double>,
    times: List<TimeEntry>,
    untitled: String,
    minHours: Double = 1.0
): FeetPerHour {
    val timesOf = times.filter { it.endedAt != null && !it.isRejected }.groupBy { it.jobId }
    val rows = installed.map { job ->
        FeetPerHourRow(
            name = job.customerName.ifBlank { untitled },
            feet = feetOf[job.id] ?: 0.0,
            hours = timesOf[job.id].orEmpty().sumOf { it.paidHours }
        )
    }
    val least = minHours.coerceAtLeast(0.005)
    val rated = rows.filter { it.feet > 0.5 && it.hours >= least }
    val hours = rated.sumOf { it.hours }
    return FeetPerHour(
        rows = rows,
        perHour = if (hours > 0.0) rated.sumOf { it.feet } / hours else null,
        jobs = rated.size,
        thin = rows.count { it.hours > 0.005 && it.hours < least }
    )
}

/** From here on a balance is marked as late, as in the office. */
const val LATE_AFTER_DAYS = 60

/**
 * Hours and cost per crew member, by their record and not by their name: two
 * people called the same were one line with both their hours on it.
 */
fun crewRows(jobs: List<Job>, times: List<TimeEntry>, employees: List<Employee>): List<CrewRow> {
    val people = employees.associateBy { it.id }
    val assigned = jobs.associate { it.id to it.assignedEmployeeId }
    return times
        // The entry says who clocked in; fall back to whoever the job is
        // assigned to for older entries that predate per-entry employees.
        .groupBy { people[it.employeeId ?: assigned[it.jobId]]?.id }
        .map { (id, entries) ->
            CrewRow(
                name = if (id == null) "Unassigned" else people.getValue(id).name.ifBlank { "Unnamed" },
                jobs = entries.map { it.jobId }.distinct().size,
                hours = entries.sumOf { it.hours },
                cost = entries.sumOf { it.laborCost },
                key = id?.toString().orEmpty(),
                paidHours = approvedHours(entries)
            )
        }.sortedByDescending { it.hours }
}
