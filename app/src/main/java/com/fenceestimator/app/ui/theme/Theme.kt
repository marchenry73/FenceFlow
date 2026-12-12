package com.fenceestimator.app.ui.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.dp
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

/**
 * The two schemes the app actually ships.
 *
 * `internal` rather than `private` so ThemeColorRolesTest can assert the
 * role values a reader sees. Several of these roles are here because a
 * measured pair failed WCAG, not because they looked nice, and a scheme a
 * test cannot read is a scheme nothing holds in place.
 */
internal val LightColors = lightColorScheme(
    primary = Graphite40,
    onPrimary = Color.White,
    primaryContainer = Graphite90,
    onPrimaryContainer = Graphite20,
    secondary = SafetyOrange40,
    onSecondary = Color.White,
    secondaryContainer = SafetyOrange80,
    onSecondaryContainer = SafetyOrange20,
    tertiary = SteelTeal40,
    onTertiary = Color.White,
    tertiaryContainer = SteelTeal80,
    onTertiaryContainer = SteelTeal20,
    background = Neutral98,
    onBackground = Neutral10,
    surface = Color.White,
    onSurface = Neutral10,
    surfaceVariant = Neutral95,
    onSurfaceVariant = Neutral30,
    error = ErrorRedDeep,
)

internal val DarkColors = darkColorScheme(
    primary = Graphite80,
    onPrimary = Graphite20,
    primaryContainer = Graphite40,
    onPrimaryContainer = Graphite90,
    secondary = SafetyOrange80,
    onSecondary = SafetyOrange20,
    secondaryContainer = SafetyOrangeDeep,
    onSecondaryContainer = SafetyOrange80,
    tertiary = SteelTeal80,
    onTertiary = SteelTeal20,
    tertiaryContainer = SteelTealDeep,
    onTertiaryContainer = SteelTealMist,
    background = Graphite10,
    onBackground = Neutral95,
    surface = Graphite20,
    onSurface = Neutral95,
    surfaceVariant = Neutral30,
    onSurfaceVariant = Neutral95,
    error = ErrorRed,
)

/**
 * One scale of corners for the whole app.
 *
 * Thirteen different radii were in use, six of them on one report screen,
 * because every card chose its own. Material's components read these five
 * -- cards take medium, text fields extraSmall, dialogs extraLarge -- so
 * setting them here straightens most of the app without touching a screen,
 * and [Radius] gives hand-drawn surfaces the same numbers to reach for.
 */
val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(Radius.sm),
    medium = RoundedCornerShape(Radius.md),
    large = RoundedCornerShape(Radius.lg),
    extraLarge = RoundedCornerShape(Radius.xl),
)

/**
 * True when the status bar's icons should be dark (Android's
 * "light status bar" appearance) over a bar painted [bar].
 *
 * 0.179 is the relative luminance at which black and white text have the
 * same WCAG contrast against the background, so this always picks the icon
 * colour that reads better. It holds for a dynamic-colour scheme too, whose
 * bar colour comes from the wallpaper.
 */
internal fun statusBarWantsDarkIcons(bar: Color): Boolean = bar.luminance() > 0.179f

@Composable
fun FenceEstimatorTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit
) {
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val context = LocalContext.current
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColors
        else -> LightColors
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            // `primary` because this is the colour the bar is PAINTED, two
            // lines down: at targetSdk 34 window.statusBarColor is still
            // honoured, so the band really is Graphite40 in light and
            // Graphite80 in dark. It is not the colour of whatever sits
            // behind the bar -- at targetSdk 35 Android 15 forces
            // edge-to-edge, this setter becomes a no-op, and the band becomes
            // whatever the content draws up there. Every TopAppBar in this app
            // takes the Material 3 default container, which is `surface`, so
            // on the day targetSdk moves the colour read here has to move with
            // it. StatusBarWiringTest pins the wiring, not this choice.
            val bar = colorScheme.primary
            window.statusBarColor = bar.toArgb()
            // Icons follow the bar we just painted, not the theme. The light
            // theme's bar is deep navy (it needs white icons) and the dark
            // theme's is pale graphite (it needs dark ones), so `!darkTheme`
            // had both backwards: the clock and battery vanished into the bar.
            WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars =
                statusBarWantsDarkIcons(bar)
        }
    }

    // The meanings Material has no word for -- good, warning, serious, and the
    // four chart series -- follow the same light/dark switch as everything
    // else, so a status chip stops being a pale patch on a dark card. Keyed
    // off darkTheme rather than off the scheme, because a dynamic-colour
    // scheme still needs OUR reds and greens: "paid" must not become whatever
    // the wallpaper suggested.
    CompositionLocalProvider(
        LocalSemanticColors provides if (darkTheme) DarkSemantics else LightSemantics
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = AppTypography,
            shapes = AppShapes,
            content = content
        )
    }
}
