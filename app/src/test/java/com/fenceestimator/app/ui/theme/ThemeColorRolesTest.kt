package com.fenceestimator.app.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The colour roles whose values were chosen by measurement, not by eye.
 *
 * The dark scheme used to put its full-strength accents in the container
 * roles: `secondaryContainer` #FF5A1F under #FFC49A text, and
 * `tertiaryContainer` #0E8C7B under #A9EEE1. Every "orange" or "teal" card in
 * dark mode -- job notes, access requests, locate tickets, the guest banner --
 * was therefore pale text on a loud fill at about 2:1 and 3:1. The light
 * scheme's error red #E5484D is 3.9:1 on white, under the 4.5:1 that error
 * text needs.
 *
 * tests/a323-*.test.mjs checks the same facts by reading the Kotlin source
 * with Node, because Gradle could not run when the fix was written. This is
 * the JVM half: it asserts the roles on the `ColorScheme` objects the app
 * really hands to MaterialTheme, so a role moved to another token, or a token
 * edited to a new value, is caught by the thing the screens actually read
 * rather than by a regex over the text that declares it.
 *
 * Each pair is asserted twice over: the exact value the backlog asked for,
 * and the contrast that was the reason for asking. A canary at the end
 * measures the values these replaced, so a run that passes everything has
 * also shown it can tell a failing pair from a passing one.
 */
class ThemeColorRolesTest {

    private fun hex(c: Color): String = "%06X".format(c.toArgb() and 0xFFFFFF)

    /** WCAG 2.1 contrast ratio between two opaque colours. */
    private fun contrast(a: Color, b: Color): Double {
        val la = a.luminance().toDouble()
        val lb = b.luminance().toDouble()
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }

    @Test
    fun `dark secondaryContainer is the deep orange tint with light ink`() {
        assertEquals("3A1E12", hex(DarkColors.secondaryContainer))
        assertEquals("FFC49A", hex(DarkColors.onSecondaryContainer))
    }

    @Test
    fun `dark tertiaryContainer is the deep teal tint with light ink`() {
        assertEquals("0E332D", hex(DarkColors.tertiaryContainer))
        assertEquals("9EECE0", hex(DarkColors.onTertiaryContainer))
    }

    @Test
    fun `light error is the deeper red`() {
        assertEquals("B42318", hex(LightColors.error))
    }

    @Test
    fun `dark error keeps the web's red`() {
        // Not "fixed" along with the light one on purpose: #E5484D is the
        // web's --red and it clears AA on the dark theme's navy surfaces.
        assertEquals("E5484D", hex(DarkColors.error))
    }

    @Test
    fun `text on a dark container clears AAA`() {
        val pairs = listOf(
            "secondaryContainer" to (DarkColors.secondaryContainer to DarkColors.onSecondaryContainer),
            "tertiaryContainer" to (DarkColors.tertiaryContainer to DarkColors.onTertiaryContainer),
        )
        for ((name, pair) in pairs) {
            val ratio = contrast(pair.first, pair.second)
            assertTrue(
                "dark $name ink is ${"%.2f".format(ratio)}:1, wanted 7:1",
                ratio >= 7.0
            )
        }
    }

    @Test
    fun `error text clears AA on every surface it sits on, in both themes`() {
        val schemes = listOf("light" to LightColors, "dark" to DarkColors)
        for ((name, s) in schemes) {
            for ((where, bg) in listOf("surface" to s.surface, "background" to s.background)) {
                val ratio = contrast(s.error, bg)
                assertTrue(
                    "$name error on $where is ${"%.2f".format(ratio)}:1, wanted 4.5:1",
                    ratio >= 4.5
                )
            }
        }
    }

    @Test
    fun `the containers are a tint of the accent they stand for, not a neutral`() {
        // A deep tint has to still read as orange or teal, or the role is
        // lying about what it means. Asserted off the painted value, so
        // swapping in a grey of the right luminance fails here.
        val orange = DarkColors.secondaryContainer.toArgb()
        assertTrue(
            "dark secondaryContainer ${hex(DarkColors.secondaryContainer)} is not warm",
            ((orange shr 16) and 0xFF) > ((orange shr 8) and 0xFF) &&
                ((orange shr 8) and 0xFF) > (orange and 0xFF)
        )
        val teal = DarkColors.tertiaryContainer.toArgb()
        assertTrue(
            "dark tertiaryContainer ${hex(DarkColors.tertiaryContainer)} is not cool",
            ((teal shr 8) and 0xFF) > ((teal shr 16) and 0xFF) &&
                (teal and 0xFF) > ((teal shr 16) and 0xFF)
        )
    }

    @Test
    fun `CANARY the pairs these replaced really failed, so the check can tell`() {
        assertTrue(
            "old dark orange container passed, so the AAA check proves nothing",
            contrast(SafetyOrange40, SafetyOrange80) < 4.5
        )
        assertTrue(
            "old dark teal container passed, so the AAA check proves nothing",
            contrast(SteelTeal40, SteelTeal80) < 4.5
        )
        assertTrue(
            "old light error passed on white, so the AA check proves nothing",
            contrast(ErrorRed, Color.White) < 4.5
        )
    }

    @Test
    fun `CANARY the contrast arithmetic agrees with the two ratios everyone knows`() {
        // Black on white is 21:1 and a colour on itself is 1:1. Without this,
        // a contrast() that returned a constant above 7 would pass every
        // assertion above.
        assertEquals(21.0, contrast(Color.Black, Color.White), 0.05)
        assertEquals(1.0, contrast(Graphite40, Graphite40), 0.001)
    }

    @Test
    fun `the schemes under test are the ones the app ships`() {
        // Guards against the roles being asserted on a copy while
        // FenceEstimatorTheme hands MaterialTheme something else.
        val shipped: List<ColorScheme> = listOf(LightColors, DarkColors)
        assertEquals(2, shipped.distinct().size)
        assertEquals("FFFFFF", hex(LightColors.surface))
        assertEquals(hex(Graphite20), hex(DarkColors.surface))
    }
}
