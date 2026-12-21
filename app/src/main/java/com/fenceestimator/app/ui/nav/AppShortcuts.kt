package com.fenceestimator.app.ui.nav

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.fenceestimator.app.MainActivity
import com.fenceestimator.app.R
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.flow.MutableStateFlow
import java.util.Calendar

/**
 * LONG-PRESS THE APP ICON (product plan A6, 20 Dec): New job, Clock in,
 * Today's schedule.
 *
 * Dynamic shortcuts, not a static shortcuts.xml: a static one names the
 * package in the file and is labelled in the phone's language, while these
 * follow the app's own language setting and are offered only to a login that
 * may use them (the same rules as the + button and the Hours screen).
 *
 * A shortcut never does anything by itself on arrival: it is a request that
 * Home follows once the sign-in, the job list and the business settings are
 * read ([resolve]). "Clock in" opens the job's crew screen, where the person
 * presses Clock In themselves -- a press in the launcher by mistake must never
 * start a shift.
 */
object AppShortcuts {

    enum class Kind(val id: String) { NEW_JOB("new_job"), CLOCK_IN("clock_in"), TODAY("today") }

    /** The extra the shortcut's intent carries. */
    const val EXTRA = "com.fenceestimator.app.SHORTCUT"

    /** Set by MainActivity from a shortcut's intent; cleared by Home when it follows it. */
    val requested = MutableStateFlow<Kind?>(null)

    fun kindOrNull(id: String?): Kind? = Kind.entries.firstOrNull { it.id == id }

    /**
     * Which shortcuts this login gets, in launcher order. The read-only demo
     * gets none (it is a look around, and its jobs go at the end of it).
     */
    fun offered(resolved: Boolean, guestDemo: Boolean, canEditJobs: Boolean, timeAndCrew: Boolean): List<Kind> {
        if (!resolved || guestDemo) return emptyList()
        return buildList {
            if (canEditJobs) add(Kind.NEW_JOB)
            if (timeAndCrew) add(Kind.CLOCK_IN)
            add(Kind.TODAY)
        }
    }

    sealed interface Step {
        /** Something it depends on is not read yet: keep the request. */
        data object Wait : Step
        data object NewJob : Step
        data class OpenCrewJob(val jobId: Long) : Step
        data object Schedule : Step
        /** Home's Home tab, where today's work is listed. */
        data object Home : Step
    }

    /**
     * What to do with a request. [jobs] is the job list as Home reads it, null
     * until the database has answered; [profileLoaded] is the business
     * settings, which a new job is priced from.
     *
     * A shortcut kept on the launcher from before this login lost a right (a
     * pinned one outlives [offered]) lands on Home rather than doing it.
     */
    fun resolve(
        kind: Kind,
        resolved: Boolean,
        guestDemo: Boolean,
        canEditJobs: Boolean,
        timeAndCrew: Boolean,
        profileLoaded: Boolean,
        jobs: List<Job>?,
        now: Long
    ): Step {
        if (!resolved) return Step.Wait
        return when (kind) {
            Kind.TODAY -> Step.Schedule
            Kind.NEW_JOB -> when {
                guestDemo || !canEditJobs -> Step.Home
                !profileLoaded -> Step.Wait
                else -> Step.NewJob
            }
            Kind.CLOCK_IN -> when {
                guestDemo || !timeAndCrew -> Step.Home
                jobs == null -> Step.Wait
                else -> todaysJobs(jobs, now).singleOrNull()?.let { Step.OpenCrewJob(it.id) } ?: Step.Home
            }
        }
    }

    /** Booked for the phone's today and not cancelled: the widget's and the schedule's rule. */
    fun todaysJobs(jobs: List<Job>, now: Long): List<Job> {
        val start = Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val end = JobSchedule.addDays(start, 1)
        return jobs.filter { j -> j.cancelledAt == null && j.scheduledDate?.let { it in start until end } == true }
    }

    /** Puts [kinds] on the launcher, labelled in the app's own [language]. */
    fun publish(context: Context, language: AppLanguage, kinds: List<Kind>) {
        runCatching {
            val words = context.wordsIn(language)
            if (kinds.isEmpty()) {
                ShortcutManagerCompat.removeAllDynamicShortcuts(context)
                return
            }
            val infos = kinds.mapIndexed { rank, kind ->
                val (short, long, icon) = when (kind) {
                    Kind.NEW_JOB -> Triple(R.string.shortcut_new_job, R.string.shortcut_new_job_long, R.drawable.ic_shortcut_new_job)
                    Kind.CLOCK_IN -> Triple(R.string.shortcut_clock_in, R.string.shortcut_clock_in_long, R.drawable.ic_shortcut_clock_in)
                    Kind.TODAY -> Triple(R.string.shortcut_today, R.string.shortcut_today_long, R.drawable.ic_shortcut_today)
                }
                ShortcutInfoCompat.Builder(context, kind.id)
                    .setShortLabel(words.getString(short))
                    .setLongLabel(words.getString(long))
                    .setIcon(IconCompat.createWithResource(context, icon))
                    .setRank(rank)
                    .setIntent(
                        Intent(context, MainActivity::class.java)
                            .setAction(Intent.ACTION_VIEW)
                            .putExtra(EXTRA, kind.id)
                    )
                    .build()
            }
            ShortcutManagerCompat.setDynamicShortcuts(context, infos)
        }
    }
}
