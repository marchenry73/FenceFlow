package com.fenceestimator.app.ui.mail

import com.fenceestimator.app.cloud.MailApi
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import java.util.Calendar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MailGateTest {
    private val owner = SessionState(signedIn = true, companyId = "c", role = UserRole.OWNER, accessKnown = true)
    private val unasked = MailApi.Access()

    @Test
    fun `crew, the signed out and the refused are never shown email`() {
        assertTrue(mayUseMail(owner, unasked))
        assertTrue(mayUseMail(owner, MailApi.Access("me", allowed = true)))
        assertFalse(mayUseMail(owner, MailApi.Access("me", allowed = false)))
        assertFalse(mayUseMail(owner.copy(role = UserRole.CREW), MailApi.Access("me", allowed = true)))
        assertFalse(mayUseMail(owner.copy(signedIn = false), unasked))
        assertFalse(mayUseMail(owner.copy(companyId = null), unasked))
        assertFalse("not before the phone knows who this is", mayUseMail(owner.copy(accessKnown = false), unasked))
    }

    @Test
    fun `Monday is always the next one`() {
        assertEquals(1, daysToMonday(Calendar.SUNDAY))
        assertEquals(7, daysToMonday(Calendar.MONDAY))
        assertEquals(6, daysToMonday(Calendar.TUESDAY))
        assertEquals(2, daysToMonday(Calendar.SATURDAY))
    }
}
