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

    @Test
    fun `a moment carries its own hour here`() {
        assertEquals("2026-12-19 21:05", momentHere("2026-12-20T02:05:00+00:00", florida))
        assertEquals("soon", momentHere("soon", florida))
    }

    @Test
    fun `a company made although the answer was lost is found, and only that one`() {
        fun co(id: String, name: String) = com.fenceestimator.app.cloud.AdminRepository.Company(id = id, name = name)
        val made = { after: List<com.fenceestimator.app.cloud.AdminRepository.Company> ->
            com.fenceestimator.app.cloud.AdminRepository.madeAnyway(setOf("a"), after, " Ridge ")?.id
        }
        assertEquals("b", made(listOf(co("a", "Ridge"), co("b", "Ridge"))))
        assertEquals("an older one of the same name is not it", null, made(listOf(co("a", "Ridge"), co("c", "Other"))))
    }
}
