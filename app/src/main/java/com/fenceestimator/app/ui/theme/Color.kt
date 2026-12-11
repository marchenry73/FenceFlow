package com.fenceestimator.app.ui.theme

import androidx.compose.ui.graphics.Color

// Deep graphite-navy -- steel/structural, not earthy. Reads as "industrial pro" not "organic".
val Graphite90 = Color(0xFFD7DEE8)
val Graphite80 = Color(0xFFAEBBCC)
val Graphite40 = Color(0xFF1E2A3D)
val Graphite20 = Color(0xFF0F1826)
val Graphite10 = Color(0xFF090E17)

// Vivid safety/hazard orange -- construction-site punch, brighter and more saturated
// than a muted "timber" tone.
val SafetyOrange80 = Color(0xFFFFC49A)
val SafetyOrange40 = Color(0xFFFF5A1F)
val SafetyOrange20 = Color(0xFFB23800)

// Steel teal -- a cool accent for a third layer of hierarchy (charts, highlights, links)
// so the palette isn't just a two-note orange-on-navy.
val SteelTeal80 = Color(0xFFA9EEE1)
val SteelTeal40 = Color(0xFF0E8C7B)
val SteelTeal20 = Color(0xFF07473D)

// Crisp cool neutrals -- no cream/sand warmth, keeps the whole thing feeling engineered.
val Neutral98 = Color(0xFFF7F8FA)
val Neutral95 = Color(0xFFEEF0F4)
val Neutral30 = Color(0xFF3A4048)
val Neutral10 = Color(0xFF12151A)

// Dark-theme containers: a deep tint of each accent, so a card reads as
// "orange" or "teal" on a near-black screen while its light text stays at
// about 10:1. The old dark containers were the full-strength accents, and the
// pale text on them was about 2:1 (orange) and 3:1 (teal).
val SafetyOrangeDeep = Color(0xFF3A1E12)
val SteelTealDeep = Color(0xFF0E332D)
val SteelTealMist = Color(0xFF9EECE0)

// ErrorRed matches the web's --red and reads on the dark theme's surfaces.
// On white it is only 3.9:1, under the 4.5:1 that error text needs, so the
// light theme uses the deeper red (6.6:1).
val ErrorRed = Color(0xFFE5484D)
val ErrorRedDeep = Color(0xFFB42318)

// Ink for the steel band (the Graphite40 -> Graphite20 gradient behind the
// Reports hero figure). That band looks the same in both themes, so its text
// can't use colorScheme roles: light onSurface on it is about 1.3:1. Each one
// clears 4.5:1 on both ends of the gradient, and they match the web's
// .hero-band (.cap, .delta.up, .delta.down).
val OnSteel = Color(0xFFFFFFFF)
val OnSteelMuted = Color(0xFF8A93A3)
val OnSteelUp = Color(0xFF7DE0B9)
val OnSteelDown = Color(0xFFF1A1A4)
