package com.fenceestimator.app.reapproval

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SignOutDecisionTest {

    @Test
    fun `no unsynced work always allows sign out`() {
        assertTrue(allowSignOut(hasUnsyncedWork = false, force = false))
        assertTrue(allowSignOut(hasUnsyncedWork = false, force = true))
    }

    @Test
    fun `unsynced work blocks a plain sign out`() {
        assertFalse(allowSignOut(hasUnsyncedWork = true, force = false))
    }

    // Planted-failure case: force must actually override the guard, or
    // "sign out anyway" becomes a button that does nothing -- the exact
    // silent-refusal bug this task exists to fix.
    @Test
    fun `force overrides unsynced work`() {
        assertTrue(allowSignOut(hasUnsyncedWork = true, force = true))
    }

    /**
     * Shifts the server has permanently rejected (see
     * [com.fenceestimator.app.data.UnsyncedSummary]'s blockedTimeEntries)
     * must never reach this function's [hasUnsyncedWork] as true on their
     * own -- the caller is expected to compute it from
     * [com.fenceestimator.app.data.UnsyncedSummary.isEmpty], which already
     * excludes them. This documents that composition at the boundary this
     * function actually sits behind.
     */
    @Test
    fun `a phone with only permanently-rejected shifts is allowed to sign out`() {
        val summary = com.fenceestimator.app.data.UnsyncedSummary(
            jobs = 0, files = 0, blockedTimeEntries = 2
        )
        assertTrue(allowSignOut(hasUnsyncedWork = !summary.isEmpty, force = false))
    }

    // Planted-failure case: a real unsynced job alongside blocked shifts
    // must still block a plain sign-out.
    @Test
    fun `a phone with real unsynced work and blocked shifts still blocks`() {
        val summary = com.fenceestimator.app.data.UnsyncedSummary(
            jobs = 1, files = 0, blockedTimeEntries = 2
        )
        assertFalse(allowSignOut(hasUnsyncedWork = !summary.isEmpty, force = false))
    }

    /**
     * EVERYTHING ABOVE WAS ABOUT CODE NO HANDSET REACHED.
     *
     * Until 25 Nov 2026 nothing in `app/src/main` called [allowSignOut].
     * SignOutDecision.kt's own KDoc said it was "the pure half of the sign-out
     * guard in DataOwnership.onSignedOut", and `onSignedOut` wrote the
     * condition out again instead: `!force && repository.hasUnsyncedWork()`.
     * The same rule, agreed on by accident -- so the five tests above, the two
     * planted-failure cases included, proved a function could not be broken
     * while saying nothing about the one that ran. Nothing would have caught
     * the live condition losing its `!force`, which is "sign out anyway" doing
     * nothing, the exact bug this file was written for.
     *
     * `onSignedOut` now calls it, and this holds that wiring in place. It is a
     * source check because `onSignedOut` needs Room, DataStore and a Context:
     * what it can prove is that the live decision is still delegated here, not
     * that it returns the right answer -- the five tests above do that, and
     * they are only worth anything while this one passes.
     */
    @Test
    fun `the live sign-out path asks this function rather than repeating it`() {
        val path = "src/main/java/com/fenceestimator/app/cloud/DataOwnership.kt"
        val file = java.io.File(path)
        assertTrue("Could not find $path at ${file.absolutePath}", file.exists())
        // Comments mention the old spelling on purpose (it is the whole story
        // of this test), so they have to go before anything is matched -- or
        // this check passes on prose about itself.
        val src = file.readText()
            .lines()
            .filterNot { it.trimStart().startsWith("//") || it.trimStart().startsWith("*") }
            .joinToString("\n")

        val call = src.indexOf("allowSignOut(")
        assertTrue(
            "DataOwnership no longer calls allowSignOut, so the decision has moved " +
                "back into it and the tests in this file are about dead code again. " +
                "Either call it, or move these five tests to whatever decides now.",
            call > 0
        )
        val onSignedOut = src.indexOf("fun onSignedOut")
        assertTrue("DataOwnership.onSignedOut has gone or been renamed", onSignedOut > 0)
        assertTrue(
            "allowSignOut is called somewhere in DataOwnership, but not inside " +
                "onSignedOut -- which is the sign-out every caller converges on.",
            call > onSignedOut && call - onSignedOut < 600
        )
    }
}
