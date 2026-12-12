package com.fenceestimator.app.ui.theme

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * That the status bar's icons are actually WIRED to the bar's colour.
 *
 * StatusBarIconsTest holds [statusBarWantsDarkIcons] to the right answers.
 * It would keep passing if FenceEstimatorTheme stopped calling it: the helper
 * is correct in isolation and nothing it asserts reaches the one line that
 * decides what a phone shows. Put the old `isAppearanceLightStatusBars =
 * !darkTheme` back and that whole class stays green.
 *
 * So this reads Theme.kt and checks the chain: the bar is painted from one
 * colour, the icons are chosen from that same colour through the helper, and
 * the theme flag does not decide them. A composable SideEffect that needs an
 * Activity window cannot run in a JVM unit test, and a source check is the
 * honest way to pin it without Robolectric. tests/a322-*.test.mjs makes the
 * same checks from Node; this one runs in `testDebugUnitTest`, so the Kotlin
 * suite alone is enough to catch a revert.
 *
 * Comments are stripped before anything is looked for, because the comment
 * above that very line explains why it is not `!darkTheme` -- a check run
 * over the raw text would find its own explanation and report the bug it was
 * written to prevent.
 */
class StatusBarWiringTest {

    private fun sourceDir(): File =
        listOf(File("src/main/java"), File("app/src/main/java")).firstOrNull { it.isDirectory }
            ?: error("could not locate src/main/java from ${File(".").absolutePath}")

    private val blockComment = Regex("/\\*.*?\\*/", RegexOption.DOT_MATCHES_ALL)
    private val lineComment = Regex("//[^\n]*")

    /** [text] with its comments gone and every run of whitespace a single space. */
    private fun code(text: String): String =
        text.replace(blockComment, " ")
            .replace(lineComment, " ")
            .replace(Regex("\\s+"), " ")

    private fun themeCode(): String {
        val f = File(sourceDir(), "com/fenceestimator/app/ui/theme/Theme.kt")
        assertTrue("Theme.kt not found at ${f.absolutePath}", f.isFile)
        return code(f.readText())
    }

    @Test
    fun `the bar is painted from one colour and the icons are chosen from it`() {
        val src = themeCode()
        assertTrue(
            "Theme.kt no longer reads the bar colour off the scheme",
            src.contains("val bar = colorScheme.primary")
        )
        assertTrue(
            "Theme.kt no longer paints the status bar with that colour",
            src.contains("window.statusBarColor = bar.toArgb()")
        )
        assertTrue(
            "the icon polarity no longer comes from the painted bar",
            src.contains("isAppearanceLightStatusBars = statusBarWantsDarkIcons(bar)")
        )
    }

    @Test
    fun `the theme flag does not decide the icons`() {
        val src = themeCode()
        for (wrong in listOf(
            "isAppearanceLightStatusBars = !darkTheme",
            "isAppearanceLightStatusBars = darkTheme",
        )) {
            assertFalse(
                "Theme.kt is back to deciding the status bar icons from the theme: $wrong",
                src.contains(wrong)
            )
        }
    }

    @Test
    fun `the helper is still the luminance crossover, not a hardcoded answer`() {
        val src = themeCode()
        assertTrue(
            "statusBarWantsDarkIcons no longer measures the bar's luminance",
            src.contains("bar.luminance() > 0.179f")
        )
        // 0.179 is where black and white text tie on WCAG contrast; proved
        // here rather than trusted, so a typo in the constant is caught.
        val tie = Math.sqrt(1.05 * 0.05) - 0.05
        assertTrue("the crossover is $tie, not 0.179", Math.abs(tie - 0.179) < 0.001)
    }

    @Test
    fun `CANARY the comment stripper really removes comments`() {
        // On a fixture, not on Theme.kt: pinning the real file's comment text
        // would turn a reworded comment into a failing test.
        val fixture = """
            // isAppearanceLightStatusBars = !darkTheme
            /* isAppearanceLightStatusBars = !darkTheme */
            val keep = 1
        """
        val stripped = code(fixture)
        assertTrue("the raw fixture should contain the bad line", fixture.contains("!darkTheme"))
        assertFalse("comments survived the stripper", stripped.contains("!darkTheme"))
        assertTrue("the stripper ate real code too", stripped.contains("val keep = 1"))
    }

    @Test
    fun `CANARY the checks are looking at a file with something in it`() {
        val src = themeCode()
        assertTrue("Theme.kt read as ${src.length} chars", src.length > 1000)
        assertTrue("this is not Theme.kt", src.contains("fun FenceEstimatorTheme"))
    }
}
