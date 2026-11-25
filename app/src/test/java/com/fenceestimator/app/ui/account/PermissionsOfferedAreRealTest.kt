package com.fenceestimator.app.ui.account

import com.fenceestimator.app.cloud.Permission
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A PERMISSION OFFERED AS A SWITCH HAS TO DECIDE SOMETHING.
 *
 * `AccessScreen`'s `grantableToday` already carries the rule in its own words:
 * *"A toggle that changes nothing is worse than no toggle: it reads as a
 * feature, it gets granted, and then nothing happens on the crew member's
 * phone."* Two permissions are withheld under it -- `CAPTURE_ENQUIRY`, whose
 * four missing pieces are listed there, and `SEE_REPORTS`, found on 25 Nov
 * 2026 in three role tables with no layer reading it.
 *
 * This test holds the second half of that bargain. Withholding a permission is
 * only honest while nothing reads it: the moment a layer starts gating on
 * `SEE_REPORTS`, the switch should come back, and the way that gets noticed is
 * here rather than by somebody wondering why a granted permission has no
 * effect.
 *
 * It is a source check, because the readers are composables and view models
 * that need a Context and this project has no instrumented tests. What it can
 * prove is which permissions are named in code that decides something. What it
 * cannot prove is that a named permission is *correctly* gated.
 */
class PermissionsOfferedAreRealTest {

    /** Where a permission is declared or labelled rather than acted on. */
    private val DECLARATIONS = setOf(
        "Permissions.kt",        // the enum and the three role tables
        "EnumLabels.kt",         // its display name and description
        "AccessScreen.kt",       // the switch list and `grantableToday` itself
        "SessionManager.kt",     // the canX accessors, which are also only a surface
    )

    private fun mainSources(): List<File> {
        val root = listOf(File("src/main/java"), File("app/src/main/java"))
            .firstOrNull { it.isDirectory }
            ?: throw AssertionError("src/main/java not found from ${File(".").absolutePath}")
        return root.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
    }

    /**
     * Comments stripped. `AccessScreen`'s KDoc explains at length why
     * SEE_REPORTS is withheld and names it repeatedly, and so does this file --
     * a check that counts its own explanation as a reader cannot fail.
     */
    private fun code(file: File): String {
        val noBlocks = Regex("""/\*[\s\S]*?\*/""").replace(file.readText(), "")
        return noBlocks.lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }

    /** Files that name this permission somewhere a decision is made. */
    private fun readersOf(permission: Permission): List<String> =
        mainSources()
            .filter { it.name !in DECLARATIONS }
            .filter { code(it).contains(permission.name) }
            .map { it.name }

    @Test
    fun `SEE_REPORTS is still read by nothing, which is why its switch is hidden`() {
        val readers = readersOf(Permission.SEE_REPORTS)
        assertTrue(
            "SEE_REPORTS is now named outside the declaration files, in: $readers. If a " +
                "layer has started gating on it, the switch must come back: remove the " +
                "SEE_REPORTS clause from AccessScreen's grantableToday. If those hits " +
                "are not gates, add their files to DECLARATIONS here and say why. " +
                "Either way this is not a test to silence -- an owner is currently " +
                "shown no switch for a permission, on the grounds that it decides " +
                "nothing.",
            readers.isEmpty()
        )
    }

    @Test
    fun `the Reports screen is reached through SEE_MONEY, which is what actually decides it`() {
        // The other half of the same fact, pinned so the explanation in
        // AccessScreen cannot quietly become wrong. If Reports stops being
        // gated on SEE_MONEY, the reasoning for hiding SEE_REPORTS changes.
        val home = mainSources().firstOrNull { it.name == "HomeAttention.kt" }
        assertTrue("HomeAttention.kt has gone or been renamed", home != null)
        assertTrue(
            "showMoney is no longer derived from SEE_MONEY, so what decides the Reports " +
                "entry point has changed and AccessScreen's note about SEE_REPORTS needs " +
                "rewriting with it.",
            code(home!!).contains("showMoney = Permission.SEE_MONEY in permissions")
        )
    }

    @Test
    fun `CANARY -- the reader scan finds a permission that really is read`() {
        // Without this, "SEE_REPORTS has no readers" passes on a scan that
        // finds nothing at all: a wrong root, a stripped-away file list, a
        // comment filter that ate the code. SEE_MONEY is read in several
        // places, so it must come back non-empty.
        val readers = readersOf(Permission.SEE_MONEY)
        assertTrue(
            "THE CANARY DID NOT FIRE: SEE_MONEY, which gates the money hero and the " +
                "Reports entry point, reads as unreferenced -- so this scan sees nothing " +
                "and the test above passes for the wrong reason.",
            readers.isNotEmpty()
        )
        assertTrue(
            "SEE_MONEY should be read in more than one place; found only $readers",
            readers.size > 1
        )
    }

    @Test
    fun `CANARY -- the comment stripper does not count an explanation as a reader`() {
        val tmp = File.createTempFile("perm-canary", ".kt").apply { deleteOnExit() }
        tmp.writeText("// SEE_REPORTS is deliberately not read\n")
        assertFalse("a line comment counted as a reader", code(tmp).contains("SEE_REPORTS"))
        tmp.writeText("/**\n * SEE_REPORTS is withheld because nothing reads it.\n */\nval x = 1\n")
        assertFalse("a KDoc block counted as a reader", code(tmp).contains("SEE_REPORTS"))
        tmp.writeText("if (Permission.SEE_REPORTS in permissions) show()\n")
        assertTrue(
            "THE CANARY DID NOT FIRE: a real gate on SEE_REPORTS was not seen",
            code(tmp).contains("SEE_REPORTS")
        )
    }

    @Test
    fun `every withheld permission is withheld for a written reason`() {
        // grantableToday is the one place a permission can be hidden from the
        // owner. A clause added there without an explanation is how a
        // capability disappears and nobody can say why.
        val screen = mainSources().first { it.name == "AccessScreen.kt" }
        val raw = screen.readText()
        val withheld = Regex("""this\s*!=\s*Permission\.([A-Z_]+)""").findAll(code(screen))
            .map { it.groupValues[1] }.toList()
        assertTrue("grantableToday no longer withholds anything, or its shape changed", withheld.isNotEmpty())
        for (name in withheld) {
            assertTrue(
                "Permission.$name is hidden from the owner by grantableToday and the " +
                    "KDoc above it does not mention $name. Say what is missing and what " +
                    "has to land before the switch comes back.",
                raw.contains("[Permission.$name]") || raw.contains("Permission.$name] is")
            )
        }
    }
}
