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
 */
internal object PaymentDay {
    private const val FIRST_YEAR = 2000

    fun parse(
        text: String,
        now: Long = System.currentTimeMillis(),
        zone: TimeZone = TimeZone.getDefault(),
    ): Long? {
        val typed = text.trim()
        if (!Regex("""\d{4}-\d{1,2}-\d{1,2}""").matches(typed)) return null
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            isLenient = false
            timeZone = zone
        }
        val at = ParsePosition(0)
        val day = format.parse(typed, at) ?: return null
        if (at.index != typed.length) return null
        val year = Calendar.getInstance(zone).apply { time = day }.get(Calendar.YEAR)
        val thisYear = Calendar.getInstance(zone).apply { timeInMillis = now }.get(Calendar.YEAR)
        // Next year is allowed: a cheque dated 2 January typed on 31 December.
        if (year < FIRST_YEAR || year > thisYear + 1) return null
        return day.time
    }

    /** Today, written the way [parse] reads it back. */
    fun today(now: Long = System.currentTimeMillis(), zone: TimeZone = TimeZone.getDefault()): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = zone }.format(java.util.Date(now))
}
