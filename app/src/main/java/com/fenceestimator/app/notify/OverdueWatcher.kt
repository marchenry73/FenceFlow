package com.fenceestimator.app.notify

import android.content.Context
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Tells you when a job has run past the time it was supposed to take.
 *
 * A job overrunning is the earliest signal that something is wrong -- the crew
 * hit rock, the yard was longer than measured, someone didn't show. Left
 * unflagged, the first anyone hears is the customer ringing to ask why the
 * fence isn't finished. Flagged the same afternoon, it's a phone call and a
 * rescheduled morning.
 *
 * Deliberately quiet: one notification per job per day. A crew that gets
 * pinged every fifteen minutes about the same job stops reading any of them,
 * and then the alert that mattered goes unread too.
 *
 * Only for whoever can move the job ([overrunAlertsFor]). A crew member can
 * no more reschedule a late job than they can approve its hours.
 */
class OverdueWatcher(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val session: SessionManager,
    private val context: Context,
    /** The company's own working day, less breaks. */
    private val workdayHours: suspend () -> Double,
    /** The app's own setting; [context] speaks the phone's language. */
    private val language: suspend () -> AppLanguage,
    private val timing: AlertTiming
) {
    /** The hourly loop and [AlertCheckService] may arrive together; one job rings once. */
    private val checking = Mutex()

    /**
     * jobId -> the day (epoch-day) we last warned about it. On disk, not in
     * memory.
     *
     * It was a plain map, so it emptied whenever the process did -- and
     * checkOnce() deliberately runs at launch rather than waiting out the
     * hourly timer. So every launch found an empty map and announced every
     * late job again. "One notification per job per day" was true only for as
     * long as the app happened to stay alive, which on a phone is not long.
     * Reported as being told about the same late job over and over.
     */
    private val warnedOn by lazy {
        context.getSharedPreferences("overdue_warned", Context.MODE_PRIVATE)
    }

    private fun lastWarnedDay(jobId: Long): Long = warnedOn.getLong(jobId.toString(), Long.MIN_VALUE)

    fun start() {
        scope.launch {
            while (true) {
                runCatching { checkOnce() }
                delay(CHECK_INTERVAL_MS)
            }
        }
    }

    /** Exposed so the app can check immediately on launch rather than waiting an hour. */
    suspend fun checkOnce() {
        checking.withLock { check() }
    }

    private suspend fun check() {
        if (!Notifications.hasPermission(context)) return
        // §28: the office can mute this exact condition from the web
        // dashboard (see AlertPrefs) -- checked once per pass rather than
        // per job, since it is one person's setting, not a per-job fact.
        if (AlertPrefs.isMuted(AlertPrefs.Keys.JOB_OVERDUE)) return
        // Office work: see [overrunAlertsFor]. Asked of a settled answer only.
        // checkOnce() runs at launch, before the session has said who this
        // is, and the state it starts from -- signed out -- is "working
        // alone, everything allowed", which would have told a crew phone
        // about every late job in the company once per launch.
        val who = settledSession() ?: return
        if (!overrunAlertsFor(who)) return
        if (!timing.mayRing()) return

        val now = System.currentTimeMillis()
        val today = localDay(now)
        val perDay = workdayHours()
        val words = context.wordsIn(language())

        // Forget jobs warned about long ago, so the file tracks live work
        // rather than every job this phone has ever seen.
        runCatching {
            val stale = warnedOn.all.filterValues { it is Long && today - it > FORGET_AFTER_DAYS }
            if (stale.isNotEmpty()) {
                warnedOn.edit().apply { stale.keys.forEach { remove(it) } }.apply()
            }
        }

        // The visible list, not every row: a job this person was taken off is
        // kept on the phone (Job.accessEndedAt) but is nobody's to chase from
        // here. For anyone who sees every job the two are the same.
        repository.getVisibleJobs().forEach { job ->
            val due = overdueSince(job, now, perDay) ?: return@forEach
            // Not "==": an older version wrote London's day, which can be tomorrow's.
            if (lastWarnedDay(job.id) >= today) return@forEach
            warnedOn.edit().putLong(job.id.toString(), today).apply()

            val hoursOver = ((now - due) / 3_600_000.0)
            val jobName = job.customerName.ifBlank {
                words.getString(R.string.ntf_job_number_fallback, job.id)
            }
            val ago =
                if (hoursOver < 24) words.getString(R.string.ntf_hours_ago, "%.0f".format(hoursOver))
                else words.getString(R.string.ntf_days_ago, "%.0f".format(hoursOver / 24))
            val tail =
                if (job.overrunReason.isBlank() && job.blockedReason.isBlank())
                    words.getString(R.string.ntf_note_what_held)
                else words.getString(
                    R.string.ntf_held_up,
                    job.overrunReason.ifBlank { job.blockedReason }.take(60)
                )
            Notifications.show(
                context = context,
                id = OVERDUE_NOTIFICATION_BASE + job.id.toInt(),
                title = words.getString(R.string.home_running_late, jobName),
                body = words.getString(R.string.ntf_overdue_body, ago, tail),
                channelId = Notifications.CHANNEL_CREW
            )
        }
    }

    /** Null when nobody is established yet, and this pass simply waits for the next. */
    private suspend fun settledSession(): SessionState? = settledSession(session)

    private companion object {
        const val CHECK_INTERVAL_MS = 60 * 60 * 1000L
        /** Offset so overdue alerts can't collide with other notification ids. */
        const val OVERDUE_NOTIFICATION_BASE = 900_000
        /** How long a remembered warning is kept before it is pruned. */
        const val FORGET_AFTER_DAYS = 60L
    }
}

/** Assume work starts at 8am. */
private const val WORKDAY_START_HOUR = 8

/**
 * When this job should have been done, or null if it isn't late.
 *
 * Only scheduled, accepted work counts. A draft estimate with a date on it
 * isn't late -- nobody promised to build it yet -- and a job already marked
 * complete obviously isn't either.
 *
 * The days are the schedule's own ([JobSchedule.plan]): a twenty-hour job is
 * three days' work, not one that should be done by four the next morning.
 * Only the hours left for its last day are counted on that day.
 */
internal fun overdueSince(job: Job, now: Long, workdayHours: Double): Long? {
    if (job.status == JobStatus.COMPLETED) return null
    if (!job.isWon) return null
    val perDay = workdayHours.coerceAtLeast(1.0)
    val plan = JobSchedule.plan(job, perDay, now)
    val lastDay = plan.expectedFinish ?: return null
    val left = (job.estimatedDurationHours - perDay * (plan.totalDays - 1)).coerceIn(1.0, 24.0)
    val due = lastDay + ((WORKDAY_START_HOUR + left) * 3_600_000L).toLong()
    return if (now > due) due else null
}

/**
 * Whether [state] is someone a job running late is told to.
 *
 * The same rule as the home screen's "Needs attention" line
 * (HomeAudience.sees(RUNNING_LATE)): SCHEDULE_AND_ASSIGN or EDIT_JOBS -- a
 * capability, never a role name, so a per-person override moves someone
 * either way. This watcher sent every phone, crew included, "Running late:
 * <customer>" on the crew channel for every late job the phone held, which
 * before the crew scope was every job in the company. Signed out (working
 * alone) is everything allowed; signed in but not yet read is nothing.
 *
 * Top level and pure so a test can hold it to the rule.
 */
internal fun overrunAlertsFor(state: SessionState): Boolean =
    state.canScheduleAndAssign || state.canEditJobs
