# Competitor research — fencing contractor software

**Research date: 2026-11-24.** Every price below was read on that date unless stated
otherwise. Prices move; re-read the cited page before quoting a figure to a prospect.

This document holds **sources and findings only**. The comparison against FenceFlowApp
and the recommendations live in `COMPETITIVE_FEATURE_MATRIX.md`.

There is an older pass at this in `docs/overnight-2026-10-24/COMPETITORS.md` (2026-10-24).
It is still broadly right on prices but **stale in one place that matters**: it records
FenceFlowApp's trial as "14 days, card up front". The live site now offers a free first
month with no card (`website/index.html:566-570`, backed by
`supabase_r75_first_month_free.sql`). Prefer this document where the two disagree.

---

## 0. How to read the evidence tags

- **[read]** — I fetched the page and read it.
- **[snippet]** — only a search-result summary was available; the page refused the fetch.
  Weaker. The URL is given so it can be checked by hand.
- **[vendor]** — published by a vendor about itself. Fine for its own pricing and feature
  list, worthless as evidence about a rival.
- **[rival-blog]** — published by a competing vendor about somebody else. **Not used as
  feature evidence anywhere in this document.** Flagged where it was the only thing on
  offer, so the gap is visible.
- **Cannot verify** — no source found, or the source was blocked. The blocker is named.

### What blocked this research, up front

- **Capterra, G2, GetApp, Software Advice and TrustRadius all returned HTTP 403** to
  automated fetches. Every complaint attributed to those sites below is a search-result
  summary, not a page I read. Treat them as signals, not samples.
- **No Reddit or contractor-forum threads surfaced at all** on any search. So there is
  effectively **no peer-to-peer evidence** in this document. That is a real hole: the
  honest read of how contractors actually talk about these products is missing, and the
  owner should spend an hour on r/Construction, r/smallbusiness and the American Fence
  Association forums himself.
- **Jobber's own fence landing page (`getjobber.com/industries/fence-software/`) was
  down** (AWS maintenance redirect) during this research. So Jobber's fence-specific
  claims are **Cannot verify**, not "confirmed absent". This matters: the single most
  important competitive question in this document — does Jobber do fence takeoff? — could
  not be settled from a first-party source.

---

## 1. The map of the market

Two clusters, and they do not overlap much.

**Generalist field-service platforms** — Jobber, Housecall Pro, JobNimbus, Buildertrend.
Deep operations (scheduling, dispatch, payments, QuickBooks, portals, support teams), and
**no fence maths**. They sell a fence landing page, not a fence feature.

**Fence-specific tools** — Fence Cloud, Visual Fence Pro, FenceTracer, Fence Forger,
Bolster, ArcSite (fence-adjacent), plus a tail of cheap iOS apps. Real takeoff, and a
much thinner business around it.

**The significant finding of this research: nobody owns the middle.** Not one product
verifiably does fence takeoff *and* crew time *and* payments *and* job costing *and*
works offline. That empty middle is where FenceFlowApp sits. See the matrix document.

### Competitors I found that were not on the original list

| Product | Why it matters |
|---|---|
| **FenceTracer** | The most concrete fence estimating logic I found anywhere, at **CA$45/mo for 2 seats**. The cheapest credible threat to a Solo plan. |
| **Fence Forger** | $200/mo **unlimited users** — attacks the per-seat pricing of everybody else, including Crew/Pro. |
| **Bolster** | Satellite takeoff + interactive proposals + deposit at signing, $155/mo. Closest thing to FenceFlowApp's quote flow. |
| **mySalesman** | Homeowner-facing self-serve estimator: the customer draws their own fence on an aerial map and gets a budget range. A lead-generation angle nobody else has. |
| **ProDBX, FenceBid, FenceSuite, Fence Builder Pro** | Appear in directories and affiliate listicles only. No vendor page found for the last three. **Probably not real competition.** Do not plan around them. |
| **Fence Pro ($69.99 one-time, iOS), Fence Quote Pro, FenceMint, M&M Fence Quote** | Cheap single-purpose iOS quote apps. Not business platforms, but they are what a one-truck operator reaches for first, and they are *free or nearly free*. They set the anchor price in a prospect's head. |

Products I searched for and **could not confirm exist**: "Fence Genius", "FenceTrac"
(likely a misspelling of FenceTracer). Do not treat these as competitors.

---

## 2. Jobber — the biggest generalist threat

**Positioning.** Generalist home-service platform (landscaping, cleaning, lawn, pest,
trees). Not fencing-specific. It has a fence landing page, which was **down during this
research**.

**Pricing** [read] https://getjobber.com/pricing/ — read 2026-11-24. USD/month.

| Tier | Users | No commitment | 1-yr commitment | Billed annually |
|---|---|---|---|---|
| Core | 1 | $49 | $39 | $29 |
| Connect | 1 / 5 / 10 / 15 | $139 / $199 / $299 / $399 | $119 / $169 / $259 / $339 | $99 / $149 / $229 / $299 |
| Grow | 1 / 5 / 10 / 15 | $199 / $299 / $399 / $499 | $169 / $259 / $349 / $429 | $149 / $229 / $299 / $399 |
| Plus | 5 / 10 / 15 | $499 / $599 / $699 | $439 / $499 / $599 | $399 / $449 / $529 |

- Extra users **$29/mo each**. 16+ users or franchise: quote-only.
- Add-ons below Plus: Marketing Suite $99, AI Receptionist $99, Pipeline $49.
- Processing: card 2.9% + 30¢; Tap to Pay 2.7% + 30¢; ACH 1%; instant payout +1%.
- 14-day trial, full Grow access, no card.

**Tier gating** (same page) — this is the competitively important part:

| Capability | Lowest tier that has it |
|---|---|
| Quotes, invoices, online pay, scheduling | Core ($29–49) |
| Client reminders, automated quote/invoice follow-ups, QuickBooks Online sync, time & expense tracking | **Connect** ($99+) |
| **Job costing**, two-way SMS, automatic time tracking, rich-visual quotes, review requests | **Grow** ($149+) |
| **Crew scheduling**, job profit alerts, custom reports, unlimited photo/video | **Plus** ($399+) |

**Platforms.** iOS/iPadOS 16.4+ (v6.103.0, 4.7 from ~3,000 ratings)
[read] https://apps.apple.com/ca/app/jobber-app/id1014146758; Android 10+
[read] https://help.getjobber.com/en/articles/jobber-app-troubleshooting/; web. Desktop
app: Cannot verify.

**Features**

| Feature | Verdict | Source |
|---|---|---|
| Estimating / quoting | Yes | pricing page; https://help.getjobber.com/en/articles/quote-basics/ |
| Material takeoff / quantity calculation | **Cannot verify** — no Jobber source claims it; only [rival-blog] asserts absence | — |
| Satellite / aerial measurement | **Cannot verify** — not in pricing, App Store or help results | — |
| Fence drawing / CAD | **Cannot verify** — nothing found | — |
| Customer proposals | Yes (rich visuals + optional upsell line items, Grow) | pricing page |
| E-signature | Yes — Client Hub signature, "Require client signatures" toggle. **Signature is stored as an internal note, and editing the total or deposit removes it.** DocuSign integration also exists. | [read] https://help.getjobber.com/es/articles/quote-approvals/ ; https://prnewswire.com/news-releases/jobber-announces-new-integration-with-docusign-esignature-301938498.html |
| Customer portal | Yes — Client Hub | as above |
| Payments + deposits | Yes — "Approve & Pay Deposit" on quotes | [read] https://help.getjobber.com/en/articles/deposits-on-quotes/ |
| Scheduling / dispatch | Yes | pricing page |
| Crew management | Partial — **crew scheduling is Plus only** | pricing page |
| Time tracking / GPS | Yes — GPS Waypoints at clock-in/out/visit-complete; live tracking needs FleetSharp hardware [snippet] | [read] https://help.getjobber.com/en/articles/gps-waypoint-tracking/ |
| Inventory | **Cannot verify** — no feature found | — |
| Supplier integrations | **Cannot verify** — none found | — |
| Customer communication | Yes — reminders (Connect), two-way SMS (Grow) | pricing page |
| Automated follow-ups | Yes (Connect) | pricing page |
| Financial reporting | Partial — built-in on Core, custom reports Plus only | pricing page |
| Job costing | Yes, **Grow and above** | pricing page |
| Offline | Partial — a 2026-03-18 update is titled "Keep working in Jobber, even without internet" but the page returned 403, so scope is unknown. App Store v6.85.0 added "a view of offline items waiting to sync." | [snippet] https://productupdates.getjobber.com/134787-keep-working-in-jobber-even-without-internet |
| Integrations | Yes — 100+ marketplace, QuickBooks Online (Connect+), Gusto, Stripe | pricing page |
| Support | Phone, chat, email; AI assistant answers first. **Hours conflict between sources:** Mon–Fri 7:00–21:30 ET on the help centre vs Mon–Thu 8:00–22:00 / Fri 8:00–20:00 ET on the contact page, with different phone numbers. | [read] https://help.getjobber.com/en/articles/how-to-get-help/ ; [read] https://www.getjobber.com/contact/ |

**Real complaints** — Trustpilot 4.1 from 236 reviews
[read] https://www.trustpilot.com/review/getjobber.com

1. **Price increases** — "they KEEP raising the price" (Aug 2026). The same reviewer says
   switching is hard because their data is in Jobber. That is the switching cost
   FenceFlowApp has to beat.
2. **Feature gating** — "behind the high tier paywalls is inexcusable" (Oct 2026); review
   requests locked to a ~$180/mo plan. Confirmed against the pricing page.
3. **Cancellation** — "They still refuse to allow the annual plan to be cancelled" (Nov 2026).
4. **Support** — "Horrible and unhelpful customer service" (Oct 2026); "inadequate
   technical support" during a migration (Nov 2026). A 12-year customer reports being left
   without support on a quoting problem (Aug 2026). Jobber replies to most of these.
5. **Bugs** — "API is duplicating line items on our quotes" (Aug 2026); glitches after
   frequent updates.
6. **Reporting** — "reports options are extremely limited" (Aug 2026).
7. **Industry gaps** — a pest-control reviewer left because chemicals could not be added
   to jobs or invoices in the mobile app (Aug 2026). The structural point generalises: a
   trade-specific field the platform does not model is a reason people leave.
8. **Per-seat cost** — a Capterra reviewer says the cost is steep for a 5-person crew and
   they cut seats; a tree-service reviewer: "We don't like that we have to pay for more
   users" [snippet] https://www.capterra.com/p/127994/Jobber/reviews/ (403, undated).

**Fencing relevance.** Quote add-ons and optional line items exist, so per-foot line items
could be built by hand. **No first-party source confirms linear-foot pricing, post or gate
takeoff, or property-line measurement — and no first-party source denies it either,
because the fence page was down.** Rival blogs claim absence; not used as evidence.

---

## 3. Housecall Pro

**Positioning.** Generalist home-service platform (plumbing, HVAC, electrical, cleaning).
Not fencing-specific. No HCP source mentions fencing at all.

**Pricing** [read] https://www.housecallpro.com/pricing/ — read 2026-11-24.

| Tier | Annual | Monthly | Promo (first 3 mo) | Users |
|---|---|---|---|---|
| Basic | $59/mo | $79/mo | $39.50 | 1 |
| Essentials | $149/mo | $189/mo | $94.50 | 5 |
| Max | $299/mo | $329/mo | $164.50 | 8 |

- Extra users **$35/mo on Max**; figures for Basic/Essentials not published → Cannot verify.
- Processing "as low as 2.59%" card, 1% bank. Check deposit via the app at no fee.
- 14-day trial, no card. Page says no long-term contracts.
- Gating: **job costing is on Basic** (cheaper than Jobber's Grow). Employee GPS,
  flat-rate pricing and QuickBooks Online start at Essentials. **The sales proposal tool
  is Max only** ($299+).

**Platforms.** iOS (iPhone + iPad), Android (phone + tablet), web
[read] https://help.housecallpro.com/en/articles/4747652-housecall-pro-mobile-faq.
Desktop app: Cannot verify.

**Features worth noting against a fence product**

| Feature | Verdict | Source |
|---|---|---|
| Material takeoff / fence maths / satellite / CAD | **Cannot verify** — nothing on the features page; the only claims of absence are [rival-blog] | — |
| E-signature | Yes — customer types name, agrees to electronic business, both parties get a signed copy | [read] https://help.housecallpro.com/en/articles/10040275-e-signatures-on-estimates |
| Deposits on estimates | Yes — flat or percentage up to 100%, can be required before approval | [read] https://help.housecallpro.com/en/articles/12151673-collect-deposits-on-estimates |
| Consumer financing | Yes — Wisetack, by application | [read] https://help.housecallpro.com/en/articles/3538947-wisetack-consumer-financing-invoices-estimates |
| Customer portal | Yes | [read] https://help.housecallpro.com/en/articles/8474580-customer-guide-to-the-portal |
| **Offline** | **Partial, and weak: view-only.** Jobs must have been opened while connected, editing offline is not supported, and stored data is capped with the oldest dropped. | [read] https://help.housecallpro.com/en/articles/4747652-housecall-pro-mobile-faq |
| Inventory | Partial — help-centre articles exist, features page does not list it; articles unreadable → detail Cannot verify | [snippet] https://help.housecallpro.com/en/articles/2154660-how-do-i-keep-track-of-inventory |
| Supplier integrations | Partial — third-party **Ply** handles supplier replenishment, but Ply's own guide lists pricebook sync as "In Progress" | [read] https://getply.com/housecall-pro/ |
| Job costing | Yes, **on Basic** | pricing page |
| Support | Phone, chat, 24/7 AI assistant; chat/phone Mon–Fri 05:00–17:00 PST, Sat–Sun 08:00–16:00 PST. **Phone numbers conflict across articles** (877-944-9010 vs 858-842-5746). | [read] https://help.housecallpro.com/en/articles/8922843-how-to-get-the-most-from-customer-support |

**Real complaints** — Trustpilot **2.8 from 710 reviews**
[read] https://www.trustpilot.com/review/housecallpro.com. That score is the single most
useful competitive fact in this document.

1. **Price increases** — "They've raised their prices 300 percent in the last couple
   months" (Oct 19 2026).
2. **Surprise fees** — "on set up you have to pay extra" (Nov 2026); add-on pricing
   needed a sales call to understand (Oct 16 2026).
3. **Billing after declining** — "I was still charged $99 that day" (Apr 2026 body, posted
   Nov 2026); a snippet reports a "free" trial being charged.
4. **Cancellation is the dominant theme** — "unable to cancel directly through my account"
   (Oct 2026); another took 2 months and 5+ calls (Oct 2026); a third calls it "mission
   impassible" (Oct 30 2026). A BBB complaint quotes a reply saying support cannot cancel
   accounts directly. BBB lists 64 complaints over 3 years; not accredited.
   [snippet] https://prod.bbb.org/us/ca/san-diego/profile/marketing-software/housecall-pro-1126-1000067843/complaints
5. **Support** — "If you have a problem, you can't call them" (Nov 6 2026); phone calls
   hit an "automated system that is utterly useless" (Oct 16 2026).
6. **Bugs** — "Every recent update has completely ruined this product" (Oct 23 2026);
   "The messaging system is a complete mess" (Oct 20 2026).
7. **Reporting** — "Reporting is a joke, impossible to get insights" (Nov 13 2026).
8. **QuickBooks** — called "bad", payroll reports needing manual manipulation (Aug 31 2026).

**Counterweight, stated honestly:** Capterra shows 4.7 from ~2,736 reviews
[snippet] (page 403). The Trustpilot and Capterra populations disagree sharply. Trustpilot
self-selects for the angry; Capterra is vendor-solicited. Both are biased in opposite
directions, and the truth is in between.

---

## 4. JobNimbus

**Positioning.** Roofing/exterior contractor CRM. **Fence is a real secondary vertical**:
a fence page, a fencing benchmark report, a Northland Fence case study, and a booth at The
Fence & Security Show, 7–9 Oct 2026 [snippet] https://jobnimbus.com/events. Treat
JobNimbus as actively hunting fence contractors.

**Pricing.** **Quote-only. No dollar figures published anywhere on the page.**
[read] https://www.jobnimbus.com/pricing

| Tier | Users | Project boards | Automations | Integrations |
|---|---|---|---|---|
| Essentials | ≤3 | 3 | 10 | 2 |
| Pro | ≤10 | 5 | 30 | 5 |
| Premium | ≤19 | unlimited | 100 | unlimited |
| Enterprise | 20+ | unlimited | unlimited | unlimited |

- No long-term contract required; 14-day trial, no card; setup/onboarding not required.
- Extra users: not stated — the page says upgrade a tier.
- Marketing Bundle and Communications Bundle are **separate "request pricing" add-ons**.
- Third-party figures, **unverified and conflicting**: "$300 per user/month"
  [snippet] https://www.capterra.com/p/126797/JobNimbus/; "$450/month" elsewhere; a
  Trustpilot reviewer says their base plan went **$50 → $300** (Jul 2026).

**Fence specifics** [read] https://www.jobnimbus.com/fence-software — this is the most
directly competitive fence feature found in any generalist:

> a mobile tool to "Draw multiple fence runs on a satellite map, add single or double gates
> with swing direction"; set fence height and post spacing to get "post, section, and gate
> counts, as well as total footage"; runs export as a branded PDF.

**Not found on that page:** a fence bill of materials, a fence price calculator, or the
term "linear feet". So JobNimbus **counts** fence parts but does not verifiably **price**
them from a supplier catalog. That is the line FenceFlowApp has to hold.

**Other features** [read] https://www.jobnimbus.com/features: iOS/Android/web; e-signature
yes; "job share" live link (partial portal); card/ACH/text-to-pay + financing; calendar;
work orders assignable to staff and subs; **supplier integrations with Beacon PRO+ and
SRS** (roofing suppliers, not fence); Engage texting (Communications Bundle sold
separately); automations capped per tier; Insights reports; **budget vs actual and Profit
Tracker**; QuickBooks + API + webhooks on all tiers. Time tracking, inventory and offline:
**Cannot verify** — not mentioned.

**Real complaints** — Trustpilot ~395 reviews at 3.5
[read] https://uk.trustpilot.com/review/jobnimbus.com (Capterra 4.6, G2 4.5 [snippet])

1. **Cancellation** — "must cancel your subscription TWO weeks prior" (May 2025), with
   repeated charges after trying; communication "suddenly stopped" after a cancellation
   request (Aug 2026).
2. **Price** — "Raising the price multiple times a year" (Jul 2026); "almost every
   practical function required additional payments" (Mar 2026).
3. **Support** — "Customer support is NEVER available when we need them" (Feb 2026).
4. **App bugs** — photos failing to save (Nov 2026); estimates and invoices printing with
   "random extra pages" (Jul 2026).
5. **Quote-only pricing** is named the top complaint in one 2026 pricing guide
   [snippet] https://tomba.io/blog/jobnimbus-pricing-reviews-pros-and-cons.

---

## 5. Buildertrend

**Positioning.** All-in-one construction project management for home builders and
remodelers. **Fence is incidental** — the only fence evidence is one vendor case study
(Paramount Fence, claiming a "90% decrease in calls and emails")
[read] https://buildertrend.com/case-study/paramount-fence/. No fence page, no fence
symbol library, no fence takeoff.

**Pricing.** **Quote-only.** No tiers, no figures
[read] https://buildertrend.com/pricing/. The page states one platform, every feature,
unlimited users and projects; 10% off for paying annually up front. Annual subscriptions
auto-renew and must be cancelled before the renewal date
[snippet] https://buildertrend.com/?p=69510.

Historical tiers, from a third party that says the official tiers were removed — **all
unverified as current** [read] https://projul.com/blog/buildertrend-pricing-analysis-2026/:
late-2024 Essential $449 annual / $499 monthly, Advanced $719 / $799, Complete $989 /
$1,099. Other sources give lower, conflicting numbers.

**Platforms.** iOS and Android phones and tablets, plus web [snippet]
https://buildertrend.com/app/ ; https://apps.apple.com/us/app/buildertrend/id504370616

**Features** [read] https://buildertrend.com/features/: estimates → projects, proposals,
digital signatures, customer portal, scheduling, daily logs, time clock, job costing
budget, profitability tracking, HubSpot/Salesforce/Pipedrive integrations. **Payments,
satellite measurement, takeoff/BOM, CAD, inventory and supplier integrations: Cannot
verify** — not on the features page. **QuickBooks is not on the features page.** Offline:
partial, vendor says essential tasks work without service, detail unverified.

**Real complaints.** The relevant ones are all about size fit.

- A TrustRadius review titled **"Buildertrend is disappointing for a small contractor"**
  (Jan 2023): one user, ~$190k annual volume, scored it 2/10, projected fees **over
  $17,000 a year** [snippet] https://www.trustradius.com/reviews/buildertrend-2023-01-24-18-38-04
- The Ascent: a one- or two-user contractor will find the high monthly price "tough to
  justify" [snippet]. Learning curve and complexity recur.
- A TrustRadius reviewer reported a monthly fee charged two weeks after requesting
  cancellation. BBB reviewers cite price increases and no refund after onboarding
  misrepresentation [snippet] https://www.bbb.org/us/ne/omaha/profile/computer-software/buildertrend-0714-300027310/customer-reviews

**Competitive read:** Buildertrend is not a threat to FenceFlowApp. It is too big, too
expensive and too project-centric for a fence crew. It is only relevant as the thing a
prospect may have tried and abandoned.

---

## 6. ArcSite — the real threat on takeoff quality

**Positioning.** Mobile CAD, takeoff and estimating for field trades. **Fence marketing
is substantial, not incidental:** several fence pages
(https://www.arcsite.com/pro/fencing, /trade/fencing, /industries/fencing,
/feature-details/fence-estimating-software, /feature-details/fence-drawing-software), a
free fence estimate template, an **American Fence Association partnership page**
(https://arcsite.com/partners/american-fence-association), and a Bekaert (fence
manufacturer) one-sheeter [snippet].

**Fence specifics** [read] the fence pages above:
- "reusable shapes library to customize fence designs"
- compiles "panel lengths, post locations, gate details, and materials as you design"
- counts **posts and gates** as you draw
- **auto-calibrates scale from satellite imagery**
- users upload **their own** fence styles, SKUs and pricing — **no manufacturer or
  supplier catalogs are mentioned**
- an array tool replicates items at set spacing
- **"linear feet" and "rails" are not mentioned on any fence page I read**

**Pricing** [read] https://www.arcsite.com/pricing — read 2026-11-24.

| Tier | Monthly | Annual (per month) |
|---|---|---|
| Draw Basic | $14.99 | $10 |
| Draw Pro | $34.99 | $30 |
| Takeoff | $119.99 | $99 |
| **Estimates** | **$159.99** | **$129** |
| Enterprise | Custom | Custom |

- **Seats and per-extra-user cost: not stated → Cannot verify.** Draw Pro says "Shared
  Team Account" with no seat count.
- No onboarding fee listed. FAQ says no long-term contract, cancel any time. 14-day trial
  on Draw Basic. Apple/Google subscriptions must be cancelled through the store
  [read] https://support.arcsite.com/en/articles/7258303-unsubscribing.
- An aggregator claims cross-device sync costs extra ($360/$720 per year); that
  contradicts the pricing page, which lists cloud backup under Draw Pro. Treat as stale.

**Platforms — this is the decisive weakness, and it should be read carefully**
[read] https://support.arcsite.com/en/articles/8207161-cross-platform-coverage-minimums-and-unsupported-features:

- iPad / iOS 15+: all iPads.
- **iPhone: Takeoff/Estimate is NOT available.**
- Mac: M1/M2/M3 MacBooks.
- **Android: tablets ONLY, Android 9+, and only certain Samsung Galaxy S-series models
  (S9+, S8+, S8, S7+). Android phones are not listed. Android also lacks Moasure and
  Bosch device support, and drawings cannot be copied between Android and Windows.**
- Windows 10+ x64 only; ARM (Surface X) unsupported.
- **Web version: not mentioned in the help article → Cannot verify one exists.**

So the deepest fence takeoff on the market **does not run on an Android phone**, which is
what a fence crew actually carries.

**Other features:** automatic BOM
[read] https://www.arcsite.com/features/takeoff-material-calculations ("builds the bill of
materials automatically"); satellite in Draw Pro; proposals, digital approvals, digital
payments, invoicing, Wisetack financing in the Estimates tier; crew sheets with drawings
and material lists [snippet]; sales reports and dashboards; integrations with QuickBooks,
Salesforce, Zapier, Zoho, **JobNimbus**, Improveit360, Wisetack, Leica, Bosch, Moasure.
**Scheduling, dispatch, time tracking, inventory, customer portal, customer
communication, automated follow-ups, job costing: Cannot verify — nothing found.**
Offline: Cannot verify; one Capterra reviewer says it "doesn't work offline sometimes"
[snippet].

**Real complaints** [snippet] (Capterra/GetApp/Software Advice all 403; rating ~4.7):
price is the most frequent complaint, called "pricier" and hard to justify for a single or
occasional user; slowdown and crashes on large drawings; snapping inaccuracies; an iPad
Pro user removed stars over bugs "unresolved for months"; layers gated to higher tiers.
**Support is mostly praised**, and I found **no cancellation complaints** — the cleanest
record of any product here.

---

## 7. Fence Cloud

**Maker and status.** Software Design Associates, Billings MT; claims 40+ years in the
fence industry; also makes CFS and GeoDraw. **Alive** — "What's new" shows ornamental shop
drawings added 2026-05-14 and real-time pricing added 2026-02-01, © 2026.
[read] https://fence.cloud

**Pricing** [read] https://fence.cloud/pricing — read 2026-11-24.

| Plan | Users | Month-to-month | Annual (total billed) |
|---|---|---|---|
| Essential | 1–3 | **$220/mo** | $2,200/yr |
| Professional | 4–10 | **$345/mo** | $3,450/yr |
| Ultimate | 11–16 | **$545/mo** | $5,450/yr |
| Enterprise | 17+ | Call (800) 544-2536 | — |

- All tiers have the **same features** and differ only in user and company-profile limits.
- Annual ≈ two months free.
- **Sources disagree:** SourceForge and Slashdot both list **$175/mo**
  (https://sourceforge.net/software/product/Fence-Cloud/,
  https://slashdot.org/software/p/Fence-Cloud/). The vendor page is more likely current;
  the directory figure looks stale. A rival's table says $183; disregarded.

**Platforms. Cloud/web only.** No iOS, Android or desktop app mentioned, and no app-store
listing found. For a fence contractor standing in a yard, that is the whole story.

**Fence estimating — the strongest verified fence maths of any full platform.** Enter
basic fence measurements and it produces a material breakdown; chain link, wood, vinyl and
ornamental; **100+ supplier catalogs**; chain-link **gate cut sheets**, packing lists,
labor worksheets and work orders; ornamental **shop drawings**. [read] https://fence.cloud
Slope handling, corner counts and post-spacing rules: **Cannot verify** from the page.

**Other features:** fence drawing/CAD yes (shop drawings); e-signature yes; calendars yes;
appointment reminders by text and email yes; supplier catalogs preloaded with live pricing
added 2026-02-01. **Proposals, customer portal, online payments, crew management, time
tracking, inventory, automated follow-ups, financial reporting, job profitability,
offline: Cannot verify.** Integrations: none listed [snippet] SourceForge. Support: phone
and online [snippet].

**Complaints: none found.** 0 reviews on SourceForge, Slashdot, Capterra and G2. The
SourceForge feature checklist marks everything "Not Supported", which contradicts the
vendor's own product text — ignore that checklist; it is an unfilled directory form.

**Competitive read:** the dangerous part is the **supplier catalogs**. FenceFlowApp makes
the contractor type his own prices. Fence Cloud claims 100+ catalogs out of the box. That
is the one place a prospect could reasonably choose a $220/mo web-only tool over this one.

---

## 8. QuoteIQ — not actually fence-specific

**What it is.** A general contractor CRM / field-service app from QuoteIQ LLC, aimed at
pressure washing, HVAC, plumbing, landscaping and roofing
[read] https://apps.apple.com/us/app/quoteiq/id1635217093. **It markets to fencing almost
entirely through SEO listicles on its own blog that rank QuoteIQ first.** Treat those as
marketing.

**Status: alive.** iOS version 2026.11.13 released 2026-11-14.

**Pricing** [read] https://myquoteiq.com/pricing — read 2026-11-24.

| Plan | Per month | Users |
|---|---|---|
| Essentials | $29.99 | 1 |
| Beginner | $99.99 | 2 |
| Pro | $199.99 | 4 |
| Elite | $299.99 | 10 |
| Max | $699.99 | 20 |

Extra users $25/mo. 14-day trial, **card required**. Annual: pay 10, get 12. Processing
fees not included.

**Gating:** MapMeasure Pro (satellite measure) from Beginner; client portal, job costing,
QuickBooks Online and email/text automation from Pro; GPS time tracking, inventory/POs and
route optimization from Elite; **crew management is Max only ($699.99)**.

**Platforms.** iOS (4.7 from ~3.5K ratings), Android (4.4 [snippet]
https://play.google.com/store/apps/developer?id=QuoteIQ), web.

**Fence estimating: weak, and the vendor says so in its own words.** Its page describes
line items for "posts, panels, gates, tear-out and labor" with gates entered manually, and
states plainly: **"Fence runs themselves are traced by hand on the map."** No automatic
post, rail or picket takeoff is described.
[read] https://myquoteiq.com/best-estimating-software-fencing-2026/

**Complaints.** App Store reviews are mostly positive. A 2024 reviewer criticised support
and claimed a negative review was targeted for removal; QuoteIQ replied that developers
cannot remove reviews. A SplitMetrics reviewer said the price is high for what it offers
[snippet]. Trustpilot shows 0 reviews. Capterra/Software Advice show 5.0 from 6 reviews
[snippet].

---

## 9. Visual Fence Pro

**Identity.** A real, current product from Visual Fence Pro LLC, © 2026. G2 describes it
as built by a fence contractor with 13 years of field experience [snippet]
https://www.g2.com/products/visual-fence-pro (403). **"Visual Fence", "FenceSoft" and
"Fence Pro" are different things** — a separate "Fence Pro" iOS app exists (§12).

**Pricing** [read] https://visualfencepro.com — read 2026-11-24.

| Plan | List | **Founder rate** | Users |
|---|---|---|---|
| Free | $0 | — | 1 (10 estimates, 5 quotes) |
| Starter | $79 | **$47** | 2 |
| Pro | $179 | **$107** | 5 |
| Enterprise | $299 | **$179** | 15 |

The 40% founder discount runs to 2026-12-31 and is **locked for life** on signup. Capterra
lists "$150 flat rate" and 0 reviews, which contradicts the site and looks stale [snippet]
https://www.capterra.com/p/10038635/Visual-Fence-Pro/.

**Platforms.** Site claims Windows and macOS desktop, web, **and iOS and Android**. **No
app-store listing found for either → that mobile claim is Cannot verify.** Coverage: all
50 states, Puerto Rico and Canada, varying by county.

**Fence estimating.** Draw fence lines on a satellite map; **"Auto BOM calculation" on
every plan, including Free**. 3D fence viewer and an AI visualizer. A rival blog claims
"42 fence styles"; unverified. The site gives **no detail on posts, gates or slope**.
E-signed quotes yes; Stripe payments on Pro+; crew scheduling and Google Calendar;
QuickBooks listed. **Customer portal, time tracking, inventory, supplier integrations,
customer communication, automated follow-ups, financial reporting, job profitability,
offline, support: Cannot verify.**

**Complaints: none found anywhere.** 0 reviews on Capterra, G2, SourceForge and Slashdot.

**Competitive read: this is the most directly threatening product in the whole list.** It
is the same shape as FenceFlowApp (fence contractor builds fence software), it has a **free
tier with auto-BOM**, a 3D viewer, e-sign and Stripe, and its $47 founder Starter rate
undercuts Solo at $99 by more than half. Its weaknesses are the unverified mobile apps and
the total absence of crew, time and job-costing evidence — exactly FenceFlowApp's strong
half. **The free tier is the real danger: it sets a prospect's reference price at $0.**

---

## 10. Other fence-specific competitors found

| Product | Price (read 2026-11-24) | Platforms | Fence estimating depth | Alive? |
|---|---|---|---|---|
| **FenceTracer** (Next Aura Labs, Canada) | **Solo $45/mo (2 seats), Company $129/mo unlimited users**, 30-day trial, no card. https://fencetracer.com. Capterra's "$180" conflicts. | Web + worker app on App Store and Google Play | **The most concrete fence logic found anywhere.** Posts typed as end / corner / line / gate. **Slope set per run.** Tension bands on chain link. Counts per foot, per post, per gate, or by ratio. | Page dated 2026 |
| **Fence Forger** | **$200/mo or $2,200/yr, unlimited users**, 14-day trial. https://fenceforger.com. Capterra's "$475/user" conflicts. | Web, iOS, Android | Traces runs and gates on satellite, exports footage totals. **No BOM described.** | © 2026 |
| **Bolster** | **Core $155/mo, Pro $399/mo**, billed annually. https://www.bolsterbuilt.com/fencing | Web, iOS, Android | Posts, rails, pickets, concrete and gates from post spacing. **Adders for removal, rock and slope.** Satellite takeoff + interactive proposals + **deposit at signing**. | Prices checked Nov 2026 |
| **mySalesman** | **$175/mo, no contract, unlimited users**, 30-day trial. https://mysalesman.com/solutions/fence-companies | Web | **Homeowner draws their own fence on an aerial map and gets a budget range.** Lead-qualifier only, not a final quote. Integrates with ArcSite and JobNimbus. | © 2026 |
| **ProDBX** | Rival table says $99/user/mo, 5-user minimum — **unverified** | Cannot verify | Cannot verify (page returned only a title) | Unknown |
| **DripJobs** (fencing CRM page) | Pro $97/mo, Advanced $147/mo, no long-term contracts. https://dripjobs.com/fencing-business-crm (read 2026-10-24, per the earlier pass) | Cannot verify | Cannot verify | Unknown |

### Cheap iOS quote apps — the price anchor

| App | Price | Notes |
|---|---|---|
| **Fence Pro** (Truck and Toolbox LLC) | **$69.99 one-time** | GPS + satellite measure, per-foot estimates, invoices, BOM with waste %, add-ons for gates, caps, lattice. **Local-only data.** v1.7.0, 11 Mar. https://apps.apple.com/ca/app/fence-pro/id6745133702 |
| **Fence Quote Pro** | Free; Pro $5.99/mo or $49.99/yr | Posts, pickets, rails, concrete, hardware counts. **Works offline.** v1.3.1, 22 May. https://apps.apple.com/us/app/id6757386479 |
| **FenceMint** | Free | Panels, posts, gates from total linear feet. https://apps.apple.com/us/app/fencemint/id6749565390 |
| **M&M Fence Quote** | Free | Fence and gate segments, drawing tool. v1.2.2, 27 Aug. https://apps.apple.com/us/app/id6756985192 |

**All four are iOS.** None is a business platform. But a prospect who has one of these on
his phone already believes fence takeoff is a $0–$70 feature, and that belief is the
hardest thing a $99–$349/mo product has to move.

### Names that appear only in listicles — probably not real

FenceSuite, FenceBid, Fence Builder Pro: present in Gitnux/WifiTalents affiliate rankings,
no vendor page found. FenceBid has a GetApp listing (403) and nothing else. **Treat as
non-existent until a vendor site turns up.**

---

## 11. Cross-cutting conclusions from the research

1. **The two clusters do not overlap, and the gap is real.** Not one product I could verify
   does fence takeoff *and* crew time *and* payments *and* job costing *and* offline.
   Generalists have operations and no fence maths; fence tools have maths and no
   operations.
2. **Nobody verifiably does supplier catalogs except Fence Cloud** (100+ catalogs, live
   pricing since 2026-02-01). Everybody else makes the contractor type his own prices.
3. **Offline is almost universally weak.** Housecall Pro's is explicitly **view-only**
   with a data cap. Jobber's is partial and undocumented. JobNimbus, ArcSite, Fence Cloud,
   Visual Fence Pro: all Cannot verify, and Fence Cloud is web-only. A fence crew works in
   back yards with no signal, and this is the most under-defended competitive position in
   the market.
4. **Android is a genuine blind spot in the fence-specific cluster.** ArcSite's takeoff is
   **Samsung tablets only**. Visual Fence Pro's mobile claim is unverified. The four cheap
   takeoff apps are all iOS. Fence Cloud is web-only.
5. **Cancellation and billing complaints dominate the generalists' review pages** — all
   three of Housecall Pro, Jobber and JobNimbus. Housecall Pro's 2.8 Trustpilot score is
   driven by it. This is a marketing asset: "cancel from your own dashboard, nothing to
   phone anyone about" is a promise three competitors demonstrably cannot make.
6. **Feature gating is the second-biggest complaint theme.** Jobber puts job costing on
   Grow ($149+), crew scheduling on Plus ($399+) and review requests behind a ~$180 plan.
   QuoteIQ puts crew management on a **$699.99** tier. Housecall Pro puts its proposal tool
   on Max ($299+). Contractors notice and resent it.
7. **Quote-only pricing is a weakness, not a strength.** JobNimbus and Buildertrend both
   hide prices, and both get complaints for it. Publishing Solo/Crew/Pro on the site is
   worth more than it looks.
8. **The free tier is spreading.** Visual Fence Pro Free, FenceMint, M&M Fence Quote, Fence
   Quote Pro free tier. A $99 entry price now has to beat $0, not $49.

---

## 12. What I could not verify, and what the owner should check himself

These are the gaps that could change a decision. None should be filled with a guess.

1. **Does Jobber do fence takeoff or satellite measurement?** Its fence page
   (`getjobber.com/industries/fence-software/`) was down. This is the single most important
   unanswered question here. Open it in a browser and read it.
2. **Does Visual Fence Pro actually have working iOS and Android apps?** The site claims
   both; no store listing exists for either. Search the App Store and Play Store by hand.
   If the apps are real, it is a much closer competitor than this document can establish.
3. **Fence Cloud's real price** — $220 (vendor) vs $175 (SourceForge/Slashdot). And
   **what the 100+ supplier catalogs actually contain** for Florida vinyl and aluminium.
   Worth a demo call purely to see the catalog depth.
4. **FenceTracer's estimating detail.** Its post-type/slope model is the only one on the
   market that reads like it was written by somebody who has set a post on a grade. Sign up
   for the 30-day no-card trial and look at it properly.
5. **Peer evidence is entirely missing.** No Reddit, no forums. Everything in the
   complaints sections is review-site text, which skews to the furious and the
   vendor-solicited. An hour in contractor communities would be worth more than this whole
   document for understanding why people actually leave.
6. **ArcSite's seat pricing** is not published. If Estimates at $129/mo is per-user, it is
   far more expensive than it looks; if it is per-company, it badly undercuts Pro at $349.
7. **Buildertrend's current pricing** is quote-only and the historical figures are
   third-party and inconsistent. Not worth chasing — it is not a real competitor.
8. **Capterra, G2, GetApp and Software Advice all blocked automated reads.** Every claim
   tagged [snippet] from those sites should be read first-hand before it is used in
   marketing copy, where a wrong figure about a rival is a liability.
