package com.fenceestimator.app.ui.components

import com.fenceestimator.app.R
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Job
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** A day is written in the language of the words around it. */
class DayTextTest {

    private val day = Calendar.getInstance().apply { clear(); set(2026, Calendar.DECEMBER, 15) }.timeInMillis

    private fun said(style: DayText, language: AppLanguage) =
        style.format(Locale.forLanguageTag(language.tag)).format(Date(day))

    @Test
    fun `english is as it was`() {
        assertEquals("Tuesday, December 15", said(DayText.LONG, AppLanguage.ENGLISH))
        assertEquals("Tue, Dec 15", said(DayText.SHORT, AppLanguage.ENGLISH))
        assertEquals("Tue, Dec 15, 2026", said(DayText.SHORT_YEAR, AppLanguage.ENGLISH))
        assertEquals("Dec 15, 2026", said(DayText.DATE, AppLanguage.ENGLISH))
        assertEquals("December 2026", said(DayText.MONTH, AppLanguage.ENGLISH))
    }

    @Test
    fun `spanish and french put the day first, in their own words`() {
        assertEquals("martes 15 de diciembre", said(DayText.LONG, AppLanguage.SPANISH))
        assertEquals("mardi 15 décembre", said(DayText.LONG, AppLanguage.FRENCH))
        assertEquals("diciembre de 2026", said(DayText.MONTH, AppLanguage.SPANISH))
        assertEquals("décembre 2026", said(DayText.MONTH, AppLanguage.FRENCH))
    }

    @Test
    fun `a customer's update names the day in the language of the update`() {
        val message = ProjectStatus.asMessage(
            Job(customerName = "Ana", scheduledDate = day), jobComplete = false, businessName = "Acme",
            locale = Locale.forLanguageTag("es")
        ) { res, args -> if (res == R.string.eng2_update_scheduled_for) "programada para el ${args[0]}." else "$res" }
        assertTrue(message, message.contains("programada para el martes 15 de diciembre."))
        assertFalse(message, message.contains("Tuesday"))
    }
}
