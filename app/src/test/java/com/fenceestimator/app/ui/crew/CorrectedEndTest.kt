package com.fenceestimator.app.ui.crew

import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.components.DayText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.Locale

/**
 * The review dialog asks for times without a day. The finish went on the day of
 * the recorded finish, so the one shift the dialog says it is for, a clock left
 * running overnight, could not be put right on the phone.
 */
class CorrectedEndTest {

    /** December 2026; the 14th is a Monday. Seconds on purpose. */
    private fun at(day: Int, hour: Int, minute: Int = 0, second: Int = 0): Long =
        Calendar.getInstance().apply {
            clear()
            set(2026, Calendar.DECEMBER, day, hour, minute, second)
        }.timeInMillis

    private fun shift(start: Long, end: Long?) = TimeEntry(jobId = 1, employeeId = 7, startedAt = start, endedAt = end)

    private val forgotten = shift(at(14, 7, 0, 12), at(15, 8, 0, 41))

    @Test
    fun `a clock left running overnight is corrected to the day it started`() {
        val end = correctedEnd(forgotten, at(14, 7), "15:30")
        assertEquals(at(14, 15, 30), end)
        assertTrue(shiftTimesMoved(forgotten, at(14, 7), end))
    }

    @Test
    fun `an untouched overnight shift keeps its own finish and is no correction`() {
        val end = correctedEnd(forgotten, at(14, 7), "08:00")
        assertEquals(at(15, 8), end)
        assertFalse(shiftTimesMoved(forgotten, at(14, 7), end))
    }

    @Test
    fun `a night shift still ends the next morning`() {
        val night = shift(at(14, 22), at(15, 6))
        assertEquals(at(15, 5, 30), correctedEnd(night, at(14, 22), "05:30"))
        assertEquals("ended early, before midnight", at(14, 23, 45), correctedEnd(night, at(14, 22), "23:45"))
        val endedTooSoon = shift(at(14, 22), at(14, 23, 50))
        assertEquals("clocked out before midnight, worked past it", at(15, 2), correctedEnd(endedTooSoon, at(14, 22), "02:00"))
    }

    @Test
    fun `an ordinary day behaves as it did`() {
        val day = shift(at(14, 7), at(14, 16))
        assertEquals(at(14, 15, 30), correctedEnd(day, at(14, 7), "15:30"))
        assertEquals(at(14, 17), correctedEnd(day, at(14, 7), "17:00"))
    }

    @Test
    fun `a finish typed before the start is refused, not turned into 23 hours`() {
        assertNull(correctedEnd(shift(at(14, 7), at(14, 16)), at(14, 7), "06:00"))
    }

    @Test
    fun `what is not a time is not a finish`() {
        for (text in listOf("", "15", "25:00", "15:60", "15:30:00", "abc", "-1:30")) {
            assertNull(text, correctedEnd(forgotten, at(14, 7), text))
        }
        assertNull("still running", correctedEnd(shift(at(14, 7), null), at(14, 7), "15:30"))
    }

    @Test
    fun `the card says the day when the shift ended on another one`() {
        val day = DayText.SHORT.format(Locale.US)
        assertEquals(
            "Mon, Dec 14  7:00 AM - Tue, Dec 15  8:00 AM",
            shiftTimesText(forgotten.startedAt, forgotten.endedAt, day)
        )
        assertEquals("Mon, Dec 14  7:00 AM - 3:30 PM", shiftTimesText(at(14, 7), at(14, 15, 30), day))
        assertEquals("Mon, Dec 14  7:00 AM - still running", shiftTimesText(at(14, 7), null, day, "still running"))
    }
}
