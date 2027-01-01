// Stripe tells us what actually happened. This is the ONLY thing that marks a
// payment paid or a subscription active -- never the browser, never the app,
// because either of those can be faked by whoever is holding the phone.
//
// Secrets: STRIPE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Optional: STRIPE_WEBHOOK_SECRET_TEST -- the TEST-mode endpoint's signing
// secret. Set it to make test-mode payments verify as well as live ones; leave
// it unset and only the live secret is ever consulted.
//
// Deploy with JWT verification OFF -- Stripe calls this, not a signed-in user.
// The signature check below is what authenticates the caller instead.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { coversAnOpenDispute, firstTelling, recordRefund, recordRefundCameBack, minorToMajor, mustRead, nextPaymentStatus, paidInFullAt, raiseStatusAfterMoneyCameBack, readJobForMoney, settleAfterPayment } from "../_shared/record-payment.ts";
import { moneyDevices } from "../_shared/push-recipients.ts";

/**
 * A money write that is allowed to fail loudly.
 *
 * supabase-js does not throw when a write fails -- it returns { error } -- so
 * awaiting the builder succeeded no matter what the database said. Every money
 * write here discarded that. A ledger row that failed on a constraint, an
 * outage or a policy therefore returned 200 to Stripe, Stripe never retried,
 * and a cleared payment existed only in Stripe own dashboard while the books
 * here said nothing had arrived.
 *
 * Throwing reaches the catch at the bottom, which already answers 500, and
 * Stripe already retries a 500 with backoff for hours. Retrying is safe
 * because every write is an upsert keyed on the processor own id.
 */
async function mustWrite(what: string, p: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await p;
  if (error) {
    const detail = typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
    console.error("payment write failed:", what, detail);
    throw new Error("could not " + what + ": " + detail);
  }
}

/**
 * Runs a push, and never lets it fail the webhook.
 *
 * Every push swallowed a refused SEND, but not a refused sign-in to Firebase
 * or a badly pasted key: those threw, the event answered 500, and whatever
 * came after the push never ran. For a deposit that was marking the request
 * paid and sending the customer a receipt.
 */
async function quietly(what: string, push: () => Promise<void>): Promise<void> {
  try {
    await push();
  } catch (e) {
    console.error("push not sent:", what, String((e as Error)?.message ?? e));
  }
}

/**
 * Verifies Stripe's signature header over the RAW body.
 *
 * Without this, anyone who learns the URL could POST "subscription active" or
 * "invoice paid" and help themselves to the product.
 */
async function verify(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header) return false;

  // Every v1 in the header, not just the last one.
  //
  // Rotating the signing secret is the one moment this matters. Stripe signs
  // the request with every secret that is still active and sends them all in
  // the one header -- t=...,v1=<old>,v1=<new>. Folding that into an object
  // collapses the duplicate keys and keeps whichever came last, so for the
  // whole rotation window half the events fail their signature check and are
  // dropped: payments stop being marked paid, subscriptions stop activating,
  // and the only trace is 400s in the Stripe dashboard.
  const fields = header.split(",").map((p) => p.split("=", 2));
  const timestamp = fields.find((f) => f[0] === "t")?.[1];
  const signatures = fields.filter((f) => f[0] === "v1").map((f) => f[1]);
  if (!timestamp || signatures.length === 0) return false;

  // Reject anything older than five minutes so a captured request can't be
  // replayed later.
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0")).join("");

  // Compare every byte regardless of where the first mismatch is, so response
  // timing can't be used to guess the signature one character at a time. Every
  // candidate is compared for the same reason -- stopping early on a length
  // mismatch would leak which one was the right shape.
  let matched = false;
  for (const signature of signatures) {
    if (expected.length !== signature.length) continue;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
    }
    if (diff === 0) matched = true;
  }
  return matched;
}

/**
 * Where Stripe keeps the renewal date now.
 *
 * In API version 2025-03-31 ("Basil") current_period_start and
 * current_period_end were REMOVED from the Subscription object and moved onto
 * each subscription item, because one subscription can now bill its items on
 * different intervals.
 * https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end
 *
 * Nothing here pins a Stripe-Version, so events arrive rendered at whatever
 * version the webhook endpoint is set to, and this account was created well
 * after Basil. So sub.current_period_end was simply undefined and the renewal
 * date was written as null on every single subscription event -- while
 * trial_end, in the same UPDATE, kept working, because trial_end did not move.
 * That is exactly what the live data showed: one column populated, the column
 * beside it null.
 *
 * Both shapes are read, newest first, so this is correct whether the endpoint
 * is on a current version or pinned back to an older one. The latest period
 * end across the items is the subscription's own period end when items share
 * an interval, which is the only case this product creates.
 */
function periodEnd(sub: any): number | null {
  const items = sub?.items?.data;
  if (Array.isArray(items) && items.length) {
    const ends = items
      .map((i: any) => Number(i?.current_period_end))
      .filter((n: number) => Number.isFinite(n) && n > 0);
    if (ends.length) return Math.max(...ends);
  }
  // Pre-Basil shape.
  const legacy = Number(sub?.current_period_end);
  return Number.isFinite(legacy) && legacy > 0 ? legacy : null;
}

/**
 * Which subscription an invoice belongs to.
 *
 * Basil also deprecated invoice.subscription, moving it under a new "parent"
 * field that records what generated the invoice:
 * invoice.parent.subscription_details.subscription, valid when
 * invoice.parent.type is "subscription_details".
 * https://docs.stripe.com/changelog/basil/2025-03-31/adds-new-parent-field-to-invoicing-objects
 *
 * Both invoice handlers opened with a check on the old field, so on a current
 * API version both of them returned immediately having done nothing -- and the
 * function still answered 200, so Stripe never retried and the Stripe
 * dashboard showed no failures. The one that matters is
 * invoice.payment_succeeded: it is what switches a suspended company back on
 * the moment their payment clears. A contractor who paid their bill stayed
 * locked out until somebody noticed by hand.
 */
function invoiceSubscription(invoice: any): string | null {
  const parent = invoice?.parent;
  if (parent?.type === "subscription_details" && parent?.subscription_details?.subscription) {
    const v = parent.subscription_details.subscription;
    return typeof v === "string" ? v : (v?.id ?? null);
  }
  // Pre-Basil shape.
  const legacy = invoice?.subscription;
  if (legacy) return typeof legacy === "string" ? legacy : (legacy?.id ?? null);
  return null;
}

/**
 * Books a paid deposit or invoice against the job itself.
 *
 * Marking the payment row "paid" is only half the job: the money has to land
 * on the job, or the app still shows the customer owing what they just paid.
 * The balance is recomputed from the payments that actually cleared rather
 * than incremented, so a replayed webhook or a manual correction can't drift
 * the total.
 */
async function applyPaymentToJob(admin: any, payment: any) {
  // Looked up, but not required.
  //
  // A cleared payment used to be thrown away entirely when this came back
  // null, and it comes back null routinely: the app creates a job locally and
  // uploads it on its next sync, so a deposit link sent from the dashboard can
  // easily be paid before the job row exists in the cloud. The Payments table
  // flipped to Paid, Stripe got its 200 and never retried, and the job on the
  // phone showed the full balance owing forever. The ledger below needs only
  // the company and the job's sync id, both of which are on the payment row,
  // so the money is recorded either way and the app rebuilds the paid figure
  // from the ledger when the job finally arrives.
  //
  // Not there is fine; not KNOWN is not. mustRead throws, so a failed read is
  // never taken for a job that has yet to sync.
  // contract_total, refunded_amount and payment_status (and the acceptance,
  // readJobForMoney) join the read so the status below can be DECIDED rather
  // than assumed -- see nextPaymentStatus and paidInFullAt in
  // ../_shared/record-payment.ts, which the shared recorder uses the same way.
  const job = await readJobForMoney(admin, "read the job this payment is for",
    payment.company_id, payment.job_sync_id,
    "id, sync_id, company_id, customer_name, deposit_amount, contract_total, refunded_amount, payment_status");

  // Within one Stripe mode only.
  //
  // Test and live payments live in the same table, and summing across both
  // meant testing the checkout four times on a real job left it reading
  // $57,240 paid against a $10,595 contract. The direction of that error is
  // what makes it dangerous: after go-live a test payment would still credit a
  // real customer as having paid, and the job would show settled with no money
  // moved. Scoped to the mode of the payment that just cleared.
  const livemode = payment.livemode === true;

  // A test payment is a test. It used to stop at the amount_paid scoping and
  // still write a LEDGER row -- which has no mode column, so every report,
  // the AR aging and the app itself summed it as real collected cash, and
  // the app then rebuilt amount_paid from that ledger, undoing the scoping
  // below. Nothing about a test checkout may touch the books.
  if (!livemode) {
    // SAID OUT LOUD, AND STILL NOT BOOKED.
    //
    // "I also did a test payment and it did not show on the app."
    //
    // It did not, and it must not -- see the paragraph above, which this
    // branch does not weaken: nothing below here runs, so amount_paid,
    // payment_status and the ledger are as untouched as they were when this
    // was a bare return. The only thing added is that somebody is told.
    //
    // Worded so it can never read as money arriving. "TEST" first, the figure
    // second, and the sentence says in full that nothing was recorded --
    // because the one failure that matters here is a test push that gets
    // glanced at on a lock screen and taken for a real payment.
    await quietly("test payment", () => notifyTestPayment(admin, job, Number(payment.amount_cents || 0) / 100));
    // AND THE RECEIPT, marked as a test and addressed to HIM -- "it should
    // also send an email when the person make a payment even if it was a test
    // one". Asked by the CALLER, once the row reads "paid": see the note
    // where the live branch ends.
    return;
  }


  // The ledger row first, so the paid figure below can be summed from the
  // ledger itself -- cash, check and card together, the same rule the app
  // uses. Summing job_payments here counted Stripe alone and stamped a
  // Stripe-only figure over a job that also had cash on it.
  //
  // The day it came and the office's note are written once. Stripe retries for
  // days when anything after this line fails, and every retry moved the
  // payment to its own day and blanked the note: see firstTelling.
  const ledgerId = "stripe-" + payment.id;
  const once = await firstTelling(admin, payment.company_id, ledgerId, "");
  await mustWrite("record the payment in the ledger",
    admin.from("payment_records").upsert({
    sync_id: ledgerId,
    company_id: payment.company_id,
    job_sync_id: payment.job_sync_id,
    amount: Number(payment.amount_cents || 0) / 100,
    method: "CARD",
    ...once,
    reference: String(payment.stripe_id ?? ""),
    recorded_by: "Stripe",
  }, { onConflict: "company_id,sync_id" }));

  // A failed read is not an empty ledger: summed as one, it wrote "nothing
  // paid" over whatever the job had already been paid.
  const ledger = await mustRead("read the ledger to total this job", admin.from("payment_records")
    .select("amount")
    .eq("company_id", payment.company_id)
    .eq("job_sync_id", payment.job_sync_id)
    .is("deleted_at", null));
  const paidDollars = (ledger ?? [])
    .reduce((sum: number, r: any) => sum + Math.max(0, Number(r.amount || 0)), 0);

  // No job row yet -- the ledger above is the record until it syncs.
  if (!job) return;

  /* THE STATUS MOVES UP, OR IT DOES NOT MOVE.

     This used to write "DEPOSIT_PAID" flat, on the stated grounds that the
     server "does not have" the contract total and should not guess. It does,
     and the shared recorder has read it for months. The consequence of the
     flat write was a job already PAID_IN_FULL being stepped BACKWARDS by its
     own balance payment -- the office and the quote page then both telling a
     settled customer they still owed money.

     One ladder now, in ../_shared/record-payment.ts, used by this path, by
     the shared recorder Square uses, and by the refund path. A job this
     server has never priced still lands on DEPOSIT_PAID exactly as before.
     Measured against what the customer agreed to (paidInFullAt), not the
     contract_total that moves after acceptance. */
  const nextStatus = nextPaymentStatus({
    netPaid: paidDollars - Number(job.refunded_amount || 0),
    contractTotal: await paidInFullAt(admin, payment.company_id, payment.job_sync_id, job),
    current: String(job.payment_status ?? "UNPAID"),
    direction: "up",
  });

  await mustWrite("mark the job paid",
    admin.from("jobs").update({
    amount_paid: paidDollars,
    // Only when it moves: a refund may have lowered it since it was read.
    ...(nextStatus === job.payment_status ? {} : { payment_status: nextStatus }),
    // Latches the paid figure read-only in the app. What the processor reports
    // is the record; typing over it is not a correction, it is a discrepancy
    // that only surfaces when the customer disputes the bill.
    payments_from_processor: true,
    // No updated_at: that is the edit clock last-edit-wins compares, and
    // money arriving is not an edit. The shared recorder stopped sending it
    // this morning; this copy had kept on.
  }).eq("id", job.id));
  await settleAfterPayment(admin, payment.company_id, payment.job_sync_id, job.id, paidDollars,
    nextStatus === job.payment_status ? null : nextStatus);


  await quietly("payment received", () =>
    notifyPaid(admin, job, Number(payment.amount_cents || 0) / 100, paidDollars));

  /* HER RECEIPT IS NOT ASKED FOR HERE.

     It was, as this function's last line, from 20 Nov to 27 Dec 2026 -- and
     in that time no link payment and no saved-card charge sent one.
     payment-receipt reads the payment row and sends only for status "paid",
     and both callers flip the row to "paid" AFTER this function returns
     (booked first, flipped second: see creditPaymentLink). So it answered
     "skipped: not paid" with a 200, this webhook answered 200, and Stripe
     never came back. Every caller now asks once the row reads "paid". */
}

/**
 * Stripe's reads are GETs with the parameters in the query string.
 *
 * `account` is not optional in practice for anything to do with a customer's
 * saved card: the company's deposit link was created ON its own connected
 * account, so the customer, the payment intent and the payment method all
 * exist there and nowhere else. Omitting the header asks the platform
 * account, which has never heard of them.
 */
async function stripeGet(
  path: string,
  query: Record<string, string>,
  account?: string,
  signal?: AbortSignal,
): Promise<any> {
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  // Named rather than "something went wrong": this function is only reachable
  // once a real payment has cleared, so an unset key here is a deployment
  // mistake somebody has to see.
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set, so the saved card cannot be read.");
  const headers: Record<string, string> = { Authorization: "Bearer " + key };
  if (account) headers["Stripe-Account"] = account;

  const qs = new URLSearchParams(query).toString();
  const res = await fetch("https://api.stripe.com/v1" + path + (qs ? "?" + qs : ""), { headers, signal });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? "Stripe rejected the read");
  return body;
}

/**
 * What Stripe says about a subscription NOW, when this event is an old one.
 *
 * Null for an event on its first delivery, which is the news itself. A retried
 * one can be hours old, and later events may have been handled since: applied
 * as it stands, last night's "payment failed" would put a company that paid
 * this morning back on a countdown to being locked out. A failed read throws,
 * so the event is simply retried again.
 */
const LATE_EVENT_SECONDS = 120;

/** Stripe's statuses a subscription never leaves (create-checkout-session's FINISHED). */
const FINISHED_SUBSCRIPTION = new Set(["canceled", "incomplete_expired"]);
async function subscriptionNow(event: any, subscriptionId: string): Promise<any | null> {
  const age = Date.now() / 1000 - Number(event?.created);
  if (!(age > LATE_EVENT_SECONDS) || !subscriptionId) return null;
  return await stripeGet("/subscriptions/" + subscriptionId, {});
}

/**
 * Records the card this deposit saved, so the balance can be taken later.
 *
 * Does nothing unless the payment itself carried the agreement. The flag is
 * read from the EVENT, never from the company's setting now: the setting may
 * have been switched off between her paying and this arriving, and what makes
 * an off-session charge defensible is what SHE was told at the moment she
 * paid, which is what the flag on this payment records.
 *
 * Failures are logged and swallowed -- see the note at the top of this patch:
 * the money is already banked, and a job with no card simply gets the balance
 * email instead of the charge button.
 */
async function saveCardForBalance(admin: any, session: any, payment: any): Promise<void> {
  if (String(session.metadata?.keeps_card ?? "") !== "true") return;

  const intentId = String(session.payment_intent ?? "");
  if (!intentId) {
    console.error("keeps_card: session", String(session.id ?? ""), "has no payment_intent");
    return;
  }

  try {
    /* The same account the link was created on -- which today is always the
       PLATFORM account, because create-payment-link refuses (501) to mint a
       Stripe link on a company's own connected account. The lookup is kept so
       this still holds on the day that is switched on.

       Narrowed to Stripe deliberately: payment_connections holds ONE row per
       company for whichever processor it uses, Square included, so an
       unfiltered read would hand a Square merchant id to Stripe-Account. That
       retrieve fails, the catch below swallows it, and the card is silently
       never recorded -- a failure that looks exactly like success. */
    const { data: conn } = await admin.from("payment_connections")
      .select("processor, external_id").eq("company_id", payment.company_id).maybeSingle();
    const account = String(conn?.processor ?? "").toLowerCase() === "stripe"
      ? (conn?.external_id || undefined)
      : undefined;

    const intent = await stripeGet(
      "/payment_intents/" + intentId, { "expand[]": "payment_method" }, account);

    const pm = intent?.payment_method;
    const pmId = typeof pm === "string" ? pm : String(pm?.id ?? "");
    const customerId = String(session.customer ?? intent?.customer ?? "");
    if (!pmId || !customerId) {
      // Reached when Stripe did not actually keep the card -- a payment method
      // that cannot be reused off-session, for one. Worth seeing, because the
      // customer WAS told it would be kept.
      console.error("keeps_card: nothing to save for intent", intentId,
        "customer", customerId || "(none)", "payment_method", pmId || "(none)");
      return;
    }

    // Last four and brand only, so the office can NAME the card before
    // charging it. The regex is the same shape as the database's own check
    // constraint: anything else is dropped rather than risking a write that
    // looks like a real number.
    const card = (pm && typeof pm === "object") ? pm.card : null;
    const rawLast4 = String(card?.last4 ?? "");
    const brand = card?.brand ? String(card.brand) : null;
    const last4 = /^[0-9]{4}$/.test(rawLast4) ? rawLast4 : null;

    const { data: updated, error } = await admin.from("jobs").update({
      stripe_customer_id: customerId,
      stripe_payment_method_id: pmId,
      // When she agreed, which is when she paid. NULL here is what stops an
      // off-session charge, so it is written in the same statement as the ids
      // -- never separately, where a half-failure would leave ids with no
      // agreement behind them.
      card_consent_at: new Date().toISOString(),
      card_brand: brand,
      card_last4: last4,
      // No updated_at, for the reason given on the paid-figure write above:
      // that column is the edit clock, and a card arriving is not an edit.
    })
      .eq("company_id", payment.company_id)
      .eq("sync_id", payment.job_sync_id)
      .select("id");

    if (error) {
      console.error("keeps_card: could not record the card on job",
        String(payment.job_sync_id), String((error as any)?.message ?? error));
      return;
    }
    // An update that matched nothing returns [] and no error, which reads
    // exactly like success. The job row can genuinely be absent -- a job made
    // on a phone and paid before it synced -- so this is logged, loudly, with
    // the ids needed to put it right by hand.
    if (!updated || !updated.length) {
      console.error("keeps_card: no job row for sync_id", String(payment.job_sync_id),
        "company", String(payment.company_id),
        "-- card not recorded; customer", customerId, "payment_method", pmId);
    }
  } catch (e) {
    console.error("keeps_card: failed to record the card for intent", intentId,
      String((e as Error).message ?? e));
  }
}

/**
 * A cleared Stripe payment that has no request row waiting for it.
 *
 * Two different events reach this, and both used to end in a silent 200 on
 * money Stripe was already holding:
 *
 *   - a SECOND checkout on a Payment Link that was already paid, and
 *   - an off-session balance charge whose `payment_intent.succeeded` beat
 *     create-payment-link's own insert of the pending row. The charge is
 *     confirmed before the row is written, so the webhook can genuinely
 *     arrive first; it then found nothing, broke, and answered 200.
 *
 * Returns the row to book, or null when there is nothing to do.
 *
 * Idempotent by lookup, not by upsert. The unique index on
 * (processor, external_id) is partial -- `where external_id is not null and
 * external_id <> ''` -- and Postgres will not infer a partial index from a
 * bare ON CONFLICT column list, so an upsert here would fail outright. The
 * lookup also means a redelivery books the SAME row a second time, which the
 * ledger's upsert makes a no-op, rather than creating a second row and
 * crediting the customer twice.
 */
async function recordUnexpectedStripePayment(admin: any, p: {
  companyId: string;
  jobSyncId: string;
  kind: string | null;
  currency: string;
  amountCents: number;
  intentId: string;
  livemode: boolean;
  /** "pending" when the caller books first and flips the row itself. */
  status?: "paid" | "pending";
}): Promise<any | null> {
  if (!p.companyId || !p.jobSyncId || !p.intentId) return null;
  const paidNow = p.status !== "pending";

  const already = await mustRead("look for this payment's request", admin.from("job_payments")
    .select("id, job_sync_id, amount_cents, company_id, status, livemode, stripe_id")
    .eq("processor", "stripe").eq("external_id", p.intentId).maybeSingle());
  if (already) return already;

  const { data: made, error } = await admin.from("job_payments")
    .insert({
      company_id: p.companyId,
      job_sync_id: p.jobSyncId,
      kind: p.kind,
      amount_cents: p.amountCents,
      fee_cents: 0,
      currency: p.currency || "usd",
      status: paidNow ? "paid" : "pending",
      ...(paidNow ? { paid_at: new Date().toISOString() } : {}),
      payment_url: "",
      processor: "stripe",
      external_id: p.intentId,
      livemode: p.livemode,
    })
    .select("id, job_sync_id, amount_cents, company_id, status, livemode, stripe_id")
    .maybeSingle();

  /* THROWN, NOT SWALLOWED. The money is real and Stripe is waiting for an
     answer: a 500 here is retried, and the lookup above makes the retry
     find whatever did land. Returning quietly would be the silent 200 this
     function exists to end. */
  if (error) {
    throw new Error("could not record an unexpected Stripe payment " +
      p.intentId + ": " + error.message);
  }
  return made ?? null;
}

/**
 * Marks a Payment Link's request paid and books it -- called only once the
 * caller is sure the money is actually there, never on the strength of
 * checkout.session.completed alone.
 *
 * Two callers reach this: checkout.session.completed, when
 * session.payment_status is "paid" (a synchronous method -- a card -- clears
 * within the same request that produced this event), and
 * checkout.session.async_payment_succeeded, which is Stripe confirming days
 * later that an asynchronous method's debit (US bank account / ACH, SEPA
 * Debit, Cash App Pay, and others Stripe may add) that was still pending has
 * now actually cleared. See the payment_status switch in
 * checkout.session.completed below for why an "unpaid" session must not
 * reach here.
 *
 * Idempotent on the PAYMENT, not on the row. A redelivery of the same event
 * carries the same payment intent as the one already stored, and is left
 * alone -- so neither event can credit the same money twice. A DIFFERENT
 * intent arriving on a link already paid is a second payment, not a
 * redelivery, and is recorded rather than swallowed: until 20 Nov 2026 the
 * test was "is this row already paid", which answered 200 in silence to a
 * customer who had paid the same link twice.
 */
async function creditPaymentLink(admin: any, session: any): Promise<void> {
  const linkId = session.payment_link;
  if (!linkId) return;

  // Only act on a payment we haven't already banked. Stripe retries
  // webhooks, and adding the same amount twice would silently overstate
  // what the customer has paid.
  const pending = await mustRead("look for the request this link was made for", admin.from("job_payments")
    .select("id, job_sync_id, amount_cents, company_id, status, livemode, " +
            "stripe_id, external_id, kind, fee_cents, currency")
    .eq("stripe_id", linkId).maybeSingle());

  /* A SECOND, DIFFERENT PAYMENT ON A LINK ALREADY PAID.

     The guard below treats a row already "paid" as a duplicate delivery and
     does nothing, which is right for a retry and wrong for a second
     checkout. Payment Links were reusable, so a customer could reopen the
     emailed link and pay again; Stripe held the money and this function
     answered 200 in silence.

     New links now carry restrictions[completed_sessions][limit]=1, so Stripe
     refuses the second checkout outright. This is the other half, and it
     stays whatever happens to the first: links already in customers' inboxes
     have no restriction on them, and a silent 200 on real money is the
     failure worth never repeating.

     The discriminator is the payment intent, not the session: a redelivery
     of the SAME session carries the same intent as the one already stored,
     so it still falls through to nothing. A different intent is a different
     payment, and the money is real -- so it is recorded as its own payment
     row and booked like any other, which puts it in the ledger, on the job
     and in the push, where somebody can see it and refund it.

     Looked up before it is inserted rather than upserted: the unique index on
     (processor, external_id) is PARTIAL -- it excludes null and empty ids --
     and Postgres will not infer a partial index from a bare ON CONFLICT
     column list. A lookup first is also what makes a redelivery that arrives
     after this row exists book the same row again rather than a second one. */
  const intentId = String(session.payment_intent ?? "");
  if (pending && pending.status === "paid" && intentId &&
      String(pending.external_id ?? "") !== intentId) {
    console.error("SECOND PAYMENT ON A PAID LINK", linkId,
      "company", String(pending.company_id), "job", String(pending.job_sync_id),
      "intent", intentId, "-- recording it; the customer has paid twice");

    const extra = await recordUnexpectedStripePayment(admin, {
      companyId: String(pending.company_id),
      jobSyncId: String(pending.job_sync_id),
      kind: pending.kind,
      currency: pending.currency ?? "usd",
      amountCents: Number(session.amount_total ?? pending.amount_cents ?? 0),
      intentId,
      livemode: session.livemode === true || pending.livemode === true,
    });
    if (extra) {
      await applyPaymentToJob(admin, extra);
      // Written as "paid" from the start, so the receipt can be asked at once.
      await askForReceipt(extra.id);
    }
    return;
  }

  if (pending && pending.status !== "paid") {
    /* BOOKED FIRST, FLIPPED SECOND -- and the order is the whole point.

       This used to set status="paid" first, not check that the update wrote,
       and only then book the money. The top-level handler answers 500 on a
       throw and Stripe retries a 500, which the comment above calls safe --
       and it is safe only if the flip comes LAST. With the flip first, a
       booking that failed left the row already reading "paid", so the retry
       met `pending.status !== "paid"` and fell straight through: Stripe got
       its 200, the money was taken, and no ledger row was ever written.

       Re-booking on a retry is what makes this ordering safe: the ledger
       write in applyPaymentToJob is an upsert keyed on this payment row's own
       id, so running it twice writes the same row twice, not two rows. */
    await applyPaymentToJob(admin, pending);

    await mustWrite("mark the payment paid",
      admin.from("job_payments")
        .update({
          status: "paid",
          paid_at: new Date().toISOString(),
          // A refund arrives naming the payment intent and nothing of ours;
          // the link id we stored is not on it. Kept here so the refund
          // branch below can place the money.
          external_id: String(session.payment_intent ?? ""),
        })
        .eq("id", pending.id));

    /* AFTER the money is booked. Recording the card is the lesser of the two,
       so it never runs before the greater one and never prevents it:
       saveCardForBalance swallows its own failures, so the payment above
       stands whatever happens here.

       BEFORE the receipt, which can wait a minute on a busy mail provider: a
       run cut off in that wait is not repeated (the row reads "paid"), and
       r140 asks again for a receipt but nothing asks again for the card. */
    await saveCardForBalance(admin, session, pending);

    // The receipt, only now: payment-receipt sends for a row that reads
    // "paid" and for no other. A test payment's goes to the company itself.
    await askForReceipt(pending.id);
  }
}

/**
 * Tells the phones of the people who may see money that money is being taken
 * back.
 *
 * Reuses the payment notifier's channel rather than inventing a quieter one. A
 * chargeback is more urgent than an arrival, and a company that turned
 * notifications on has already said how it wants to hear about money.
 *
 * Every push in this file carries an amount, so every one goes through
 * moneyDevices: SEE_MONEY holders only (../_shared/push-recipients.ts). Until
 * 2026-09-22 all three read every device in the company, crew phones
 * included, and put the figure in front of people the app never shows it to.
 *
 * Failures are swallowed for the same reason they are in notifyPaid: the
 * webhook must not fail for want of a push. If it did, Stripe would retry the
 * whole event and the ledger row would be written a second time.
 */
async function notifyDispute(admin: any, companyId: string, amount: number,
                             reason: string, eventType: string) {
  const headline =
    eventType === "charge.dispute.funds_withdrawn" ? "Chargeback: money taken back" :
    eventType === "charge.dispute.funds_reinstated" ? "Chargeback reversed in your favour" :
    eventType === "charge.dispute.closed" ? "A chargeback was closed" :
    "A customer has disputed a payment";
  const body = "$" + amount.toFixed(2) +
    (reason ? " — " + reason.replace(/_/g, " ") : "") +
    ". Open the job in FenceFlowApp.";

  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) return;
  const devices = await moneyDevices(admin, companyId);
  if (!devices.length) return;

  const sa = JSON.parse(raw);
  const token = await fcmAccessToken(sa);
  for (const d of devices) {
    await fetch("https://fcm.googleapis.com/v1/projects/" + sa.project_id + "/messages:send", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: d.token,
          data: { title: headline, body },
          android: { priority: "HIGH" },
        },
      }),
    }).catch(() => {});
  }
}

/**
 * Tells the phones of the people who may see money that a customer's card
 * did not go through (moneyDevices, as above).
 *
 * Reuses the same channel as an arrival or a dispute rather than a quieter
 * one, for the reason above the case that calls this: silence is what a
 * failed deposit used to produce, and silence reads as nobody having asked
 * for money at all.
 */
async function notifyPaymentFailed(admin: any, companyId: string, amount: number) {
  const headline = "A customer's card was declined";
  const body = "$" + amount.toFixed(2) + " did not go through. Open the job in FenceFlowApp to try again.";

  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) return;
  const devices = await moneyDevices(admin, companyId);
  if (!devices.length) return;

  const sa = JSON.parse(raw);
  const token = await fcmAccessToken(sa);
  for (const d of devices) {
    await fetch("https://fcm.googleapis.com/v1/projects/" + sa.project_id + "/messages:send", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: d.token,
          data: { title: headline, body },
          android: { priority: "HIGH" },
        },
      }),
    }).catch(() => {});
  }
}

/** Tells the phones of the people who may see money that money arrived, and
 *  how much (moneyDevices, as above). */
async function notifyPaid(admin: any, job: any, justPaid: number, totalPaid: number) {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) return;

  const devices = await moneyDevices(admin, job.company_id);
  if (!devices.length) return;

  const sa = JSON.parse(raw);
  const token = await fcmAccessToken(sa);
  const who = job.customer_name || "a customer";

  for (const d of devices) {
    await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: d.token,
          data: {
            title: `Payment received: $${justPaid.toFixed(2)}`,
            body: `${who} paid $${justPaid.toFixed(2)}. Total paid on this job is now $${totalPaid.toFixed(2)}.`,
            jobId: String(job.id ?? ""),
          },
          android: { priority: "HIGH" },
        },
      }),
    }).catch(() => {});
  }
}

/**
 * Ask payment-receipt to send the customer her receipt.
 *
 * WHAT IS NOT DECIDED HERE: who it goes to. payment-receipt reads the payment
 * row itself and sends a live receipt to the customer and a TEST one to the
 * company's own address -- so this call is the same on both branches and
 * cannot turn a test into a letter to a homeowner. It also claims the send
 * (public.claim_payment_receipt), so a redelivered event cannot send twice.
 *
 * NEVER FAILS THIS WEBHOOK. A refused or unanswered receipt must not make the
 * handler answer non-2xx: Stripe would retry the whole event for the sake of
 * an email, and the failure is logged where it happened.
 */
async function askForReceipt(paymentId: unknown) {
  const secret = (Deno.env.get("NOTIFY_TRIGGER_SECRET") ?? "").trim();
  const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  if (!secret || !base) {
    console.error("stripe-webhook: no receipt sent -- NOTIFY_TRIGGER_SECRET or SUPABASE_URL is not set");
    return;
  }
  if (typeof paymentId !== "string" || !paymentId) return;
  const call = (async () => {
    try {
      const res = await fetch(`${base}/functions/v1/payment-receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-fenceflow-trigger": secret },
        body: JSON.stringify({ payment_id: paymentId }),
      });
      if (!res.ok) {
        console.error("stripe-webhook: payment-receipt answered", res.status,
          (await res.text().catch(() => "")).slice(0, 200));
      }
    } catch (e) {
      console.error("stripe-webhook: could not reach payment-receipt",
        String((e as Error)?.message ?? e));
    }
  })();
  // Kept alive after the 200 goes back to Stripe, so a slow send is not cut
  // off with the response -- quote-view keeps the contract email the same way.
  try {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(call);
  } catch (_e) { /* no such runtime */ }
  await call;
}

/**
 * A TEST payment landed. Nothing was booked, and this says which.
 *
 * Deliberately NOT notifyPaid with a different title: that one names a total
 * paid on the job, and on this branch there is no such figure -- the books
 * were not touched, so quoting one would be inventing it. This names the test
 * amount and nothing else.
 *
 * Same audience as notifyPaid (moneyDevices): a test checkout is the owner
 * testing his own product, and crew have no use for it.
 */
async function notifyTestPayment(admin: any, job: any, amount: number) {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) return;
  // No job row yet means no company to look devices up by, and nothing on a
  // phone to open. The payment is in job_payments either way.
  if (!job) return;

  const devices = await moneyDevices(admin, job.company_id);
  if (!devices.length) return;

  const sa = JSON.parse(raw);
  const token = await fcmAccessToken(sa);
  const who = job.customer_name || "a customer";

  for (const d of devices) {
    await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: d.token,
          data: {
            title: `TEST payment went through: $${amount.toFixed(2)}`,
            body: `The card checkout worked for ${who}. This was Stripe test mode, ` +
              `so NOTHING has been recorded against the job -- no payment, no deposit paid, ` +
              `no change to what is owed. A live card will record itself.`,
            jobId: String(job.id ?? ""),
          },
          android: { priority: "HIGH" },
        },
      }),
    }).catch(() => {});
  }
}

const b64url = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Service-account JWT exchanged for an FCM access token. */
async function fcmAccessToken(sa: any): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  })}`;
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned),
  );
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)))
    .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${sig}`,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()).access_token;
}

Deno.serve(async (req) => {
  // No secret, no service. Both sibling webhooks already refuse in this
  // position and this one did not: the missing value arrived at verify() as
  // undefined, was encoded as the literal text "undefined", and became the
  // HMAC key -- so anyone who worked out the secret was unset could sign their
  // own events and have this function believe them. Refusing loudly also means
  // a deployment that forgot the secret fails visibly rather than quietly
  // accepting nothing.
  const signingSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
  if (!signingSecret) {
    console.error("STRIPE_WEBHOOK_SECRET is not set; refusing to trust any event.");
    return new Response("Webhook not configured", { status: 500 });
  }
  // A value of only spaces or a line end (a blank paste) is not a secret
  // either: it is a key anybody can guess.
  if (!signingSecret.trim()) {
    console.error("STRIPE_WEBHOOK_SECRET is blank; refusing to trust any event.");
    return new Response("Webhook not configured", { status: 500 });
  }

  // The TEST endpoint's signing secret, and only if somebody deliberately set
  // it.
  //
  // Stripe signs a test-mode event with the TEST endpoint's secret, which is a
  // different string from the live one. So the moment the live secret was put
  // in the variable above, every test-mode delivery began failing the check
  // below and answering 400 -- the deposit link, the card the deposit saves
  // and the office's off-session charge all became untestable without moving
  // real money.
  //
  // Optional on purpose, and absent by default. Unset, the fallback below
  // cannot run at all: the only comparison made is against the live secret,
  // byte for byte the behaviour this file had before.
  //
  // It is NOT a second way to satisfy the refusal above, and must never
  // become one. That refusal is about the PRIMARY secret being missing, for
  // the reason it states -- an undefined secret once reached verify() as the
  // literal text "undefined" and became the HMAC key, so anyone who worked
  // out it was unset could sign their own events. A deployment with only
  // STRIPE_WEBHOOK_SECRET_TEST set is still a deployment with no live secret,
  // and still refuses everything with 500.
  const testSecret = (Deno.env.get("STRIPE_WEBHOOK_SECRET_TEST") ?? "").trim();

  const raw = await req.text();
  const signature = req.headers.get("stripe-signature");

  // Live first, always, and the test secret only on a live FAILURE. A test
  // secret can therefore never decide a request the live secret already
  // accepted, which is what makes setting it unable to change the handling of
  // any live event.
  //
  // Both arms call the SAME verify() above -- deliberately, rather than a
  // second comparison written out here that could drift away from it. Its
  // per-byte XOR over the whole digest, with no early exit, is the thing that
  // stops a signature being guessed a character at a time, and that property
  // has to hold for the test secret exactly as it does for the live one.
  let verifiedMode: "live" | "test" | null = null;
  if (await verify(raw, signature, signingSecret)) verifiedMode = "live";
  else if (testSecret && await verify(raw, signature, testSecret)) verifiedMode = "test";

  // One refusal, same status and same words whichever secret it missed by, so
  // a caller learns only that it was refused -- never which of the two keys
  // the function was holding, nor whether a second one exists.
  if (!verifiedMode) return new Response("Bad signature", { status: 400 });

  if (verifiedMode === "test") {
    // The function log only, which nobody but the project owner can read, and
    // it says nothing about the live secret. Worth having: a test run that
    // correctly leaves the books untouched is otherwise indistinguishable
    // from an event that never arrived.
    console.log("stripe-webhook: event verified against the TEST signing secret.");
  }

  const event = JSON.parse(raw);

  // SOMEBODY ELSE'S STRIPE ACCOUNT. Stripe names the account only on an event
  // from a connected one; our own events carry no such field. Subscriptions
  // and saved-card charges are placed by the company id in their metadata, and
  // a contractor writes the metadata on his own account: he could give himself
  // a plan, or book a payment nobody made. create-payment-link makes nothing
  // on a connected account today, so there is nothing here to miss.
  if (event.account) {
    console.error("stripe-webhook: ignoring", String(event.type), "from a connected account", String(event.account));
    return new Response("not this platform's own event", { status: 200 });
  }
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    switch (event.type) {
      // ---- A homeowner paid a deposit or an invoice ----
      case "checkout.session.completed": {
        const session = event.data.object;
        const companyId = session.metadata?.company_id;

        if (session.mode === "payment") {
          // Payment Links carry the link id, which is what we stored.
          const linkId = session.payment_link;
          if (linkId) {
            // Whether the money is actually here yet, or only promised.
            //
            // This event fires the instant Checkout finishes, and that is
            // not the same moment for every payment method. A card charges
            // synchronously, so by the time this event exists
            // payment_status is already "paid". An asynchronous method --
            // US bank account / ACH debit, SEPA Debit, Cash App Pay, and
            // others Stripe may add -- reaches this SAME event the moment
            // the customer submits their bank details, days before the
            // debit can actually clear: payment_status is "unpaid" here,
            // and Stripe's own docs are explicit that a caller who needs to
            // know the money really arrived must wait for a later event
            // rather than trust this one alone:
            // https://docs.stripe.com/payments/checkout/fulfill-orders#delayed-notification-payment-methods
            //
            // Crediting on "unpaid" was the defect: a bank-debit deposit
            // read paid in full the moment the customer clicked through,
            // sometimes days before the debit could still bounce -- and
            // because job_payments.status was already "paid" by then, the
            // async-failure handler's own guard ("never overwrite a
            // request that already cleared") threw the failure away
            // instead of correcting it. See
            // checkout.session.async_payment_succeeded and
            // checkout.session.async_payment_failed below for the two
            // ways an "unpaid" session here is actually settled, and the
            // async_payment_failed case for the conservative half of the
            // fix -- what to do about a payment this bug already credited
            // wrongly, before today.
            const paymentStatus = String(session.payment_status ?? "");
            if (paymentStatus === "paid" || paymentStatus === "no_payment_required") {
              await creditPaymentLink(admin, session);
            } else if (paymentStatus !== "unpaid") {
              // Some payment_status this code does not recognise. Do
              // nothing rather than guess which side of "credit it" /
              // "wait for it" it falls on -- the request row is left
              // exactly as it is (it already defaults to 'pending' the
              // moment the link is created, so nothing here is lost by
              // waiting), and a later event settles it.
              console.error("checkout.session.completed: unrecognised payment_status",
                JSON.stringify(paymentStatus), "session", String(session.id ?? ""));
            }
            // paymentStatus === "unpaid": the wait case, deliberately a
            // no-op. checkout.session.async_payment_succeeded /
            // ...async_payment_failed below settle it either way, so
            // nothing is silently dropped.
          }
        } else if (session.mode === "subscription" && companyId) {
          // The rule customer.subscription.* below follows, for its reason: a
          // sandbox subscription id stored on a real company stops that
          // company's real renewals from ever matching it.
          if (event.livemode !== true) {
            console.error("stripe-webhook: ignoring a TEST-mode subscription checkout for company",
              String(companyId), "- test billing never changes a real company");
            break;
          }
          // Cancelled since, if this is an old event being retried: nothing
          // to point the company at.
          const now = await subscriptionNow(event, String(session.subscription ?? ""));
          if (now && now.status === "canceled") break;
          // The status is deliberately not written here.
          //
          // Every new signup starts on a 14-day trial, so the subscription
          // Stripe just created is "trialing", not "active". Stamping "active"
          // here recorded a company that has never been charged as a paying
          // customer -- the admin dashboard counted it in "Paying" and added
          // its price to Monthly recurring, inflating the two figures that are
          // supposed to say how the business is actually doing. The
          // customer.subscription.created/updated handler below writes the
          // real status and trial_end; this one only records which
          // subscription and which plan.
          await mustWrite("record the new subscription", admin.from("companies").update({
            stripe_subscription_id: session.subscription,
            subscription_plan: session.metadata?.plan ?? "",
          }).eq("id", companyId));
          // Subscribing again is paying. A company that was switched off for
          // non-payment comes straight back rather than waiting on a human.
          await mustWrite("switch the company back on",
            admin.rpc("release_for_payment", { cid: companyId }));
        }
        break;
      }

      // ---- An asynchronous payment method's debit actually cleared ----
      //
      // The confirmation checkout.session.completed could not give when the
      // method was delayed -- US bank account / ACH, SEPA Debit, Cash App
      // Pay, etc: see the payment_status switch in checkout.session.completed
      // above. Same Checkout Session shape as that event (Stripe re-sends the
      // whole session, now with payment_status "paid"), so the same credit
      // path applies verbatim, with the same idempotency: a row already
      // "paid" -- from the synchronous branch, or from a retried delivery of
      // this same event -- is left alone.
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        if (session.mode === "payment") {
          await creditPaymentLink(admin, session);
        }
        break;
      }

      // ---- The card, or the async debit, did not go through ----
      //
      // Before this, a failed deposit produced nothing at all: no ledger row
      // (correct, no money moved) but also no record of the attempt anywhere
      // -- so a deposit that never arrived looked exactly like one nobody had
      // ever asked for. The ledger and amount_paid stay untouched here; only
      // the request itself is marked, and the office is told, so a declined
      // card reads as "try again" rather than silence.
      //
      // For an asynchronous method this is also the OTHER half of the
      // payment_status fix above: whatever settles this session (success or
      // failure) arrives here or in async_payment_succeeded, and as long as
      // checkout.session.completed left an "unpaid" session alone, this row
      // is still 'pending' when either one arrives -- so there is nothing to
      // undo, only something to record for the first time.
      case "checkout.session.async_payment_failed": {
        const session = event.data.object;
        if (session.mode === "payment") {
          const linkId = session.payment_link;
          if (linkId) {
            const pending = await mustRead("look for the request that failed", admin.from("job_payments")
              .select("id, company_id, amount_cents, status")
              .eq("stripe_id", linkId).maybeSingle());

            if (pending?.status === "paid") {
              // The contradiction the fix above closes going forward: this
              // row already reads paid, yet Stripe is telling us, for this
              // SAME payment link, that the async debit which would have
              // been the only way it became paid did not in fact arrive.
              // Before today's fix, checkout.session.completed could mark a
              // row paid on an "unpaid" session; this is the shape that
              // leaves behind.
              //
              // Deliberately NOT auto-reversed. recordRefund() below is
              // exactly the mechanism that would do it -- downward-only,
              // idempotent on its own id, already trusted for a real Stripe
              // refund and for a lost dispute -- but wiring a failure event
              // straight into it risks an automatic reversal firing on a
              // delayed or duplicated webhook and undoing a payment that
              // is genuinely fine. Reversing the ledger is a call for a
              // person, not this function: logged loudly so it is not
              // silently lost, and left for the office to check against
              // Stripe's own dashboard and correct by hand. A proper flag
              // the office could see on the job needs a schema change --
              // see supabase_stripe_async_reversal_review.sql (not
              // applied) and the decision it lays out for March.
              console.error(
                "checkout.session.async_payment_failed: payment link already marked paid -- " +
                "needs manual review, ledger left untouched.",
                "job_payments.id=" + String(pending.id ?? ""),
                "company_id=" + String(pending.company_id ?? ""),
                "amount=" + String(Number(pending.amount_cents || 0) / 100),
                "session=" + String(session.id ?? ""),
              );
              break;
            }

            // Never overwrite a request that already cleared -- a delayed
            // async-failure notification arriving after the payment
            // succeeded some other way must not relabel it failed.
            if (pending && pending.status !== "paid") {
              await mustWrite("mark the payment failed", admin.from("job_payments")
                .update({ status: "failed" })
                .eq("id", pending.id));
              await quietly("payment failed", () => notifyPaymentFailed(admin, pending.company_id,
                Number(pending.amount_cents || 0) / 100));
            }
          }
        }
        break;
      }

      // Best-effort only. create-payment-link never sets
      // payment_intent_data.metadata when it creates the Payment Link, so the
      // PaymentIntent Stripe raises this event for carries none of our ids by
      // default -- most of these cannot be placed today. Tried anyway for the
      // day that changes; broken out rather than guessed at otherwise, the
      // same rule an unmatched refund follows.
      // ---- The balance, taken off the card the deposit saved ----
      //
      // The office said the customer was satisfied and create-payment-link
      // confirmed a PaymentIntent off_session. This is the ONLY event that
      // banks that money: see the note at the top of this patch for why it
      // cannot also bank a payment-link payment a second time.
      case "payment_intent.succeeded": {
        const charged = event.data.object;
        const intentId = String(charged?.id ?? "");
        if (!intentId) break;
        // Ours, and off-session. Set by the charge branch and by nothing else.
        if (String(charged?.metadata?.off_session ?? "") !== "true") break;

        /* Read WITHOUT filtering on status, and the difference matters.

           This used to add .eq("status", "pending"), so "already banked" and
           "no row at all" came back identically as null and both broke with a
           200. They are not the same thing. The first is a redelivery and must
           do nothing; the second is a charge whose pending row has not been
           written yet -- create-payment-link confirms the PaymentIntent and
           only THEN inserts the row, so this event can genuinely arrive first
           -- and breaking on it answered 200 to money that was never booked.
           An empty answer read as good news, again. */
        let owed = await mustRead("look for the request this charge is for", admin.from("job_payments")
          .select("id, job_sync_id, amount_cents, company_id, status, livemode")
          .eq("external_id", intentId)
          .eq("processor", "stripe")
          .maybeSingle());

        if (!owed) {
          /* No row yet. The intent carries our ids in its metadata -- the
             charge branch of create-payment-link sets job_sync_id,
             company_id and kind alongside the off_session flag this case
             already checked -- so the payment can be recorded from the event
             itself rather than waiting for a row that may never come.

             create-payment-link's own insert afterwards hits the unique index
             on (processor, external_id) and fails, which it already reports
             to the office as "charged but not recorded". That message is now
             wrong in the kinder direction: the money IS recorded, here.

             WRITTEN "pending", AND FLIPPED BELOW LIKE ANY OTHER. Until 27 Dec
             2026 this row was written as "paid" from the start and booked
             after. A booking that threw answered 500, Stripe came back, the
             row was found reading "paid", taken for a redelivery, and
             answered 200: money taken, no ledger row, nothing on the job.
             Booked first, flipped second holds here as everywhere else. It is
             the same row create-payment-link itself would have written. */
          const fromMeta = await recordUnexpectedStripePayment(admin, {
            status: "pending",
            companyId: String(charged?.metadata?.company_id ?? ""),
            jobSyncId: String(charged?.metadata?.job_sync_id ?? ""),
            kind: charged?.metadata?.kind ?? null,
            currency: String(charged?.currency ?? "usd"),
            amountCents: Number(charged?.amount_received ?? charged?.amount ?? 0),
            intentId,
            livemode: charged?.livemode === true,
          });
          if (!fromMeta) break;
          console.error("OFF-SESSION CHARGE BOOKED FROM METADATA", intentId,
            "-- no pending row existed when the webhook arrived");
          owed = fromMeta;
        }

        // A redelivery of this same event. Already banked; nothing to do.
        if (owed.status === "paid") break;

        /* The ledger row, the paid figure, the push and the receipt -- all of
           it, exactly as a link payment gets, and BEFORE the status flip for
           exactly the same reason it is first in creditPaymentLink: this
           branch finds its row with .eq("status", "pending"), so a flip that
           lands before a booking that throws makes the retry find nothing,
           break, and answer 200 on money that was never booked. */
        await applyPaymentToJob(admin, owed);

        await mustWrite("bank the off-session charge",
          admin.from("job_payments")
            .update({ status: "paid", paid_at: new Date().toISOString() })
            .eq("id", owed.id));
        // After the flip, as in creditPaymentLink: a receipt asked for a row
        // still "pending" is skipped and never asked again.
        await askForReceipt(owed.id);
        break;
      }

      case "payment_intent.payment_failed": {
        const intent = event.data.object;
        const jobSyncId = intent?.metadata?.job_sync_id;
        const companyId = intent?.metadata?.company_id;
        if (!jobSyncId || !companyId) break;

        // BY THE INTENT, never "the newest request on the job". Only a saved
        // card charge carries these ids, and one that is declined has no row at
        // all: create-payment-link writes it after the charge goes through, and
        // has already told the office why it did not. The newest row was some
        // OTHER request, so a declined balance marked an open deposit link
        // failed, and a link that is not pending is never closed or counted.
        const row = await mustRead("look for the request that failed", admin.from("job_payments")
          .select("id, status")
          .eq("processor", "stripe").eq("external_id", String(intent.id ?? ""))
          .eq("company_id", companyId)
          .maybeSingle());
        if (!row || row.status === "paid") break;

        await mustWrite("mark the payment failed",
          admin.from("job_payments").update({ status: "failed" }).eq("id", row.id));
        await quietly("payment failed", () =>
          notifyPaymentFailed(admin, companyId, Number(intent.amount ?? 0) / 100));
        break;
      }

      // ---- Subscription created, renewed, lapsed, or cancelled ----
      // ---- Money went back ----
      //
      // One event per Refund object with that refund's own amount and a
      // stable id, so two partial refunds on one charge are two rows.
      // charge.refunded is deliberately not used: it carries the charge's
      // CUMULATIVE amount_refunded and would double-count the second one.
      //
      // One that succeeded can still fail later, when the customer's bank will
      // not take it: refund.updated says so (and refund.failed, where the
      // endpoint is subscribed to it).
      case "refund.created":
      case "refund.updated":
      case "refund.failed": {
        const refund = event.data.object;
        const status = String(refund?.status ?? "");
        let cameBack = status === "failed" || status === "canceled";
        if (status !== "succeeded" && !cameBack) break;
        const intent = String(refund?.payment_intent ?? "");
        if (!intent) break;
        const rows = await mustRead("look for the payment being refunded", admin.from("job_payments")
          .select("job_sync_id, company_id, amount_cents, fee_cents")
          .eq("processor", "stripe")
          .eq("external_id", intent)
          .limit(1));
        const request = rows?.[0];
        // A refund on a charge that did not come from a FenceFlowApp link, or
        // one taken before the intent was being kept: nothing to place it
        // against, and nothing to retry.
        if (!request?.job_sync_id) break;
        // Stripe promises no order: "succeeded" told after "failed" took money
        // off the job that never left. So it is asked how the refund stands
        // now. No answer books it as told: a key that may not read refunds
        // must not keep a real one off the books.
        if (!cameBack && event.livemode === true) {
          try {
            const now = await stripeGet("/refunds/" + refund.id, {}, undefined, AbortSignal.timeout(5000));
            cameBack = now?.status === "failed" || now?.status === "canceled";
          } catch (e) {
            console.error("stripe-webhook: refund booked as told, Stripe did not say how it stands:", String(e));
          }
        }
        await (cameBack ? recordRefundCameBack : recordRefund)(admin, {
          companyId: request.company_id,
          jobSyncId: request.job_sync_id,
          madeAt: Number(refund.created) * 1000 || undefined,
          amount: minorToMajor(jobShare(Number(refund.amount ?? 0), request), String(refund.currency ?? "usd")),
          refundId: String(refund.id ?? ""),
          processor: "stripe",
          reason: String(refund.reason ?? ""),
          liveMode: event.livemode === true,
        });
        break;
      }

      // ------------------------------------------------------ disputes ---
      // A chargeback used to reach nobody. The bank pulls the money back, the
      // job goes on reading paid in full, and the paid figure is latched
      // read-only once a processor has touched it -- so the office could not
      // even correct it by hand. The first anybody learned was a statement.
      //
      // Two facts arriving at different times, handled differently. A dispute
      // opening is a warning and a deadline; the money is usually still in the
      // account. Funds actually being withdrawn is a change to what the
      // company has been paid, and that belongs in the ledger rather than in a
      // flag on the side.
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed":
      case "charge.dispute.funds_withdrawn":
      case "charge.dispute.funds_reinstated": {
        let dispute = event.data.object;
        const intent = String(dispute?.payment_intent ?? "");
        if (!intent) break;
        const rows = await mustRead("look for the payment being disputed", admin.from("job_payments")
          // livemode, because both writes below are real: one stamps a dispute
          // on the job and the other puts a positive row in the ledger.
          .select("job_sync_id, company_id, amount_cents, fee_cents, livemode")
          .eq("processor", "stripe")
          .eq("external_id", intent)
          .limit(1));
        const request = rows?.[0];
        // A dispute against a charge that did not come from a FenceFlowApp link.
        // Nothing to attach it to, and inventing a job to hang it on would be
        // worse than the gap.
        if (!request?.job_sync_id) break;

        /* A TEST DISPUTE DOES NOT TOUCH A REAL JOB.

           Same rule applyPaymentToJob already follows, read from the same
           place: the payment ROW's mode, stamped by Stripe when the link was
           created. A test payment carries a REAL job's sync_id -- that is what
           testing the checkout on a live job means -- so without this, a
           test-mode dispute stamps dispute_status on that job and, on
           funds_reinstated, writes a positive row into its ledger. Both were
           reproduced before this line existed.

           Logged rather than silent: a dispute is the one event where nothing
           happening needs to be explainable afterwards. */
        if (request.livemode !== true) {
          console.error("stripe-webhook: ignoring a TEST-mode dispute on job",
            String(request.job_sync_id), "- test money is never booked");
          break;
        }

        const amount = minorToMajor(jobShare(Number(dispute.amount ?? 0), request), String(dispute.currency ?? "usd"));

        // THE MONEY FIRST, before anything below asks Stripe a question: a key
        // that may not read disputes must not keep a chargeback off the books.
        //
        // The money has actually gone. Booked as a negative ledger row through
        // the same path a refund uses, so there is one way money leaves a job
        // rather than two that can disagree.
        if (event.type === "charge.dispute.funds_withdrawn") {
          await recordRefund(admin, {
            companyId: request.company_id,
            jobSyncId: request.job_sync_id,
            amount,
            refundId: "dispute-" + String(dispute.id ?? ""),
            processor: "stripe",
            reason: "chargeback: " + String(dispute.reason ?? "disputed"),
            liveMode: event.livemode === true,
          });
        }

        // And back again if the company wins it.
        if (event.type === "charge.dispute.funds_reinstated") {
          const ledgerId = "stripe-dispute-reinstated-" + String(dispute.id ?? "");
          const once = await firstTelling(admin, request.company_id, ledgerId, "chargeback reversed in your favour");
          await mustWrite("book the reinstated funds",
            admin.from("payment_records").upsert({
              sync_id: ledgerId,
              company_id: request.company_id,
              job_sync_id: request.job_sync_id,
              amount: Math.abs(amount),
              method: "CARD",
              ...once,
              reference: String(dispute.id ?? ""),
              recorded_by: "Stripe",
            }, { onConflict: "company_id,sync_id" }));
          await raiseStatusAfterMoneyCameBack(admin, request.company_id, request.job_sync_id);
        }

        // By the status too: Stripe promises no order, and "funds reinstated"
        // arriving after "closed" opened a won dispute again for good.
        const isClosed = () => event.type === "charge.dispute.closed" ||
          ["won", "lost", "warning_closed"].includes(String(dispute.status ?? ""));
        let closed = isClosed();
        const known = await mustRead("read the dispute on the job", admin.from("jobs")
          .select("dispute_opened_at, dispute_closed_at")
          .eq("sync_id", request.job_sync_id).eq("company_id", request.company_id).maybeSingle());

        // An open one, on a job whose dispute is closed: a new dispute, or an
        // old telling that came late and would open a decided one for good.
        // Only Stripe knows which, so it is asked; not knowing throws.
        if (!closed && dispute.id && known?.dispute_closed_at) {
          dispute = { ...dispute, status: (await stripeGet("/disputes/" + dispute.id, {}))?.status };
          closed = isClosed();
          // Nothing new, and no money in it: the job already says how it ended.
          if (closed && !event.type.startsWith("charge.dispute.funds_")) break;
        }

        const openedAt = Number(dispute.created ?? 0) * 1000;
        if (!coversAnOpenDispute(known, openedAt, closed)) {
          await mustWrite("record the dispute on the job",
            admin.from("jobs").update({
              dispute_opened_at: new Date(openedAt || Date.now()).toISOString(),
              dispute_closed_at: closed ? new Date().toISOString() : null,
              dispute_status: String(dispute.status ?? ""),
              dispute_reason: String(dispute.reason ?? ""),
              dispute_amount: amount,
              // Deliberately not touching amount_paid here. On most of these
              // events the money has not moved, and quietly reducing the paid
              // figure on a dispute the company then WINS would leave the job
              // understated with nobody to tell them.
            }).eq("sync_id", request.job_sync_id).eq("company_id", request.company_id));
        }

        // Told, not left to a bank statement. Same channel as a payment
        // arriving, because this is the more urgent of the two.
        await quietly("dispute", () => notifyDispute(admin, request.company_id, amount,
                            String(dispute.reason ?? ""), event.type));
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        let sub = event.data.object;
        const companyId = sub.metadata?.company_id;
        if (!companyId) break;

        /* A TEST SUBSCRIPTION DOES NOT SPEAK FOR A REAL COMPANY.

           This branch has no row whose mode it could read -- a company carries
           no livemode column -- so it reads the EVENT's own flag, which Stripe
           sets and which nothing can forge: the signature was checked before
           any of this ran.

           The grant is not the worst of it. Writing stripe_subscription_id
           from a test subscription is, because the LIVE
           invoice.payment_succeeded / invoice.payment_failed handlers below
           match a company on exactly that column -- so once a sandbox id is
           stored, a real renewal failure stops matching the company and nobody
           hears about it. Reproduced on a company with no subscription id: a
           test-mode created event set it active and called
           release_for_payment. */
        if (event.livemode !== true) {
          console.error("stripe-webhook: ignoring a TEST-mode subscription event for company",
            String(companyId), "- test billing never changes a real company");
          break;
        }

        // Only the subscription the company currently points at may speak
        // for it. A canceled OLD subscription's deleted-event once arrived
        // after an admin repair and stamped a healthy company 'canceled'.
        // Read or thrown: a failed read used to look like "no subscription
        // yet", which lets exactly that old one take over.
        const current = await mustRead("read the company's subscription", admin.from("companies")
          .select("stripe_subscription_id, subscription_status").eq("id", companyId).maybeSingle());
        if (!current) break;                 // the company is gone
        const stored = current?.stripe_subscription_id;
        // A company that cancelled and subscribes again still points at the
        // OLD subscription until checkout.session.completed records the new
        // one, and Stripe does not promise that event comes first. When this
        // event came first it was dropped below, checkout then stored the new
        // id without a status (on purpose: see there), and the company read
        // "canceled" with a paid subscription behind it -- locked out until the
        // next renewal. A stored subscription that has ENDED speaks for nobody,
        // so a new one carrying this company's id takes over. One that is
        // still live (trialing, active, past_due, unpaid, incomplete) is never
        // taken over: that is the old-subscription guard this keeps.
        const storedHasEnded = FINISHED_SUBSCRIPTION.has(String(current?.subscription_status ?? ""));
        if (event.type === "customer.subscription.deleted") {
          if (stored !== sub.id) break;      // stale subscription; ignore
        } else if (stored && stored !== sub.id && !storedHasEnded) {
          break;                              // a different sub owns this company
        } else if (stored && stored !== sub.id && FINISHED_SUBSCRIPTION.has(String(sub.status))) {
          // Nothing to take over with. Also an abandoned checkout that ran
          // out (incomplete_expired): it would leave the company pointing at
          // a subscription nobody pays, with that plan's price beside it.
          break;
        } else if (!stored && sub.status === "canceled") {
          // A retried event from a subscription this company no longer points
          // at. There is nothing to cancel on a company with no subscription;
          // applying it is how a repaired company kept getting re-canceled.
          break;
        }
        // Deleted is final. Anything else that arrives late is asked about.
        if (event.type !== "customer.subscription.deleted") {
          sub = (await subscriptionNow(event, String(sub.id ?? ""))) ?? sub;
          // The same rules as above, for one that has ended since.
          if (stored !== sub.id && sub.status === "canceled") break;
          if (stored && stored !== sub.id && FINISHED_SUBSCRIPTION.has(String(sub.status))) break;
        }

        const status = event.type === "customer.subscription.deleted"
          ? "canceled"
          : String(sub.status ?? "none");

        // What Stripe is actually charging, per month.
        //
        // monthly_price had exactly one writer: March typing a number into the
        // Manage dialog. Stripe has known the real figure the whole time and
        // it was never read, so the admin page's "Monthly recurring" was a
        // hand-kept note that nothing ever checked, and a company that
        // upgraded or downgraded kept its old price on screen for ever.
        //
        // Normalised to a month so the tile can add them up: Stripe quotes an
        // amount per interval, and a yearly plan is not twelve times a monthly
        // one. A cancelled subscription contributes nothing.
        const priceOf = (sub2: any): number | null => {
          const items = sub2?.items?.data;
          if (!Array.isArray(items) || !items.length) return null;
          let cents = 0;
          for (const it of items) {
            const p = it?.price;
            const unit = Number(p?.unit_amount);
            if (!Number.isFinite(unit)) continue;
            const qty = Number(it?.quantity ?? 1) || 1;
            const iv = p?.recurring?.interval;
            const count = Number(p?.recurring?.interval_count ?? 1) || 1;
            const perMonth = iv === "year" ? 1 / (12 * count)
                           : iv === "week" ? 52 / (12 * count)
                           : iv === "day"  ? 365 / (12 * count)
                           : 1 / count;                 // month
            cents += unit * qty * perMonth;
          }
          return Math.round(cents) / 100;
        };
        const monthly = FINISHED_SUBSCRIPTION.has(status) ? 0 : priceOf(sub);

        const patch: Record<string, unknown> = {
          stripe_subscription_id: sub.id,
          subscription_status: status,
          subscription_plan: sub.metadata?.plan ?? "",
          ...(monthly === null ? {} : { monthly_price: monthly }),
          // The access gate honors trial_ends_at; without this a checkout
          // trial set status='trialing' with no trial end recorded and the
          // brand-new subscriber was locked out on day one.
          //
          // Unlike the renewal date below, this one IS written as null when
          // absent: a trial that has converted or been cancelled has to stop
          // granting trial access, so it must be able to clear itself.
          trial_ends_at: sub.trial_end
            ? new Date(sub.trial_end * 1000).toISOString()
            : null,
        };

        // Left OUT rather than written as null when the shape is unreadable.
        //
        // Writing null here is pure loss: nothing else in the system can
        // recompute a paid-through date, and the gap does not show up as a
        // gap. The admin table falls through to the trial date when this is
        // null, so a missing renewal date is printed as a stale trial date
        // under a column headed "Renews / ends" -- the failure arrives looking
        // like an answer. Omitting the key leaves the last good value alone.
        const end = periodEnd(sub);
        if (end) patch.subscription_ends_at = new Date(end * 1000).toISOString();

        await mustWrite("record the subscription",
          admin.from("companies").update(patch).eq("id", companyId));
        if (status === "active" || status === "trialing") {
          await mustWrite("switch the company back on",
            admin.rpc("release_for_payment", { cid: companyId }));
        }
        break;
      }

      // ---- The money arrived. Turn the lights back on. ----
      //
      // This is the event that was missing. A company suspended for not
      // paying stayed suspended after paying, until somebody noticed and
      // un-ticked it by hand -- the worst possible moment to be slow, because
      // they have just paid and still cannot work. A suspension placed as a
      // deliberate hold is left alone; release_for_payment decides.
      case "invoice.payment_succeeded": {
        const invoice = event.data.object;
        const subId = invoiceSubscription(invoice);
        if (!subId) break;
        // The $0 invoice that opens a trial is not money arriving. Marked
        // "active", a company that has paid nothing counted as paying.
        // customer.subscription.* writes the true status either way.
        if (invoice.amount_paid === 0) break;
        const co = await mustRead("find the company that paid", admin.from("companies")
          .select("id").eq("stripe_subscription_id", subId).maybeSingle());
        if (!co?.id) break;
        const now = await subscriptionNow(event, subId);
        if (now && now.status !== "active") break;
        const paidUp = admin.from("companies")
          .update({ subscription_status: "active" }).eq("id", co.id);
        await mustWrite("mark the company paid up", paidUp);
        await mustWrite("switch the company back on",
          admin.rpc("release_for_payment", { cid: co.id }));
        break;
      }

      // ---- A renewal failed. Don't cut them off mid-job; just flag it. ----
      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const subId = invoiceSubscription(invoice);
        if (subId) {
          // A real, bounded grace window, written at the moment the card fails.
          //
          // company_allowed's past_due arm used to read
          // coalesce(grace_ends_at, now() + interval '2 days') > now(), and
          // nothing ever wrote grace_ends_at -- so the fallback was always in
          // the future and a failed card bought unlimited free service. The
          // gate no longer invents a grace period; this writes one, so a
          // contractor halfway through a job is not cut off the same afternoon
          // and is not carried for ever either.
          const now = await subscriptionNow(event, subId);
          if (now && now.status !== "past_due") break;
          // The last failed attempt and the cancellation it causes are sent
          // together, in no promised order, and an event this young is not
          // asked about above. Arriving second, this one stamped a company
          // already "canceled" as "past_due" with seven fresh days of grace:
          // a week of service after the subscription had ended, and a status
          // that then kept a new subscription from taking over (it reads as
          // live). A subscription that has ended does not fall behind.
          const behind = await mustRead("find the company whose payment failed", admin.from("companies")
            .select("id, subscription_status").eq("stripe_subscription_id", subId).maybeSingle());
          if (!behind?.id || FINISHED_SUBSCRIPTION.has(String(behind.subscription_status ?? ""))) break;
          await mustWrite("start the grace period", admin.from("companies")
            .update({
              subscription_status: "past_due",
              grace_ends_at: new Date(Date.now() + 7 * 86400000).toISOString(),
            })
            .eq("id", behind.id));
        }
        break;
      }
    }
  } catch (e) {
    // Return 500 so Stripe retries rather than dropping the event.
    return new Response(String(e), { status: 500 });
  }

  return new Response("ok", { status: 200 });
});

/**
 * The part of a refund or dispute that belongs to the job. When the customer
 * also paid a card fee (job_payments.fee_cents), the money going back covers
 * both, but only the job amount was ever credited to the ledger -- so only
 * the job's proportional share comes off it.
 */
function jobShare(minor: number, row: { amount_cents?: number | null; fee_cents?: number | null }): number {
  const base = Number(row?.amount_cents ?? 0);
  const fee = Number(row?.fee_cents ?? 0);
  if (!(fee > 0) || !(base > 0)) return minor;
  return Math.min(base, Math.round(minor * base / (base + fee)));
}
