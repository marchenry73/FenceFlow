package com.fenceestimator.app.ui.reports

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * ReportsScreen.kt writes no colour of its own.
 *
 * It was the last screen with raw hex in it: the hero band's caption, its
 * up/down delta and a white. The backlog asked for "theme roles", and for
 * three of those four a `colorScheme` role would have been wrong rather than
 * better -- the band is a fixed Graphite40 -> Graphite20 brand gradient in
 * both themes, so light mode's `onSurface` (Neutral10) on it is about 1.3:1.
 * The fix named the four inks in Color.kt instead (`OnSteel`, `OnSteelMuted`,
 * `OnSteelUp`, `OnSteelDown`), one palette source shared with the web's
 * `.hero-band`.
 *
 * This pins both halves. "No raw hex" on its own would also be satisfied by
 * deleting the band, so the named inks are required to still be the thing
 * that colours it. tests/a324-*.test.mjs checks the same from Node and also
 * measures the contrast against both ends of the gradient; this half runs in
 * `testDebugUnitTest`.
 *
 * Comments are stripped first: the file's own KDoc names the tokens and
 * explains the hex it replaced, and a check reading the raw text would be
 * answering its own documentation.
 */
class ReportsScreenNamedInkTest {

    private fun sourceDir(): File =
        listOf(File("src/main/java"), File("app/src/main/java")).firstOrNull { it.isDirectory }
            ?: error("could not locate src/main/java from ${File(".").absolutePath}")

    private val blockComment = Regex("/\\*.*?\\*/", RegexOption.DOT_MATCHES_ALL)
    private val lineComment = Regex("//[^\n]*")

    private fun code(text: String): String =
        text.replace(blockComment, " ").replace(lineComment, " ")

    /**
     * [code] with the import lines gone.
     *
     * An import names a token without using it, so a check for the token
     * anywhere in the file would call `OnSteelUp` present in a screen that
     * had stopped colouring anything with it. The body is what paints.
     */
    private fun body(text: String): String =
        code(text).lines().filterNot { it.trimStart().startsWith("import ") }
            .joinToString("\n")

    private fun reportsFile(): File {
        val f = File(sourceDir(), "com/fenceestimator/app/ui/reports/ReportsScreen.kt")
        assertTrue("ReportsScreen.kt not found at ${f.absolutePath}", f.isFile)
        return f
    }

    private fun reportsCode(): String = code(reportsFile().readText())

    private fun reportsBody(): String = body(reportsFile().readText())

    @Test
    fun `the screen writes no colour literal`() {
        val src = reportsCode()
        val literals = Regex("Color\\(\\s*0x[0-9A-Fa-f]+").findAll(src).map { it.value }.toList()
        assertEquals(
            "ReportsScreen.kt is back to hardcoded colours: $literals",
            emptyList<String>(),
            literals
        )
    }

    @Test
    fun `the screen writes no bare hex of colour length either`() {
        // A colour spelled some other way -- `0xFF1E2A3D.toInt()`, a const,
        // an Int handed to Color -- is the same hardcoding with the obvious
        // spelling avoided.
        val src = reportsCode()
        val hex = Regex("0x[0-9A-Fa-f]{6,8}\\b").findAll(src).map { it.value }.toList()
        assertEquals(
            "ReportsScreen.kt carries colour-length hex: $hex",
            emptyList<String>(),
            hex
        )
    }

    @Test
    fun `the hero band is still coloured, by the named palette ink`() {
        val src = reportsCode()
        val used = reportsBody()
        // Whole-word, because "OnSteelMuted" contains "OnSteel": a substring
        // check would call the plain ink present after it had been deleted.
        // Measured on the body, so an import cannot answer for a usage.
        for (token in listOf("OnSteel", "OnSteelMuted", "OnSteelUp", "OnSteelDown")) {
            assertTrue(
                "the hero band no longer uses $token, so 'no raw hex' proves nothing",
                Regex("\\b" + token + "\\b").containsMatchIn(used)
            )
            assertTrue(
                "$token is not imported from our theme",
                src.contains("import com.fenceestimator.app.ui.theme.$token")
            )
        }
        assertTrue(
            "the band's own gradient is no longer the palette's steel",
            used.contains("Graphite40") && used.contains("Graphite20")
        )
    }

    @Test
    fun `CANARY the check finds a literal when there is one`() {
        // The two assertions above pass on an empty string. This proves the
        // patterns match what they are hunting, on a fixture rather than by
        // editing the screen.
        val planted = code("val x = Color(0xFF123456) // Color(0xFFAABBCC)\n")
        assertTrue(
            "the literal pattern does not match a real literal",
            Regex("Color\\(\\s*0x[0-9A-Fa-f]+").containsMatchIn(planted)
        )
        assertTrue(
            "the bare-hex pattern does not match a real hex",
            Regex("0x[0-9A-Fa-f]{6,8}\\b").containsMatchIn(planted)
        )
        assertFalse("the stripper missed a trailing line comment", planted.contains("AABBCC"))
    }

    @Test
    fun `CANARY the checks are looking at the real screen`() {
        val src = reportsCode()
        assertTrue("ReportsScreen.kt read as ${src.length} chars", src.length > 10000)
        assertTrue("this is not ReportsScreen.kt", src.contains("fun HeroBand"))
        // body() must drop imports and keep everything else.
        assertTrue(
            "body() kept an import line",
            !reportsBody().contains("import com.fenceestimator")
        )
        assertTrue("body() ate the screen", reportsBody().contains("fun HeroBand"))
    }
}
