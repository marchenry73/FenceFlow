package com.fenceestimator.app.ui.nav

import android.content.Intent
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.ui.nav.AppShortcuts.Kind
import com.fenceestimator.app.ui.nav.AppShortcuts.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar

/**
 * LONG-PRESS THE APP ICON (product plan A6, 20 Dec): New job, Clock in,
 * Today's schedule. Offered by the + button's and the Hours screen's rules,
 * followed only once the sign-in and the job list are read, and Clock in
 * never starts a shift by itself.
 */
class AppShortcutsTest {

    private fun srcRoot(): File =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    private fun resRoot(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate res from ${File(".").absolutePath}")

    private fun code(text: String): String =
        text.replace("\r\n", "\n").replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)//.*$"), "")

    /** 20 Dec 2026, 09:30 on this machine's clock. */
    private val now = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 20, 9, 30, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
    private fun at(day: Int, hour: Int) =
        Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, day, hour, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis

    private fun resolve(
        kind: Kind,
        resolved: Boolean = true,
        guestDemo: Boolean = false,
        canEditJobs: Boolean = true,
        timeAndCrew: Boolean = true,
        profileLoaded: Boolean = true,
        jobs: List<Job>? = emptyList()
    ) = AppShortcuts.resolve(kind, resolved, guestDemo, canEditJobs, timeAndCrew, profileLoaded, jobs, now, workdayHours = 7.0)

    @Test
    fun `an owner gets all three, in launcher order`() {
        assertEquals(
            listOf(Kind.NEW_JOB, Kind.CLOCK_IN, Kind.TODAY),
            AppShortcuts.offered(resolved = true, guestDemo = false, canEditJobs = true, timeAndCrew = true)
        )
    }

    @Test
    fun `a login that cannot make a job gets no New job, a plan without crew no Clock in`() {
        assertEquals(
            listOf(Kind.CLOCK_IN, Kind.TODAY),
            AppShortcuts.offered(resolved = true, guestDemo = false, canEditJobs = false, timeAndCrew = true)
        )
        assertEquals(
            listOf(Kind.NEW_JOB, Kind.TODAY),
            AppShortcuts.offered(resolved = true, guestDemo = false, canEditJobs = true, timeAndCrew = false)
        )
    }

    @Test
    fun `the demo and an unread sign-in get none`() {
        assertEquals(emptyList<Kind>(), AppShortcuts.offered(resolved = true, guestDemo = true, canEditJobs = true, timeAndCrew = true))
        assertEquals(emptyList<Kind>(), AppShortcuts.offered(resolved = false, guestDemo = false, canEditJobs = true, timeAndCrew = true))
    }

    @Test
    fun `every request waits for the sign-in to be read`() {
        Kind.entries.forEach { assertEquals(it.name, Step.Wait, resolve(it, resolved = false)) }
    }

    @Test
    fun `New job waits for the business settings it is priced from, then makes one`() {
        assertEquals(Step.Wait, resolve(Kind.NEW_JOB, profileLoaded = false))
        assertEquals(Step.NewJob, resolve(Kind.NEW_JOB))
    }

    @Test
    fun `New job from a pinned shortcut after the right is gone lands on Home`() {
        assertEquals(Step.Home, resolve(Kind.NEW_JOB, canEditJobs = false))
        assertEquals(Step.Home, resolve(Kind.NEW_JOB, guestDemo = true))
    }

    @Test
    fun `Clock in waits for the job list, then opens the one job booked today`() {
        val today = Job(id = 7, scheduledDate = at(20, 8))
        val tomorrow = Job(id = 8, scheduledDate = at(21, 8))
        val yesterday = Job(id = 9, scheduledDate = at(19, 23))
        val unbooked = Job(id = 10)
        assertEquals(Step.Wait, resolve(Kind.CLOCK_IN, jobs = null))
        assertEquals(Step.OpenCrewJob(7), resolve(Kind.CLOCK_IN, jobs = listOf(tomorrow, today, yesterday, unbooked)))
    }

    @Test
    fun `Clock in with no job or several today lands on Home, which lists them`() {
        assertEquals(Step.Home, resolve(Kind.CLOCK_IN, jobs = emptyList()))
        assertEquals(
            Step.Home,
            resolve(Kind.CLOCK_IN, jobs = listOf(Job(id = 1, scheduledDate = at(20, 7)), Job(id = 2, scheduledDate = at(20, 13))))
        )
        assertEquals(Step.Home, resolve(Kind.CLOCK_IN, timeAndCrew = false, jobs = listOf(Job(id = 1, scheduledDate = at(20, 7)))))
    }

    @Test
    fun `a cancelled job is not today's work`() {
        val cancelled = Job(id = 3, scheduledDate = at(20, 8), cancelledAt = at(19, 12))
        val real = Job(id = 4, scheduledDate = at(20, 23))
        assertEquals(listOf(real), AppShortcuts.todaysJobs(listOf(cancelled, real), now, 7.0))
        assertEquals(Step.OpenCrewJob(4), resolve(Kind.CLOCK_IN, jobs = listOf(cancelled, real)))
    }

    @Test
    fun `a job of several days is today's work on each of its days, as on the schedule`() {
        // 20 hours at 7 a day: three days, begun on the 19th, so the 20th is day 2.
        val threeDays = Job(id = 5, scheduledDate = at(19, 8), estimatedDurationHours = 20.0)
        assertEquals(listOf(threeDays), AppShortcuts.todaysJobs(listOf(threeDays), now, 7.0))
        assertEquals(Step.OpenCrewJob(5), resolve(Kind.CLOCK_IN, jobs = listOf(threeDays)))
        // Begun on the 17th it ended on the 19th.
        val over = threeDays.copy(scheduledDate = at(17, 8))
        assertEquals(emptyList<Job>(), AppShortcuts.todaysJobs(listOf(over), now, 7.0))
        // One day's work begun yesterday is not today's.
        assertEquals(emptyList<Job>(), AppShortcuts.todaysJobs(listOf(Job(id = 6, scheduledDate = at(19, 8))), now, 7.0))
    }

    @Test
    fun `a finished or declined job is not work still to do today`() {
        val done = Job(id = 1, scheduledDate = at(20, 8), status = JobStatus.COMPLETED)
        val declined = Job(id = 2, scheduledDate = at(20, 9), status = JobStatus.DECLINED)
        val afternoon = Job(id = 3, scheduledDate = at(20, 13))
        assertEquals(listOf(afternoon), AppShortcuts.todaysJobs(listOf(done, declined, afternoon), now, 7.0))
        assertEquals(Step.OpenCrewJob(3), resolve(Kind.CLOCK_IN, jobs = listOf(done, declined, afternoon)))
    }

    @Test
    fun `Clock in waits for the working day in the business settings`() {
        assertEquals(Step.Wait, resolve(Kind.CLOCK_IN, profileLoaded = false, jobs = listOf(Job(id = 1, scheduledDate = at(20, 8)))))
    }

    @Test
    fun `the app coming back from the recent apps list is not a new tap`() {
        assertTrue(AppShortcuts.freshTap(0))
        assertTrue(AppShortcuts.freshTap(Intent.FLAG_ACTIVITY_NEW_TASK or AppShortcuts.INTENT_FLAGS))
        assertFalse(AppShortcuts.freshTap(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
        assertFalse(AppShortcuts.freshTap(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
    }

    @Test
    fun `a shortcut reaches the app already open, is followed once and does not outlive a walk away`() {
        // The open MainActivity hears it in onNewIntent instead of a second one starting on top.
        assertEquals(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP, AppShortcuts.INTENT_FLAGS)
        val shortcuts = code(File(srcRoot(), "ui/nav/AppShortcuts.kt").readText())
        assertTrue(shortcuts.substringAfter("fun publish(").contains(".addFlags(INTENT_FLAGS)"))
        val manifest = File(resRoot().parentFile, "AndroidManifest.xml").readText()
        val activity = manifest.substringAfter("android:name=\".MainActivity\"").substringBefore("</activity>")
        assertTrue("MainActivity must be singleTop", activity.contains("android:launchMode=\"singleTop\""))

        val main = code(File(srcRoot(), "MainActivity.kt").readText())
        val note = main.substringAfter("private fun noteChatToOpen(").substringBefore("override fun onStop()")
        assertTrue("an intent from the recent apps list is left alone",
            note.indexOf("AppShortcuts.freshTap(intent.flags)) return") in 0 until note.indexOf("AppShortcuts.requested.value = it"))
        assertTrue(note.contains("intent.removeExtra(com.fenceestimator.app.ui.nav.AppShortcuts.EXTRA)"))
        assertTrue(note.contains("intent.removeExtra(Notifications.EXTRA_CHAT)"))
        val stop = main.substringAfter("override fun onStop()").substringBefore("override fun onRestart()")
        assertTrue(stop.contains("if (!isChangingConfigurations) com.fenceestimator.app.ui.nav.AppShortcuts.requested.value = null"))
    }

    @Test
    fun `a crew login's Clock in looks only at that person's jobs`() {
        val home = code(File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText())
        assertTrue(home.contains("val shortcutTodayJobs = if (isCrewRole) myCrewJobs else shortcutJobs"))
        assertTrue(home.contains("jobs = shortcutTodayJobs"))
    }

    @Test
    fun `Today opens the schedule`() {
        assertEquals(Step.Schedule, resolve(Kind.TODAY))
    }

    @Test
    fun `ids read back, and anything else is no shortcut`() {
        Kind.entries.forEach { assertEquals(it, AppShortcuts.kindOrNull(it.id)) }
        assertNull(AppShortcuts.kindOrNull(null))
        assertNull(AppShortcuts.kindOrNull("NEW_JOB"))
        assertNull(AppShortcuts.kindOrNull(""))
    }

    @Test
    fun `the app routes the shortcut and Home follows it without ever pressing Clock In`() {
        val main = code(File(srcRoot(), "MainActivity.kt").readText())
        assertTrue(main.contains("AppShortcuts.EXTRA"))
        assertTrue(main.contains("AppShortcuts.requested"))
        val home = code(File(srcRoot(), "ui/jobs/JobsListScreen.kt").readText())
        val start = home.indexOf("AppShortcuts.offered(")
        val end = home.indexOf("val tourScope")
        assertTrue("shortcut block not found", start in 0 until end)
        val block = home.substring(start, end)
        assertTrue(block.contains("AppShortcuts.resolve("))
        assertTrue(block.contains("AppShortcuts.publish("))
        assertTrue(block.contains("requested.value = null"))
        assertTrue("a shortcut must never start a shift", !Regex("(?i)clockIn\\(|startShift|startClock").containsMatchIn(block))
    }

    @Test
    fun `labels in every language, icons on disk`() {
        val names = listOf("shortcut_new_job", "shortcut_new_job_long", "shortcut_clock_in", "shortcut_clock_in_long", "shortcut_today", "shortcut_today_long")
        listOf("values", "values-es", "values-fr").forEach { dir ->
            val xml = File(resRoot(), "$dir/strings_shortcuts.xml").readText()
            names.forEach { n -> assertTrue("$dir lacks $n", xml.contains("name=\"$n\"")) }
            // Launchers cut a short label at about 10 characters.
            Regex("name=\"shortcut_(new_job|clock_in|today)\">([^<]*)<").findAll(xml).forEach { m ->
                assertTrue("$dir ${m.groupValues[1]} too long: ${m.groupValues[2]}", m.groupValues[2].length <= 12)
            }
        }
        listOf("ic_shortcut_new_job", "ic_shortcut_clock_in", "ic_shortcut_today").forEach {
            assertTrue(it, File(resRoot(), "drawable/$it.xml").isFile)
        }
    }
}
