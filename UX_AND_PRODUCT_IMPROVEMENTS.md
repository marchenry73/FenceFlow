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

`a89` now enforces that for the follow-up panel specifically.

### The dashboard was swept for it on 26 November, and this was right

The sentence above used to end *"`dashboard.html` is 34,425 lines — the
largest unaudited surface in the product, and the most likely place for more
of these."* It was. **Nine more**, five of them money:

| where | what the owner saw | what was true |
|---|---|---|
| the new-job wizard | a gate priced at $20/ft | the settings row had not been read |
| the Jobs map | a job absent from the map, permanently | the geocoder returned 500, once |
| the Jobs map's empty state | "addresses need street, city and ZIP" | the lookup service was down |
| Trash | "Nothing has been deleted" | a table could not be read |
| the Mail tab | gone, until the next sign-in | one RPC blipped |
| Billing | "No payment requests yet" | the payment list was refused |
| a job sheet | "No change orders on this job" | the change-order read failed |
| App logins | "0 of 3 used" | nobody counted them |
| the Crew tab | "No crew members yet" | the crew list could not be read |

`FULL_BUG_AUDIT.md` §3d is the engineering record (B-42…B-50);
`tests/a238-the-dashboard-says-which-empty-it-is.test.mjs` holds the rule for
each, running the real functions out of the page.

**Two of these were worse than a wrong sentence.** The map one **writes**: a
permanent `0,0` on the job, nothing in the product to undo it, nothing to
retry, twenty-five jobs a batch. And the wizard's wrote a **made-up price**
into a job that becomes a signed quote.

**The crew one was the widest-reaching and was done last, on its own.**
`loadAll` set `employees = roster.error ? [] : ...`, so a failed crew read
showed a company with a full crew as having **none** — and every assignment
picker on every job was empty with it, which is how an owner comes to re-add
people who were already there. `employees` is read in 96 places in this file;
only one of them renders an empty state keyed on it, which is what let the fix
stay small.

**Still recommended, and now with eight more reasons:** when you next open a
panel for any other reason, make its empty state say which kind of empty it
is. Not a sweep — a habit. The nine above all came from one afternoon of
grepping two shapes: `catch` blocks that paint, and `error ? [] : (data ||
[])`. Sixteen of the second shape exist in that file and most are deliberate
and say so — which is what made the three that were not stand out.

---

## 2. The website, from actually looking at it

At desktop and at 375px it reads as a credible commercial product: dark navy
ground, one orange accent used for one CTA and one headline clause, condensed
display type at a confident size, a product illustration showing the real
takeoff rather than a stock photo, and "Built by a fence contractor, on his
own jobs" doing real work. At phone width the type stays large, the primary
CTA goes full width, and nothing scrolls sideways.

Three things are wrong, and only looking found them.

### 2.1 ~~The hero shows two zeros~~ — WITHDRAWN, this was my instrument

I reported that the hero's takeoff panel read `Concrete bags 0` and `$0`, and
put it first on the list. **It was wrong**, and it stays here struck through
rather than deleted, because the way it was wrong is the useful part.

The figures are a count-up animation driven by `requestAnimationFrame`. The
Claude browser pane was **hidden**, and a hidden pane is not composited, so
rAF never fires — while `document.visibilityState` still reports `"visible"`
and `document.hidden` is `false`. The page cannot tell it is frozen, and
neither could I. Measured: **0 frames in one second** hidden, 26 in four
seconds once shown.

Shown, every counter lands: Line posts **31**, Corner posts **2**, End posts
**2**, Gate posts **2**, Panels **34**, Concrete bags **37**, and
**$9,840**. The hero is fine.

Worth saying plainly: I had this trap written down before I hit it. A visual
check through an instrument needs the instrument checked first.

### 2.2 A phone could not reach Pricing from the header — **FIXED**

"What it does", "How a job runs" and "Pricing" were all in the DOM at 375px
and hidden by CSS, with **no menu button**. Most visitors are on a phone, and
for them the header had no navigation at all — including the one link that
converts.

Fixed by exempting Pricing from the phone hiding rule rather than building a
menu: three links do not need one, and "What it does" and "How a job runs"
are a scroll away. `a234` is now a deploy gate.

**And the first attempt at it was worse than the bug.** Keeping Pricing made
the header 90px tall, stacked EN/ES/FR down the right-hand side and wrapped
"Sign in" onto two lines. It measured perfectly — *Pricing is visible, inside
the viewport, no horizontal scroll* — and looked broken. One screenshot said
no. The header is now one 64px row at 375px, measured and looked at:

```
FENCEFLOWAPP   Pricing   [ Sign in ]   EN · ES · FR
```

Honest remaining limit: below about 340px the wordmark and "Pricing" sit
flush with no gap. Nothing overlaps and nothing scrolls sideways, but it is
tight. The wordmark scales with `clamp(16px,5vw,21px)` rather than stepping,
so it degrades smoothly rather than suddenly.

### 2.3 The live wordmark still reads FENCEFLOW

Fixed and committed, not live, because nothing has been pushed. Noted so it
is not diagnosed twice.

---

## 3. App-side, from code only

Each of these is a structural claim that does not need a screenshot — but
none of them is a judgement about how the screen *looks*.

### 3.1 The curved-fence tool is new, not restored — **hints now wired**

It was built, tested, and had no chip in the mode list, so nobody had ever
used it. One line made it reachable (`5fd5787`).

Its three hint strings had **no display site**, so the first person to open it
got no guidance at all — on the one mode where each of three taps does
something different. Now wired, in the same shape Attach uses: the hint names
which tap it is waiting for, from `curveTaps.size`, in all three languages that
were already translated.

Still not seen on a screen. The strings resolve and the state they read is
already collected in the composable, which is as far as code can establish;
whether the strip sits where a thumb is about to tap needs the app in a hand.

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

### 3.5 Seventy strings nothing can show — and why that is mostly clutter

`values/strings.xml` declares 2,273 names. **70 of them are referenced nowhere
in `app/src`.** Translated into Spanish and French, in several cases, and
unreachable.

The alarming reading is 70 missing features. It is not the right one, and the
test that separates them is whether any code stands behind the words:

- `acct_trash_delete_for_good`, `_purge_warning`, `_select_all`,
  `_delete_selected`, `vm_permanently_deleted` and nine more describe a bulk
  permanent-delete flow in the Trash screen. Searched for the backing code:
  there is **no** `permanentlyDelete`, `deleteForGood` or `purgeTrash` anywhere
  in the app. So it is a plan that was written down and not built — not a built
  feature with no door.
- `jd_payment_sms_body`, `jd_payment_email_subject`, `jd_text_link`,
  `jd_email_link` and four more describe texting or emailing a payment link.
  Same answer: no backing code.
- `status_draft` and `status_sent` are plain duplicates. The app shows
  `home_status_draft` and `home_status_sent`. Same for `survey_drag_point` and
  `misc_survey_adjust_hint`, which duplicate the adjust hint that is wired.
- `attach_gap` — *"These two ends are X apart. Attaching them moves neither
  one"* — settles it. I nearly filed this one as a real miss: a message that
  would explain a confusing state, with nowhere to appear. The code retired it
  **on purpose** and says so at the site: *"Attaching now CLOSES the gap, so
  the old wording ... became untrue the day that landed. `.attach_gap` ... is
  retired here."* It was replaced by `attach_moves`, which names the side that
  moves and what that does to its footage. The orphan is the old sentence, not
  a missing screen.

So: dead weight and translation cost, not absent features. Worth a clean-out,
not worth a release. It is recorded here mainly so nobody diagnoses it twice
and concludes the Trash screen lost its delete button.

The distinction matters because the curved-fence hints in §3.1 were the other
kind: the backing code existed, was reachable, and had working state — only the
words never reached the screen. One is clutter; the other was a tool nobody
could learn to use.

Two modes still have no hint at all — **GATE** and **MARKER**, the other eight
of ten have one. Neither has an orphan string waiting for it, and both are a
single tap that produces something visible immediately, which is why they are
listed here as a question rather than a defect: worth a look with the app in
hand, not worth a change from reading the code.

### 3.6 A wiped account should say so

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
