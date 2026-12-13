package com.fenceestimator.app.ui.admin

import com.fenceestimator.app.cloud.AdminRepository
import com.fenceestimator.app.cloud.AdminRepository.Company
import com.fenceestimator.app.cloud.AdminRepository.Drift
import com.fenceestimator.app.cloud.AdminRepository.ErrorGroup
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant

class AdminAttentionTest {
    private val now = Instant.parse("2026-12-13T12:00:00Z")
    private fun at(days: Long) = now.plus(Duration.ofDays(days)).toString()
    private fun company(id: String, status: String, trial: Long? = null) = Company(
        id = id, name = id, subscriptionStatus = status, joinedAt = at(-90),
        trialEndsAt = trial?.let(::at), activePeople30d = 1, jobs30d = 1,
    )

    private fun needs(
        companies: List<Company>,
        errors: List<ErrorGroup>? = emptyList(),
        drift: List<Drift>? = emptyList(),
        newest: String? = "1.2",
    ) = adminNeeds(companies, errors, drift, newest, "own", setOf("test"), now)

    @Test
    fun `everything that needs doing is listed, worst first`() {
        val got = needs(
            listOf(
                company("quiet", "active").copy(activePeople30d = 0, jobs30d = 0),
                company("waiting", "pending").copy(joinedAt = null, invitedAt = at(-5)),
                company("ending", "trialing", 3),
                company("over", "trialing", -1),
                company("late", "past_due"),
            )
        )
        assertEquals(listOf("late", "over", "ending", "waiting", "quiet"), got.map { it.title })
        assertEquals(listOf(true, true, false, false, false), got.map { it.urgent })
    }

    @Test
    fun `healthy, new, suspended, test and own companies are left alone`() {
        assertTrue(
            needs(
                listOf(
                    company("fine", "active"),
                    company("long", "trialing", 20),
                    company("today", "pending").copy(joinedAt = null, invitedAt = at(0)),
                    company("off", "past_due").copy(suspended = true),
                    company("test", "past_due"),
                    company("own", "past_due"),
                )
            ).isEmpty()
        )
    }

    @Test
    fun `a failed read is a line, never silence`() {
        assertEquals(listOf("Errors", "Pricing drift"), needs(emptyList(), null, null).map { it.title })
    }

    @Test
    fun `only unhandled errors the current build still has are counted`() {
        val live = ErrorGroup(latestVersion = "1.2")
        val old = ErrorGroup(latestVersion = "1.1")
        val handled = live.copy(anyUnseen = false)
        val office = ErrorGroup(latestVersion = "office")
        assertTrue(needs(emptyList(), listOf(old, handled)).isEmpty())
        assertTrue(needs(emptyList(), listOf(live, office, old)).single().why.startsWith("2 "))
        assertTrue(needs(emptyList(), listOf(old), newest = null).single().why.startsWith("1 "))
    }

    @Test
    fun `drift somebody has looked at no longer counts`() {
        val drift = listOf(Drift(seenAt = at(-1)), Drift())
        assertTrue(needs(emptyList(), drift = drift).single().why.startsWith("1 "))
    }

    @Test
    fun `a release scheduled for later is not the current version`() {
        val today = AdminRepository.Release(versionCode = 1350, versionName = "1.1350")
        val later = AdminRepository.Release(versionCode = 1400, versionName = "1.1400", availableFrom = at(1))
        assertEquals("1.1350", currentVersion(listOf(today, later), now))
        fun seenOn(v: String) = adminErrorIsLive(ErrorGroup(message = "x", anyUnseen = true, latestVersion = v), "1.1350")
        assertEquals(listOf(false, true, true), listOf("1.1349", "1.1350", "1.1374").map(::seenOn))
    }

    @Test
    fun `not knowing which companies are practice is said`() {
        val got = adminNeeds(listOf(company("late", "past_due")), emptyList(), emptyList(), "1.2", "own", null, now)
        assertEquals(listOf("late", "Practice companies"), got.map { it.title })
    }

    @Test
    fun `a paying or late customer is never offered a trial`() {
        assertEquals(
            listOf(false, false, true, true),
            listOf("active", "past_due", "trialing", "pending").map { company("c", it).canExtendTrial() }
        )
    }

    @Test
    fun `an invitation goes to the contact address, then the billing one`() {
        val c = company("c", "pending")
        assertEquals("a@x.test", c.copy(email = "a@x.test", billingEmail = "b@x.test").inviteAddress())
        assertEquals("b@x.test", c.copy(email = "", billingEmail = "b@x.test").inviteAddress())
        assertEquals("", c.copy(email = "", billingEmail = null).inviteAddress())
    }
}
