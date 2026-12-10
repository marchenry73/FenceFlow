# NIGHT SHIFT MISSION - FenceFlow

## Strict Rules
- NEVER push to main/master, NEVER deploy to production, NEVER touch secrets or .env.
- Make ONE high-impact improvement per cycle, run all build & test checks, re-verify your diff, and commit ONLY when everything passes.
- Mark done items [x], add new bugs/polish findings under Discovered Backlog, and append a summary to MORNING_REPORT.md.
- Never settle: once items are done, re-audit UX, mobile layout, edge cases, dead controls, and tests and keep improving.

## Priority Queue
- [ ] Review and simplify website/dashboard.html & website/quote.html layout, option placement, and mobile usability.
  - [x] 2026-12-10: quote.html deposit sub-lines ("$250 paid, $750 due" and what the deposit is for) never got their quieter style, because `.totals div.depnote` was nested inside `.totals div`'s declarations. Rule moved out to the top level; a257 test guards it.
  - [x] 2026-12-10 (pass 2): the approve/sign block at 390px. The signature canvas (600x200 buffer, 3:1) was drawn in a 100% x 150px box, about 2.2:1 on a phone, so the saved PNG came out about 1.4x wider than what was drawn, and squeezed the other way on a laptop. The box now takes the buffer's ratio (buffer now 600x240, so the pad is about 131px tall on a phone). The type/draw buttons were `role="tab"` with `aria-pressed`, so screen readers announced them as unselected tabs; they are plain toggle buttons now. a258 guards both.
  - [x] 2026-12-10 (pass 3): the quote.html stage overlays with long es/fr strings. The phone layout was already fine at 390px. On desktop, though, the hint column shared the view buttons' `bottom:10px` row, and the es/fr drag hint (~525-560px wide, centred) ran under "Recorrerla / Vista desde arriba" on every stage up to 800px. At 320px the es button pair (~290px) slid past the stage's left edge and got clipped. `#stageFoot` now starts at 50px at every width. `#viewCtl` moved into the stylesheet, bounded left and right, and packs right so its labels wrap instead. a259 guards it.
  - [ ] Still to do: dashboard.html (32k lines, so it needs slicing per tab).
- [ ] Wire 3D Google Earth Fence Studio (website/earth3d.html + Android Earth3DSurveyScreen.kt) with clean fallback when no API key is configured.
- [ ] Run every website test gate in .github/workflows/pages.yml and fix any failures.
- [ ] Audit Android app (app/) screens, navigation, and run unit tests (./gradlew testDebugUnitTest).
- [ ] Re-verify pricing parity and edge cases across app, website, and supabase/functions/_shared/pricing/.

## Discovered Backlog
- [ ] (Claude adds newly discovered bugs, polish, and UX improvements here every pass)
- [ ] Night-shift sessions can't run `node` or `./gradlew`: node isn't on the Git Bash PATH (it's at `%LOCALAPPDATA%\Programs\nodejs\node.exe`), and calling it by full path or running `./gradlew` needs approval. Allow both, or add node to PATH, so the gates actually run overnight.
- [ ] Run `node --test tests/a257-quote-css-has-no-swallowed-rule.test.mjs` and `node scripts/run-pages-gates.mjs` once by hand (both written 2026-12-10, never executed). If green, add a257 to pages.yml as a deploy gate.
- [ ] The priority item names `website/earth3d.html` and `Earth3DSurveyScreen.kt`, but neither file exists. The 3D studio is `website/fence3d.html` (commit 5671dbf1). Reword that item against the real files before working on it.
- [ ] Run `node --test tests/a258-quote-signature-pad-keeps-its-shape.test.mjs` (written 2026-12-10, never run). Then draw a signature on a real phone at 390px, approve a test quote, and check the downloaded copy shows it unstretched.
- [ ] quote.html's signature buffer is a fixed 600x240 whatever the screen's devicePixelRatio, so saved strokes are soft on a 3x phone. Scaling the buffer by DPR (capped, to stay well under quote-view's 300 KB MAX_SIGNATURE_BYTES) would sharpen it.
- [ ] Run `node --test tests/a39-*.test.mjs tests/a259-*.test.mjs` (a259 written 2026-12-10, never run). Then open a quote in Spanish (`?lang=es`) at about 700px and at 320px and check the hint clears the Walk/Top buttons and both buttons stay on the stage.
- [ ] quote.html's `#stageHint` has only a text-shadow and no backing, so over dark or busy satellite imagery the 11.5px phone hint can be hard to read. Give it the same translucent pill `#mapNote` uses.
- [ ] Apply the a257 "no rule swallowed by another" walker to every website/*.html `<style>` block, not just quote.html, once it can be run and checked against intentional nesting.
