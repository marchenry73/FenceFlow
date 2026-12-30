package com.fenceestimator.app.notify

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.text.NumberFormat
import java.util.Calendar
import java.util.Locale

private val Context.weeklyStore by preferencesDataStore(name = "weekly_summary")

/**
 * Monday morning: last week in one line, this week in another.
 *
 * A business owner's week starts with a question -- how did we do, and what
 * is coming -- and the answer used to mean opening three screens. One
 * notification with both numbers is read in the truck before the first job.
 *
 * Quiet by design: once a week, only after 7am, only once per week even if
 * the app restarts, and only the money line for someone allowed to see money.
 * Runs on the same hourly ticks as the overdue watcher: one while the app is
 * alive, and [AlertCheckService] when it is not.
 */
class WeeklySummary(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val session: SessionManager,
    private val context: Context,
    /** The app's own setting; [context] speaks the phone's language. */
    private val language: suspend () -> AppLanguage,
    private val timing: AlertTiming
) {
    private val checking = Mutex()
    private val lastSentKey = longPreferencesKey("last_sent_week_start")

    fun start() {
        scope.launch {
            while (true) {
                runCatching { checkOnce() }
                delay(CHECK_INTERVAL_MS)
            }
        }
    }

    suspend fun checkOnce() {
        checking.withLock { check() }
    }

    private suspend fun check() {
        if (!Notifications.hasPermission(context)) return
        // The Monday digest is Pro's morning read. Judged from the last
        // remembered plan so an offline Monday still behaves; a phone that
        // has never been told a plan keeps the digest, as always.
        // The whole answer, not just the plan off it. Reading only the plan
        // meant a company that had been switched off kept receiving the paid
        // Monday digest -- last week's takings, every week, while the app
        // itself told them their access had ended.
        val status = com.fenceestimator.app.cloud.ServiceGate.remembered(context) ?: return
        if (!status.allowed) return
        if (!com.fenceestimator.app.cloud.Entitlements.of(status.plan).digest) return
        // §28: same mute list the office's own alert checkboxes write to --
        // see AlertPrefs. A person who has told the web dashboard to stop
        // showing this should not have their phone buzz with it instead.
        if (AlertPrefs.isMuted(AlertPrefs.Keys.WEEKLY_DIGEST)) return
        val cal = Calendar.getInstance()
        if (cal.get(Calendar.DAY_OF_WEEK) != Calendar.MONDAY) return
        if (cal.get(Calendar.HOUR_OF_DAY) < 7) return

        val thisWeekStart = startOfWeek(cal)
        val prefs = context.weeklyStore.data.first()
        if (prefs[lastSentKey] == thisWeekStart) return
        // Asked of a settled answer: until then everybody may see money.
        val who = settledSession(session) ?: return
        if (!timing.mayRing()) return

        val (lastWeekStart, nextWeekStart) = weeksBeside(thisWeekStart)
        // The visible list: a job kept on this phone after its person was
        // taken off it (Job.accessEndedAt) is not theirs to count.
        val jobs = repository.getVisibleJobs()
        val wonLastWeek = jobs.count {
            it.isWon && (it.scheduledDate ?: it.createdAt) in lastWeekStart until thisWeekStart
        }
        val bookedThisWeek = jobs.count {
            if (it.cancelledAt != null || it.status == JobStatus.DECLINED) return@count false
            val d = it.scheduledDate ?: return@count false
            d >= thisWeekStart && d < nextWeekStart
        }

        val canSeeMoney = who.canSeeMoney
        val words = context.wordsIn(language())
        val body = buildString {
            if (canSeeMoney) {
                val collected = repository.getAllPayments()
                    .filter { it.receivedAt in lastWeekStart until thisWeekStart }
                    .sumOf { it.amount }
                val money = NumberFormat.getCurrencyInstance(Locale.US).format(collected)
                append(words.getString(R.string.weekly_last_week_money, money, wonLastWeek))
            } else {
                append(words.getString(R.string.weekly_last_week_jobs, wonLastWeek))
            }
            append(' ')
            append(words.getString(R.string.weekly_this_week, bookedThisWeek))
        }

        val shown = Notifications.show(
            context = context,
            id = WEEKLY_NOTIFICATION_ID,
            title = words.getString(R.string.weekly_title),
            body = body
        )
        // Only remembered once it actually went out, so a denied permission
        // this Monday does not silence next Monday.
        if (shown) context.weeklyStore.edit { it[lastSentKey] = thisWeekStart }
    }

    private fun startOfWeek(from: Calendar): Long = (from.clone() as Calendar).apply {
        firstDayOfWeek = Calendar.MONDAY
        set(Calendar.DAY_OF_WEEK, Calendar.MONDAY)
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    private companion object {
        const val CHECK_INTERVAL_MS = 60 * 60 * 1000L
        /** Past a million, clear of the late-job alerts (900_000 + the job's number); see MorningBrief. */
        const val WEEKLY_NOTIFICATION_ID = 1_000_001
    }
}

/**
 * The Mondays before and after [monday]. Days, not 168 hours: in the week the
 * clocks go back "last week" began at one in the morning, and left out every
 * job booked for that Monday, whose date is kept as its midnight.
 */
internal fun weeksBeside(monday: Long): Pair<Long, Long> =
    JobSchedule.addDays(monday, -7) to JobSchedule.addDays(monday, 7)
