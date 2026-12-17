package com.fenceestimator.app.ui.schedule

import com.fenceestimator.app.cloud.AccessRefusal
import com.fenceestimator.app.cloud.AccessResult
import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.cloud.JobAssignment
import com.fenceestimator.app.cloud.JobScope
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import java.util.Calendar

/** Work somebody turns up for. A cancelled job, or a customer who said no, keeps its date but gives the day back. */
internal fun holdsItsDays(job: Job): Boolean =
    job.scheduledDate != null && job.cancelledAt == null && job.status != JobStatus.DECLINED

/**
 * The people on jobs besides each lead. Only the server has them, so the screen
 * has to know whether it has them all before it calls a job empty or a person free.
 */
internal data class ExtraCrew(val known: Known, val rows: List<JobAssignment> = emptyList()) {
    enum class Known {
        LOADING,
        /** Every job's crew. */
        ALL,
        /** A crew member who sees only their own jobs is told only about themselves. */
        OWN_ONLY,
        UNREADABLE
    }

    companion object {
        /**
         * @param seesAllHere what this phone thinks; used only until the server has said ([scope]).
         * @param answer null when the server was not asked, for want of a signal.
         */
        fun from(before: ExtraCrew, scope: JobScope, seesAllHere: Boolean, answer: AccessResult<List<JobAssignment>>?): ExtraCrew {
            val seesAll = scope is JobScope.SeesAll || (scope is JobScope.Unknown && seesAllHere)
            return when {
                // A server without extra crew: the lead is everybody there is.
                scope is JobScope.NotDeployed -> ExtraCrew(Known.ALL)
                answer is AccessResult.Refused && answer.reason == AccessRefusal.NOT_AVAILABLE -> ExtraCrew(Known.ALL)
                answer is AccessResult.Ok && seesAll -> ExtraCrew(Known.ALL, answer.value)
                scope is JobScope.Scoped -> ExtraCrew(Known.OWN_ONLY, answer?.getOrNull() ?: before.rows)
                // A dropped signal keeps what was read a moment ago.
                before.known == Known.ALL -> before
                else -> ExtraCrew(Known.UNREADABLE)
            }
        }
    }
}

/** Seven days from a Sunday, as both calendars draw them: each day's jobs with their people, and who is left. */
internal object WeekPlan {

    data class DayJob(
        val job: Job,
        /** Lead first, then the extra crew in the order they were put on. */
        val crew: List<Employee>,
        /** Certain that nobody is coming: false whenever the extra crew could not be read. */
        val nobody: Boolean,
        val dayNumber: Int,
        val totalDays: Int
    )

    data class Day(
        val start: Long,
        val jobs: List<DayJob>,
        /** Booked on no job. Empty on past days, idle weekend days, and when not everybody's jobs are known. */
        val notBooked: List<Employee>,
        /** On more than one job, with time for it: two short jobs in a day are ordinary. */
        val onSeveral: List<Employee>,
        /** On more than one job, and the estimates add up to more than a day. */
        val tooMuch: List<Employee>
    )

    /**
     * An hour over a day's work is let go. A job nobody has estimated counts as
     * four hours, so two of those would otherwise warn on every seven-hour day.
     */
    private const val SLACK_HOURS = 1.0

    fun startOfWeek(millis: Long): Long {
        val day = JobSchedule.startOfDay(millis)
        val weekday = Calendar.getInstance().apply { timeInMillis = day }.get(Calendar.DAY_OF_WEEK)
        return JobSchedule.startOfDay(JobSchedule.addDays(day, Calendar.SUNDAY - weekday))
    }

    fun build(
        weekStart: Long,
        jobs: List<Job>,
        employees: List<Employee>,
        extra: ExtraCrew,
        workdayHours: Double,
        now: Long = System.currentTimeMillis()
    ): List<Day> {
        val today = JobSchedule.startOfDay(now)
        val perDay = workdayHours.coerceAtLeast(1.0)
        val byId = employees.associateBy { it.id }
        val bySync = employees.associateBy { it.syncId }
        val extraByJob = extra.rows
            // Let in to look is not put on the truck.
            .filter { it.kind == AssignmentKind.CREW && it.endedAt == null }
            .sortedBy { it.assignedAt ?: Long.MAX_VALUE }
            .groupBy { it.jobSyncId }
        val working = jobs.filter(::holdsItsDays).sortedBy { it.scheduledDate }
        val allKnown = extra.known == ExtraCrew.Known.ALL

        return (0 until 7).map { offset ->
            val day = JobSchedule.startOfDay(JobSchedule.addDays(weekStart, offset))
            val past = day < today
            // Somebody who has left worked the days behind us, and turns up for none ahead.
            fun comes(e: Employee) = past || e.isActive

            val onDay = working.mapNotNull { job ->
                val plan = JobSchedule.plan(job, perDay, day)
                if (plan.dayNumber == 0) return@mapNotNull null
                val lead = job.assignedEmployeeId?.let { byId[it] }
                val others = extraByJob[job.syncId].orEmpty()
                // A name this phone does not have yet is still a person on the job.
                val stranger = (job.assignedEmployeeId != null && lead == null) ||
                    others.any { it.employeeSyncId !in bySync }
                val crew = (listOfNotNull(lead) + others.mapNotNull { bySync[it.employeeSyncId] })
                    .distinctBy { it.id }
                    .filter(::comes)
                DayJob(
                    job = job,
                    crew = crew,
                    nobody = allKnown && !past && crew.isEmpty() && !stranger && job.status != JobStatus.COMPLETED,
                    dayNumber = plan.dayNumber,
                    totalDays = plan.totalDays
                )
            }

            val hours = HashMap<Long, Double>()
            val places = HashMap<Long, Int>()
            onDay.filter { it.job.status != JobStatus.COMPLETED }.forEach { on ->
                val left = on.job.estimatedDurationHours - perDay * (on.dayNumber - 1)
                on.crew.forEach { e ->
                    hours.merge(e.id, left.coerceIn(0.0, perDay), Double::plus)
                    places.merge(e.id, 1, Int::plus)
                }
            }
            val several = if (past) emptyList()
                else employees.filter { (places[it.id] ?: 0) > 1 }.sortedBy { it.name.lowercase() }
            val (tooMuch, fits) = several.partition { (hours[it.id] ?: 0.0) > perDay + SLACK_HOURS }

            val weekday = Calendar.getInstance().apply { timeInMillis = day }.get(Calendar.DAY_OF_WEEK)
            val idleWeekend = onDay.isEmpty() && (weekday == Calendar.SATURDAY || weekday == Calendar.SUNDAY)
            val booked = onDay.flatMap { on -> on.crew.map { it.id } }.toSet()
            val notBooked = if (!allKnown || past || idleWeekend) emptyList()
                else employees.filter { it.isActive && it.id !in booked }.sortedBy { it.name.lowercase() }

            Day(day, onDay, notBooked, fits, tooMuch)
        }
    }
}
