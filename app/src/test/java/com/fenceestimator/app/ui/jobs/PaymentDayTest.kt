package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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

    private fun noon(y: Int, m: Int, d: Int) =
        Calendar.getInstance(zone).apply { clear(); set(y, m - 1, d, 12, 0) }.timeInMillis

    private fun parse(text: String) = PaymentDay.parse(text, now, zone)

    /** The office's rule (dashboard.html handPaymentOf): today is now, another day is its noon. */
    @Test fun `today is filed now, an earlier day at its noon`() {
        assertEquals(now, parse("2026-12-20"))
        assertEquals(now, parse("  2026-12-20 "))
        assertEquals(noon(2026, 3, 5), parse("2026-3-5"))
        assertEquals(noon(2026, 12, 19), parse("2026-12-19"))
    }

    /**
     * Local midnight on the 1st is still the evening of the 31st one zone to
     * the west, so the office filed the payment in the month before. Noon is
     * the same day from Hawaii to the Atlantic coast.
     */
    @Test fun `an earlier day is the same day in the zones around it`() {
        val filed = parse("2026-12-01")!!
        listOf("Pacific/Honolulu", "America/Los_Angeles", "America/New_York", "America/Halifax").forEach { id ->
            val there = Calendar.getInstance(TimeZone.getTimeZone(id)).apply { timeInMillis = filed }
            assertEquals(id, Calendar.DECEMBER, there.get(Calendar.MONTH))
            assertEquals(id, 1, there.get(Calendar.DAY_OF_MONTH))
        }
    }

    /**
     * A day that has not come: "collected this month" takes everything from the
     * 1st on, so a payment dated next year counted in every month until then.
     */
    @Test fun `a day after today is refused, and the box can say why`() {
        assertNull(parse("2026-12-21"))
        assertNull(parse("2027-01-02"))
        assertNull(parse("2027-12-20"))
        assertTrue(PaymentDay.notYet("2026-12-21", now, zone))
        assertTrue(PaymentDay.notYet("2027-12-20", now, zone))
        assertFalse(PaymentDay.notYet("2026-12-20", now, zone))
        assertFalse(PaymentDay.notYet("2026-12-19", now, zone))
        assertFalse("a wrong shape is not 'not yet'", PaymentDay.notYet("12-21-2026", now, zone))
        assertFalse(PaymentDay.notYet("2027-02-30", now, zone))
    }

    /** Just after midnight, today is still today: now, not a noon that has not come. */
    @Test fun `today just after midnight is filed now`() {
        val early = Calendar.getInstance(zone).apply { clear(); set(2026, Calendar.DECEMBER, 20, 0, 5) }.timeInMillis
        assertEquals(early, PaymentDay.parse("2026-12-20", early, zone))
        assertEquals(noon(2026, 12, 19), PaymentDay.parse("2026-12-19", early, zone))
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
        assertEquals(noon(2000, 1, 1), parse("2000-01-01"))
        assertNull(parse("2028-01-01"))
    }

    @Test fun `today's text reads back as today`() {
        assertEquals("2026-12-20", PaymentDay.today(now, zone))
        assertEquals(now, parse(PaymentDay.today(now, zone)))
    }

    @Test fun `a day not yet come has its own words in every language`() {
        val res = File("src/main/res")
        listOf("values", "values-es", "values-fr").forEach { dir ->
            assertTrue(dir, "name=\"jd_date_not_yet\"" in File(res, "$dir/strings.xml").readText())
        }
        val src = File("src/main/java/com/fenceestimator/app/ui/jobs/JobDetailMoneySections.kt").readText()
        val dialog = src.substringAfter("internal fun RecordPaymentControl(").substringBefore("\n}\n")
        assertTrue("the box says 'not yet' for a coming day", dialog.contains("PaymentDay.notYet(dateText)"))
    }

    @Test fun `the dialog reads its date through PaymentDay`() {
        val src = File("src/main/java/com/fenceestimator/app/ui/jobs/JobDetailMoneySections.kt").readText()
        val dialog = src.substringAfter("internal fun RecordPaymentControl(").substringBefore("\n}\n")
        assertFalse("no lenient SimpleDateFormat left in Record Payment", dialog.contains("SimpleDateFormat"))
        assertEquals(1, Regex("""PaymentDay\.parse\(dateText\)""").findAll(dialog).count())
        // Both ways of adding (plain, and "add anyway" over the balance) read
        // the box again at the press, so today is filed at that moment.
        assertEquals(2, Regex("""receivedAt = readDate\(\) \?: parsedDate""").findAll(dialog).count())
        assertFalse(dialog.contains("receivedAt = parsedDate"))
    }
}
