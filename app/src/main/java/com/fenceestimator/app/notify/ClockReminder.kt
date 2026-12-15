package com.fenceestimator.app.notify

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import com.fenceestimator.app.R
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.components.DayText
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * "Still on the clock": says so on the phone a forgotten shift is running on.
 *
 * A running shift is never sent, so no office and no other phone can see it.
 * Left alone it runs into the next day, and somebody has to guess the hours.
 *
 * Asks nothing of the cloud and of no sign-in: what it needs is on this phone,
 * and the yard it happens in may have no signal.
 */
class ClockReminder(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val context: Context,
    private val language: suspend () -> AppLanguage
) {
    /** The loop and [AlertCheckService] may arrive together; one shift rings once. */
    private val checking = Mutex()

    /** shift id -> the day it was last mentioned. On disk: the process does not live long. */
    private val toldOn by lazy { context.getSharedPreferences("clock_reminder", Context.MODE_PRIVATE) }

    fun start() {
        scope.launch {
            // Clocked out: the reminder has nothing left to say.
            repository.observeRunningTimers().collect { running -> runCatching { checking.withLock { tidy(running) } } }
        }
        scope.launch {
            while (true) {
                runCatching { checkOnce() }
                delay(60 * 60 * 1000L)
            }
        }
    }

    suspend fun checkOnce() = checking.withLock {
        if (!Notifications.hasPermission(context)) return@withLock
        val running = repository.observeRunningTimers().first()
        val now = System.currentTimeMillis()
        val today = localDay(now)
        val due = forgottenClocks(
            running, now, Calendar.getInstance().get(Calendar.HOUR_OF_DAY), today
        ) { toldOn.getLong(it.toString(), Long.MIN_VALUE) }
        if (due.isEmpty()) return@withLock

        val words = context.wordsIn(language())
        val day = DayText.SHORT.format(words.resources.configuration.locales[0])
        due.forEach { shift ->
            val name = shift.employeeId?.let { repository.getEmployee(it) }?.name.orEmpty()
                .ifBlank { words.getString(R.string.crew_clock_others_no_name) }
            val job = repository.getJob(shift.jobId)?.customerName.orEmpty()
                .ifBlank { words.getString(R.string.clock_reminder_no_job) }
            val since = Date(shift.startedAt)
            val shown = Notifications.show(
                context = context,
                id = notificationId(shift.id),
                title = words.getString(R.string.clock_reminder_title, name),
                body = words.getString(
                    R.string.clock_reminder_body, job,
                    day.format(since) + " " + SimpleDateFormat("h:mm a", Locale.US).format(since)
                ),
                channelId = Notifications.CHANNEL_CREW
            )
            if (shown) toldOn.edit().putLong(shift.id.toString(), today).apply()
        }
    }

    private fun tidy(running: List<TimeEntry>) {
        val over = toldOn.all.keys - running.map { it.id.toString() }.toSet()
        if (over.isEmpty()) return
        over.mapNotNull { it.toLongOrNull() }
            .forEach { NotificationManagerCompat.from(context).cancel(notificationId(it)) }
        toldOn.edit().apply { over.forEach { remove(it) } }.apply()
    }

    private companion object {
        /** Clear of the other alerts' ids. */
        fun notificationId(shiftId: Long): Int = 1_100_000 + shiftId.toInt()
    }
}

/** Longer than an ordinary day with its break, short enough to catch the same evening. */
internal const val FORGOTTEN_AFTER_MS = 10 * 60 * 60 * 1000L

/**
 * The shifts to mention now: ten hours on the clock, once a day each, and
 * between six in the morning and ten at night. So a clock forgotten at four
 * in the afternoon rings that evening, and again the next morning.
 */
internal fun forgottenClocks(
    running: List<TimeEntry>, now: Long, hour: Int, today: Long, toldOn: (Long) -> Long
): List<TimeEntry> =
    if (hour !in 6..21) emptyList()
    else running.filter { it.endedAt == null && now - it.startedAt >= FORGOTTEN_AFTER_MS && toldOn(it.id) < today }
