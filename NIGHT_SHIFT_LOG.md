# Night shift log

One entry per cycle, in the five-step protocol. Newest at the bottom.

## 2026-12-11, cycle 1: phone status-bar icons follow the bar's colour (Phase 1, item 1)

### 1. Proposal & competitor benchmark
- **The change:** `Theme.kt` paints the status bar with `colorScheme.primary` and sets `isAppearanceLightStatusBars = !darkTheme`. Light theme: the bar is deep navy (`Graphite40` #1E2A3D) with dark icons on it, so the clock, battery and notification icons are close to invisible. Dark theme: the bar is pale graphite (`Graphite80` #AEBBCC) with white icons on it, at a contrast of about 1.9:1. The backlog line only named the light-theme half. Reading the code showed the dark theme is backwards too.
- `targetSdk` is 34, so `window.statusBarColor` is still honoured, and this is what every user sees on every screen.
- **Proposal:** pick the icon polarity from the colour actually painted, using a pure helper `statusBarWantsDarkIcons(bar) = bar.luminance() > 0.179`. 0.179 is the luminance at which black and white give equal WCAG contrast.
- **Benchmark:**
  - Jobber, Housecall Pro and ServiceTitan's Android apps all keep a readable status bar over their branded headers: light icons on a dark brand bar, dark icons on a light surface.
  - Material 3's own guidance (and `enableEdgeToEdge`'s automatic mode) chooses the polarity from the background's lightness, not from the theme flag.
  - A field app is read outdoors in sunlight. An unreadable clock and battery is the first thing a crew lead notices.

### 2. Devil's advocate
- **"Just flip it to `false` in light mode, as the backlog says."** That fixes light and leaves dark backwards. And if the scheme ever changes (dynamic colour is wired, though off), a hard-coded flag goes wrong again silently.
- **"In dark mode a pale bar over a dark app is the real oddity. Repaint the bar instead of flipping icons."** True, but that's a visual decision for the owner (brand bar vs surface-coloured bar). The polarity fix is right whichever bar colour is chosen. Logged as a backlog idea, not done.
- **Clutter / ES/FR / 360px:** no text, no layout, no new control. Language-neutral.
- **Tests / ids / offline sync:** none touched. One Composable SideEffect line.
- **Risk:** it can't be compiled tonight (Gradle is blocked). `Color.luminance()` is a long-standing public Compose API (`androidx.compose.ui.graphics.luminance`), and the change is one import plus one expression.
- **Simpler option:** the hard-coded flip. It's barely simpler and leaves dark mode wrong. Rejected.

### 3. Refined solution
Keep the proposal. Name the colour once (`val bar`), paint with it and decide the icons from it. Keep the helper `internal` and pure so a JVM test can call it.

### 4. Implement
- `app/.../ui/theme/Theme.kt`: new `statusBarWantsDarkIcons(bar: Color)`. The SideEffect uses it.
- `app/src/test/.../ui/theme/StatusBarIconsTest.kt`: JVM test covering navy → light icons, pale graphite → dark icons, black/white/brand-orange extremes. **Not run (Gradle).**
- `tests/a322-phone-status-bar-icons-follow-the-bar.test.mjs`: runs tonight. It reads Theme.kt and Color.kt, finds each scheme's real `primary` hex, computes WCAG luminance and contrast, and checks the helper picks the higher-contrast icons for both themes. It also checks the SideEffect wiring and that `!darkTheme` no longer decides the icons.

### 5. Test, re-check & bug hunt
- a322 and a241 (the palette test): green.
- `node scripts/run-pages-gates.mjs`: 28/28.
- Full sandboxed suite: see MORNING_REPORT.
- Re-read the diff line by line:
  - `view.context as Activity` is unchanged (pre-existing).
  - Earth3DScreen's full screen hides and shows the bars through the insets controller, but never sets their appearance, so leaving full screen keeps this polarity.
  - No other code sets status-bar appearance (grep).
  - With dynamic colour turned on, the wallpaper-derived primary is handled by the same rule.
- Not checkable tonight: compiling, and seeing it on a device in both themes.
