# Splitting `website/dashboard.html` into ES modules

No bundler exists (no `package.json`, no vite/webpack). This is a static
GitHub-Pages site: any split has to work as plain
`<script type="module" src="...">` with zero build step, forever.

## The trap this plan avoids

The test suite lifts functions straight out of `dashboard.html`'s source text
(`grab()`/`new Function()`) rather than importing them. Move a function into
an external file without telling the harness, and the harness's regex simply
stops seeing it -- the test still passes, just against nothing. That is worse
than a broken test: it looks green.

**Rule: update every harness that scans dashboard.html BEFORE moving the code
it scans, prove it still passes against the unmodified page (zero behaviour
change), then move code, then prove the moved code is still covered by
temporarily breaking it and watching the relevant test fail.**

## What may move (first slice, done)

`website/js/lib/pay.mjs` -- `decodeRunPoints`, `runLengthFt`, `runBuiltFeet`,
`jobBuiltFeet`, `shiftCountsForPay`, `perFootShareFeet`, `perFootPayForJob`,
`perFootCredits`. Chosen because:
- Pure: no DOM, no Supabase, no closed-over page globals.
- Self-contained: the only things they call are each other.
- Already covered by dedicated tests (`tests/per-foot-pay.test.mjs`,
  `tests/downstream-pay-overtime.test.mjs`, `tests/catalog-run-viewer.test.mjs`,
  `tests/perfoot-phone-office-parity.test.mjs`), so the "still covered" check
  had real tests to run rather than needing new ones written from scratch.

Imported back into the page via one `import { ... } from './js/lib/pay.mjs';`
at the top of the existing `<script type="module">` -- no second script tag,
no globals reintroduced.

Harnesses updated to search both `website/dashboard.html` and
`website/js/lib/pay.mjs`: `tests/per-foot-pay.test.mjs`,
`tests/downstream-pay-overtime.test.mjs`, `tests/catalog-run-viewer.test.mjs`,
`tests/perfoot-phone-office-parity.test.mjs`. `tests/dashboard-syntax.test.mjs`
and `tests/dashboard-undefined-calls.test.mjs` were extended to discover
`<script type="module" src="...">` tags generically, concatenate that file's
source into their existing sweeps (id lookups, undefined-call sweep), and
`node --check` it on its own -- so the NEXT module extracted needs no further
harness surgery for those two files, only for whichever function-specific
test grabs it by name.

Proof coverage didn't drop: broke `perFootShareFeet` in `pay.mjs` (made it
always return 0), watched `tests/per-foot-pay.test.mjs` fail with a real
assertion diff, restored it, watched it pass again.

## What moved (second slice, done -- 7 Dec 2026)

`website/js/i18n/en.mjs`, `es.mjs`, `fr.mjs` and `website/js/i18n.mjs`.

`const TL` was a single 574,099-byte literal inside `dashboard.html` -- 24.6%
of the file -- holding all three languages. Every visitor downloaded all three
to read one. The page went from 2,334,997 to 1,762,418 bytes (24.5% smaller),
and an English-reading office no longer fetches the ~390 KB of Spanish and
French at all.

**One file per language, not one `i18n.mjs`.** Slice 1 of the list below said
"move `TL` and `tr()` into one module", and that is what the page's load size
needed to be told apart from: one module is the same bytes over one extra
request, so it would have shrunk `dashboard.html` by a quarter and saved a
visitor nothing. English is imported eagerly (`tr()` falls back to it for any
key a translation is missing, so it has to be there before the first label is
drawn); Spanish and French are fetched by `i18nUse()` the first time somebody
picks them.

### What moved and what did not

Moved: `TL`, `LANG`, `tr()`, and the language pick that used to be an IIFE
beside `let LANG`.

Stayed on the page: `applyStaticText()` and `setLang()`. Both touch the DOM
(`document.querySelectorAll('[data-t]')`, `$('langPicker')`,
`fillReferralOptions`, `renderFollowUps`), which the rule at the bottom of this
file forbids a module from doing. `setLang()` became `async` because the file
it needs may not be here yet.

### Two traps this slice had to get right

**`TL[code]` no longer answers "is there such a language".** It answers "has
that language been downloaded". The old `setLang` opened with
`if (!TL[code]) return`, which post-split refuses Spanish on a page that has
not fetched Spanish -- a dead language picker that no existing test could see.
`I18N_LANGS` is the list of languages that EXIST; `TL` is the list that are
HERE. Red-run proof: putting `if (!TL[code])` back into `i18nUse()` makes
`tests/a254-one-language-is-downloaded.test.mjs` fail 3a-3c.

**`LANG` is a live binding, deliberately.** `export let LANG` in `i18n.mjs`,
read (never assigned) by the twelve `toLocaleDateString(LANG, ...)` call sites
still on the page. A page-local copy kept in step by hand would be a second
store for one fact, which is how this repo has broken before
(`MEMORY.md`, "FenceFlow two company stores"). `i18nUse()` is the only writer.

**The language settles before any other top-level statement.** The `await
i18nUse(i18nPreferred())` sits exactly where the old synchronous IIFE sat, at
the top of the module body, so anything built at script load that reads `LANG`
or `tr()` still gets the office's real language rather than one frame of
English.

### Harnesses updated BEFORE the code moved

Seventeen files read the translation table, each with its own copy of the same
`indexOf("const TL = {")` brace-walk. They now ask
`tests/a27-pricelist-lib.mjs` instead -- `loadTL()` for the object,
`tlRegionText()` for the whole table as source text, `tlLangText(code)` for one
language's block -- and the lib finds the table whether it is still a literal on
the page or three module files. `tlRegionText()` reassembles the three files
into the exact shape the text-reading harnesses already expect, and
`split_i18n.py` refused to write anything until that reassembly was proved
**byte-identical** to the region it replaced (574,099 chars, both ways).

Converted: `a196`, `a198`, `a246`, `a25`, `a38-payment-methods-office`,
`a4-labour`, `a46-catalog-height-office-editor`, `a253`, `catalog-run-viewer`,
`downstream-pay-overtime`, `mail-job-sheet`, `mail-render`,
`office-job-changes-merge`, `office-language-parity`, `office-owner-asks`,
`reports-est-vs-actual-wired`, `reports-orphans-resolved`.

`a196`'s own stripper-has-teeth check anchored on `function tr(key) {` in
`dashboard.html`. That anchor was going to vanish, so it now anchors on
`applyStaticText()`, which does not (`MEMORY.md`, "Guards pinned to names
rot").

`tests/dashboard-syntax.test.mjs` only ever followed
`<script type="module" src="...">` TAGS. The split does not use those -- it
uses `import ... from './js/....mjs'` inside the inline module -- so
`js/lib/pay.mjs` from slice 1 was never `node --check`ed and never folded into
the id sweep, and a typo in it would have shipped green. It now follows static
import specifiers, one level deep as well (`i18n.mjs` imports its own language
files), and fails loudly if a page imports local modules and it resolves none
of them. Proved with teeth: appending `function broken( {` to `pay.mjs` makes
it report `FAIL website\js\lib\pay.mjs (module, imported by dashboard.html)`.

### Coverage did not drop -- and grew

Every check above reads the table as DATA, so not one of them could tell
whether the page downloads one language or three. The thing the slice was for
had no test. `tests/a254-one-language-is-downloaded.test.mjs` runs the real
module (imports it, does not slice it) and 22 checks cover: only English is
loaded at import; the other two are known to exist while absent; `tr()`'s `%s`
substitution; picking Spanish fetches Spanish and NOT French; a key missing
from Spanish falls back to English rather than to blank; an unknown language
changes nothing; a not-yet-downloaded language is still accepted; and the saved
/ browser / private-window language pick.

Red runs, each watched to fail:
- All three languages imported eagerly (the split undone) -> 1a, 1c, 3d fail,
  naming `loaded: en,es,fr`.
- `if (!TL[code])` back in `i18nUse()` -> 3a, 3b, 3c fail.
- One Spanish key deleted from `es.mjs` -> `office-language-parity` fails.

## Ordered list of future slices

1. ~~**Translation table (`TL`) and `tr()`.**~~ DONE, 7 Dec 2026 -- see
   "What moved (second slice)" above. Later modules import
   `{ tr } from './js/i18n.mjs'` rather than relying on a page global.
   `applyStaticText()` and `setLang()` stayed on the page: both are DOM code,
   which the rule at the bottom of this file forbids moving.
2. **Readiness/reports pure maths** (`jobReadiness`, the report aggregate
   functions `tests/reports-math.test.mjs` and `tests/job-readiness.test.mjs`
   lift). Same shape as this slice: pure, already tested standalone with
   injected stand-ins for `money`/`d`/`netPaid`.
3. **`visibleJobs()` and the `q()` paging helper** (`tests/test-fixture-filter.test.mjs`
   covers `visibleJobs`). `q()` closes over the `db` client today; it needs
   `db` passed as a parameter to be pure enough to move.
4. **Catalog / materials / manufacturers and pricing tiers.** Their own
   `ensure*`/CRUD functions, relatively low cross-tab coupling.
5. **`loadAll()` and the app shell (tab switching, global state, `db` init)
   move last**, once every module it calls has already been extracted --
   at that point it becomes a thin orchestrator.

## The rule for what may move

- Pure only: no DOM, no Supabase call, no reference to a page-level global
  that isn't passed in as a parameter or imported.
- Already covered by a standalone test, or gets one in the same change --
  never move code and lose the only test that exercised it.
- One module's worth at a time. Land the harness update with zero behavior
  change first, run the full suite, THEN move code, THEN run the full suite
  again and deliberately break the moved code once to prove the tests still
  see it.
