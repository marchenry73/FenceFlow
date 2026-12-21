package com.fenceestimator.app.ui.jobs

import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * The "Date received" box on Record Payment, read back into a moment.
 *
 * It was a lenient `SimpleDateFormat("yyyy-MM-dd")`, which takes "12-20-2026"
 * (the way most people here write a date) as year 12, month 20, day 2026 and
 * hands back a real moment nineteen centuries ago. The paid total was right,
 * but "collected this month", the weekly summary and the duplicate warning
 * all go by this date, and none of them saw the money. Now the whole box must
 * be a real year-month-day, and the year a sane one; anything else is null,
 * which turns the box red and keeps the Add button dead.
 *
 * The office's rules for the same box (dashboard.html handPaymentOf), so one
 * payment lands on one day whichever side wrote it down:
 *  - today is NOW, another day is its NOON. Midnight here is still yesterday
 *    evening for an office one time zone west, which moved a payment typed on
 *    the 1st into the month before.
 *  - a day that has not come yet is refused ([notYet]). "2027-01-05" typed in
 *    January 2026 counted as collected this month, every month for a year:
 *    the month totals take everything from the 1st on.
 */
internal object PaymentDay {
    private const val FIRST_YEAR = 2000

    /** The moment to file the payment at, or null when the box cannot be used. */
    fun parse(
        text: String,
        now: Long = System.currentTimeMillis(),
        zone: TimeZone = TimeZone.getDefault(),
    ): Long? {
        val midnight = dayStart(text, zone) ?: return null
        if (midnight > now) return null
        val day = Calendar.getInstance(zone).apply { timeInMillis = midnight }
        val today = Calendar.getInstance(zone).apply { timeInMillis = now }
        val isToday = day.get(Calendar.YEAR) == today.get(Calendar.YEAR) &&
            day.get(Calendar.DAY_OF_YEAR) == today.get(Calendar.DAY_OF_YEAR)
        if (isToday) return now
        return day.apply { set(Calendar.HOUR_OF_DAY, 12) }.timeInMillis
    }

    /** A real day, but one after today: the box says so instead of "wrong format". */
    fun notYet(
        text: String,
        now: Long = System.currentTimeMillis(),
        zone: TimeZone = TimeZone.getDefault(),
    ): Boolean = dayStart(text, zone)?.let { it > now } == true

    /** The typed day's local midnight; null unless the whole box is a real day in a sane year. */
    private fun dayStart(text: String, zone: TimeZone): Long? {
        val typed = text.trim()
        if (!Regex("""[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}""").matches(typed)) return null
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            isLenient = false
            timeZone = zone
        }
        val at = ParsePosition(0)
        val day = format.parse(typed, at) ?: return null
        if (at.index != typed.length) return null
        val year = Calendar.getInstance(zone).apply { time = day }.get(Calendar.YEAR)
        if (year < FIRST_YEAR) return null
        return day.time
    }

    /** Today, written the way [parse] reads it back. */
    fun today(now: Long = System.currentTimeMillis(), zone: TimeZone = TimeZone.getDefault()): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = zone }.format(java.util.Date(now))
}
