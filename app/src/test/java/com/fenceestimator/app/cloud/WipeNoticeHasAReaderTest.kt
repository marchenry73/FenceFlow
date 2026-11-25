package com.fenceestimator.app.cloud

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * THE PERSON WHOSE JOBS VANISHED HAS TO BE TOLD WHY.
 *
 * `SessionManager.wipedForNewAccount` is raised when this phone's data was
 * cleared because a different account signed in, and `acknowledgeWipe()`
 * clears it again. From the day both were written until 25 Nov 2026 **nothing
 * in `app/src/main` collected either one**: the flag was written for no
 * reader. Somebody signed in, the home screen came up empty, and the app said
 * nothing at all about it.
 *
 * This is a source check because the banner lives in `MainActivity`, which
 * needs a Context, a composition and a running app, and this project has no
 * instrumented tests. What it can prove is that the flow is still read and
 * still acknowledged somewhere a person will see it. What it cannot prove is
 * that the banner renders -- that needs eyes on a screen.
 *
 * It is deliberately NOT pinned to MainActivity. If the notice moves to a
 * better home -- the sign-in screen, the jobs list -- that is an improvement,
 * and a guard that goes red for it would be the kind of guard people delete.
 * What it refuses is the flag going back to having no reader at all.
 */
class WipeNoticeHasAReaderTest {

    private fun mainSources(): List<File> {
        val root = listOf(File("src/main/java"), File("app/src/main/java"))
            .firstOrNull { it.isDirectory }
            ?: throw AssertionError("src/main/java not found from ${File(".").absolutePath}")
        return root.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
    }

    /**
     * Source with comments removed. The comment next to the banner explains
     * this whole history and names both symbols, so matching the raw text
     * would let the explanation stand in for the code -- a check that matches
     * its own commentary has happened in this project before.
     */
    private fun code(file: File): String {
        val src = file.readText()
        val noBlocks = Regex("""/\*[\s\S]*?\*/""").replace(src, "")
        return noBlocks.lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }

    @Test
    fun `the wipe flag is collected somewhere a person will see it`() {
        val files = mainSources()
        assertTrue(
            "Found only ${files.size} Kotlin files under src/main/java, so this test is " +
                "inspecting nothing and a clean answer means nothing.",
            files.size > 100
        )

        val declaredIn = "SessionManager.kt"
        // `.wipedForNewAccount`, with the dot, not the bare name. The first
        // version of this asked for the bare name and its own canary caught
        // it: replacing the collector with `val wipedForNewAccount = false`
        // left the test green, because the local variable is also called that.
        // A check that a name appears is not a check that a value is read.
        val readers = files.filter { it.name != declaredIn && code(it).contains(".wipedForNewAccount") }
        assertTrue(
            "SessionManager.wipedForNewAccount is raised and NOTHING reads it, so the " +
                "person whose jobs were cleared is told nothing -- which is the state " +
                "this test was written to end. Collect it somewhere a person will see " +
                "it, or, if the notice is genuinely not wanted, delete the flag and " +
                "acknowledgeWipe() rather than leaving them as decoration.",
            readers.isNotEmpty()
        )

        val acknowledgers = files.filter { it.name != declaredIn && code(it).contains("acknowledgeWipe(") }
        assertTrue(
            "The wipe notice is shown but nothing calls acknowledgeWipe(), so it cannot " +
                "be dismissed and will sit there for the life of the session. Readers " +
                "found in: ${readers.map { it.name }}",
            acknowledgers.isNotEmpty()
        )
    }

    @Test
    fun `the notice says nothing was lost, because by then nothing was`() {
        // DataOwnership.onSignedIn returns true -- which is what raises the
        // flag -- in exactly two cases: the previous owner was the guest demo,
        // or it was a different company AND hasUnsyncedWork() was false. When
        // there IS unsynced work the wipe is refused and heldWork is raised
        // instead. So the banner is only ever shown over data that was already
        // safe, and must not frighten somebody by implying otherwise.
        //
        // Pinned here rather than trusted, because the day that guard changes
        // is the day this wording becomes a lie.
        val ownership = mainSources().first { it.name == "DataOwnership.kt" }
        val src = code(ownership)
        val signedIn = src.indexOf("suspend fun onSignedIn(")
        assertTrue("DataOwnership.onSignedIn has gone or been renamed", signedIn > 0)
        // Bounded at the NEXT function, not at a fixed number of characters.
        // The first version took 2000 characters from the declaration, which
        // runs past the end of onSignedIn and into onSignedInWithoutCompany --
        // and that function has a guard of exactly the same shape, so deleting
        // the one this test is about still found one, and the test stayed
        // green. Its own canary caught that.
        val nextFun = src.indexOf("    suspend fun ", signedIn + 10)
        assertTrue(
            "could not find where onSignedIn ends, so this check cannot be bounded to it",
            nextFun > signedIn
        )
        val body = src.substring(signedIn, nextFun)

        val refusal = body.indexOf("hasUnsyncedWork()")
        assertTrue(
            "onSignedIn no longer checks hasUnsyncedWork() before wiping. If it can now " +
                "wipe unsynced work, the wipe notice's \"nothing was lost\" is false and " +
                "the string must change with it.",
            refusal > 0
        )
        val wipeAt = body.indexOf("wipeEverything()", refusal)
        assertTrue(
            "the unsynced check no longer precedes the wipe it guards",
            wipeAt > refusal
        )

        // And the guard must still be a REFUSAL rather than a warning: the
        // held-work path returns without wiping.
        val between = body.substring(refusal, wipeAt)
        assertTrue(
            "the unsynced branch no longer returns before reaching wipeEverything(), so " +
                "a phone with unsynced work could now be wiped and told nothing was lost",
            between.contains("return")
        )
    }

    @Test
    fun `CANARY -- the reader check sees a collector and ignores a comment about one`() {
        // Without this, "the flag is collected" passes on a regex that stopped
        // matching, or on the explanatory comment beside the banner.
        val tmp = File.createTempFile("wipe-canary", ".kt").apply { deleteOnExit() }

        tmp.writeText("// wipedForNewAccount is deliberately not collected yet\n")
        assertFalse("a line comment naming the flag read as a collector", code(tmp).contains("wipedForNewAccount"))

        tmp.writeText("/* wipedForNewAccount would go here */\nval x = 1\n")
        assertFalse("a block comment naming the flag read as a collector", code(tmp).contains("wipedForNewAccount"))

        // THE BAIT THAT CAUGHT THE FIRST VERSION OF THIS TEST. It asked for
        // the bare name, and a local variable called `wipedForNewAccount`
        // satisfies that while reading nothing -- which is exactly what the
        // mutation `val wipedForNewAccount = false` produced, and the test
        // stayed green through it. A name appearing is not a value being read.
        tmp.writeText("val wipedForNewAccount = false\n")
        assertFalse(
            "a local variable of the same name read as a collector",
            code(tmp).contains(".wipedForNewAccount")
        )

        tmp.writeText("val wiped by app.session.wipedForNewAccount.collectAsState()\n")
        assertTrue(
            "THE CANARY DID NOT FIRE: a real collector of the flag was not seen, so the " +
                "test above would pass or fail for reasons unrelated to the code",
            code(tmp).contains(".wipedForNewAccount")
        )

        tmp.writeText("onClick = { app.session.acknowledgeWipe() }\n")
        assertTrue(code(tmp).contains("acknowledgeWipe("))
    }
}
