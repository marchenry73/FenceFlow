# The three-sided job — where it stands, and what it needs before it goes out

Read live, read-only, 2 Oct 2026. Controls and canaries clean on every probe.

---

## 1. The figures as they stand

| | |
|---|---|
| Materials | **$2,966.70** |
| Tax | 7% |
| Labour | $6.00/ft |
| Markup | 0% |
| **Contract total** | **$4,420.37** |
| Deposit asked | $3,000.00 |

The drawing: three sides — **74 ft**, **72 ft** (with a 5 ft wall-mounted gate),
and **50 ft**, the 50 ft one being a **4 ft fence** between two 6 ft sides.

### What is already right in it

- Panels at Flori's **current** price, $54.15, not the superseded $52.35.
- The 4 ft side gets 4 ft posts: `$13.18` line posts and `$16.75` end posts,
  where the 6 ft sides get the 8.5' post at `$16.56`. That is the height fix.
- The wall gate bills its **blank post** ($16.56), its stiffener, hinge, latch,
  handle, brace and 4 hole plugs.
- Post caps at $0.78, the current Flori price.

---

## 2. IT IS NOT FINISHED — two corner posts are missing

The stored lines were priced by engine **2026.10.2 at 17:08**, not the current
**2026.10.8**. You can see it in the lines themselves: `END_POST 2 + 3 + 2 = 7`
and **no CORNER_POST at all**.

Both corners on this job ARE attached in the data — Back meets Left Side, Back
meets Right side, and the gap on the second one is closed. The old engine simply
does not read joints.

**What it takes:** open the job on the new app and press **Suggest Quantities**.
The two shared corners then replace four end posts with two corner posts — two
fewer posts, two fewer caps, two fewer bags. On the comparable job that came to
about $47.

**Do this before sending anything.** The quote she sees should be the one you
would build.

---

## 3. THE PAYMENT LINK CANNOT BE MADE YET, and it is not a code problem

You asked for a link with every payment type on it. Right now **none are set up**:

| Method | State |
|---|---|
| Card (Stripe) | **No Stripe account connected to this company** — `stripe_account_id` is empty, so no card link can be created at all |
| Cash App | not entered |
| Zelle | not entered |
| Bank wire | not entered |
| Cash | not switched on |

Your settings blob holds 24 keys and **not one of them is a payment method**.

That is also why her quote page shows no payment options: you set the rule
yourself — *"if I don't have any information on the payment method, don't even
put it for the customer, I only want to present what is there."* It is obeying
you. There is nothing there.

### What to fill in, and where

The four manual ones take a minute in the office settings, and they are your
personal handles, which you already said is fine:

- **Cash App** — your $cashtag
- **Zelle** — the phone number or email your Zelle is on
- **Bank wire** — the details you want shown
- **Cash** — just switch it on

Card is separate: connecting Stripe is its own setup, and until it is done there
is no card option. Worth knowing that **Stripe charges you a fee on a card
payment and you are not passing it to her** — that is a decision nobody has put
to you.

**And the limits.** Personal Zelle and Cash App have receiving caps, and the cap
is set by HER bank, not yours. A $3,000 deposit will exceed some of them. There
is a field for the limit per method and it is blank by default on purpose — I
will not invent a number you would then quote.

---

## 4. The email — ready to send FROM THE APP, not from me

She already has a quote link: this job carries a token, and her email address is
on the job. So the app can send it: **Email the quote** from the job screen.

That path is better than anything I could paste, because the email it builds
carries the live link — the page shows the current price, records that she
opened it, and lets her approve and sign. A pasted figure goes stale the moment
you re-price.

I have not sent anything and will not: emailing a real customer is yours.

### If you want to write it yourself, this is the shape

> Hi Makayla,
>
> Here's the quote for the fence at your place — three sides, with a gate on the
> side run. You can see the whole thing, including the drawing, here:
>
> [her quote link]
>
> The total is $X, and the deposit is $Y. The deposit reserves your place on the
> schedule and pays for the materials; the balance covers the labour and is due
> when the job is finished.
>
> Have a look and let me know if anything isn't how you pictured it.
>
> — March

Leave the figures out until after you have re-priced, or take them from the page.

---

## 5. In order

1. Install 577 if you have not.
2. Open this job, press **Suggest Quantities**. The corner posts appear.
3. Fill in the payment methods you want shown (Cash App, Zelle, wire, cash).
4. Check the deposit still reads $3,000 against the new total, or reset it.
5. **Email the quote** from the job screen.

Steps 1 and 2 are the ones that change the money. Step 3 is what makes the
payment section appear on her page at all.
