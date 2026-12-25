package com.fenceestimator.app.ui.schedule

import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import java.util.Calendar

/**
 * The first open day for a job with no date: the phone's copy of the office
 * sheet's offer (website/js/lib/first-open-day.mjs). The owner receives the
 * signed contract and schedules the customer for the next available time.
 *
 * From tomorrow, the first day on which the people on the job (the lead and
 * the extra crew) are free for every day it takes, or, with nobody on it, the
 * first person who is. Never a Sunday start; [LOOK_AHEAD] days at most.
 *
 * The days are THIS PHONE'S calendar rule, so the offer agrees with the
 * phone's own week and month: [JobSchedule.plan]'s count of the company's
 * working days, run back to back, and a job holds its days as [WeekPlan] says
 * ([holdsItsDays], and a completed one gives them back). The office counts
 * eight hours a day and skips Sundays inside a job; the two can differ on a
 * long job, as the two calendars already do.
 *
 * Days off (r129) are not on the phone, so they are not read here.
 *
 * Says nothing rather than something untrue: no answer while the extra crew
 * of every job is not known ([ExtraCrew.Known.ALL]), or when someone on this
 * job is not on this phone's crew list.
 */
internal object FirstOpenDay {

    const val LOOK_AHEAD = 90

    sealed interface Answer {
        /**
         * @param start midnight of the first day.
         * @param lastDay midnight of the job's last day (== [start] for a one-day job).
         * @param who the people it was found for: the job's own crew, or the one free person.
         * @param newLead the person to make lead, when the job had nobody on it.
         */
        data class Open(val start: Long, val lastDay: Long, val totalDays: Int, val who: List<Employee>, val newLead: Employee?) : Answer

        /** Nobody asked about is free for the whole job within [LOOK_AHEAD] days. */
        data class NoneFree(val who: List<Employee>) : Answer
    }

    /** Whether the offer applies to this job at all: no date yet, and work still to do. */
    fun applies(job: Job): Boolean =
        job.scheduledDate == null && job.cancelledAt == null &&
            job.status != JobStatus.DECLINED && job.status != JobStatus.COMPLETED

    fun find(
        job: Job,
        jobs: List<Job>,
        employees: List<Employee>,
        extra: ExtraCrew,
        workdayHours: Double,
        now: Long = System.currentTimeMillis(),
        lookAhead: Int = LOOK_AHEAD
    ): Answer? {
        if (!applies(job) || extra.known != ExtraCrew.Known.ALL) return null
        val perDay = workdayHours.coerceAtLeast(1.0)
        val byId = employees.associateBy { it.id }
        val bySync = employees.associateBy { it.syncId }
        val crewRows = extra.rows
            .filter { it.kind == AssignmentKind.CREW && it.endedAt == null }
            .sortedBy { it.assignedAt ?: Long.MAX_VALUE }
            .groupBy { it.jobSyncId }

        // This job's own people, lead first. Somebody this phone cannot name
        // could be busy anywhere: no offer.
        val lead = job.assignedEmployeeId?.let { byId[it] ?: return null }
        val others = crewRows[job.syncId].orEmpty().map { bySync[it.employeeSyncId] ?: return null }
        val team = (listOfNotNull(lead) + others).distinctBy { it.id }
        val pool = employees.filter { it.isActive }.sortedBy { it.name.lowercase() }
        if (team.isEmpty() && pool.isEmpty()) return null

        // Who is booked on which midnight, from every other job holding its days.
        val booked = HashMap<Long, MutableSet<Long>>()
        jobs.filter { holdsItsDays(it) && it.status != JobStatus.COMPLETED && it.id != job.id && it.syncId != job.syncId }
            .forEach { other ->
                val first = JobSchedule.startOfDay(other.scheduledDate ?: return@forEach)
                val days = daysFrom(first, JobSchedule.plan(other, perDay).totalDays)
                val ids = listOfNotNull(other.assignedEmployeeId) +
                    crewRows[other.syncId].orEmpty().mapNotNull { bySync[it.employeeSyncId]?.id }
                ids.forEach { id -> booked.getOrPut(id) { HashSet() }.addAll(days) }
            }
        fun free(e: Employee, days: List<Long>) = booked[e.id].let { mine -> mine == null || days.none { it in mine } }

        val totalDays = JobSchedule.plan(job, perDay).totalDays
        val tomorrow = JobSchedule.startOfDay(JobSchedule.addDays(JobSchedule.startOfDay(now), 1))
        for (n in 0 until lookAhead) {
            val day = JobSchedule.startOfDay(JobSchedule.addDays(tomorrow, n))
            if (Calendar.getInstance().apply { timeInMillis = day }.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) continue
            val days = daysFrom(day, totalDays)
            if (team.isNotEmpty()) {
                if (team.all { free(it, days) }) return Answer.Open(day, days.last(), totalDays, team, null)
                continue
            }
            pool.firstOrNull { free(it, days) }?.let { return Answer.Open(day, days.last(), totalDays, listOf(it), it) }
        }
        return Answer.NoneFree(team)
    }

    /** The job's start as the date button sets it: eight in the morning of that day. */
    fun startAt(day: Long): Long = Calendar.getInstance().apply {
        timeInMillis = day
        set(Calendar.HOUR_OF_DAY, 8)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    private fun daysFrom(first: Long, count: Int): List<Long> =
        (0 until count.coerceAtLeast(1)).map { JobSchedule.startOfDay(JobSchedule.addDays(first, it)) }
}
