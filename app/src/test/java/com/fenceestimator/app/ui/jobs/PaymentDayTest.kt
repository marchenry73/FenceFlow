package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.util.Calendar
import java.util.TimeZone

/**
 * Record Payment's "Date received" box. A lenient parse read "12-20-2026" as
 * year 12 and filed the money nineteen centuries ago: the paid total was right,
 * "collected this month", the weekly summary and the duplicate warning all
 * missed it. Now only a whole, real year-month-day in a sane year is read.
 */
class PaymentDayTest {
    private val zone = TimeZone.getTimeZone("America/Chicago")
    private val now = Calendar.getInstance(zone).apply { clear(); set(2026, Calendar.DECEMBER, 20, 15, 0) }.timeInMillis

    private fun day(y: Int, m: Int, d: Int) =
        Calendar.getInstance(zone).apply { clear(); set(y, m - 1, d) }.timeInMillis

    private fun parse(text: String) = PaymentDay.parse(text, now, zone)

    @Test fun `a real day is read as that day's local midnight`() {
        assertEquals(day(2026, 12, 20), parse("2026-12-20"))
        assertEquals(day(2026, 3, 5), parse("2026-3-5"))
        assertEquals(day(2026, 12, 20), parse("  2026-12-20 "))
    }

    @Test fun `the American order is refused, not read as year 12`() {
        assertNull(parse("12-20-2026"))
        assertNull(parse("20-12-2026"))
        assertNull(parse("12/20/2026"))
    }

    @Test fun `a day that does not exist is refused, not rolled over`() {
        assertNull(parse("2026-02-30"))
        assertNull(parse("2026-13-01"))
        assertNull(parse("2026-00-10"))
    }

    @Test fun `trailing words and half a date are refused`() {
        assertNull(parse("2026-12-20x"))
        assertNull(parse("2026-12-20 noon"))
        assertNull(parse("2026-12"))
        assertNull(parse(""))
    }

    @Test fun `only a sane year`() {
        assertNull(parse("0012-12-20"))
        assertNull(parse("1999-12-31"))
        assertEquals(day(2000, 1, 1), parse("2000-01-01"))
        assertEquals(day(2027, 1, 2), parse("2027-01-02"))
        assertNull(parse("2028-01-01"))
    }

    @Test fun `today's text reads back as today`() {
        assertEquals("2026-12-20", PaymentDay.today(now, zone))
        assertEquals(day(2026, 12, 20), parse(PaymentDay.today(now, zone)))
    }

    @Test fun `the dialog reads its date through PaymentDay`() {
        val src = File("src/main/java/com/fenceestimator/app/ui/jobs/JobDetailMoneySections.kt").readText()
        val dialog = src.substringAfter("internal fun RecordPaymentControl(").substringBefore("\n}\n")
        assertFalse("no lenient SimpleDateFormat left in Record Payment", dialog.contains("SimpleDateFormat"))
        assertEquals(1, Regex("""PaymentDay\.parse\(dateText\)""").findAll(dialog).count())
    }
}
