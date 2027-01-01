package com.fenceestimator.app.ui.account

import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.ui.components.UiMessage
import io.github.jan.supabase.exceptions.RestException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The code an owner hands to a new hire is the one the database lets in
 * (supabase_r18_join_door.sql, live 31 Dec 2026), not the company's id, which
 * the account screen showed, copied and shared and which opens nothing now.
 */
class TeamCodeTest {

    private val first = "3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b"
    private val second = "9a1b2c3d-7a4d-4e2f-9b6a-1c2d3e4f5a6b"
    private val noSignal = java.net.UnknownHostException("Unable to resolve host")
    private fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText()

    @Test
    fun `the card shows the server's code and never the company's id`() {
        val card = src("ui/account/AccountScreen.kt")
        val section = card.substringAfter("private fun TeamCodeSection(").substringBefore("private fun unsyncedReasonMessage(")
        assertTrue("acct_invite_share_body, now.code)" in section)
        assertFalse("companyId" in section)
        // Its one use outside the sign-in logic is which company's card this is.
        assertTrue("whose = \"\${profile.companyId} " in card)
        assertFalse("companyId?.takeIf { canShareInviteCode }" in card)
        val cloud = src("cloud/SupabaseModule.kt")
        assertTrue("rpc(\"crew_join_code\")" in cloud)
        assertTrue("rpc(\"rotate_join_code\")" in cloud)
        val sql = listOf(File("../supabase_r18_join_door.sql"), File("supabase_r18_join_door.sql")).first { it.isFile }.readText()
        assertTrue("create or replace function public.crew_join_code()\nreturns uuid" in sql.replace("\r\n", "\n"))
        assertTrue("create or replace function public.rotate_join_code()\nreturns uuid" in sql.replace("\r\n", "\n"))
    }

    @Test
    fun `asked, answered, and no signal says so until it is asked again`() = runBlocking {
        var online = false
        val desk = TeamCodeDesk({ if (online) first else throw noSignal }, { error("not asked") })
        assertEquals(TeamCodeState.Asking, desk.state.value)
        desk.load()
        assertEquals(TeamCodeState.Failed(UiMessage(R.string.vm_no_signal_try_again)), desk.state.value)
        online = true
        desk.load()
        assertEquals(TeamCodeState.Ready(first), desk.state.value)
    }

    @Test
    fun `an answer that is no code is not put on the card`() = runBlocking {
        val desk = TeamCodeDesk({ "null" }, { "" })
        desk.load()
        assertEquals(TeamCodeState.Failed(UiMessage(R.string.vm_something_went_wrong)), desk.state.value)
    }

    @Test
    fun `a replaced code takes the old one's place`() = runBlocking {
        val desk = TeamCodeDesk({ first }, { second })
        desk.load()
        desk.replaceIt()
        assertEquals(TeamCodeState.Ready(second), desk.state.value)
    }

    @Test
    fun `a replacement whose answer was lost shows the code that works now`() = runBlocking {
        // The server did replace it; only the answer never arrived.
        var stored = first
        val desk = TeamCodeDesk({ stored }, { stored = second; throw noSignal })
        desk.load()
        desk.replaceIt()
        assertEquals(
            TeamCodeState.Ready(second, notReplaced = UiMessage(R.string.vm_no_signal_try_again)), desk.state.value
        )
    }

    @Test
    fun `with no signal left, the old code is not left standing`() = runBlocking {
        var online = true
        val desk = TeamCodeDesk({ if (online) first else throw noSignal }, { online = false; throw noSignal })
        desk.load()
        desk.replaceIt()
        assertTrue(desk.state.value is TeamCodeState.Failed)
    }

    @Test
    fun `a late answer for somebody who signed out is dropped`() = runBlocking {
        val answer = CompletableDeferred<String>()
        val desk = TeamCodeDesk({ answer.await() }, { second })
        val asking = launch(Dispatchers.Unconfined) { desk.load() }
        desk.forget()
        answer.complete(first)
        asking.join()
        assertEquals(TeamCodeState.Asking, desk.state.value)
    }

    /** Turning the phone forgets the card and asks again while the replacement is still on its way. */
    @Test
    fun `a card opened again during a replacement waits for it, and never shows the dying code`() = runBlocking {
        var stored = first
        val serverReplaces = CompletableDeferred<Unit>()
        val desk = TeamCodeDesk({ stored }, { serverReplaces.await(); stored = second; second })
        val replacing = launch(Dispatchers.Unconfined) { desk.replaceIt() }
        desk.forget()
        val again = launch(Dispatchers.Unconfined) { desk.load() }
        assertEquals(TeamCodeState.Asking, desk.state.value)
        serverReplaces.complete(Unit)
        replacing.join()
        again.join()
        assertEquals(TeamCodeState.Ready(second), desk.state.value)
    }

    @Test
    fun `a code that opens no team says so in the phone's language, other refusals keep their own words`() {
        fun refused(words: String) = RestException(words, null, 400, "$words\nURL: https://example.supabase.co")
        val sql = listOf(File("../supabase_r18_join_door.sql"), File("supabase_r18_join_door.sql")).first { it.isFile }.readText()
        val theirs = "That team code is not valid, or the owner has replaced it. Ask the owner for the current one."
        assertTrue("the sentence join_company raises", "raise exception '$theirs'" in sql)
        assertTrue(SignUpRules.isDeadTeamCode(refused(theirs)))
        assertFalse(SignUpRules.isDeadTeamCode(refused("Your plan is full — upgrade to add more crew.")))
        assertFalse(SignUpRules.isDeadTeamCode(refused("You no longer have access to this business. Ask the owner to add you back.")))
        val vm = src("ui/account/AccountViewModel.kt")
        assertTrue("SignUpRules.isDeadTeamCode(e) -> UiMessageException(UiMessage(R.string.vm_team_code_dead))" in vm)
    }

    /** r134: the server refuses these at Save, so they are not offered. */
    @Test
    fun `only an owner is offered the owner role, or may change an owner`() {
        for (theirs in UserRole.values()) {
            assertTrue(UserRole.OWNER in rolesToOffer(theirs, byOwner = true))
            assertEquals(theirs == UserRole.OWNER, UserRole.OWNER in rolesToOffer(theirs, byOwner = false))
            assertEquals(theirs != UserRole.OWNER, mayChangeAccess(theirs, isSelf = false, byOwner = false))
            assertTrue(mayChangeAccess(theirs, isSelf = false, byOwner = true))
            assertFalse(mayChangeAccess(theirs, isSelf = true, byOwner = true))
        }
    }
}
