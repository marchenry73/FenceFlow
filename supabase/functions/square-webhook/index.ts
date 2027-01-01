/**
 * Square telling us a customer paid one of our contractors.
 *
 * The money never passes through FenceFlowApp. It goes from the homeowner to the
 * contractor's own Square account; this endpoint exists only so the job stops
 * showing a balance the customer has already settled.
 *
 * The recording itself is deliberately not written here -- it lives in
 * _shared/record-payment.ts and Stripe uses the same module. Two
 * implementations of "how much has this customer paid" is exactly how this
 * product once had a job reading $42,301 paid against $10,755 of records.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { coversAnOpenDispute, currentSquareToken, firstTelling, raiseStatusAfterMoneyCameBack, recordClearedPayment, recordRefund, recordRefundCameBack, minorToMajor, mustRead } from "../_shared/record-payment.ts";
import { moneyDevices } from "../_shared/push-recipients.ts";

/**
 * Is this really from Square?
 *
 * Taken from Square's own SDK rather than from memory: the signed string is
 * the notification URL followed by the raw request body, HMAC-SHA256 with the
 * endpoint's signature key, base64 encoded, compared against the
 * x-square-hmacsha256-signature header.
 *
 * Square's own example compares with a plain string equality. This does not:
 * response timing would otherwise leak the signature one character at a time,
 * which their documentation warns about while their sample ignores.
 */
async function verify(
  rawBody: string,
  header: string | null,
  notificationUrl: string,
  signatureKey: string,
): Promise<boolean> {
  if (!header || !signatureKey || !notificationUrl) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signatureKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(notificationUrl + rawBody),
  );
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));

  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * A money write that is allowed to fail loudly.
 *
 * supabase-js does not throw when a write fails -- it returns { error } -- so
 * awaiting the builder succeeded no matter what the database said. A ledger
 * or dispute-column write that failed on a constraint, an outage or a policy
 * would otherwise return 200 to Square, Square would never retry, and a
 * chargeback would exist only in Square's own dashboard while the books here
 * said nothing had happened.
 *
 * Throwing reaches the catch at the bottom, which already answers 500, and
 * Square already retries a 500. Retrying is safe because every write here is
 * an upsert keyed on Square's own id, or an update scoped to one job.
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
 * or a badly pasted key: those threw, the event answered 500, and Square sent
 * the same dispute again and again for want of a push.
 */
async function quietly(what: string, push: () => Promise<void>): Promise<void> {
  try {
    await push();
  } catch (e) {
    console.error("push not sent:", what, String((e as Error)?.message ?? e));
  }
}

/** Every company connected to this Square account: see connectionFor. */
async function connectionsFor(admin: any, merchantId: string): Promise<any[]> {
  return await mustRead("look for the Square connection", admin
    .from("payment_connections")
    .select("company_id, external_id, access_token, refresh_token, token_expires_at")
    .eq("processor", "square")
    .eq("external_id", merchantId)) ?? [];
}

/**
 * The connection a Square account belongs to, or null when we have none.
 *
 * A list, not maybeSingle(): one person can connect the same Square account to
 * two companies, and maybeSingle() answers that with an error, which read as
 * "no company for that merchant" and dropped every payment they took. Which
 * company the money is for is on the payment request, not here. The one that
 * still holds a token is preferred, because a dispute needs it.
 */
async function connectionFor(admin: any, merchantId: string): Promise<any | null> {
  const rows = await connectionsFor(admin, merchantId);
  return rows.find((c: any) => c.access_token) ?? rows[0] ?? null;
}

/**
 * The order a Square payment was for, '' when Square knows no such payment.
 * Asked with the connected account's own token.
 *
 * Not knowing is not the same as its not being ours: a busy Square or an
 * expired token throws, the event answers 500, and Square sends it again.
 */
async function orderOfPayment(admin: any, conn: any, paymentId: string): Promise<string> {
  const host = (Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
  const token = await currentSquareToken(admin, conn, {
    host, fetch,
    clientId: Deno.env.get("SQUARE_APPLICATION_ID"),
    clientSecret: Deno.env.get("SQUARE_APPLICATION_SECRET"),
  });
  const payRes = await fetch(`${host}/v2/payments/${paymentId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Square-Version": "2025-01-23",
    },
  });
  if (!payRes.ok && payRes.status !== 404) {
    throw new Error("Square would not say which payment this is about: " + payRes.status);
  }
  const payBody = await payRes.json().catch(() => ({}));
  return String(payBody?.payment?.order_id ?? "").trim();
}

const b64url = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Service-account JWT exchanged for an FCM access token. Same recipe the
 * Stripe webhook uses -- copied rather than imported, so each webhook stays
 * deployable on its own. */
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

/**
 * Tells the phones of the people who may see money that money is being taken
 * back.
 *
 * Reuses the payment notifier's channel rather than inventing a quieter one,
 * matching the Stripe side of this: a chargeback is more urgent than an
 * arrival, and a company that turned notifications on has already said how
 * it wants to hear about money.
 *
 * Both pushes in this file carry an amount, so both go through moneyDevices:
 * SEE_MONEY holders only (../_shared/push-recipients.ts). Until 2026-09-22
 * both read every device in the company, crew phones included.
 *
 * Failures are swallowed on purpose -- the webhook must not fail for want of
 * a push. If it did, Square would retry the whole event and the dispute rows
 * above would be written a second time.
 */
async function notifyDispute(admin: any, companyId: string, amount: number,
                             reason: string, state: string) {
  const headline =
    state === "LOST" || state === "ACCEPTED" ? "Chargeback: money taken back" :
    state === "WON" ? "Chargeback reversed in your favour" :
    state === "INQUIRY_CLOSED" ? "A chargeback was closed" :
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
 * Same channel, same reasoning as the Stripe side: a failed deposit used to
 * leave no trace at all, indistinguishable from nobody having asked for
 * money in the first place.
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

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");

  // Trimmed: a key pasted as a blank line is a key anybody can guess, and
  // verify() refuses an empty one.
  const signatureKey = (Deno.env.get("SQUARE_WEBHOOK_SIGNATURE_KEY") ?? "").trim();
  // Must match, character for character, the URL registered with Square --
  // it is part of what was signed.
  const notificationUrl = (Deno.env.get("SQUARE_WEBHOOK_URL") ?? "").trim();

  const raw = await req.text();
  const ok = await verify(
    raw,
    req.headers.get("x-square-hmacsha256-signature"),
    notificationUrl,
    signatureKey,
  );
  if (!ok) return new Response("Bad signature", { status: 400 });

  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad body", { status: 400 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    // Square fires several payment events; only a completed one is money in
    // the bank. APPROVED means authorised and not yet captured, which is not
    // the same thing and must not mark a job paid.
    const type = String(event?.type ?? "");

    // ---- money went back ---------------------------------------------
    //
    // A refund issued from the contractor's Square dashboard or POS. Only a
    // COMPLETED one is money that has actually left; PENDING can still be
    // rejected.
    //
    // PLACED BY THE PAYMENT IT GIVES BACK, never by its own order alone. Square
    // makes a new order for every refund, and refund.order_id names that one. It
    // was looked up among our payment requests, matched none, and was answered
    // "not ours": the job went on showing the money as paid. The payment's own
    // ledger row carries Square's payment id and the job, whichever of the
    // companies on this Square account took it. No row can also mean a payment
    // whose own event has not been booked yet, so Square is asked which order
    // it was for. A refund on a card taken at the counter is for an order we
    // never made and is not ours to record.
    if (type === "refund.created" || type === "refund.updated") {
      const refund = event?.data?.object?.refund;
      // One that was refused gives back what he recorded on the phone meanwhile.
      const refundStatus = String(refund?.status ?? "");
      const cameBack = refundStatus === "FAILED" || refundStatus === "REJECTED";
      if (refundStatus !== "COMPLETED" && !cameBack) {
        return new Response("not a completed refund");
      }
      const merchantId = String(event?.merchant_id ?? "");
      if (!merchantId) return new Response("no merchant on the event");
      const conns = await connectionsFor(admin, merchantId);
      const conn = conns.find((c: any) => c.access_token) ?? conns[0];
      if (!conn?.company_id) return new Response("no company for that merchant");

      const refundedPayment = String(refund.payment_id ?? "").trim();
      const booked = refundedPayment
        ? await mustRead("look for the Square payment being refunded", admin
          .from("payment_records")
          .select("job_sync_id, company_id")
          .in("company_id", conns.map((c: any) => c.company_id))
          .eq("sync_id", "square-" + refundedPayment)
          .limit(1))
        : [];
      // One company's token may have died while the other's still answers.
      let asked = "", unanswered: unknown = null;
      if (!booked?.length && refundedPayment) {
        for (const c of conns.filter((c: any) => c.access_token)) {
          try {
            asked = await orderOfPayment(admin, c, refundedPayment);
            unanswered = null;
            break;
          } catch (e) { unanswered = e; }
        }
        if (unanswered) throw unanswered;
      }
      const orderId = asked || String(refund.order_id ?? "").trim();
      const requests = booked?.length || !orderId ? booked
        : await mustRead("look for the Square payment this is about", admin
          .from("job_payments")
          .select("job_sync_id, company_id")
          .eq("processor", "square")
          .eq("external_id", orderId)
          .order("created_at", { ascending: true })
          .limit(1));
      const request = requests?.[0];
      if (!request?.job_sync_id) return new Response("not a FenceFlowApp payment request");

      const outcome = await (cameBack ? recordRefundCameBack : recordRefund)(admin, {
        companyId: request.company_id ?? conn.company_id,
        jobSyncId: request.job_sync_id,
        madeAt: Date.parse(String(refund.created_at ?? "")),
        amount: minorToMajor(Number(refund?.amount_money?.amount ?? 0), String(refund?.amount_money?.currency ?? "USD")),
        refundId: String(refund.id ?? ""),
        processor: "square",
        reason: String(refund.reason ?? ""),
        liveMode: String(Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production",
      });
      return new Response(outcome?.reason ?? "the refund did not go through");
    }

    // ---- a customer disputed a charge --------------------------------
    //
    // Same two facts as Stripe, on Square's own shape and states. A dispute
    // opening is a warning and a deadline; the money is usually still there.
    // Square has no separate "funds withdrawn" event the way Stripe does --
    // the state IS the fact: Square withdraws the disputed amount the moment
    // the seller loses (LOST) or accepts (ACCEPTED) the dispute, and returns
    // it if the seller wins (WON). Booked through the same recordRefund path
    // a refund uses, so money leaves a job one way, not two.
    if (type === "dispute.created" || type === "dispute.state.updated" || type === "dispute.evidence.added" ||
      type === "dispute.evidence.created") { // "added" under its newer name
      const dispute = event?.data?.object?.dispute;
      if (!dispute) return new Response("no dispute on the event");

      const merchantId = String(event?.merchant_id ?? "");
      if (!merchantId) return new Response("no merchant on the event");
      const conn = await connectionFor(admin, merchantId);
      if (!conn?.company_id) return new Response("no company for that merchant");

      // A dispute names the payment it came from, not the order. One extra call to
      // Square's own API translates payment id to order id, using the same
      // connected account's token the payment itself was taken with.
      const paymentId = String(dispute?.disputed_payment?.payment_id ?? "");
      if (!paymentId || !conn.access_token) return new Response("no payment on the dispute");
      const orderId = await orderOfPayment(admin, conn, paymentId);
      if (!orderId) return new Response("could not resolve the disputed payment to an order");

      const requests = await mustRead("look for the Square payment this is about", admin
        .from("job_payments")
        .select("job_sync_id, company_id")
        .eq("processor", "square")
        .eq("external_id", orderId)
        .order("created_at", { ascending: true })
        .limit(1));
      const request = requests?.[0];
      // A dispute against a charge that did not come from a FenceFlowApp link.
      // Nothing to attach it to, and inventing a job to hang it on would be
      // worse than the gap.
      if (!request?.job_sync_id) return new Response("not a FenceFlowApp payment request");

      const amount = minorToMajor(Number(dispute?.amount_money?.amount ?? 0), String(dispute?.amount_money?.currency ?? "USD"));
      const state = String(dispute?.state ?? "");
      // Terminal states. INQUIRY_CLOSED is Square closing an inquiry with no
      // formal dispute filed; treated as closed the same as WON/LOST/ACCEPTED.
      const closed = ["WON", "LOST", "ACCEPTED", "INQUIRY_CLOSED"].includes(state);
      const liveMode = String(Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production";
      const disputeId = String(dispute?.dispute_id ?? dispute?.id ?? paymentId);

      // An old telling that came late: it would open a decided dispute again for
      // good. Won, lost and accepted are final at Square, so nothing is hidden;
      // a closed inquiry is not, because the bank can still make it a dispute.
      // The same dispute is the one opened at the same moment.
      const openedAt = Date.parse(String(dispute.created_at ?? ""));
      const known = await mustRead("read the dispute on the job", admin.from("jobs")
        .select("dispute_opened_at, dispute_closed_at, dispute_status")
        .eq("sync_id", request.job_sync_id).eq("company_id", request.company_id).maybeSingle());
      if (!closed && ["WON", "LOST", "ACCEPTED"].includes(String(known?.dispute_status ?? "")) &&
          Date.parse(String(known.dispute_opened_at)) === openedAt) {
        return new Response("this dispute is already decided");
      }

      if (!coversAnOpenDispute(known, openedAt, closed)) await mustWrite("record the dispute on the job",
        admin.from("jobs").update({
          dispute_opened_at: new Date(dispute.created_at ? Date.parse(dispute.created_at) : Date.now()).toISOString(),
          dispute_closed_at: closed ? new Date().toISOString() : null,
          dispute_status: state,
          dispute_reason: String(dispute?.reason ?? ""),
          dispute_amount: amount,
          // Deliberately not touching amount_paid here -- most of these
          // states haven't moved any money yet, matching the Stripe side.
        }).eq("sync_id", request.job_sync_id).eq("company_id", request.company_id));

      if (state === "LOST" || state === "ACCEPTED") {
        await recordRefund(admin, {
          companyId: request.company_id,
          jobSyncId: request.job_sync_id,
          amount,
          refundId: "dispute-" + disputeId,
          processor: "square",
          reason: "chargeback: " + String(dispute?.reason ?? state.toLowerCase()),
          liveMode,
        });
      }

      /* And back again if the seller wins it -- BUT ONLY WHAT WAS TAKEN AWAY.

         A dispute that goes OPEN -> WON is the good outcome: the money never
         left, because the OPEN branch above deliberately does not touch
         amount_paid ("most of these states haven't moved any money yet").
         Reinstating on WON regardless therefore wrote a credit with no
         matching debit, and a $5,000 payment disputed and won read as
         $10,000 collected. The customer is not harmed -- their balance floors
         at zero -- but his own collected-cash and profit figures were
         overstated by the full amount of every dispute he won.

         Only OPEN -> LOST/ACCEPTED -> WON has a debit to reverse, and that
         debit is the refund row recordRefund wrote under
         `square-refund-dispute-<id>`. Its presence is the condition.

         This is what the Stripe side already does: it reinstates only after
         it has seen funds_withdrawn. */
      let disputeDebit: unknown = null;
      if (state === "WON") {
        const { data: debit, error: debitError } = await admin
          .from("payment_records")
          .select("sync_id")
          .eq("company_id", request.company_id)
          .eq("sync_id", "square-refund-dispute-" + disputeId)
          .maybeSingle();
        /* A FAILED READ IS NOT AN ABSENT DEBIT. Dropping this error would
           make an outage look exactly like "nothing was ever taken", and the
           money would be quietly left off the books. Throwing reaches the
           handler's catch, which answers 500, and Square retries. */
        if (debitError) {
          throw new Error("could not check for the dispute debit before reinstating: " +
            debitError.message);
        }
        disputeDebit = debit ?? null;
        if (!disputeDebit) {
          console.log("dispute WON with no debit to reverse -- nothing booked", disputeId);
        }
      }
      if (state === "WON" && disputeDebit) {
        const ledgerId = "square-dispute-reinstated-" + disputeId;
        const once = await firstTelling(admin, request.company_id, ledgerId, "chargeback reversed in your favour");
        await mustWrite("book the reinstated funds",
          admin.from("payment_records").upsert({
            sync_id: ledgerId,
            company_id: request.company_id,
            job_sync_id: request.job_sync_id,
            amount: Math.abs(amount),
            method: "CARD",
            ...once,
            reference: disputeId,
            recorded_by: "Square",
          }, { onConflict: "company_id,sync_id" }));
        await raiseStatusAfterMoneyCameBack(admin, request.company_id, request.job_sync_id);
      }

      // Told, not left to a bank statement. Same channel as a payment
      // arriving, because this is the more urgent of the two.
      await quietly("dispute", async () => {
        await notifyDispute(admin, request.company_id, amount, String(dispute?.reason ?? ""), state);
      });
      return new Response("dispute recorded");
    }

    if (type !== "payment.created" && type !== "payment.updated") {
      return new Response("no action needed");
    }

    const payment = event?.data?.object?.payment;

    // ---- a customer's card failed -------------------------------------
    //
    // This used to fall straight through the COMPLETED check below and
    // answer 200 with no record at all: a declined card looked exactly like
    // silence, the same gap the dispute handling above closes for
    // chargebacks. No money moved, so the ledger and amount_paid are not
    // touched -- only the attempt is recorded, and the office is told, so they
    // can call the customer rather than wonder why a deposit link never got
    // paid.
    //
    // THE REQUEST STAYS "pending", because its link still takes money: Square
    // lets her try another card on the same page. It used to be marked failed
    // here, and everything that closes, caps or hands back links looks only at
    // pending ones. So after one declined card a cancelled job kept a payable
    // link, a second link could be made beside it, and asking for the same
    // amount again was refused for ever (Square gives back the same order, and
    // its row could not be recorded twice). The attempt gets a row of its own,
    // with no link on it, under Square's id for the attempt.
    const paymentStatus = String(payment?.status ?? "");
    if (payment && (paymentStatus === "FAILED" || paymentStatus === "CANCELED")) {
      const orderId = String(payment.order_id ?? "").trim();
      if (!orderId) return new Response("no order on the failed payment");

      const requests = await mustRead("look for the request that failed", admin
        .from("job_payments")
        .select("id, company_id, job_sync_id, kind, amount_cents, status")
        .eq("processor", "square")
        .eq("external_id", orderId)
        .order("created_at", { ascending: true })
        .limit(1));
      const request = requests?.[0];
      if (!request) return new Response("not a FenceFlowApp payment request");

      // Paid since, or closed by the office: a late failure is no news.
      if (request.status === "paid" || request.status === "superseded") {
        return new Response("the request is already settled");
      }
      const attemptId = String(payment.id ?? "").trim();
      // Square reports one attempt more than once (created, then updated).
      const known = attemptId
        ? await mustRead("look for this attempt", admin.from("job_payments")
          .select("id").eq("processor", "square").eq("external_id", attemptId).limit(1))
        : [];
      if (known?.length) return new Response("payment failure already recorded");

      const amountMinor = Number(payment?.amount_money?.amount ?? request.amount_cents ?? 0);
      await mustWrite("record the failed attempt", admin.from("job_payments").insert({
        company_id: request.company_id,
        job_sync_id: request.job_sync_id,
        kind: request.kind,
        amount_cents: amountMinor,
        currency: "usd",
        status: paymentStatus === "CANCELED" ? "canceled" : "failed",
        payment_url: "",
        processor: "square",
        external_id: attemptId,
        livemode: String(Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production",
      }));
      await quietly("payment failed", () => notifyPaymentFailed(admin, request.company_id,
        minorToMajor(amountMinor, String(payment?.amount_money?.currency ?? "USD"))));
      return new Response("payment failure recorded");
    }

    if (!payment || String(payment.status ?? "") !== "COMPLETED") {
      return new Response("not a completed payment");
    }

    // Which of our contractors this Square account belongs to. The merchant id
    // is on the event; the connection table maps it back to a company.
    const merchantId = String(event?.merchant_id ?? "");
    if (!merchantId) return new Response("no merchant on the event");

    const conn = await connectionFor(admin, merchantId);
    if (!conn?.company_id) {
      // A payment from a Square account we do not have on file. Answering 200
      // stops Square retrying something that will never succeed; there is
      // nothing here to record it against.
      return new Response("no company for that merchant");
    }

    // Which job it pays for.
    //
    // Square's event carries Square's own ids and nothing of ours, so the row
    // written when the link was created is the only thing that can place the
    // money. Looked up by order id, which is what a quick-pay link returns and
    // what the payment then reports.
    const orderId = String(payment.order_id ?? "").trim();
    if (!orderId) return new Response("no order on the payment");

    // First of however many. maybeSingle() throws when two rows carry the
    // same order id, and until this morning a double-tap on Pay made exactly
    // that -- so the webhook gave up, answered "not ours", Square stopped
    // retrying, and the money sat in the account with nothing recorded. The
    // duplicate is now prevented at the source; this makes sure that if one
    // ever slips through anyway, the payment still lands.
    const requests = await mustRead("look for the request this payment is for", admin
      .from("job_payments")
      .select("job_sync_id, company_id, kind, status, paid_at")
      .eq("processor", "square")
      .eq("external_id", orderId)
      .order("created_at", { ascending: true })
      .limit(1));
    const request = requests?.[0];

    if (!request?.job_sync_id) {
      // A payment on their Square account that did not come from a FenceFlowApp
      // link -- a card taken at the counter, say. Not ours to record, and
      // answering 200 stops Square retrying it for ever.
      return new Response("not a FenceFlowApp payment request");
    }
    const jobSyncId = request.job_sync_id;
    // The company this money belongs to, settled once and used for every
    // write below -- the row's own company when it has one, else the
    // connection's, exactly as recordClearedPayment is called.
    const companyId = String(request.company_id ?? conn.company_id);

    // Mark the request itself paid, so the office's Payments list matches the
    // job.
    //
    // SCOPED, like every other write in this file. An id that arrived from
    // Square is not a FenceFlowApp tenant boundary: today a partial unique index
    // (job_payments_processor_external_uidx, on (processor, external_id) where
    // external_id is non-empty) means at most one row can carry this order id,
    // so this is defence in depth rather than a live leak -- but the boundary
    // should not depend on an index somewhere else staying exactly as it is.
    //
    // CHECKED, twice, because neither failure raises on its own:
    //   - supabase-js returns { error } instead of throwing, so an outage or
    //     a policy refusal here left the request reading "pending" while the
    //     webhook answered 200 and Square never retried.
    //   - an update that matched NOTHING returns [] with error null, which
    //     reads exactly like success (the same trap stripe-webhook's
    //     keeps_card names). The row was just read two statements ago, so no
    //     match means it moved or went away underneath us.
    //
    // STAMPED ONCE. Square sends payment.updated for a completed payment
    // again whenever anything about it changes later (a refund against it,
    // a retry), and this wrote `paid_at: now` every time: a deposit paid in
    // November read as paid on the day of its December refund. A request that
    // already reads "paid" keeps the moment it was paid; the write is still
    // made, so everything below runs exactly as it did.
    const { data: markedPaid, error: markPaidError } = await admin.from("job_payments")
      .update(String(request.status ?? "") === "paid"
        ? { status: "paid" }
        : { status: "paid", paid_at: new Date().toISOString() })
      .eq("processor", "square")
      .eq("external_id", orderId)
      .eq("company_id", companyId)
      .select("id");
    // A write that FAILED is thrown: the catch answers 500, Square retries,
    // and the retry is safe because this update is scoped to one company's
    // one order and the booking below is an upsert on Square's own id.
    // mustWrite is handed an already-settled result rather than the builder,
    // because the rows had to be read off the same call -- the message and
    // the log line are then the one shape every money write in this file uses.
    await mustWrite("mark the Square payment request paid",
      Promise.resolve({ error: markPaidError }));
    // A write that matched nothing cannot be retried into existence, so it is
    // logged with the ids needed to put it right by hand AND said out loud in
    // the answer, rather than being swallowed by a bare "ok". The money is
    // still booked below: the job's own figures matter more than this row.
    const markNote = (markedPaid && markedPaid.length)
      ? ""
      : " (warning: no square payment request matched order " + orderId +
        " for company " + companyId + ", so nothing was marked paid)";
    if (markNote) {
      console.error("square-webhook: nothing marked paid", "order", orderId,
        "company", companyId, "job", jobSyncId);
    }

    const amountMinor = Number(payment?.amount_money?.amount ?? 0);
    const currency = String(payment?.amount_money?.currency ?? "USD");
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      return new Response("no amount on the payment");
    }
    // Square reports the smallest unit, and which unit depends on the
    // currency. Zero-decimal currencies would be wrong divided by a hundred.
    const zeroDecimal = ["JPY", "KRW", "VND", "CLP", "ISK"];
    const amount = zeroDecimal.includes(currency) ? amountMinor : amountMinor / 100;

    const outcome = await recordClearedPayment(admin, {
      companyId,
      jobSyncId,
      amount,
      externalId: String(payment.id ?? ""),
      processor: "square",
      // Anything not explicitly production is treated as a test and never
      // reaches the books -- decided by SQUARE_ENVIRONMENT alone, which is how
      // the refund path and the dispute path in this same file decide it.
      //
      // There used to be a second term here, `location_id !== undefined`,
      // defended by a comment saying "Square marks sandbox activity on the
      // payment itself". It does not: location_id is the seller location and
      // EVERY Square payment carries one, sandbox and production alike, so
      // the term was always true and proved nothing. The danger was not that
      // it let test money in -- it could only ever subtract -- it is that a
      // production payment arriving without that field (a shape change, a
      // Terminal or an API version that omits it) would be discarded as
      // "sandbox payment, deliberately not booked" with a 200 to Square, so
      // never retried and never recorded. Real money, gone quietly.
      liveMode: String(Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production",
    });

    // She tried again and it worked, so the cards that were declined on the way
    // are no longer something the office has to look into.
    const attempts = await mustRead("look for earlier failed attempts", admin.from("job_payments")
      .select("id, status")
      .eq("processor", "square")
      .eq("company_id", companyId)
      .eq("job_sync_id", jobSyncId)
      .eq("kind", request.kind)
      .eq("payment_url", ""));
    for (const attempt of attempts ?? []) {
      if (attempt.status !== "failed" && attempt.status !== "canceled") continue;
      await mustWrite("close the earlier failed attempt", admin.from("job_payments")
        .update({ status: "superseded" })
        .eq("id", attempt.id)
        .eq("company_id", companyId));
    }

    /* HER RECEIPT, last -- after the request was marked paid and after the
       money was booked. A receipt is a statement about money that has been
       recorded, so nothing sends one until the recording has happened. That is
       the order stripe-webhook uses and the reason it gives.

       Only when a request actually matched. With no row there is no
       job_payments id to hand over, nothing for payment-receipt to read, and
       markNote above already says so out loud in the answer.

       NOT FOR A PAYMENT PAID DAYS AGO. The same event comes again when an old
       payment is refunded, and one that never had a receipt would thank her
       for money on its way back. Square stops retrying a failed delivery
       within three days, so a real retry still asks. */
    const paidBefore = String(request.status ?? "") === "paid" ? Date.parse(String(request.paid_at ?? "")) : NaN;
    const longPaid = Date.now() - paidBefore > 3 * 86_400_000;
    if (markedPaid && markedPaid.length && !longPaid) {
      await askForReceipt(markedPaid[0].id);
    }

    return new Response(outcome.reason + markNote);
  } catch (e) {
    // 500 so Square retries rather than dropping the event.
    return new Response(String(e), { status: 500 });
  }
});

/**
 * Ask payment-receipt to send the customer her receipt.
 *
 * WHY THIS LIVES HERE AT ALL. supabase/config.toml said of payment-receipt
 * "Called by stripe-webhook (and square-webhook)". The parenthetical was never
 * true: stripe-webhook calls it twice, and this file contained the string
 * "receipt" zero times. So a customer who paid by Stripe was emailed a receipt
 * and a customer who paid by Square was emailed nothing, while the config file
 * asserted they were treated the same -- which is why nobody looked.
 *
 * WHICH ID. payment-receipt reads `job_payments`, NOT the `payment_records`
 * ledger that recordClearedPayment writes. The caller therefore hands it the
 * job_payments row id -- the `markedPaid` row this handler selected two
 * statements earlier when it marked the request paid. Square's own
 * `payment.id` and a payment_records id would both find no row and send
 * nothing, silently, which is the failure this whole file is careful about
 * everywhere else.
 *
 * WHAT IS NOT DECIDED HERE: who it goes to, or whether to send at all.
 * payment-receipt reads the payment row itself, sends a live receipt to the
 * customer and a TEST one to the company's own address, and claims the send
 * atomically through public.claim_payment_receipt -- so a webhook Square
 * redelivers cannot send twice. This call carries a payment id and nothing
 * else: no amount, no address, no subject. The most a caller holding the
 * secret can cause is the one receipt for a payment that really cleared.
 *
 * NEVER FAILS THIS WEBHOOK. A refused or unanswered receipt must not make the
 * handler answer non-2xx: Square would retry the whole event for the sake of
 * an email, and the money is already booked by then. The failure is logged
 * where it happens.
 */
async function askForReceipt(paymentId: unknown) {
  const secret = (Deno.env.get("NOTIFY_TRIGGER_SECRET") ?? "").trim();
  const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  if (!secret || !base) {
    console.error("square-webhook: no receipt sent -- NOTIFY_TRIGGER_SECRET or SUPABASE_URL is not set");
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
        console.error("square-webhook: payment-receipt answered", res.status,
          (await res.text().catch(() => "")).slice(0, 200));
      }
    } catch (e) {
      console.error("square-webhook: could not reach payment-receipt",
        String((e as Error)?.message ?? e));
    }
  })();
  // Kept alive after the 200 goes back to Square, so a slow send is not cut
  // off with the response -- stripe-webhook and quote-view do the same.
  try {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(call);
  } catch (_e) { /* no such runtime */ }
  await call;
}
