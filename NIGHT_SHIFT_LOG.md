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

## 2026-12-11, cycle 2: dark containers and light error colour read (Phase 1, item 2)

### 1. Proposal & competitor benchmark
- **The change:** follow the backlog's values.
  - Dark `secondaryContainer`: #FF5A1F → #3A1E12 (text stays #FFC49A).
  - Dark `tertiaryContainer`: #0E8C7B → #0E332D, with its text #A9EEE1 → #9EECE0.
  - Light `error`: #E5484D → #B42318.
- **Why it matters (measured):**
  - Dark orange container text: 2.0:1. About 20 card types use it (field changes, access requests, job notes, money panels, the calendar's busy days).
  - Dark teal container text: 3.2:1 (locate tickets, guest banner, the crew clock card).
  - Light error text on white: 3.9:1, under AA's 4.5:1, on about 89 error spots across 32 files.
- **Benchmark:**
  - Material 3's baseline dark scheme puts containers at tone 30 (a deep tint) with tone-90 text, exactly this shape.
  - Jobber's and Housecall Pro's dark modes use muted tinted fills for status cards, never the full brand colour behind body text.
  - Every leader's error red on white is in the 600-700 range (#B42318 is that), not a 400-500 red.

### 2. Devil's advocate
- **"A deep brown card on a navy surface is hard to spot; the loud fill at least said 'look here'."** The hue still differs (warm brown vs cool navy), and a highlight nobody can read is worse than a quieter one. Material 3 makes the same trade.
- **"Changing `error` in light breaks parity with the web's `--red`."** The web already uses a separate, darker `--bad` (#8C1114) for its error text. `ErrorRed` (#E5484D) is kept for dark and is unchanged, so the brand doc's parity row still holds. Phase 2's token work can line the web up later.
- **"Some screen may draw fixed text on these containers."**
  - Checked: no `Color.White`/`Black` near any container use.
  - The only `onSecondary` use is the FAB, which sits on `secondary` (unchanged).
  - JobRow's pills use palette colours directly (`SafetyOrange80`/`20`), not the scheme, so they're unaffected.
- **ES/FR, 360px, ids, tests, sync:** colours only, no layout or text.
- **Simpler option:** this already is the simplest: four values in one file.

### 3. Refined solution
Keep it. Add named colours (`SafetyOrangeDeep`, `SteelTealDeep`, `SteelTealMist`, `ErrorRedDeep`) instead of inline hexes in the scheme, with a comment saying why each exists.

### 4. Implement
- `Color.kt`: 4 new colours with the reason.
- `Theme.kt`:
  - Dark: `secondaryContainer`, `tertiaryContainer` and `onTertiaryContainer` changed.
  - Light: `error = ErrorRedDeep`.

### 5. Test, re-check & bug hunt
- New **a323** (5 tests). It reads both schemes from Theme.kt, resolves every colour through Color.kt, and checks:
  - the exact backlog values;
  - container text ≥ 7:1;
  - error ≥ 4.5:1 on `surface` and `background` in both themes;
  - canaries showing the old values fail;
  - `ErrorRed` itself is unchanged.
- Results: a322 green; gates 28/28; full suite in MORNING_REPORT.
- Found while measuring, **not changed**: the light theme's `secondary` (#FF5A1F) with `onSecondary` white is 3.1:1. That's fine for the FAB's icon (3:1 for graphics) but not for text on a `secondary` button. Logged in Discovered Backlog.
