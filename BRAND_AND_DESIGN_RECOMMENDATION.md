# Brand and design — recommendation

24 November 2026, against build 953.

The brief asks for "a complete visual redesign" and for the product to "look
like a modern, premium commercial SaaS product". **My recommendation is not to
redesign it**, and the rest of this document is the evidence for that, plus the
things I can see that are actually worth changing.

I say that having looked at the live site rather than only read its source —
which matters, because I was about to write design advice about pages I had
never seen.

---

## 1. There is already a design system, and it is applied

Not asserted from the code reading alone; measured across both surfaces.

| | Android app | Website | agree? |
|---|---|---|---|
| display family | Barlow Condensed (bundled) | Barlow Condensed (Google Fonts) | **yes** |
| body | system | IBM Plex Sans | different by medium, reasonable |
| accent, orange | `#FF5A1F` (`SafetyOrange40`) | `#FF5A1F` (`--orange`) | **exact** |
| accent, teal | `#0E8C7B` (`SteelTeal40`) | `#0E8C7B` (`--teal`) | **exact** |
| ground | `#0F1826` (`Graphite20`) | `#0B1220` (`--ink`) | near, not exact |
| paper | `#F7F8FA` (`Neutral98`) | `#F6F7F5` (`--paper`) | near, not exact |

Two independently-built surfaces agreeing to the exact hex on both accents and
sharing a display family is not an accident, and `Color.kt` carries the
reasoning for each choice:

> Deep graphite-navy — steel/structural, not earthy. Reads as "industrial pro"
> not "organic".
> Vivid safety/hazard orange — construction-site punch.
> Steel teal — a cool accent for a third layer of hierarchy … so the palette
> isn't just a two-note orange-on-navy.

The font choice carries its own reason, and it is a good one:

> Bundled rather than downloaded … a downloadable font arrives through Play
> Services, which means the first cold start in a yard with no signal would
> render fallback — and the first cold start in a yard is exactly this app's
> job.

On the web each page loads exactly the families it uses — checked page by page,
six pages, no page naming a family it does not fetch and none fetching one it
does not use.

**A palette chosen for a stated reason, applied to the hex across two codebases,
with its typography loaded correctly, is not a product that needs a visual
direction established.** Replacing it would be churn, and it would throw away
reasoning better than anything I could substitute in an afternoon.

---

## 2. What the site actually looks like

I opened `fenceflowapp.com` at desktop and at 375px.

It reads as a credible commercial product: dark navy ground, a single orange
accent used for one CTA and one headline clause, condensed display type at a
confident size, a product illustration showing the actual takeoff rather than a
stock photo, and the positioning line "Built by a fence contractor, on his own
jobs" doing real work. At phone width the type stays large, the primary CTA
goes full width, and nothing scrolls sideways.

This is **not** the weak half of the product. The weak half is the unanswered
commercial questions in `GO_LIVE_CHECKLIST.md` §0.

### Three things I can see that are worth changing

**2.1 ~~The hero demo shows two zeros.~~ WITHDRAWN — this was my instrument,
not the site.**

I reported that the takeoff panel read `Concrete bags 0` and
`248 ft priced from your catalog — $0`, and recommended fixing it first.
That was wrong, and it is left here rather than deleted because of how it
went wrong.

Those figures are a count-up animation (`data-count="31"`, `data-money="9840"`)
driven by `requestAnimationFrame`. **The Claude browser pane was hidden**, and
a hidden pane is not composited, so rAF never fires — while
`document.visibilityState` still reports `"visible"` and `document.hidden` is
`false`, so the page cannot tell it is frozen. Measured: **0 frames in one
second** hidden, 26 in four seconds once shown.

With the pane visible, every number lands:

```
Line posts 31 · Corner posts 2 · End posts 2 · Gate posts 2
Panels 34 · Concrete bags 37 · 248 ft priced from your catalog  $9,840
```

The hero is fine. **Nothing to do here.** I had this exact trap written down
and still walked into it, which is why the correction is this long: a page
reporting itself visible is what makes the wrong reading convincing.

**2.2 The header navigation disappears on a phone with nothing to replace it.**
"What it does", "How a job runs" and "Pricing" are in the DOM at 375px
(`ref_7` resolves) but hidden by CSS, and there is no menu button. A visitor on
a phone — which is most of them — cannot reach Pricing from the header at all.
Either show a compact menu or keep Pricing visible beside Sign in.

**2.3 The live wordmark still reads FENCEFLOW.** Fixed in this work and
committed; it is not live because nothing has been pushed. Mentioned so it is
not re-diagnosed.

---

## 3. The name — the one brand decision that is genuinely open

This is the part worth your attention, and it is not a design question.

There is a live USPTO application, **serial 50012622**, in the same classes,
claiming first use in 2023. The product has already been renamed once in the
code, from FenceFlow to **FenceFlowApp** (commit `58df9f9`, "everywhere it is
the name"), and this work finished that sweep where a name split across an HTML
tag had hidden from it.

**I am not recommending a name**, because the information that decides it is
not in my reach:

- the refusal reason on that application has not been read;
- whether "FenceFlowApp" is far enough from the cited mark is a legal judgement,
  not a branding one, and adding "App" to a contested mark is a weak distinction
  on its face;
- domain availability does not establish freedom to use.

**What I would do, in order:** read the refusal document; take fifteen minutes of
a trademark attorney's time with it; and only then decide. If a change is
needed, the cost is low *today* — one wordmark in six pages, one Android string
table, a domain, and the mail domain — and rises steeply once contractors have
bookmarked a quote link and an APK is signed under the name.

If a change is forced, the direction I would argue for is a name that is not a
compound of "fence" and a generic noun, because that is the crowded space the
collision came from. I would not spend effort on this until the refusal is read.

---

## 4. What I cannot assess, and will not pretend to

**The Android app's appearance.** I have no device, and I am not to screenshot
yours. Everything above about the app is read from `Color.kt`, `Type.kt`,
`Theme.kt` and `Dimens.kt` — a palette and a type scale, not a rendered screen.
I have not seen a single one of its 30 screens.

So: no screen-by-screen redesign, no claim that the dashboard's hierarchy is
right or wrong, no opinion on empty states, loading states or touch targets in
practice. A design audit of the app needs someone looking at it — you, with the
app in your hand, or a build on an emulator here.

The one app-side thing worth saying without seeing it: the **curved-fence tool
became reachable in this work and has never been used by anyone**, and its three
hint strings have no display site, so it will give no on-screen guidance. That
is a design gap I know about only because I wired the chip.

---

## 5. Recommendation, in one place

1. **Do not redesign.** The system is coherent, reasoned and applied. Spend the
   effort on §0 and §1 of the go-live checklist instead.
2. ~~Fix the hero's two zeros.~~ **Withdrawn — see §2.1.** The counters work;
   my browser pane was hidden, and `requestAnimationFrame` does not run in a
   hidden pane.
3. **Give the phone header a way to reach Pricing.**
4. **Read the USPTO refusal before thinking about names.** Then decide once.
5. **Align the three near-miss neutrals** to one source of truth — `--ink`
   against `Graphite20`, `--paper` against `Neutral98`, `--text` against
   `Neutral10`. They differ by a few points each and nobody would see it; the
   value is that the next person has one place to read the answer.
6. **Look at the app yourself**, or put a build in front of me, before anyone
   writes an app design document.
