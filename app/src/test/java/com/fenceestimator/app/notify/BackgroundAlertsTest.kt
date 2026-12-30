package com.fenceestimator.app.notify

import com.fenceestimator.app.cloud.SyncState
import com.fenceestimator.app.cloud.UnsyncedReason
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.estimate.JobSchedule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.util.Calendar

/** The late-job alert and the Monday digest, which only ran while the app was open. */
class BackgroundAlertsTest {

    private fun at(day: Int, hour: Int): Long = Calendar.getInstance().apply {
        set(2026, Calendar.AUGUST, day, hour, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    private fun job(hours: Double) = Job(
        status = JobStatus.ACCEPTED, estimatedDurationHours = hours, scheduledDate = JobSchedule.startOfDay(at(20, 0))
    )

    @Test
    fun `a one-day job is late the same afternoon`() {
        assertNull(overdueSince(job(8.0), at(20, 15), 8.0))
        assertEquals(at(20, 16), overdueSince(job(8.0), at(20, 17), 8.0))
    }

    @Test
    fun `a job of several days is not late before its last day is over`() {
        // Twenty hours at eight a day is three days. It rang at four in the morning of the second.
        assertNull(overdueSince(job(20.0), at(21, 9), 8.0))
        assertNull(overdueSince(job(20.0), at(22, 11), 8.0))
        assertEquals(at(22, 12), overdueSince(job(20.0), at(22, 13), 8.0))
    }

    @Test
    fun `only work somebody agreed to, and has not finished, can be late`() {
        val later = at(30, 9)
        assertNotNull(overdueSince(job(8.0), later, 8.0))
        assertNull(overdueSince(job(8.0).copy(status = JobStatus.DRAFT), later, 8.0))
        assertNull(overdueSince(job(8.0).copy(status = JobStatus.COMPLETED), later, 8.0))
        assertNull(overdueSince(job(8.0).copy(cancelledAt = 1L), later, 8.0))
        assertNull(overdueSince(job(8.0).copy(scheduledDate = null), later, 8.0))
    }

    @Test
    fun `an American evening is still the same day`() {
        val zone = ZoneId.of("America/New_York")
        val five = Instant.parse("2026-08-20T21:00:00Z").toEpochMilli() // 5 pm
        val nine = Instant.parse("2026-08-21T01:00:00Z").toEpochMilli() // 9 pm
        assertEquals(localDay(five, zone), localDay(nine, zone))
        // Planted: counted from London's midnight, it rang a second time that evening.
        assertFalse(five / 86_400_000L == nine / 86_400_000L)
    }

    @Test
    fun `the Monday digest counts whole weeks when the clocks change`() {
        val before = java.util.TimeZone.getDefault()
        try {
            java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("America/New_York"))
            fun midnight(year: Int, month: Int, day: Int) = Calendar.getInstance().apply {
                clear(); set(year, month, day)
            }.timeInMillis
            // Back on 1 November 2026, forward on 14 March 2027.
            assertEquals(
                midnight(2026, Calendar.OCTOBER, 26) to midnight(2026, Calendar.NOVEMBER, 9),
                weeksBeside(midnight(2026, Calendar.NOVEMBER, 2))
            )
            assertEquals(
                midnight(2027, Calendar.MARCH, 1) to midnight(2027, Calendar.MARCH, 15),
                weeksBeside(midnight(2027, Calendar.MARCH, 8))
            )
        } finally {
            java.util.TimeZone.setDefault(before)
        }
    }

    @Test
    fun `nothing rings at night on its own`() {
        assertEquals((7..19).toList(), (0..23).filter(::isDaytime))
    }

    @Test
    fun `a sync that left the jobs alone does not count as fresh`() {
        assertTrue(broughtJobsDown(SyncState()))
        assertTrue(broughtJobsDown(SyncState(unsyncedReason = UnsyncedReason.RECORDS_HELD_BACK)))
        assertFalse(broughtJobsDown(SyncState(unsyncedReason = UnsyncedReason.ACCESS_NOT_CONFIRMED)))
        assertFalse(broughtJobsDown(SyncState(unsyncedReason = UnsyncedReason.RECORDS_HELD_BACK_AND_ACCESS_NOT_CONFIRMED)))
    }

    @Test
    fun `alerts due together share one fetch, and a quote waiting to go is sent first`() = kotlinx.coroutines.runBlocking {
        var clock = 1_000_000L
        var fetches = 0
        val shared = SharedAnswer(goodForMs = 180_000L, now = { clock })
        suspend fun ask(who: String, answer: Boolean) = shared.ask(who) { fetches++; clock += 90_000L; answer }
        // No signal: the first waits its 90 seconds, the other two do not wait again.
        repeat(3) { assertFalse(ask("pat", false)) }
        assertEquals(1, fetches)
        // Another login is another question, and so is the next hour.
        assertTrue(ask("sam", true))
        assertTrue(ask("sam", false))
        clock += 180_000L
        assertFalse(ask("sam", false))
        assertEquals(3, fetches)
        // One that was cut off leaves no answer behind.
        clock += 180_000L
        runCatching { shared.ask("sam") { error("stopped") } }
        assertTrue(ask("sam", true))

        val service = file("java/com/fenceestimator/app/notify/BackgroundAlerts.kt")
        assertTrue(service.indexOf("app.quoteOutbox.checkOnce()") in 0 until service.indexOf("app.overdueWatcher.checkOnce()"))
    }

    @Test
    fun `the check is declared, scheduled, and never touches the database before the app has started`() {
        val manifest = file("AndroidManifest.xml")
        assertTrue(manifest.contains("android.permission.RECEIVE_BOOT_COMPLETED"))
        assertTrue(Regex("AlertCheckService\"\\s+android:permission=\"android.permission.BIND_JOB_SERVICE\"").containsMatchIn(manifest))
        assertTrue(file("java/com/fenceestimator/app/FenceEstimatorApp.kt").contains("AlertCheckService.schedule(this)"))
        val service = file("java/com/fenceestimator/app/notify/BackgroundAlerts.kt")
        assertTrue(service.indexOf("if (!app.started) return false") in 0 until service.indexOf("app.overdueWatcher"))
        // The digest named last week's takings off a session that had not said who was holding the phone.
        assertTrue(file("java/com/fenceestimator/app/notify/WeeklySummary.kt").contains("val canSeeMoney = who.canSeeMoney"))
    }

    private fun file(rel: String) =
        listOf(File("src/main/$rel"), File("app/src/main/$rel")).first { it.isFile }.readText()
}
