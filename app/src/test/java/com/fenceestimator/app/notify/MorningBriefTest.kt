package com.fenceestimator.app.notify

import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.settings.mayHaveMorningBrief
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar

/** The owner's morning summary. The notification itself has not been seen on a phone. */
class MorningBriefTest {

    private val now = Calendar.getInstance().apply {
        set(2026, Calendar.AUGUST, 20, 7, 30, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    private val today = JobSchedule.startOfDay(now)
    private fun daysAgo(n: Int) = JobSchedule.addDays(now, -n)

    private fun booked(id: Long, at: Long, hours: Double = 8.0, status: JobStatus = JobStatus.ACCEPTED) =
        Job(id = id, status = status, scheduledDate = at, estimatedDurationHours = hours, updatedAt = now)

    private fun sent(id: Long, sentAt: Long?, touched: Long = now) =
        Job(id = id, status = JobStatus.SENT, quoteSentAt = sentAt, updatedAt = touched)

    private fun brief(vararg jobs: Job, owed: Double = 0.0) = MorningBrief.briefOf(jobs.toList(), now, 8.0, owed)

    @Test
    fun `today's agreed work, a job on its second day included, earliest first`() {
        val hour = 3_600_000L
        val b = brief(
            booked(1, today + 10 * hour), booked(2, today + 8 * hour),
            booked(3, JobSchedule.addDays(today, -1), hours = 16.0), // day two of two
            booked(4, JobSchedule.addDays(today, -1)), // was yesterday
            booked(5, JobSchedule.addDays(today, 1)),
            booked(6, today, status = JobStatus.COMPLETED),
            booked(7, today, status = JobStatus.DRAFT), // nobody agreed to it
            booked(8, today).copy(cancelledAt = 1L)
        )!!
        assertEquals(listOf(3L, 2L, 1L), b.jobs.map { it.id })
    }

    @Test
    fun `a quote waits from the day it was sent, not from the last edit`() {
        val b = brief(
            sent(1, daysAgo(3)), sent(2, daysAgo(2)), sent(3, daysAgo(9), touched = now),
            sent(4, null, touched = daysAgo(5)), // sent by an older app, which kept no date
            sent(5, daysAgo(9)).copy(cancelledAt = 1L), sent(6, daysAgo(9)).copy(status = JobStatus.DECLINED)
        )!!
        assertEquals(3, b.waiting)
    }

    @Test
    fun `three options are one quote waiting, and none once she agreed to one of them`() {
        fun option(id: Long, status: JobStatus = JobStatus.SENT) =
            sent(id, daysAgo(5)).copy(status = status, customerName = "Ana Ruiz", address = "12 Elm St")
        // Good, Better and Best, all still out: one customer owes an answer.
        assertEquals(1, brief(option(1), option(2), option(3).copy(customerName = " ana ruiz "))!!.waiting)
        // She approved Better yesterday; Good and Best stay "sent" for good.
        val better = option(2, JobStatus.ACCEPTED).copy(quoteApprovedAt = daysAgo(1))
        assertNull(brief(option(1), better, option(3)))
        // Signed on the phone instead, or agreed by an app that kept no date.
        assertNull(brief(option(1), option(2, JobStatus.ACCEPTED).copy(signedAt = daysAgo(1))))
        assertNull(brief(option(1), option(2, JobStatus.ACCEPTED)))
        // A job of hers agreed BEFORE this quote went out is another fence: this one still waits.
        val lastYear = option(9, JobStatus.COMPLETED).copy(quoteApprovedAt = daysAgo(200))
        assertEquals(1, brief(option(1), lastYear)!!.waiting)
        // A cancelled job answers nothing, and another customer is counted on her own.
        val other = sent(7, daysAgo(4)).copy(customerName = "Bo Chen", address = "3 Oak Ave")
        assertEquals(2, brief(option(1), better.copy(cancelledAt = 1L), other)!!.waiting)
    }

    @Test
    fun `a quote nobody answered in a month stops ringing the phone every morning`() {
        assertNull(brief(sent(1, daysAgo(MorningBrief.STALE_DAYS + 1))))
        assertEquals(1, brief(sent(1, daysAgo(MorningBrief.STALE_DAYS - 1)))!!.waiting)
    }

    @Test
    fun `a morning with nothing to say says nothing, and cents of rounding are not a debt`() {
        assertNull(brief())
        assertNull(brief(sent(1, daysAgo(1)), owed = 0.4))
        assertEquals(250.0, brief(owed = 250.0)!!.owed, 0.001)
    }

    @Test
    fun `once a day, between seven and noon`() {
        assertEquals((7..11).toList(), (0..23).filter { MorningBrief.isDue(it, 100L, 99L) })
        assertFalse("told this morning already", MorningBrief.isDue(8, 100L, 100L))
        assertTrue("never told", MorningBrief.isDue(8, 100L, Long.MIN_VALUE))
    }

    @Test
    fun `for whoever plans the work, never a crew phone or the demo`() {
        fun who(role: UserRole) = SessionState(signedIn = true, role = role, accessKnown = true, resolved = true)
        assertTrue(mayHaveMorningBrief(who(UserRole.OWNER)))
        assertTrue(mayHaveMorningBrief(who(UserRole.FOREMAN)))
        assertFalse(mayHaveMorningBrief(who(UserRole.CREW)))
        assertFalse(mayHaveMorningBrief(SessionState(signedIn = false, guestDemo = true, guestKnown = true, resolved = true)))
    }

    @Test
    fun `off until asked for, money only for who may see it, fresh figures, and with the app closed too`() {
        val src = file("java/com/fenceestimator/app/notify/MorningBrief.kt")
        // Per login since 30 Dec: still off until that person asks.
        assertTrue("!prefs.getBoolean(keyFor(KEY_ON, who.email), false)" in src)
        assertFalse("(KEY_ON, false)" in src)
        assertTrue("if (who.canSeeMoney) owedOnFinished(jobs) else 0.0" in src)
        assertTrue("who.isGuestDemo || !overrunAlertsFor(who)" in src)
        // Fresh even with the app open: said once, it must not be said from last night's copy.
        assertTrue(src.indexOf("timing.mayRing(freshEvenOnScreen = true)") in 0 until src.indexOf("repository.getVisibleJobs()"))
        assertTrue(
            "if (onScreen() && !freshEvenOnScreen) return true" in
                file("java/com/fenceestimator/app/notify/BackgroundAlerts.kt")
        )
        assertTrue("app.morningBrief.checkOnce()" in file("java/com/fenceestimator/app/notify/BackgroundAlerts.kt"))
        assertTrue("morningBrief.start()" in file("java/com/fenceestimator/app/FenceEstimatorApp.kt"))
        for (screen in listOf("SettingsScreen", "PersonalSettingsScreen"))
            assertTrue(screen, "MorningBriefSwitch(session)" in file("java/com/fenceestimator/app/ui/settings/$screen.kt"))
    }

    @Test
    fun `the switch is the login's, not the phone's`() {
        val owner = MorningBrief.keyFor("on", "Pat@Fence.example ")
        assertEquals(owner, MorningBrief.keyFor("on", "pat@fence.example"))
        assertEquals(4, setOf(owner, MorningBrief.keyFor("on", "foreman@fence.example"),
            MorningBrief.keyFor("on", null), MorningBrief.keyFor("told_on", "pat@fence.example")).size)
        assertEquals(MorningBrief.keyFor("on", null), MorningBrief.keyFor("on", ""))
    }

    @Test
    fun `no two kinds of alert share a number, or one takes the other's place on the phone`() {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val ids = root.walkTopDown().filter { it.extension == "kt" }.flatMap { f ->
            Regex("const val \\w*NOTIFICATION_(?:ID|BASE) = ([\\d_]+)").findAll(f.readText())
                .map { it.groupValues[1].replace("_", "") to f.name }
        }.toList()
        assertTrue("$ids", ids.size >= 7)
        assertEquals("$ids", ids.size, ids.map { it.first }.toSet().size)
        // The late-job alerts are 900,000 plus the job's number: a fixed number in there is some job's.
        val base = 900_000
        assertTrue("$ids", ids.any { it.first.toInt() == base })
        assertEquals(emptyList<Any>(), ids.filter { it.first.toInt() in base + 1 until 1_000_000 })
    }

    @Test
    fun `an app silenced in the phone's settings may not post, on any Android`() {
        val src = file("java/com/fenceestimator/app/notify/Notifications.kt").substringAfter("fun hasPermission(")
        assertTrue(src.indexOf("areNotificationsEnabled()) return false") in 0 until src.indexOf("TIRAMISU) return true"))
    }

    @Test
    fun `the words are there in all three languages, with the same gaps`() {
        fun words(dir: String) = Regex("<string name=\"([^\"]+)\">(.*)</string>")
            .findAll(file("res/$dir/strings_morning_brief.xml"))
            .associate { it.groupValues[1] to Regex("%\\d\\$[sd]").findAll(it.groupValues[2]).map { g -> g.value }.sorted().toList() }
        val en = words("values")
        assertEquals(11, en.size)
        assertEquals(en, words("values-es"))
        assertEquals(en, words("values-fr"))
    }

    private fun file(rel: String) =
        listOf(File("src/main/$rel"), File("app/src/main/$rel")).first { it.isFile }.readText()
}
