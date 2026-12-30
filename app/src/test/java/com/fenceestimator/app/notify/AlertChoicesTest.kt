package com.fenceestimator.app.notify

import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException

/** The alert switches in the phone's Settings. Not seen on a phone. */
class AlertChoicesTest {

    /** The one row on the server, with an office key in it. */
    private class Server(vararg start: String) {
        var row = start.toSet()
        var down = false
        val writes = mutableListOf<String>()
        var hold: CompletableDeferred<Unit>? = null
        val choices = AlertChoices(
            read = { if (down) throw IOException("no signal") else row },
            write = { key, mute ->
                hold?.await()
                if (down) throw IOException("no signal")
                writes += (if (mute) "-" else "+") + key
                row = if (mute) row + key else row - key
                row
            }
        )
        val state get() = choices.state.value
    }

    @Test
    fun `a switch is on unless this person turned it off, and turning one off leaves the rest`() = runBlocking {
        val s = Server("stale_quote", "permit_missing")
        assertNull(s.state.muted)
        s.choices.load()
        assertFalse(s.state.isOn("permit_missing"))
        assertTrue(s.state.isOn("job_overdue"))
        s.choices.set("job_overdue", false)
        assertEquals(setOf("stale_quote", "permit_missing", "job_overdue"), s.row)
        s.choices.set("permit_missing", true)
        assertEquals(setOf("stale_quote", "job_overdue"), s.row)
        assertTrue(s.state.isOn("permit_missing"))
        assertTrue(s.state.tapped.isEmpty())
    }

    @Test
    fun `a save that did not land puts the switch back and says so, until the next tap`() = runBlocking {
        val s = Server()
        s.choices.load()
        s.down = true
        s.choices.set("job_overdue", false)
        assertTrue(s.state.isOn("job_overdue"))
        assertTrue(s.state.notSaved)
        s.down = false
        s.choices.set("job_overdue", false)
        assertFalse(s.state.isOn("job_overdue"))
        assertFalse(s.state.notSaved)
    }

    @Test
    fun `a failed save is still said when another switch tapped meanwhile saves`() = runBlocking {
        val s = Server()
        s.choices.load()
        val gate = CompletableDeferred<Unit>()
        s.hold = gate
        s.down = true
        val first = launch(Dispatchers.Unconfined) { s.choices.set("job_overdue", false) }
        val second = launch(Dispatchers.Unconfined) { s.choices.set("no_deposit", false) }
        // The first write is waiting at the gate; it fails, then the signal is back for the second.
        s.hold = CompletableDeferred<Unit>().also { later ->
            launch(Dispatchers.Unconfined) { first.join(); s.down = false; later.complete(Unit) }
        }
        gate.complete(Unit)
        first.join(); second.join()
        assertEquals(setOf("no_deposit"), s.row)
        assertTrue("its switch went back", s.state.isOn("job_overdue"))
        assertTrue("and the screen still says something was not saved", s.state.notSaved)
        s.choices.set("job_overdue", false)
        assertFalse(s.state.notSaved)
    }

    @Test
    fun `choices that cannot be read are not shown as all on`() = runBlocking {
        val s = Server("job_overdue")
        s.down = true
        s.choices.load()
        assertNull(s.state.muted)
        assertTrue(s.state.unread)
        s.down = false
        s.choices.load()
        assertFalse(s.state.unread)
        assertFalse(s.state.isOn("job_overdue"))
    }

    @Test
    fun `quick taps end where the finger ended, and no other switch flickers`() = runBlocking {
        val s = Server()
        s.choices.load()
        val gate = CompletableDeferred<Unit>()
        s.hold = gate
        fun tap(key: String, on: Boolean) = launch(Dispatchers.Unconfined) { s.choices.set(key, on) }
        val taps = listOf(tap("job_overdue", false), tap("no_deposit", false), tap("job_overdue", true), tap("job_overdue", false), tap("job_overdue", true))
        assertTrue(s.state.isOn("job_overdue"))
        assertFalse(s.state.isOn("no_deposit"))
        gate.complete(Unit)
        taps.forEach { it.join() }
        assertEquals(setOf("no_deposit"), s.row)
        assertTrue(s.state.isOn("job_overdue"))
        assertFalse(s.state.isOn("no_deposit"))
        assertTrue(s.state.tapped.isEmpty())
        assertEquals("overtaken taps are not sent", listOf("-job_overdue", "-no_deposit", "+job_overdue"), s.writes)
    }

    @Test
    fun `each person is offered only the alerts that could ring for them`() {
        fun who(role: UserRole, overrides: String = "") = SessionState(
            signedIn = true, companyId = "c", role = role, permissionOverrides = overrides, accessKnown = true, resolved = true
        )
        fun offered(s: SessionState, digest: Boolean = true) = PhoneAlert.forPerson(s, digest)
        assertEquals(PhoneAlert.values().toList(), offered(who(UserRole.OWNER)))
        assertFalse(PhoneAlert.WEEKLY_DIGEST in offered(who(UserRole.OWNER), digest = false))
        val own = listOf(PhoneAlert.JOB_OVERDUE, PhoneAlert.WEEKLY_DIGEST)
        assertEquals(own, offered(who(UserRole.FOREMAN)))
        // The sweep leaves out a manager whose money was taken away.
        assertEquals(own, offered(who(UserRole.MANAGER, "-SEE_MONEY")))
        assertEquals(emptyList<PhoneAlert>(), offered(who(UserRole.CREW), digest = false))
        // Signed out, the demo, or not read yet: no list to keep a choice in.
        assertEquals(emptyList<PhoneAlert>(), offered(SessionState(guestDemo = true, guestKnown = true, resolved = true)))
        assertEquals(emptyList<PhoneAlert>(), offered(SessionState(guestKnown = true, resolved = true)))
        assertEquals(emptyList<PhoneAlert>(), offered(who(UserRole.OWNER).copy(accessKnown = false)))
    }

    @Test
    fun `the keys are the office's, and the pushed ones are exactly what the server sweeps`() {
        val office = Regex("\\{ key:'([a-z_]+)',\\s*labelKey:'alert").findAll(root("website/dashboard.html")).map { it.groupValues[1] }.toSet()
        assertTrue("$office", office.size > 30)
        assertEquals(emptyList<String>(), PhoneAlert.values().map { it.key }.filter { it !in office })
        // r82 is the newest whole body of attention_sweep_candidates().
        val swept = Regex("select j\\.company_id, j\\.sync_id, '([a-z_]+)', 'critical'")
            .findAll(root("supabase_p4_attention_candidates_fn.sql") + root("supabase_r82_cancelled_jobs_are_over.sql"))
            .map { it.groupValues[1] }.toSet()
        assertEquals(swept, PhoneAlert.values().filter { it.fromOffice }.map { it.key }.toSet())
    }

    @Test
    fun `the list is read again before every write, and never without a live sign-in`() {
        val src = root("app/src/main/java/com/fenceestimator/app/notify/AlertPrefs.kt")
        val write = src.substringAfter("suspend fun setMuted(").substringBefore("private suspend fun mutedOf")
        assertTrue(write.indexOf("val before = mutedOf(userId)") in 0 until write.indexOf(".upsert("))
        assertTrue("onConflict = \"user_id\"" in write)
        // Only its own columns: the setup steps and the seen marks share the row.
        assertEquals(
            setOf("user_id", "muted_alerts", "updated_at"),
            Regex("put(?:JsonArray)?\\(\"([a-z_]+)\"").findAll(write).map { it.groupValues[1] }.toSet()
        )
        assertTrue("check(SupabaseModule.hasLiveSession())" in src.substringAfter("private fun signedInUser()"))
    }

    @Test
    fun `both settings screens have it, in all three languages`() {
        for (screen in listOf("SettingsScreen", "PersonalSettingsScreen"))
            assertTrue(screen, "AlertSwitches(session)" in root("app/src/main/java/com/fenceestimator/app/ui/settings/$screen.kt"))
        fun names(dir: String) = Regex("<string name=\"([^\"]+)\">").findAll(root("app/src/main/res/$dir/strings_phone_alerts.xml"))
            .map { it.groupValues[1] }.toSet()
        val en = names("values")
        assertEquals(20, en.size)
        assertEquals(en, names("values-es"))
        assertEquals(en, names("values-fr"))
    }

    private fun root(rel: String) = listOf(File("../$rel"), File(rel)).first { it.isFile }.readText()
}
