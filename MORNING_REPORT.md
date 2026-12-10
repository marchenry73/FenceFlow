# Morning Report (2026-12-10)

Automated overnight improvements made on branch `night-shift-2026-12-10`.

## Pass 1: the customer quote page's deposit notes (priority item 1, partial)

- **What changed:** In `website/quote.html`, the `.totals div.depnote` rule sat *inside* the `.totals div { ... }` declaration block. Every brace balanced, so nothing complained. But browsers with CSS nesting read it as `.totals div .totals div.depnote`, which matches nothing. Browsers without nesting dropped it together with the `color:var(--muted)` after it. So on the page homeowners approve on, the two sentences under the deposit ("$250.00 paid, $750.00 due" and what the deposit is for) showed at full money-row size as a flex row, not as the quieter 13px note intended. The downloaded copy (`buildQuoteDocument`) always had the rule flat and correct. I moved the rule out to the top level, with a comment saying why.
- **Why:** This is the only page a homeowner sees, and the totals block is where they decide. It was the most concrete, provable layout defect I found in the item-1 scope.
- **New test:** `tests/a257-quote-css-has-no-swallowed-rule.test.mjs`. It walks quote.html's `<head>` stylesheet brace by brace and fails on any rule opened inside another style rule (rules inside `@media` are fine). It also checks that `.totals div.depnote` and `.totals div` (with its muted colour) are top-level rules, and proves the walker goes red on the exact broken snippet.
- **New helper:** `scripts/run-pages-gates.mjs` reads the gate list out of `.github/workflows/pages.yml` and runs only those gates, offline, with a pass/fail line each. `run-website-tests.mjs` also runs tests that need a live database.
- **Tests run: none could be executed this session.** `node` is not on the Git Bash PATH. Calling it by full path (`%LOCALAPPDATA%\Programs\nodejs\node.exe`) needed approval, and so did `./gradlew --version`. As instructed, I did not work around that. The change is CSS only: no script, no element id and no markup touched, so the syntax, id and wiring gates have nothing new to read. I checked the new test and helper by reading them through line by line, but **neither has ever run**. Before merging, please run `node --test tests/a257-quote-css-has-no-swallowed-rule.test.mjs` and `node scripts/run-pages-gates.mjs`.
- **Assumptions:** I did not add a257 to `pages.yml` yet. An unrun test should not be able to block a deploy, so promote it once it is green. I left item 1 unchecked because dashboard.html and the rest of quote.html are still to review. Item 2 names files that don't exist (`earth3d.html`, `Earth3DSurveyScreen.kt`; the studio is `fence3d.html`), so I logged that in the Discovered Backlog.

## Pass 2: the signature pad on the customer quote page (priority item 1, partial)

- **What changed:** In `website/quote.html`, the drawn-signature canvas has a fixed drawing buffer, and CSS showed it in a box of `width:100%; height:150px`. The buffer was 600x200 (3:1). At 390px that box is about 328x150 (2.2:1), so the buffer was stretched unevenly. `point()` rescales x and y separately, so the pen stayed under the finger and nothing looked wrong on screen. But the PNG that was uploaded and embedded in the downloaded copy came out about 1.4x wider than what the customer drew, with uprights thinner than crossbars. On a laptop the box ran to about 4.8:1 and squeezed the signature the other way.
  - The box now takes the buffer's ratio: `aspect-ratio:600/240; height:auto; max-width:520px`. `height:auto` on a canvas follows its built-in ratio even in browsers without `aspect-ratio`.
  - The buffer went from 600x200 to 600x240, so the pad on a phone is about 131px tall rather than the 109px a 3:1 box would give, which is a better target for a finger.
  - The "Type my name / Draw my signature" buttons were `role="tablist"` / `role="tab"` but signalled their state with `aria-pressed`. Tabs announce state through `aria-selected`, so screen readers read both as unselected tabs. I removed the roles, so they are now honest toggle buttons; the visual style already keys off `aria-pressed`.
- **Why:** The signature is the legal mark on the one page a homeowner signs. A distorted copy of it in their records is a trust and evidence problem, and 390px is the width this page is opened at.
- **New test:** `tests/a258-quote-signature-pad-keeps-its-shape.test.mjs`. It checks that the canvas's CSS `aspect-ratio` equals its buffer `width/height`, that the height is `auto` and never fixed, and that the mode row has no tab roles while both buttons carry `aria-pressed`.
- **Checked that nothing depends on the old size:** quote-view validates only byte size (300 KB cap), not pixel size. The approved-signature `<img>` on the page and the one in the downloaded copy are both sized by width with automatic height. No other code or test refers to the canvas size.
- **Tests run: none could be executed, again.** Running `node` by full path still needs approval, so I did not work around it. A combined Bash command for editing the docs also needed approval, so I made those edits with the file tools instead. The change is CSS, two markup attributes and one canvas attribute; no script logic or element id changed. Before merging, please run `node --test tests/a257-*.test.mjs tests/a258-*.test.mjs` and `node scripts/run-pages-gates.mjs`, and try a signature on a real phone.
- **Assumptions:** Changing the stored PNG's shape (600x200 to 600x240) for future signatures is safe, because every viewer sizes it by width. Signatures already saved are unaffected.

## Pass 3: the 3D stage's hint and view buttons in Spanish and French (priority item 1, partial)

- **What changed:** In `website/quote.html`:
  - **Desktop overlap.** The drag-hint column (`#stageFoot`) sat 10px from the bottom on a desktop, the same row as the "Walk it / Top view" buttons, and the hint is centred across the full stage. English is short enough to clear the buttons on an 800px page. The Spanish and French hints are about 525-560px wide, so they ran under "RECORRERLA / VISTA DESDE ARRIBA" on every desktop stage. The walk-mode hint did the same thing. The column now starts at `bottom:50px` at every width, so it is always above the buttons' row. Before, only phones lifted it, to 46px.
  - **Buttons clipped at 320px.** `#viewCtl` was styled inline with only `right:10px`. At 320px the Spanish pair (about 290px) was wider than the room it had, so the left button slid past the stage's edge, and the stage's `overflow:hidden` cut it off. I moved `#viewCtl` into the stylesheet with both `left` and `right` bounds and `justify-content:flex-end`. A pair that doesn't fit now shrinks and wraps its labels onto two lines. The 50px offset leaves room for a two-line button: 10 + 2×11 + 16 = 48px, plus a 2px gap. The box spans the stage, so it passes drags through (`pointer-events:none`) and the buttons take clicks back.
- **Why:** This is the first thing a homeowner sees on their quote, and the page ships in three languages. Text running under the controls, or a control you can't reach, looks broken at the moment of trust.
- **New test:** `tests/a259-quote-stage-hint-clears-view-buttons.test.mjs`. It checks:
  - `#stageFoot`'s bottom clears `#viewCtl`'s bottom plus a two-line button, in the base rule and in every media query.
  - `#viewCtl` is bounded on both sides, packs right, and passes pointer events through, with its children taking them back.
  - No view button carries `nowrap`, and `#viewCtl` has no inline style again.

  a39's structural checks (hint above the credit, no line-count offsets, credit never hidden) are unaffected. `#viewCtl` still exists, and a39 only checks that it does.
- **Tests run: none could be executed, a third time.** `node` by full path still needs approval, so I did not work around it. Shell redirection into this file also needed approval, so I used the file tools. The pixel widths above are estimates from label length and font size (11px Barlow Condensed caps at 0.08em letter-spacing; 12.5px system sans for the hint), not browser measurements. Before merging, please run `node --test tests/a39-*.test.mjs tests/a257-*.test.mjs tests/a258-*.test.mjs tests/a259-*.test.mjs` and `node scripts/run-pages-gates.mjs`. Then look at a Spanish quote at about 700px and at 320px.
- **Assumptions:** On a desktop the hint and imagery credit now sit 40px higher than before, leaving the bottom-left corner empty beside the buttons. I chose a fixed reserved row over a language-dependent `max-width` on the hint because it holds for any translation. The credit is still shown (licence condition) and is only moved.

## Pass 4: the office's invisible ghost buttons and the Settings save bar (priority item 1, partial)

- **What changed:** In `website/dashboard.html`:
  - **Ghost buttons.** `.btn-ghost` was white text on a `#48566B` outline, a style made for the old graphite header. The 3 Dec restyle made the header white and fixed only `header .btn-ghost`. So in the light theme, every ghost button on a white surface showed as an empty outlined box. That included:
    - Settings' **Discard** in the unsaved-changes bar
    - the email composer's **Discard** and **Send later**
    - the run editor's **Cancel**
    - the catalog's **Clear / Open all / Download CSV / Change prices by %**
    - Alerts' **All on / All off**
    - the email-template edit/delete buttons

    The base ghost now uses page ink (`var(--text)`, `var(--line)` outline, `var(--paper)` hover), so it is right in both themes. Sheet title bars are `--brand-ink` (dark) in both themes, and they are the only dark surface that holds ghost buttons. Their Close buttons opt back into white by name (`.sheet-head .btn-ghost`), with a white focus ring, because `--graphite` is near-black in the light theme and would not show. The header's own override is unchanged.
  - **Settings "Unsaved changes" bar.** It reaches the page edges with negative margins equal to `.wrap`'s padding. The margins were -26px down to 761px and -14px below that, but `.wrap` is 18px below 1024px. On a tablet the bar ran 8px off the right edge, which caused a sideways scroll on Settings, and 30px below the page. On a phone it stopped 4px short of each side, with the form showing through. Now it is -18px below 1024px and the unchanged -26/-48px from 1024px up. It also wraps (`flex-wrap`), so "Unsaved changes · Discard · Save Settings" no longer overflows at 320px or in Spanish.
- **Why:** These are office-wide controls: cancel, discard, export, bulk price change. You cannot click a button you cannot read, and Settings is where the owner changes their phone number and prices.
- **Also checked:** I applied a257's "no rule swallowed by another" test to dashboard.html's head stylesheet with a multi-line search. A `{` followed by another `{` with no `}` between them, outside an at-rule, found nothing before the script starts. The stylesheet is clean of that defect.
- **New test:** `tests/a260-office-ghost-buttons-are-visible.test.mjs`. It reads the head stylesheet into (media, selector, body) rules and checks:
  - the base ghost is never white text
  - sheet-head ghosts are white, with a white focus ring, and the title bar is still dark
  - the ghost hover comes after `.btn:hover`, so it doesn't fall back to orange
  - the bar's margins equal `.wrap`'s padding at both breakpoints, with no stray breakpoint
  - the bar wraps
- **Tests run: none could be executed, a fourth time.** `node` by full path and running any Python file both need approval, so I did not work around it. This change is CSS only: no element id, markup, script or i18n key changed, so the syntax, id and wiring gates have nothing new to read. No existing test or script refers to the changed values (I searched `tests/` and `scripts/` for `btn-ghost`, `set-dirty` and `#48566B`). Before merging, please run `node --test tests/a260-*.test.mjs` and `node scripts/run-pages-gates.mjs`. Then look at the light theme: Settings with a changed field, the Catalog toolbar, and New email.
- **Assumptions:** The owner's new top-priority item (Google 3D Earth on site and phone) appeared in NIGHT_SHIFT.md while this pass was in progress. This pass was already finished and self-contained, so I committed it first rather than throw it away, and the 3D item is next. I made the ghost buttons follow the page rather than switching them to `.btn-grey`. That keeps every class name and selector the JS and tests use, and keeps ghost (quieter than grey) as a separate visual level.

