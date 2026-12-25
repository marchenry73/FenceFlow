package com.fenceestimator.app.cloud

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A sign-out never hands one company's books to the next company to sign in.
 *
 * Found 25 Dec 2026 by reading the code: the sign-out wipe ran beside a sync
 * pass and before the sign-out call, so the pass (or one started by the wipe
 * itself) refilled the empty tables from company A with A's lingering token.
 * The phone was left with no owner stamp, which reads as "unclaimed work", so
 * company B signing in next adopted A's jobs and customers and pushed them up
 * as its own.
 */
class SignOutLeavesNobodysPhoneTest {

    @Test
    fun `a phone a sign-out emptied talks to no company, not even the one that left`() {
        assertFalse(phoneMayExchange(DataOwnership.SIGNED_OUT_OWNER, "A"))
        assertFalse(phoneMayExchange(DataOwnership.SIGNED_OUT_OWNER, "B"))
        assertFalse(phoneMayExchange(DataOwnership.SIGNED_OUT_OWNER, null))
    }

    @Test
    fun `the stamp is no company and not the demo`() {
        assertTrue(DataOwnership.SIGNED_OUT_OWNER != DataOwnership.GUEST_DEMO_OWNER)
        assertFalse(Regex("[0-9a-f]{8}-[0-9a-f]{4}-").containsMatchIn(DataOwnership.SIGNED_OUT_OWNER))
    }

    @Test
    fun `at the next sign-in only work still waiting to go up is kept`() {
        // Rows that came down from a cloud have nothing waiting: the old company's.
        assertFalse(signedOutPhoneKeeps(hasUnsyncedWork = false))
        // Made on this phone since the sign-out: this person's own.
        assertTrue(signedOutPhoneKeeps(hasUnsyncedWork = true))
    }

    /** The wiring, which needs a running app to exercise. */
    @Test
    fun `sign-out stamps the phone and waits for a running pass`() {
        val src = code("cloud/DataOwnership.kt")
        val signOut = src.substringAfter("suspend fun onSignedOut(", "").substringBefore("fun signOutKeepingUnsynced")
        assertTrue("onSignedOut not found", signOut.isNotEmpty())
        assertTrue("sign-out leaves the phone unclaimed again", "setOwner(SIGNED_OUT_OWNER)" in signOut)
        assertFalse("sign-out leaves the phone unclaimed again", "setOwner(null)" in signOut)
        val lock = signOut.indexOf("waitForRunningPass()")
        assertTrue("the wipe no longer waits for a running pass", lock in 0 until signOut.indexOf("wipeEverything()"))
        assertTrue("the pass lock is never let go", "SyncPassLock.mutex.unlock()" in signOut)
    }

    @Test
    fun `a sync pass runs under the same lock and asks again once it holds it`() {
        val sync = code("cloud/AutoSync.kt")
        assertTrue("AutoSync has its own lock again", "private val mutex = SyncPassLock.mutex" in sync)
        val body = sync.substringAfter("mutex.withLock {", "")
        val asked = body.indexOf("mayExchangeWith(companyId)")
        assertTrue("the pass does not ask again inside the lock", asked >= 0)
        assertTrue("the pass asks only after it has started", asked < body.indexOf("phase = SyncPhase.SYNCING"))
    }

    @Test
    fun `the next sign-in reads the stamp before it adopts unclaimed work`() {
        val src = code("cloud/DataOwnership.kt")
        val signIn = src.substringAfter("suspend fun onSignedIn(", "")
        val stamp = signIn.indexOf("SIGNED_OUT_OWNER")
        assertTrue(stamp >= 0 && stamp < signIn.indexOf("owner == null"))
        val noCompany = src.substringAfter("suspend fun onSignedInWithoutCompany(", "")
        assertTrue(noCompany.indexOf("SIGNED_OUT_OWNER") in 0 until noCompany.indexOf("GUEST_DEMO_OWNER"))
        // The language and theme chosen while signed out stay.
        assertTrue("wipeEverything(keepSettings = true)" in src.substringAfter("fun claimAfterSignOut(", ""))
        // Every pass was refused while the stamp stood, so the sign-in asks for one.
        assertTrue("dataOwnership.onClaimed = { autoSync.requestSync() }" in code("FenceEstimatorApp.kt"))
        // And the stamp is not taken for a company's data elsewhere.
        assertTrue("DataOwnership.SIGNED_OUT_OWNER" in code("cloud/SessionManager.kt"))
    }

    private fun code(path: String): String {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
        val src = File(root, "com/fenceestimator/app/$path").readText()
        return Regex("""/\*[\s\S]*?\*/""").replace(src, "")
            .lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }
}
