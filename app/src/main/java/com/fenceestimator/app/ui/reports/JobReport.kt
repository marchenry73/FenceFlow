package com.fenceestimator.app.ui.reports

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.data.cancelledAfterOrdering
import com.fenceestimator.app.data.isWon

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

/**
 * Whole days a balance has been open: from the sign-off, else the scheduled
 * day, else the day the job was made. The office's ar_aging() counts the same.
 */
fun daysOut(job: Job, now: Long): Int {
    val since = job.finalSignOffAt ?: job.scheduledDate ?: job.createdAt
    return ((now - since) / 86_400_000L).coerceAtLeast(0L).toInt()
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
                key = id?.toString().orEmpty()
            )
        }.sortedByDescending { it.hours }
}
