/**
 * THE RECEIPT, SENT. One Stripe or Square payment, one email, once.
 *
 * "After customer pays, they should receive a receipt on their email and it
 *  should look like a company made it."
 * "I also did a test payment and it did not show on the app. Work on it and it
 *  should also send an email when the person make a payment even if it was a
 *  test one"
 *
 * WHAT IT TAKES: a payment id, and nothing else. Not an amount, not an address,
 * not a subject. Every fact in the letter is read here from the row the id
 * names -- because the only caller is a webhook handling an event, and a
 * function that accepted "send $X to Y" would be a way to email anybody
 * anything over his company's name.
 *
 * WHO IT GOES TO, and this is the one decision worth reading twice:
 *
 *   livemode  -> the CUSTOMER. Money moved; she gets the record of it.
 *   test mode -> HIM, at the company's own address, marked [TEST].
 *
 * He asked for the email "even if it was a test one", and this is that, done
 * the only way it can honestly be done. A test-mode checkout charges nobody.
 * Emailing a real customer a receipt for a payment she never made is a false
 * record of money, and no flag on a request makes it not one. So the test
 * receipt is real, complete, and identical in every other way -- it is simply
 * delivered to the person who ran the test, which is also what makes it useful:
 * he sees exactly what she will get.
 *
 * ONCE. Stripe retries a webhook until it gets a 2xx and will deliver the same
 * event several times. public.claim_payment_receipt (r34) is one atomic
 * statement that answers true to exactly one caller; everybody else returns
 * "already_sent" and sends nothing. Claimed BEFORE the provider call, for r31's
 * reason: a customer who did not get a receipt for a payment she knows she made
 * is a phone call, and a customer who got five thinks she was charged five
 * times. Given back only when the provider says outright that it sent nothing.
 *
 * THE WORDS ARE NOT IN THIS FILE. _shared/payment-receipt.ts holds every
 * sentence in three languages, as a pure function of facts, so all of it is
 * tested without a network or a key (tests/a73-payment-receipt.test.mjs). This
 * file reads rows, decides the recipient, claims, and posts.
 *
 * Secrets: NOTIFY_TRIGGER_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * MAIL_API_KEY, MAIL_FROM. MAIL_INBOUND_DOMAIN, RESEND_WEBHOOK_SECRET and
 * RESEND_RECEIVING_KEY are read too, by customerReplyTo() -- only to decide
 * where her reply goes. Absent, replies fall to the company's own email.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  buildReceiptEmail,
  receiptRefusal,
  REFUSAL_REASON,
  type Lang,
} from "../_shared/payment-receipt.ts";
import { composeBody } from "../_shared/mail/mime-build.ts";
import { customerReplyTo } from "../_shared/mail/customer-reply.ts";
import { isSandbox } from "../_shared/sandbox.ts";

const FN = "payment-receipt";
const SEND_TIMEOUT_MS = 20_000;
/** How long to wait before asking again after a 429, each time. */
const BUSY_WAITS_MS = [1_500, 4_000];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Constant-time compare -- same reasoning as notify-job-change: `a === b` on a
 *  secret leaks timing on the first mismatched character. */
function secretMatches(supplied: string | null, expected: string): boolean {
  if (!supplied || supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** send-follow-ups' own sender shape, so every letter from this product is addressed the same way. */
function senderWithName(name: string, address: string): string {
  const clean = String(name ?? "").replace(/[\r\n<>"]/g, "").trim().slice(0, 70);
  if (!clean || address.includes("<")) return address;
  return `"${clean}" <${address}>`;
}

const isUuid = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

const pickLang = (v: unknown): Lang =>
  v === "es" || v === "fr" ? v : "en";

/** The language the customer reads: the one she approved in, else the one she
 *  last read her quote page in (r130), else English. send-follow-ups'
 *  customerLang asks the same two tables in the same order. Never throws: a
 *  receipt in English is still the record of her money. Nor waits for ever:
 *  a read that never answers would hold her receipt until the platform ended
 *  the function, and then she had none (a815). */
const LANG_LOOKUP_MS = 4000;

// deno-lint-ignore no-explicit-any
async function customerLang(db: any, companyId: string, jobSyncId: string): Promise<Lang> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Lang>((done) => {
    timer = setTimeout(() => {
      console.error(`${FN}: the customer's language`, `no answer in ${LANG_LOOKUP_MS} ms`);
      done("en");
    }, LANG_LOOKUP_MS);
  });
  try {
    return await Promise.race([lookUpLang(db, companyId, jobSyncId), late]);
  } finally {
    clearTimeout(timer);
  }
}

// deno-lint-ignore no-explicit-any
async function lookUpLang(db: any, companyId: string, jobSyncId: string): Promise<Lang> {
  const known = (l: unknown) => (l === "en" || l === "es" || l === "fr" ? l : null);
  try {
    const approved = await db.from("quote_approval_emails")
      .select("lang").eq("company_id", companyId).eq("job_sync_id", jobSyncId)
      .not("lang", "is", null).order("attempted_at", { ascending: false }).limit(1);
    if (approved.error) console.error(`${FN}: the customer's language`, approved.error.message);
    const lang = known(approved.data?.[0]?.lang);
    if (lang) return lang;
    // Before r130 this table is not there, and the answer is English as before.
    const seen = await db.from("quote_view_langs")
      .select("lang").eq("company_id", companyId).eq("job_sync_id", jobSyncId).limit(1);
    return known(seen.data?.[0]?.lang) ?? "en";
  } catch (e) {
    console.error(`${FN}: the customer's language`, String((e as Error)?.message ?? e));
    return "en";
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  // The door, before the body is read. An unset secret opens nothing.
  const expected = (Deno.env.get("NOTIFY_TRIGGER_SECRET") ?? "").trim();
  if (!expected) {
    console.error(`${FN}: NOTIFY_TRIGGER_SECRET is not set; refusing to run.`);
    return json({ error: "not configured" }, 503);
  }
  // The second door is the database's clock, asking again for a receipt nobody
  // got (supabase_r140). Its secret lives in Vault and is checked there.
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const clockSecret = req.headers.get("x-fenceflow-receipt-clock");
  if (clockSecret !== null && url && serviceKey) {
    const { data: allowed, error: doorError } = await createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).rpc("receipt_clock_door_ok", { p_secret: clockSecret.trim() });
    if (doorError) console.error(`${FN}: the clock's door`, doorError.message);
    if (doorError || allowed !== true) return json({ error: "unauthorized" }, 401);
  } else if (!secretMatches(req.headers.get("x-fenceflow-trigger"), expected)) {
    return json({ error: "unauthorized" }, 401);
  }

  const mailKey = (Deno.env.get("MAIL_API_KEY") ?? "").trim();
  const mailFrom = (Deno.env.get("MAIL_FROM") ?? "").trim();
  const mailUrl = (Deno.env.get("MAIL_API_URL") ?? "").trim() || "https://api.resend.com/emails";
  if (!url || !serviceKey) return json({ error: "not configured" }, 503);
  if (!mailKey || !mailFrom) {
    console.error(`${FN}: MAIL_API_KEY/MAIL_FROM not set; refusing to run.`);
    return json({ error: "not configured" }, 503);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const paymentId = String(body.payment_id ?? "");
  if (!isUuid(paymentId)) return json({ error: "bad request" }, 400);
  const lang = pickLang(body.lang);

  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ----- the payment, and whether it is one at all -------------------------
  const { data: payment, error: payErr } = await db
    .from("job_payments")
    .select("id, company_id, job_sync_id, amount_cents, status, livemode, processor, paid_at, created_at")
    .eq("id", paymentId)
    .maybeSingle();
  if (payErr) {
    console.error(`${FN}: could not read the payment`);
    return json({ error: "could not read the payment" }, 500);
  }
  if (!payment) return json({ state: "not_found" }, 404);
  // Only a payment that actually cleared. A pending or failed one has nothing
  // to attest, and a receipt for one would be a receipt for money that may
  // never arrive.
  if (String(payment.status) !== "paid") {
    return json({ state: "skipped", reason: "not paid" });
  }

  const [{ data: job, error: jobErr }, { data: company, error: companyErr }] = await Promise.all([
    db.from("jobs")
      .select("id, sync_id, customer_name, email, address, deleted_at, is_test_fixture")
      .eq("company_id", payment.company_id)
      .eq("sync_id", payment.job_sync_id)
      .maybeSingle(),
    db.from("companies")
      .select("name, phone, email, suspended, logo_path, is_sandbox")
      .eq("id", payment.company_id)
      .maybeSingle(),
  ]);

  // A read that failed is not "no job": said as one, the webhook logs nothing
  // and the receipt is gone. Nothing is claimed yet, so it can be asked again.
  if (jobErr || companyErr) {
    console.error(`${FN}: could not read the job or the company`, (jobErr ?? companyErr)?.message);
    return json({ error: "could not read the job" }, 500);
  }
  if (!job) return json({ state: "skipped", reason: "no job" });
  if (job.deleted_at) return json({ state: "skipped", reason: "deleted" });
  // Never email a fixture, and never email for a test company: both hold
  // addresses that may be a real person's, reused. send-follow-ups,
  // send-welcome-email and quote-approval-email all draw this same line.
  if (job.is_test_fixture === true) return json({ state: "skipped", reason: "test fixture" });
  if (company?.suspended === true) return json({ state: "skipped", reason: "suspended" });
  // A sandbox company's job may carry a real person's address, reused -- the
  // same reason the fixture check above exists. This one is a flag rather than
  // a name, so renaming the company cannot switch it off.
  if (isSandbox(company, "the receipt")) return json({ state: "skipped", reason: "sandbox company" });

  const live = payment.livemode === true;
  const companyEmail = String(company?.email ?? "").trim();
  const customerEmail = String(job.email ?? "").trim();

  // THE RECIPIENT. See the header: a test receipt goes to the company, never to
  // the customer, and that is decided here from the row rather than from the
  // request -- so no caller can turn a test into a letter to a homeowner.
  const to = live ? customerEmail : companyEmail;
  if (!live && !companyEmail) {
    return json({
      state: "skipped",
      reason: "test payment and the company has no email address of its own to send it to",
    });
  }

  const amount = Number(payment.amount_cents || 0) / 100;
  const refusal = receiptRefusal({
    recipient: to,
    amount,
    companyName: company?.name,
  });
  if (refusal) {
    return json({ state: "refused", reason: refusal, message: REFUSAL_REASON[lang][refusal] }, 409);
  }

  // No webhook says a language, so hers is looked up. A test receipt is his.
  const letterLang = live && body.lang == null
    ? await customerLang(db, String(payment.company_id), String(payment.job_sync_id))
    : lang;

  // The company's own day for the date line: a card paid at eight in the
  // evening is already tomorrow where this runs. quote-approval-email's rule.
  const { data: clock } = await db.from("follow_up_settings")
    .select("timezone").eq("company_id", payment.company_id).maybeSingle();
  const timeZone = String((clock as { timezone?: string } | null)?.timezone || "America/New_York");

  // ----- the claim: exactly one caller gets past here ----------------------
  const { data: won, error: claimErr } = await db.rpc("claim_payment_receipt", {
    p_payment_id: paymentId,
  });
  if (claimErr) {
    console.error(`${FN}: could not claim the receipt`);
    return json({ error: "could not claim the receipt" }, 500);
  }
  if (won !== true) return json({ state: "already_sent" });

  // ----- where her reply goes ---------------------------------------------
  //
  // The From is FenceFlowApp's verified address with the company's name on it, so
  // this header is the whole of whether an answer to this receipt reaches the
  // company. customerReplyTo() settles it the same way the quote email and
  // FenceFlowApp mail do: the company's own FenceFlowApp routing address when
  // receiving is proven, else companies.email, else nothing. It never throws.
  //
  // THIS USED TO BE `reply_to: companyEmail` -- raw, unvalidated, and silently
  // absent when the column was blank, which sends her answer to MAIL_FROM:
  // FenceFlowApp's own mailbox, with another company's customer in it.
  //
  // AND IT STILL SENDS when there is nowhere to reply to, unlike the quote
  // email and FenceFlowApp mail, which refuse. The money has already moved; a
  // receipt is the record of it and withholding it is worse than one she has
  // to answer by phone (the company's number is in the letter). Logged, loudly,
  // because it means that company has no address of its own on file.
  const reply = await customerReplyTo(db, {
    companyId: String(payment.company_id),
    companyEmail,
  });
  if (reply.mode === "unavailable") {
    console.error(
      `${FN}: this company has no reply address of its own (companies.email is blank or not an address),` +
      " so the receipt goes out with no Reply-To and an answer to it reaches nobody",
    );
  }

  // ----- the letter --------------------------------------------------------
  //
  // WHAT IS STILL OWED IS NOT IN IT, and that is deliberate. The contract total
  // is computed in the app from the line items, change orders and gate charges;
  // the server does not have it and must not guess (the same sentence
  // stripe-webhook's creditPayment carries). _shared/payment-receipt.ts prints
  // no balance line when it is not given one, so the receipt states what
  // arrived and stops there -- which is the part this function can be sure of.
  const built = buildReceiptEmail({
    companyName: String(company?.name ?? ""),
    companyPhone: String(company?.phone ?? ""),
    customerName: job.customer_name,
    address: job.address,
    amount,
    // Stripe is the only processor that reaches here today and card is the only
    // thing it takes for these; the method word is translated for her.
    method: "CARD",
    paidAt: String(payment.paid_at ?? payment.created_at ?? ""),
    timeZone,
    stillOwed: null,
    test: !live,
  }, letterLang);

  // The letterhead: his logo and his colour, so it looks like his company sent
  // it rather than like software did. mail-send's logoUrlFor carries the full
  // account of the expiry choice; a year, as the approval email signs it.
  //
  // Path-prefix checked before signing: logo_path is a column, and a row whose
  // value pointed into another company's folder would otherwise be signed and
  // sent. A receipt that reaches her without a logo is still a receipt.
  let logoUrl: string | null = null;
  const logoPath = String(company?.logo_path ?? "").trim();
  if (logoPath && logoPath.startsWith(String(payment.company_id) + "/")) {
    try {
      const { data: signed } = await db.storage
        .from("company-logos")
        .createSignedUrl(logoPath, 60 * 60 * 24 * 365);
      logoUrl = signed?.signedUrl ?? null;
    } catch (e) {
      console.error(`${FN}: logo`, String((e as Error)?.message ?? e));
    }
  }

  const { data: settings } = await db
    .from("company_settings")
    .select("brand_color:settings->brand_color")
    .eq("company_id", payment.company_id)
    .maybeSingle();

  const composed = composeBody({
    text: built.text,
    logoUrl,
    logoAlt: String(company?.name ?? ""),
    // Guarded as a string, the way mail-send and the approval email read the
    // same key: it comes out of a jsonb blob, so anything could be in it, and
    // brandColor() falls back to the product colour for anything it does not
    // recognise rather than repairing it.
    brandColor: typeof (settings as { brand_color?: unknown } | null)?.brand_color === "string"
      ? ((settings as { brand_color?: string }).brand_color as string)
      : null,
  });

  // ----- the send ----------------------------------------------------------
  const payload = JSON.stringify({
    from: senderWithName(String(company?.name ?? ""), mailFrom),
    to: [to],
    subject: built.subject,
    html: composed.html,
    text: composed.text,
    // Replies about a payment go to the company, not into a void. See "where
    // her reply goes" above for which address that is and why.
    ...(reply.replyTo ? { reply_to: reply.replyTo } : {}),
  });

  const post = (key = `receipt-${paymentId}`) => fetch(mailUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mailKey}`,
      "Content-Type": "application/json",
      // Same event, same key: the provider de-duplicates even if the claim
      // above were somehow won twice.
      "Idempotency-Key": key,
    },
    body: payload,
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  let res: Response;
  try {
    res = await post();
    // "Too many at once" is a burst, and it took nothing. The webhook asks for
    // a receipt once, so this is the only place that can ask again.
    for (const wait of BUSY_WAITS_MS) {
      if (res.status !== 429) break;
      await res.body?.cancel().catch(() => {});
      await new Promise((done) => setTimeout(done, wait));
      res = await post();
    }
    // The key was used for a letter that reads differently (its logo link is
    // signed anew each time). We hold the claim, and a claim is only ever given
    // back for a letter that was refused, so that one never went: a fresh key.
    // Resend's other 409, the same letter still on its way, is left alone.
    if (res.status === 409 && (await res.clone().text().catch(() => "")).includes("invalid_idempotent_request")) {
      await res.body?.cancel().catch(() => {});
      res = await post(`receipt-${paymentId}-${Date.now()}`);
    }
  } catch (e) {
    // The claim stands. See the header: not retried, logged, and the office can
    // send it by hand from the job's mail panel.
    console.error(`${FN}: no answer from the mail provider`, String((e as Error)?.message ?? e));
    return json({ state: "unconfirmed", reason: "no answer from the mail provider" }, 502);
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`${FN}: the mail provider refused`, res.status, detail.slice(0, 300));
    // A 4xx says in words that nothing was sent, so the claim is given back: the
    // row must not read as receipted, and asking again must be able to send. Any
    // other answer may have gone out, and that claim stands. 409 is this
    // idempotency key already in use, which is a send under way.
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 409) {
      const { error: backErr } = await db.from("job_payments")
        .update({ receipt_sent_at: null }).eq("id", paymentId);
      if (backErr) console.error(`${FN}: could not give the claim back`);
    }
    return json({ state: "failed", status: res.status }, 502);
  }

  const sent = await res.json().catch(() => ({}));
  return json({
    state: "sent",
    to_company: !live,
    provider_id: typeof sent?.id === "string" ? sent.id : null,
  });
});
