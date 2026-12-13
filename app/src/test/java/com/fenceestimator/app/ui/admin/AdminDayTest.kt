package com.fenceestimator.app.ui.admin

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Test

class AdminDayTest {
    private val florida = ZoneId.of("America/New_York")

    @Test
    fun `nine in the evening is still today`() {
        assertEquals("2026-12-19", dayHere("2026-12-20T02:00:00+00:00", florida))
        assertEquals("2026-12-19", dayHere("2026-12-20 02:00:00.123456+00", florida))
        assertEquals("2026-12-20", dayHere("2026-12-20T15:30:00Z", florida))
    }

    @Test
    fun `something that is not a time is shown as it was`() {
        assertEquals("soon", dayHere("soon", florida))
    }
}
