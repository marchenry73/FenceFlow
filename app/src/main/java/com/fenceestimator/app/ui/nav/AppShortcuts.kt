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
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.flow.MutableStateFlow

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
     * The shortcut's intent goes to the MainActivity already open, which hears
     * it in onNewIntent (the chat alert's flags). Without them a shortcut
     * tapped while the app is open starts a second MainActivity on top of the
     * first, and the hidden one can follow the request instead of the one on
     * screen.
     */
    const val INTENT_FLAGS = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP

    /**
     * Whether an intent with these flags is a tap to follow. Not when Android
     * is putting the app back from the recent apps list: it hands over the
     * intent the task was first started with, and a "New job" tapped last
     * week would make another empty job every time the app came back.
     */
    fun freshTap(intentFlags: Int): Boolean = intentFlags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0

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
     * until the database has answered (for a crew login: that person's own
     * jobs, never the whole company's); [profileLoaded] is the business
     * settings, which a new job is priced from and which hold the working day
     * ([workdayHours], less breaks) that says which days a job runs.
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
        now: Long,
        workdayHours: Double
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
                jobs == null || !profileLoaded -> Step.Wait
                else -> todaysJobs(jobs, now, workdayHours).singleOrNull()?.let { Step.OpenCrewJob(it.id) } ?: Step.Home
            }
        }
    }

    /**
     * Work still to do on the phone's today: a job on one of its days by the
     * schedule's own count ([JobSchedule.plan]: a three-day job is today's on
     * each of the three), not cancelled, not declined and not finished.
     */
    fun todaysJobs(jobs: List<Job>, now: Long, workdayHours: Double): List<Job> = jobs.filter { j ->
        j.cancelledAt == null && j.status != JobStatus.COMPLETED && j.status != JobStatus.DECLINED &&
            j.scheduledDate != null && JobSchedule.plan(j, workdayHours, now).dayNumber > 0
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
                            .addFlags(INTENT_FLAGS)
                            .putExtra(EXTRA, kind.id)
                    )
                    .build()
            }
            ShortcutManagerCompat.setDynamicShortcuts(context, infos)
        }
    }
}
