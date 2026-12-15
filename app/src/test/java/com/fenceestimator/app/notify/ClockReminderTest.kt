package com.fenceestimator.app.notify

import com.fenceestimator.app.data.TimeEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The alert for a shift somebody forgot to end. The alert itself has not been seen on a phone. */
class ClockReminderTest {

    private val hour = 3_600_000L
    private val now = 1_800_000_000_000L
    private val today = 20_000L
    private fun shift(id: Long, hoursAgo: Double, endedAt: Long? = null) =
        TimeEntry(id = id, jobId = 1, startedAt = now - (hoursAgo * hour).toLong(), endedAt = endedAt)

    private fun due(vararg shifts: TimeEntry, atHour: Int = 18, told: Map<Long, Long> = emptyMap()) =
        forgottenClocks(shifts.toList(), now, atHour, today) { told[it] ?: Long.MIN_VALUE }.map { it.id }

    @Test
    fun `an ordinary day is left alone, ten hours are mentioned`() {
        assertEquals(listOf(2L, 3L), due(shift(1, 9.9), shift(2, 10.0), shift(3, 26.0)))
    }

    @Test
    fun `a shift that has ended, or a clock set wrong, is not`() {
        assertEquals(emptyList<Long>(), due(shift(1, 12.0, endedAt = now), shift(2, -3.0)))
    }

    @Test
    fun `once a day for each shift, and again the next morning`() {
        assertEquals(listOf(2L), due(shift(1, 12.0), shift(2, 12.0), told = mapOf(1L to today)))
        assertEquals(listOf(1L), due(shift(1, 22.0), atHour = 6, told = mapOf(1L to today - 1)))
    }

    @Test
    fun `nobody is woken`() {
        assertEquals((6..21).toList(), (0..23).filter { due(shift(1, 12.0), atHour = it).isNotEmpty() })
    }

    @Test
    fun `it runs with the app closed and without a signal, and both checks can run at once`() {
        val service = file("java/com/fenceestimator/app/notify/BackgroundAlerts.kt")
        assertTrue(service.contains("scheduleOne(context, CLOCK_JOB_ID, JobInfo.NETWORK_TYPE_NONE)"))
        assertTrue(service.contains("scheduleOne(context, JOB_ID, JobInfo.NETWORK_TYPE_ANY)"))
        assertTrue(service.contains("running.remove(params.jobId)?.cancel()"))
        assertTrue(service.indexOf("if (!app.started) return false") in 0 until service.indexOf("app.clockReminder"))
        assertTrue(file("java/com/fenceestimator/app/FenceEstimatorApp.kt").contains("clockReminder.start()"))
    }

    @Test
    fun `the words are there in all three languages, with the same gaps`() {
        val keys = Regex("<string name=\"([^\"]+)\">(.*)</string>")
        fun words(dir: String) = keys.findAll(file("res/$dir/strings_clock_reminder.xml"))
            .associate { it.groupValues[1] to Regex("%\\d\\\$s").findAll(it.groupValues[2]).map { g -> g.value }.toSet() }
        val en = words("values")
        assertEquals(3, en.size)
        assertEquals(en, words("values-es"))
        assertEquals(en, words("values-fr"))
    }

    private fun file(rel: String) =
        listOf(File("src/main/$rel"), File("app/src/main/$rel")).first { it.isFile }.readText()
}
