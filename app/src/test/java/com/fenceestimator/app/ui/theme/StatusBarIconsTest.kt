package com.fenceestimator.app.ui.theme

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The status bar's icons used to follow the theme (`!darkTheme`) instead of
 * the bar's own colour. The light theme paints the bar deep navy and the dark
 * theme paints it pale graphite, so the clock and battery were dark-on-navy in
 * one and light-on-pale in the other: hard to read in both.
 */
class StatusBarIconsTest {

    @Test
    fun `light theme's navy bar gets light icons`() {
        assertFalse(statusBarWantsDarkIcons(Graphite40))
    }

    @Test
    fun `dark theme's pale graphite bar gets dark icons`() {
        assertTrue(statusBarWantsDarkIcons(Graphite80))
    }

    @Test
    fun `the extremes go the obvious way`() {
        assertFalse(statusBarWantsDarkIcons(Color.Black))
        assertTrue(statusBarWantsDarkIcons(Color.White))
        // The brand orange is bright enough for dark icons (black text has
        // more contrast on it than white does).
        assertTrue(statusBarWantsDarkIcons(SafetyOrange40))
    }
}
