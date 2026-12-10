# NIGHT SHIFT MISSION - FenceFlow

## Strict Rules
- NEVER push to main/master, NEVER deploy to production, NEVER touch secrets or .env.
- Make ONE high-impact improvement per cycle, run all build & test checks, re-verify your diff, and commit ONLY when everything passes.
- Mark done items [x], add new bugs/polish findings under Discovered Backlog, and append a summary to MORNING_REPORT.md.
- Never settle: once items are done, re-audit UX, mobile layout, edge cases, dead controls, and tests and keep improving.

## Priority Queue
- [ ] Review and simplify website/dashboard.html & website/quote.html layout, option placement, and mobile usability.
- [ ] Wire 3D Google Earth Fence Studio (website/earth3d.html + Android Earth3DSurveyScreen.kt) with clean fallback when no API key is configured.
- [ ] Run every website test gate in .github/workflows/pages.yml and fix any failures.
- [ ] Audit Android app (app/) screens, navigation, and run unit tests (./gradlew testDebugUnitTest).
- [ ] Re-verify pricing parity and edge cases across app, website, and supabase/functions/_shared/pricing/.

## Discovered Backlog
- [ ] (Claude adds newly discovered bugs, polish, and UX improvements here every pass)
