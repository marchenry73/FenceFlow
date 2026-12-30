package com.fenceestimator.app.notify

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import com.fenceestimator.app.FenceEstimatorApp
import com.fenceestimator.app.cloud.AutoSync
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.SupabaseModule
import com.fenceestimator.app.cloud.SyncState
import com.fenceestimator.app.cloud.UnsyncedReason
import com.fenceestimator.app.cloud.lostSignIn
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Instant
import java.time.ZoneId
import java.util.Calendar

/**
 * Wakes the app about once an hour for the late-job alert and the Monday
 * digest, which only ever ran while the app happened to be open: the one
 * person who needed telling was the one not looking.
 *
 * Android decides the exact minute and may hold it back to save battery. It
 * needs a connection, because [AlertTiming] will not ring on old figures.
 *
 * A forgotten clock ([ClockReminder]) is checked by a second job that needs no
 * connection: the shift is only on this phone, and a yard may have no signal.
 */
class AlertCheckService : JobService() {
    /** By job id: Android may run both at once on this one service. */
    private val running = mutableMapOf<Int, Job>()

    override fun onStartJob(params: JobParameters): Boolean {
        val app = application as? FenceEstimatorApp ?: return false
        // A process that came up in the middle of an update has no database.
        if (!app.started) return false
        running[params.jobId] = app.applicationScope.launch {
            try {
                withTimeoutOrNull(LONGEST_MS) {
                    if (params.jobId == CLOCK_JOB_ID) {
                        runCatching { app.clockReminder.checkOnce() }
                    } else {
                        // A quote email left waiting for signal, with the app closed.
                        // First: a customer is waiting, and the summaries can use up the time.
                        runCatching { app.quoteOutbox.checkOnce() }
                        runCatching { app.overdueWatcher.checkOnce() }
                        runCatching { app.weeklySummary.checkOnce() }
                        runCatching { app.morningBrief.checkOnce() }
                    }
                }
            } finally {
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running.remove(params.jobId)?.cancel()
        return false // It comes round again by itself.
    }

    companion object {
        private const val JOB_ID = 7_301
        private const val CLOCK_JOB_ID = 7_302
        private const val EVERY_MS = 60 * 60 * 1000L
        private const val LONGEST_MS = 4 * 60 * 1000L

        fun schedule(context: Context) {
            scheduleOne(context, JOB_ID, JobInfo.NETWORK_TYPE_ANY)
            scheduleOne(context, CLOCK_JOB_ID, JobInfo.NETWORK_TYPE_NONE)
        }

        private fun scheduleOne(context: Context, id: Int, network: Int) {
            // Never the reason the app does not start.
            runCatching {
                val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
                // Asking again would start the hour over on every launch.
                if (scheduler.getPendingJob(id) != null) return
                scheduler.schedule(
                    JobInfo.Builder(id, ComponentName(context, AlertCheckService::class.java))
                        .setPeriodic(EVERY_MS)
                        .setRequiredNetworkType(network)
                        .setPersisted(true)
                        .build()
                )
            }
        }
    }
}

/**
 * Whether an alert the phone works out by itself may ring now.
 *
 * On screen, always. Otherwise only in the day, and only on figures fetched
 * just now: a phone that slept through a weekend still holds Friday's jobs,
 * and would call one late that the crew finished on Saturday.
 */
class AlertTiming(
    private val session: SessionManager,
    private val autoSync: () -> AutoSync,
    private val onScreen: () -> Boolean
) {
    /** @param freshEvenOnScreen for an alert said once a day: it waits for a fetch even while the app is open. */
    suspend fun mayRing(freshEvenOnScreen: Boolean = false): Boolean {
        if (onScreen() && !freshEvenOnScreen) return true
        if (!isDaytime(Calendar.getInstance().get(Calendar.HOUR_OF_DAY))) return false
        val who = settledSession(session) ?: return false
        // Nobody can fetch anything for a lost sign-in, and it must not read as working alone.
        if (lostSignIn(who)) return false
        // Working alone: what is on this phone is all there is.
        if (!who.signedIn) return true
        return fresh.ask(who.email to who.companyId) {
            val asked = System.currentTimeMillis()
            val sync = autoSync()
            sync.requestSync()
            val done = withTimeoutOrNull(FRESH_WAIT_MS) { sync.state.first { (it.lastSyncedAt ?: 0L) >= asked } }
            done != null && broughtJobsDown(done)
        }
    }

    private val fresh = SharedAnswer(FRESH_FOR_MS)

    private companion object {
        const val FRESH_WAIT_MS = 90_000L
        const val FRESH_FOR_MS = 3 * 60_000L
    }
}

/**
 * One answer for everybody who asks within [goodForMs], yes or no. On a Monday
 * three alerts each waited 90 seconds for a fetch of their own, inside a job
 * Android gives four minutes. Kept for one [ask] key: another login asks again.
 */
internal class SharedAnswer(private val goodForMs: Long, private val now: () -> Long = System::currentTimeMillis) {
    private class Kept(val key: Any?, val at: Long, val answer: Boolean)

    private val turns = Mutex()
    private var kept: Kept? = null

    suspend fun ask(key: Any?, work: suspend () -> Boolean): Boolean = turns.withLock {
        kept?.takeIf { it.key == key && now() - it.at in 0 until goodForMs }?.let { return@withLock it.answer }
        work().also { kept = Kept(key, now(), it) }
    }
}

/** Seven in the morning until eight in the evening, on this phone's clock. */
internal fun isDaytime(hour: Int): Boolean = hour in 7..19

/** A pass can finish well and still have left the jobs alone, when it could not ask what this account may see. */
internal fun broughtJobsDown(state: SyncState): Boolean =
    state.unsyncedReason != UnsyncedReason.ACCESS_NOT_CONFIRMED &&
        state.unsyncedReason != UnsyncedReason.RECORDS_HELD_BACK_AND_ACCESS_NOT_CONFIRMED

/** The day it is here, as a count. Dividing by 24 hours gives London's day, which starts in an American evening. */
internal fun localDay(at: Long, zone: ZoneId = ZoneId.systemDefault()): Long =
    Instant.ofEpochMilli(at).atZone(zone).toLocalDate().toEpochDay()

/**
 * Who is signed in, once the app has established it; null when it has not
 * within [SESSION_WAIT_MS]. Until then the session reads as signed out, which
 * is "working alone, everything allowed". A build with no cloud never
 * resolves, and for that one it is the true answer.
 */
internal suspend fun settledSession(session: SessionManager): SessionState? =
    if (!SupabaseModule.isConfigured) session.state.value
    else withTimeoutOrNull(SESSION_WAIT_MS) { session.state.first { it.resolved } }

private const val SESSION_WAIT_MS = 30_000L
