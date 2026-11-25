# UX and product improvements

25 November 2026, build **956**.

**Read the limit first.** There is no device and no emulator here, and I am
not to screenshot yours. I have seen the **website**, at desktop and 375px,
in a real browser. I have **not seen a single one of the app's 30 screens**.
Everything app-side below is read from code, and is phrased so you can tell
which is which.

A UX document written without looking is a list of guesses. This one says
where it looked.

---

## 1. One bug class, wearing different clothes

Most of the product defects found in this work are the same mistake:
**an empty answer rendered as good news.**

| where | what the user saw | what was true |
|---|---|---|
| admin console pay figure | `0` | "I could not read that figure" |
| the follow-up panel | an empty due-list under a ticked master switch | every individual rule was off |
| the quote page | fields quietly missing | the page could not read them |
| the Jobs tab, "Blocked" view | no jobs | it read a column it never selected |
| five mail folders | the Inbox | the folders were never wired |

The product rule that follows, and it is a design rule rather than a code
one:

> **A screen must distinguish "nothing to do" from "nothing is looking".**
> Zero, empty and blank are three different sentences and the user cannot
> tell them apart unless the screen says which one it means.

`a89` now enforces that for the follow-up panel specifically. Nothing
enforces it generally, and `dashboard.html` is 34,425 lines — the largest
unaudited surface in the product, and the most likely place for more of
these.

**Recommended:** when you next open a panel for any other reason, make its
empty state say which kind of empty it is. Not a sweep — a habit.

---

## 2. The website, from actually looking at it

At desktop and at 375px it reads as a credible commercial product: dark navy
ground, one orange accent used for one CTA and one headline clause, condensed
display type at a confident size, a product illustration showing the real
takeoff rather than a stock photo, and "Built by a fence contractor, on his
own jobs" doing real work. At phone width the type stays large, the primary
CTA goes full width, and nothing scrolls sideways.

Three things are wrong, and only looking found them.

### 2.1 The hero shows two zeros — fix this first

The takeoff panel beside the headline reads `Concrete bags 0` and
`248 ft priced from your catalog — $0`.

The intent is obvious once you know the product: prices come from *your*
catalog, so there is nothing to show until you load one. To a contractor
seeing it for the first time it reads as software that counted nothing — on
the single screen he judges you by. The counts are the impressive part; the
`$0` undercuts them.

Put plausible figures in with a quiet "example" label, or drop the price row
and let the counts carry it.

### 2.2 A phone cannot reach Pricing from the header

"What it does", "How a job runs" and "Pricing" are in the DOM at 375px
(`ref_7` resolves) but hidden by CSS, and **there is no menu button**. Most
visitors are on a phone, and for them the header has no navigation at all.

Either show a compact menu, or keep Pricing visible beside Sign in.

### 2.3 The live wordmark still reads FENCEFLOW

Fixed and committed, not live, because nothing has been pushed. Noted so it
is not diagnosed twice.

---

## 3. App-side, from code only

Each of these is a structural claim that does not need a screenshot — but
none of them is a judgement about how the screen *looks*.

### 3.1 The curved-fence tool is new, not restored

It was built, tested, and had no chip in the mode list, so nobody had ever
used it. One line made it reachable (`5fd5787`).

Its three hint strings **have no display site**, so the first person to open
it gets no on-screen guidance for a tool nobody has ever used. That is the
one app-side thing I would fix before anyone touches it.

### 3.2 A wizard step that only advances

One step in the flow verifies nothing — it collects a confirmation and moves
on. A step that cannot fail is a click, not a check, and it teaches the user
that the steps are decoration.

### 3.3 Every failure reason needs a screen that resolves it

Several refusal paths tell the user *why* something was refused and give them
nowhere to go. A reason with no remedy is a dead end: the user now knows the
name of their problem and still cannot act. Each distinct refusal reason
should land on a screen where the thing can be fixed.

### 3.4 Four settings with no switch, and one flag with no reader

Four settings have a stored value that no screen can change, and one safety
flag is written and never read. Both shapes are the same failure: a control
that looks like a control and is not wired to anything. Either wire them or
remove them — a half-wired setting is worse than an absent one, because
somebody will set it and believe it took effect.

### 3.5 A wiped account should say so

When an account's data has been cleared, the app currently shows what an
empty account shows. Those are different situations and the second one needs
a notice, for the same reason as §1.

---

## 4. Deliberately not recommended

**A visual redesign.** The measurement is in
`BRAND_AND_DESIGN_RECOMMENDATION.md`: the app and the website agree to the
*exact hex* on both accents (`#FF5A1F`, `#0E8C7B`), share Barlow Condensed as
the display family, and differ only on three neutrals by a few points.
`Color.kt` carries the reasoning for every choice, and the font is bundled
rather than downloaded for a stated reason — *"the first cold start in a yard
with no signal would render fallback, and the first cold start in a yard is
exactly this app's job."* Replacing that would be churn, and would discard
better reasoning than I could substitute.

**A name.** There is a live USPTO application in the same classes, serial
50012622, claiming first use in 2023, and the refusal reason has not been
read. Whether "FenceFlowApp" clears the cited mark is a legal judgement;
adding "App" to a contested mark is a weak distinction on its face. Read the
refusal, buy fifteen minutes of an attorney's time, decide once. It is cheap
today and gets expensive once quote links are bookmarked and an APK is signed
under the name.

---

## 5. What a real app UX review would need

One of:

- you, with the app in your hand, going screen by screen; or
- a debug build running on an emulator in this session.

Until then nobody should write a screen-by-screen critique of this app,
including me. What is above is the part that can be established without
looking, and it is deliberately short for that reason.
