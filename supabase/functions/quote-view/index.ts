/**
 * The homeowner's view of a quote.
 *
 * A contractor sends a link; the person who owns the yard opens it, sees the
 * quote, walks around their fence in 3D, approves it with their name, and --
 * once the company's card processor is connected -- pays the deposit. No
 * account, no app, no sign-in: the unguessable token IS the authorisation,
 * exactly like a bank's document link.
 *
 *   GET  ?t=<token>                      -> the quote, whitelisted fields only
 *   POST ?t=<token>  {action:"approve", name[, phone4][, total][, signatureDataUrl]}
 *                                        -> records the approval, and with it
 *                                           the total the page showed
 *                                           (jobs.accepted_total). A `total`
 *                                           that no longer matches -> 409
 *                                           {code:"quote_changed"}. name stays
 *                                           required; signatureDataUrl is an
 *                                           OPTIONAL "data:image/png;base64,.."
 *                                           from the page's own drawing pad
 *                                           (see quote_approved_signature_path).
 *                                           An optional lang ("en"|"es"|"fr") is
 *                                           the language of the contract email.
 *                                           The answer carries `contractEmail`
 *                                           when THIS request's approval is the
 *                                           one that landed: see emailTheContract.
 *   POST ?t=<token>  {action:"ask_to_cancel"[, phone4][, reason]}
 *                                        -> records that the customer wants to
 *                                           cancel and tells the office. Cancels
 *                                           the job too when the phone digits were
 *                                           checked and digging has not started:
 *                                           see askToCancel.
 *
 * Everything goes through an explicit whitelist. The jobs row also carries
 * labour rates, margins and markup; estimate lines carry supplier_unit_price,
 * which is what the contractor PAYS. None of that may ever reach the person
 * being quoted, so the shape sent out is built by hand rather than selecting
 * whole rows and hoping.
 *
 * The one deliberate addition is `paymentMethods`: where and how this company
 * asks to be paid (Cash App, Zelle, wire, cash). See publicPaymentMethods()
 * below, which says exactly what goes out and why, and
 * supabase_a38_company_payment_methods.sql for the contract and storage.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  CHANGE_ORDER_COLUMNS,
  CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  changeOrderInputs,
  depositFigures,
  missingAcceptanceFlag,
  NO_EXPIRY,
  quoteExpiryOf,
  roundToCents,
  signedInPerson,
} from "../_shared/quote-deposit.ts";
import type { QuoteExpiry } from "../_shared/quote-deposit.ts";
import { standingJobEvent } from "../_shared/job-push.ts";
import { paymentsReadyFrom } from "../_shared/payments-ready.ts";
import { jobDevices, moneyDevices } from "../_shared/push-recipients.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const JOB_COLUMNS = "id, sync_id, company_id, customer_name, address, phone, status, deleted_at, " +
  "contract_total, deposit_amount, amount_paid, refunded_amount, " +
  "tax_rate_percent, discount_percent, " +
  "quote_viewed_at, quote_approved_at, quote_approved_name, calibration_pixels_per_foot, " +
  "quote_phone_attempts, quote_phone_locked_until, reapproval_required_at, reapproval_reason, " +
  // Cancelling leaves the status alone (r45), so this date is the only sign of it.
  "cancelled_at, " +
  // The day the work is booked for (supabase_schema.sql), told to the page
  // only once she agreed: see scheduledDate in the answer.
  "scheduled_date";

/** The answer to approving a cancelled job. The page has its own words for the code. */
const jobCancelled = () =>
  json({
    code: "job_cancelled",
    error: "This job was cancelled, so the quote can't be approved. Contact your contractor if that isn't right.",
  }, 409);

/**
 * The price the customer accepted and what it is measured from
 * (supabase_r6_price_stability.sql). Read separately named so a database
 * without the column yet -- this function deployed before the migration --
 * can be read without them, and the page then behaves exactly as it did.
 */
const ACCEPTANCE_COLUMNS = "accepted_total, signed_at, signed_contract_total";

/**
 * Whether an error is only "this database has not got the acceptance columns
 * yet". signed_contract_total is in the same list and so is in the same test:
 * a database missing it must step down to the no-acceptance read like any
 * other missing column, not fall through and answer 404 on every quote.
 */
const lacksAcceptanceColumns = (error: { message?: string } | null | undefined) =>
  /accepted_total|signed_contract_total/.test(String(error?.message ?? ""));

/**
 * The storage path of a signature the customer DREW on this page, as an
 * alternative to typing their name (item C3). Deliberately its own column,
 * never jobs.signature_storage_path -- that column means the IN-PERSON SIGNED
 * CONTRACT (FileSync.kt, write-once, pinned by supabase_p2_contract_columns_pin.sql,
 * read by the office dashboard as proof a contract was signed). A remote web
 * approval and a crew-witnessed signing are not the same fact and must not
 * share a column. See supabase_quote_signature_patch.sql for the full
 * reasoning and the migration itself (NOT applied -- see that file).
 */
const SIGNATURE_COLUMN = "quote_approved_signature_path";

/** Whether an error is only "this database has no quote_approved_signature_path yet". */
const lacksSignatureColumn = (error: { message?: string } | null | undefined) =>
  /quote_approved_signature_path/.test(String(error?.message ?? ""));

type QuoteJob = {
  company_id: string;
  sync_id: string;
  contract_total: number | null;
  deposit_amount: number | null;
  amount_paid: number | null;
  refunded_amount: number | null;
  tax_rate_percent: number | null;
  quote_approved_at: string | null;
  reapproval_required_at: string | null;
  accepted_total?: number | string | null;
  signed_at?: string | null;
  signed_contract_total?: number | string | null;
  quote_approved_signature_path?: string | null;
};

/**
 * Where and how this company asks to be paid -- the ONE thing from
 * company_settings that reaches a customer, and every part of it is public on
 * purpose.
 *
 * WHAT GOES OUT (all four, nothing else, ever):
 *   cashApp  "$Tag"   a Cash App $cashtag is handed out precisely so people can
 *                     pay it
 *   zelle    "..."    the phone number and/or email the company's Zelle is
 *                     registered to -- the same: given out to be paid
 *   wire     "..."    free text: bank, account name, routing and account number.
 *                     BANK DETAILS ARE SENT TO ANY HOLDER OF THE LINK, KNOWINGLY.
 *                     They are what a company gives a customer so the customer
 *                     can wire it money, they are printed on invoices, and the
 *                     owner types them into the office page for exactly this
 *                     purpose. They are not "passed through by accident": this
 *                     comment and the whitelist below are the deliberate part.
 *   cash     boolean  "we take cash"
 *
 * WHAT DOES NOT: the rest of company_settings (labour rate, markup, minimum
 * charge, templates...) is never selected -- the read below asks for the one key
 * -- and nothing here is built by spreading an object, so a key added to the
 * blob tomorrow stays out until somebody adds it to this function on purpose.
 * Nothing from the companies row beyond name/phone/email is read either.
 *
 * A method reaches the customer only when the owner turned it ON (=== true,
 * not merely truthy) AND filled it in. Off, empty, malformed or over-long all
 * come out as "" / false, and the page draws nothing for those. An over-long
 * value is DROPPED rather than cut short: half a bank account number is a
 * payment sent nowhere. The office page enforces limits well under these, so a
 * value the office accepted is never dropped here.
 *
 * Invisible and direction-changing characters are stripped. They arrive when a
 * handle or address is pasted from a text message, they make a $cashtag fail
 * to match without anyone being able to see why, and a right-to-left override
 * can make an address read differently from what it is.
 *
 * No value is invented. A company that has not typed anything gets all-empty.
 */
const INVISIBLE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const CASH_APP_TAG = /^[A-Za-z0-9_.-]{1,30}$/;
const MAX_ZELLE_CHARS = 200;
const MAX_WIRE_CHARS = 1500;

type PublicOtherMethod = { name: string; detail: string };
type PublicPaymentMethods = {
  cashApp: string;
  zelle: string;
  wire: string;
  cash: boolean;
  /**
   * Anything else the company takes: a name it chose and one line of detail.
   *
   * Its own list rather than more fields, because there is no fixed set of
   * them -- Venmo today, a cheque made out to the business tomorrow. Stored
   * under its own settings key for the same reason it is its own list here:
   * save_company_settings() merges shallowly, and the office writes the four
   * fixed methods whole, so anything kept inside that key would be erased by
   * the next Save.
   *
   * Empty for every company that has set none, which is all of them until
   * somebody adds one -- so an empty list is the ordinary case and never an
   * error.
   */
  other: PublicOtherMethod[];
};

/** As many as the office will store, checked again here rather than trusted. */
const MAX_OTHER_METHODS = 8;
const MAX_OTHER_NAME_CHARS = 40;
const MAX_OTHER_DETAIL_CHARS = 120;

/**
 * The custom rows, reduced to what a customer may see.
 *
 * A row with no name is dropped: there is nothing to call it, so it would
 * render as a blank heading over an account number. A row with a name and no
 * detail is KEPT -- "Check" on its own is a real answer to how you can pay --
 * and the page draws it as a name with nothing to copy.
 */
function publicOtherMethods(raw: unknown): PublicOtherMethod[] {
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown) => typeof v === "string" ? v.replace(INVISIBLE_CHARS, "") : "";
  const out: PublicOtherMethod[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Record<string, unknown>;
    const name = text(r.name).replace(/\s+/g, " ").trim().slice(0, MAX_OTHER_NAME_CHARS);
    if (!name) continue;
    const detail = text(r.detail).replace(/\s+/g, " ").trim().slice(0, MAX_OTHER_DETAIL_CHARS);
    out.push({ name, detail });
    if (out.length >= MAX_OTHER_METHODS) break;
  }
  return out;
}

function publicPaymentMethods(raw: unknown): PublicPaymentMethods {
  const out: PublicPaymentMethods = { cashApp: "", zelle: "", wire: "", cash: false, other: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const stored = raw as Record<string, unknown>;
  // The method's own object, but only when it is switched on.
  const switchedOn = (key: string): Record<string, unknown> | null => {
    const m = stored[key];
    if (!m || typeof m !== "object" || Array.isArray(m)) return null;
    return (m as Record<string, unknown>).on === true ? m as Record<string, unknown> : null;
  };
  const text = (v: unknown) => typeof v === "string" ? v.replace(INVISIBLE_CHARS, "") : "";

  const cashApp = switchedOn("cash_app");
  if (cashApp) {
    const tag = text(cashApp.tag).trim().replace(/^\$+/, "");
    if (CASH_APP_TAG.test(tag)) out.cashApp = "$" + tag;
  }

  const zelle = switchedOn("zelle");
  if (zelle) {
    // One line. Not classified as phone or email and not validated: the bank's
    // own Zelle screen works out which it is, and a company may give both.
    const to = text(zelle.to).replace(/\s+/g, " ").trim();
    if (to.length > 0 && to.length <= MAX_ZELLE_CHARS) out.zelle = to;
  }

  const wire = switchedOn("wire");
  if (wire) {
    // Free text, line breaks kept. A bank's wording is the owner's to paste;
    // this only tidies it (line endings, stray spaces, runs of blank lines).
    const lines = text(wire.details).replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());
    while (lines.length && lines[0] === "") lines.shift();
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    const details = lines.join("\n").replace(/\n{3,}/g, "\n\n");
    if (details.length > 0 && details.length <= MAX_WIRE_CHARS) out.wire = details;
  }

  out.cash = switchedOn("cash") !== null;
  return out;
}

/**
 * The company's stored payment methods, already reduced to what a customer may
 * see -- or null when the read FAILED, so that "this company set nothing up" (an
 * all-empty object) and "we could not look" (no key at all) are different
 * answers on the wire and in the logs. The page treats both as "show nothing";
 * a failed read must never take the quote itself down with it.
 *
 * Asks for the one key, not the blob: company_settings also holds the labour
 * rate, markup and minimum charge. Runs as the service role, so the policies
 * that hide the blob from crew do not apply here and the whitelist above is
 * the only gate -- which is why it is a whitelist.
 */
async function readPaymentMethods(
  admin: ReturnType<typeof createClient>,
  companyId: string,
): Promise<PublicPaymentMethods | null> {
  try {
    const { data, error } = await admin
      .from("company_settings")
      .select("payment_methods:settings->payment_methods,payment_methods_other:settings->payment_methods_other")
      .eq("company_id", companyId)
      .maybeSingle();
    if (error) {
      console.error("quote-view payment methods", error.message);
      return null;
    }
    const row = data as { payment_methods?: unknown; payment_methods_other?: unknown } | null;
    const methods = publicPaymentMethods(row?.payment_methods);
    // One read, two keys. The custom list is attached to the same answer so
    // the page has one shape to draw and one failure to handle.
    methods.other = publicOtherMethods(row?.payment_methods_other);
    return methods;
  } catch (e) {
    console.error("quote-view payment methods", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * THE CONTRACTOR'S OWN PAYMENT LINK, for this job.
 *
 * "I still need the link, but I need to be able to send it with the quote."
 *
 * jobs.payment_link_url is either a link FenceFlowApp made through Stripe
 * (JobDetailScreen's Request payment) or one he typed himself -- Square,
 * PayPal, Venmo, whatever he already uses. Until now the only way it reached
 * a customer was two buttons on the phone that opened a text or an email, so
 * it travelled on its own, separately from the quote, and he had to remember
 * to send it. Now it rides on the quote page: he sends the quote, and the way
 * to pay is on it.
 *
 * A SEPARATE READ, not another column on JOB_COLUMNS. That select already
 * steps down twice for columns an older database may not have, and a third
 * reason to fall back would put the whole page at the mercy of this one
 * feature. A failure here returns null and the page is exactly what it was.
 *
 * THE AMOUNT IS WHAT MAKES IT SAFE, and it is checked by the caller, not
 * here: a Stripe link bills the figure it was created for and goes on billing
 * it after the price changes. payment_link_amount is that figure. See the
 * payLink block at the bottom of the handler for the rule.
 */
async function readJobPayLink(
  admin: ReturnType<typeof createClient>,
  jobId: string,
): Promise<{ url: string; amount: number } | null> {
  try {
    const { data, error } = await admin
      .from("jobs")
      .select("payment_link_url, payment_link_amount")
      .eq("id", jobId)
      .maybeSingle();
    if (error) {
      console.error("quote-view pay link", error.message);
      return null;
    }
    const row = data as { payment_link_url?: unknown; payment_link_amount?: unknown } | null;
    const url = String(row?.payment_link_url ?? "").trim();
    // https only, and nothing that could carry a quote or a bracket into an
    // href on a customer's page. Same test safeUrl() applies to the quote link
    // itself in _shared/email-templates.ts.
    if (!/^https:\/\/[^\s<>"'\\]{1,400}$/.test(url)) return null;
    const amount = Number(row?.payment_link_amount);
    return { url, amount: Number.isFinite(amount) ? amount : 0 };
  } catch (e) {
    console.error("quote-view pay link", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * The contractor's licence number, for the quote header -- or "" when there
 * is none or the read failed. A licence number on the quote is what a
 * homeowner checks a contractor by; Jobber and QuoteIQ print it there.
 *
 * companies.license_no, not the settings blob: r69's trigger mirrors the
 * office/phone value into it, and it is the store everything outside the app
 * reads (hoa-letter, job-spec). It is already readable by anon (r77), so it
 * is public on purpose, not a widening.
 *
 * ITS OWN READ, for readPlan's reason: the name select is a .single(), and
 * nothing added for a nicety may ever be able to blank the header. Trimmed,
 * one line, at most 60 characters -- a typed licence is never longer, and
 * the page puts it inside the contact line.
 */
async function readLicense(
  admin: ReturnType<typeof createClient>,
  companyId: string,
): Promise<string> {
  try {
    const { data, error } = await admin
      .from("companies")
      .select("license_no")
      .eq("id", companyId)
      .maybeSingle();
    if (error) {
      console.error("quote-view licence", error.message);
      return "";
    }
    const raw = String((data as { license_no?: unknown } | null)?.license_no ?? "");
    return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  } catch (e) {
    console.error("quote-view licence", String((e as Error)?.message ?? e));
    return "";
  }
}

/** Why a homeowner can trust this contractor: only what the company set. */
type Trust = { sinceYear?: number; insured?: true; warrantyYears?: number; reviewUrl?: string };

/**
 * The trust block's figures from the stored values, each dropped unless it
 * can be true (plan item A2). The office sets the three figures in Settings
 * (company_settings keys quote_since_year, quote_warranty_years,
 * quote_insured: 1 yes, 0 not said); 0 hides one. The review link is the one
 * the company already keeps for its review email (follow_up_settings,
 * r47/r50, saved with https:// in front), shown only as a plain https URL.
 * Null when nothing is left, so the page gets no key at all.
 */
function trustFrom(
  row: { since?: unknown; warranty?: unknown; insured?: unknown } | null,
  reviewUrl: unknown,
  nowYear: number,
): Trust | null {
  const out: Trust = {};
  const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : NaN);
  const since = whole(row?.since);
  if (since >= 1900 && since <= nowYear) out.sinceYear = since;
  if (whole(row?.insured) === 1) out.insured = true;
  const warranty = whole(row?.warranty);
  if (warranty >= 1 && warranty <= 50) out.warrantyYears = warranty;
  const url = typeof reviewUrl === "string" ? reviewUrl.trim() : "";
  if (/^https:\/\/[^\s<>"'\\]{1,400}$/.test(url)) out.reviewUrl = url;
  return Object.keys(out).length ? out : null;
}

/**
 * Reads [trustFrom]'s inputs: the three keys BY NAME (never the settings
 * blob, which holds the labour rate and markup; this runs as the service
 * role, so the select list is the only gate), and the review link. Each read
 * on its own and never thrown: a failed one costs its figures, not the page.
 */
async function readTrust(
  admin: ReturnType<typeof createClient>,
  companyId: string,
): Promise<Trust | null> {
  const settings = async () => {
    try {
      const { data, error } = await admin
        .from("company_settings")
        .select("since:settings->quote_since_year,warranty:settings->quote_warranty_years,insured:settings->quote_insured")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) { console.error("quote-view trust", error.message); return null; }
      return data as { since?: unknown; warranty?: unknown; insured?: unknown } | null;
    } catch (e) {
      console.error("quote-view trust", String((e as Error)?.message ?? e));
      return null;
    }
  };
  const review = async () => {
    try {
      const { data, error } = await admin
        .from("follow_up_settings")
        .select("review_url")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) { console.error("quote-view review link", error.message); return null; }
      return (data as { review_url?: unknown } | null)?.review_url ?? null;
    } catch (e) {
      console.error("quote-view review link", String((e as Error)?.message ?? e));
      return null;
    }
  };
  const [row, url] = await Promise.all([settings(), review()]);
  return trustFrom(row, url, new Date().getUTCFullYear());
}

/**
 * WHICH PLAN THIS COMPANY BOUGHT -- one column, read on its own, never added to
 * the companies select further down.
 *
 * Card payments are sold with the Crew plan, so create-payment-link answers 403
 * to a company whose subscription_plan is "solo" -- before the processor branch,
 * so it catches Square as well as Stripe. paymentsReadyFrom has to know, or a
 * Solo company's customer is shown a button that answers with a sentence
 * written for the contractor. Three of eleven companies are on Solo today, so
 * this is not a hypothetical.
 *
 * ITS OWN READ, DELIBERATELY. The companies select below answers for the
 * company's NAME, with .single(), so one column it cannot see blanks the header
 * of every quote. readPaymentMethods and readJobPayLink are separate reads for
 * exactly that reason and this is the third; a38-payment-methods-quote-view.test.mjs
 * holds that select to the four columns the page actually shows, and it still
 * does.
 *
 * null when the read failed, and paymentsReadyFrom then offers no card: a button
 * that answers 403 is a worse page than one showing only the company's other
 * ways to pay. Nothing else changes -- a quote must never fail to open because
 * this could not be read.
 *
 * NOT companies.stripe_account_id, although create-payment-link's `account`
 * still falls back to it. That is the superseded single-processor column
 * (supabase_payment_connections_patch.sql: "companies.stripe_account_id was a
 * single column for a single processor"), its own migration backfills any value
 * into payment_connections.external_id, stripe-connect writes
 * payment_connections.external_id and nothing writes the old column, no company
 * row holds one, and that same test forbids this page from reading it by name
 * along with every other billing column. conn.external_id is the live signal and
 * it is already in hand.
 */
async function readPlan(
  admin: ReturnType<typeof createClient>,
  companyId: string,
): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from("companies")
      .select("subscription_plan")
      .eq("id", companyId)
      .maybeSingle();
    if (error) {
      console.error("quote-view plan", error.message);
      return null;
    }
    const row = data as { subscription_plan?: unknown } | null;
    // "" is a real answer: a hand-granted company from before plans existed,
    // which create-payment-link does not cap. A missing ROW is not, but it
    // cannot happen -- the job was found by its company id.
    return String(row?.subscription_plan ?? "").trim().toLowerCase();
  } catch (e) {
    console.error("quote-view plan", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * WHETHER PRESSING "PAY HERE" WOULD PRODUCE A REAL CHECKOUT.
 *
 * This boolean is the only thing between a homeowner and a button that fails.
 * quote.html's dueNow() returns 0 whenever it is false, which hides the
 * "Approve & pay $X" button before an approval and the "Pay deposit $X" button
 * after one -- so it decides whether a customer is offered a card at all. It is
 * therefore create-payment-link's own branches transcribed, not guessed at.
 *
 * That function, entered through this quote's token (its `body.quoteToken`
 * door), decides a card like this:
 *
 *   processor "square"  -> needs BOTH the OAuth token and the merchant id,
 *                          else 409 "not connected yet".
 *   anything else       -> the Stripe path, where
 *                            account = conn.external_id || companies.stripe_account_id
 *                          and a NON-EMPTY account is REFUSED with 501: a link
 *                          created on a connected account raises its webhook on
 *                          THAT account, which stripe-webhook never hears, so
 *                          the homeowner pays, the money arrives, and nothing is
 *                          ever recorded against the job. An EMPTY account is
 *                          FenceFlowApp's own platform account, which mints.
 *
 * SO THE STRIPE ARM IS THE OPPOSITE OF "CONNECTED". A company holding its own
 * Stripe account id is the one that CANNOT take a card payment here; a company
 * with no connection at all -- which is every company today, and the reason
 * that 501 says "no company has connected an account yet" -- is the one that
 * can.
 *
 * This used to read `conn.processor === "stripe" && conn.external_id`: true in
 * precisely the case create-payment-link answers 501, and false in the only
 * case that works. Both halves wrong in the same direction, so the card button
 * has never appeared on a real quote while the checkout behind it worked the
 * whole time -- item C2's "pay here" was this page's own JavaScript hiding a
 * working Stripe checkout from every customer, and nothing failed loudly enough
 * for anyone to look. Measured against the real handler, one case per branch
 * above: tests/c2-quote-pay-here.test.mjs.
 *
 * companies.stripe_account_id is deliberately NOT read to answer this, although
 * create-payment-link still falls back to it. It is the superseded
 * single-processor column (supabase_payment_connections_patch.sql: "companies
 * .stripe_account_id was a single column for a single processor"), its own
 * migration backfills any value into payment_connections.external_id, nothing
 * writes it any more -- stripe-connect writes payment_connections.external_id
 * -- and a38-payment-methods-quote-view.test.mjs forbids this page from reading
 * it by name, along with every other billing column. conn.external_id is the
 * live signal and it is already in hand.
 *
 * THE PLAN IS CHECKED FIRST, because create-payment-link checks it first:
 * "solo" is answered 403 above the processor branch, so it catches Square as
 * well as Stripe. A null plan is a read that FAILED, and a read that failed is
 * not permission to offer a button -- see readPlan.
 *
 * company_allowed is deliberately not repeated here: a suspended
 * company's quote 404s at the top of this handler, so there is no page to put a
 * button on, and a second copy of that rule could only come to disagree with
 * the first.
 */
// paymentsReadyFrom now lives in ../_shared/payments-ready.ts, because the
// contract email asked the same question with its own copy and that copy was
// the exact inverse of this one. Imported at the top of this file.

/**
 * job-files is private, so the path itself is useless to a browser -- and the
 * path is never handed out anyway (comment on quote_approved_signature_path
 * says why). A short-lived signed URL is what the page, and the downloadable
 * copy it builds from the same JSON, actually render an <img> from.
 */
async function approvedSignatureUrl(
  admin: ReturnType<typeof createClient>,
  path: string | null | undefined,
): Promise<string | null> {
  if (!path) return null;
  const { data } = await admin.storage.from("job-files").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/**
 * The company's logo, as a URL the customer's browser can actually load.
 *
 * company-logos is private too (supabase_r18_company_logo.sql says why March
 * chose that over a public bucket), so this is the same shape as the
 * signature above: a path is useless to a browser, a short-lived signed URL is
 * not. One hour, like the signature -- the page signs a fresh one every time
 * it is opened, and nothing here is cached beyond that.
 *
 * A failure returns null and the page draws its header without a logo, which
 * is what it did before this existed. A quote must never fail to open because
 * a picture could not be signed.
 */
async function companyLogoUrl(
  admin: ReturnType<typeof createClient>,
  path: string | null | undefined,
): Promise<string | null> {
  const p = String(path ?? "").trim();
  if (!p) return null;
  try {
    const { data } = await admin.storage.from("company-logos").createSignedUrl(p, 3600);
    return data?.signedUrl ?? null;
  } catch (e) {
    console.error("quote-view logo", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * A customer-drawn signature exactly as the page's canvas produces it via
 * `<canvas>.toDataURL()`: "data:image/png;base64,...". Nothing about the
 * client's claim is trusted -- the prefix, the length and the decoded bytes
 * are all checked here, and only the bytes decide whether this is really a
 * PNG (the client's own "image/png" text is just a string anyone can send).
 *
 * A real signature is a handful of KB; MAX_SIGNATURE_BYTES leaves generous
 * room for a messy one on a big phone screen without accepting an arbitrary
 * photo shaped like a data URL.
 */
const MAX_SIGNATURE_BYTES = 300 * 1024;
// Base64 costs 4 bytes for every 3 of input, plus the "data:image/png;base64,"
// prefix -- capping the STRING length before it is ever decoded means an
// oversized payload is refused without base64-decoding it first.
const MAX_SIGNATURE_DATA_URL_LEN = Math.ceil((MAX_SIGNATURE_BYTES * 4) / 3) + 64;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type SignatureDecode =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "too_large" | "invalid" };

function decodeSignaturePng(raw: unknown): SignatureDecode {
  if (typeof raw !== "string" || raw.length === 0) return { ok: false, reason: "invalid" };
  if (raw.length > MAX_SIGNATURE_DATA_URL_LEN) return { ok: false, reason: "too_large" };
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  if (!match) return { ok: false, reason: "invalid" };
  let bytes: Uint8Array;
  try {
    const binary = atob(match[1]);
    bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (bytes.length === 0) return { ok: false, reason: "invalid" };
  if (bytes.length > MAX_SIGNATURE_BYTES) return { ok: false, reason: "too_large" };
  if (!PNG_MAGIC.every((b, i) => bytes[i] === b)) return { ok: false, reason: "invalid" };
  return { ok: true, bytes };
}

/**
 * The price the page shows, the deposit under it and -- when the homeowner
 * approves -- the price recorded as accepted (jobs.accepted_total). One
 * function for all three, so what they approve is by construction the figure
 * they were shown.
 *
 * Why it records one at all: an online approval used to store only the time
 * and the name, and every figure downstream went on following contract_total,
 * which the phones kept moving after acceptance. The quote page, the payment
 * link and the deposit cap then asked for a price nobody had agreed to (job
 * 4598: signed at $9,710, asked against $13,410).
 *
 * While an acceptance stands the page shows that accepted price plus extra
 * work signed since -- the same depositFigures().total create-payment-link
 * bills against, so the page and the card machine agree. Before it, and while
 * a re-approval is pending, it shows contract_total as it always did, falling
 * back to the lines when nothing is priced yet.
 *
 * ok is false when a read failed. The page then asks the reader to try again,
 * and an approval refuses rather than record a figure built from half the data.
 */
async function pageFigures(admin: ReturnType<typeof createClient>, job: QuoteJob) {
  // in_accepted_total says which orders the accepted price already contains;
  // a database without the column yet is read the old way.
  const readOrders = async () => {
    const read = (columns: string) => admin.from("change_orders")
      .select(columns)
      .eq("company_id", job.company_id)
      .eq("job_sync_id", job.sync_id);
    const first = await read(CHANGE_ORDER_COLUMNS);
    return first.error && missingAcceptanceFlag(first.error)
      ? await read(CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG)
      : first;
  };
  const [itemsRead, ordersRead] = await Promise.all([
    // Pinned to the company as well as the job. The job id alone was the
    // key, so a row written under another company but carrying this job's
    // id would have been priced into this quote -- defence in depth against
    // exactly the cross-company write the rest of the system guards for.
    admin.from("estimate_line_items")
      .select("description, quantity, unit, unit_price, taxable, sort_order")
      .eq("company_id", job.company_id)
      .eq("job_sync_id", job.sync_id).is("deleted_at", null)
      .order("sort_order"),
    // Extra work signed since acceptance moves the accepted price; it matters
    // only once there is one, so no other quote pays for the read.
    job.accepted_total != null
      ? readOrders()
      : Promise.resolve({ data: [], error: null }),
  ]);

  const lines = (itemsRead.data ?? []).map((i: { quantity: number; unit_price: number; taxable: boolean }) => ({
    total: (Number(i.quantity) || 0) * (Number(i.unit_price) || 0),
    taxable: !!i.taxable,
  }));
  const subtotal = lines.reduce((s: number, l: { total: number }) => s + l.total, 0);
  const taxRate = Number(job.tax_rate_percent) || 0;
  const tax = lines.filter((l: { taxable: boolean }) => l.taxable)
    .reduce((s: number, l: { total: number }) => s + l.total, 0) * taxRate / 100;

  // The deposit exists so the materials can be bought before labour starts.
  //
  // This used to invent one from the material cost when the contractor had
  // not set any -- rounded up to the next hundred -- and print it on the
  // page. create-payment-link knew nothing about that invented figure and
  // refused to charge it, so the page asked for a deposit the product would
  // not take. Worse, it put a number in front of a customer that their
  // contractor had never agreed to. Both functions now read one rule
  // (_shared/quote-deposit.ts): a deposit is a thing the contractor asks
  // for, and what is shown is what is still owed on it.
  const money = depositFigures({
    depositAmount: job.deposit_amount,
    contractTotal: job.contract_total,
    amountPaid: job.amount_paid,
    refundedAmount: job.refunded_amount,
    acceptedTotal: job.accepted_total == null ? null : Number(job.accepted_total),
    signedAt: job.signed_at ?? null,
    quoteApprovedAt: job.quote_approved_at,
    reapprovalRequiredAt: job.reapproval_required_at,
    changeOrders: changeOrderInputs(ordersRead.data as Parameters<typeof changeOrderInputs>[0]),
  });

  // The billable total as it stands -- the same figure create-payment-link
  // charges from and the app bills. When nothing is priced yet the page falls
  // back to adding up the lines itself, and that sum is EXACT, to the cent
  // (roundToCents), like every other total now: the engine stopped rounding up
  // to the next ten in PRICING_ENGINE_VERSION 2026.10.1, and a fallback that
  // still rounded up to ten would make the page and the engine disagree by up
  // to $9.99 on the same job. Only the sum is rounded to cents, to clear float
  // dust -- the page must never print 2119.9999999999995.
  //
  // Only this fallback is ever rounded. It used to round every source: wrong
  // once an accepted price plus a signed change order of $455 became $10,165
  // -- the page said $10,170 while the balance link charged from $10,165, and
  // an approval then recorded $10,170 as the accepted price, $5 above
  // anything anybody agreed. An accepted or engine-stamped total is already
  // exact and is passed through untouched.
  const total = money.total > 0 ? money.total : roundToCents(subtotal + tax);
  return {
    ok: !itemsRead.error && !ordersRead.error,
    total,
    money,
    /* WHETHER THE SERVER HAS A PRICE FOR THIS JOB AT ALL, as opposed to the
       fallback on the line above.

       `total` falls back to the material lines plus tax when nothing is
       priced, and that figure has no labour, no gates, no markup and no
       discount in it. Printing it is one thing; RECORDING it as the price the
       customer agreed to is another, and nothing used to stop that -- the
       "price that collapsed" guard below only refuses a figure BELOW one
       already agreed, so it cannot fire on a FIRST approval. Materials and
       tax at $4,280 against a real price near $8,000 became the agreed total,
       and billableTotal never looked at the live figure again.

       This file's own rule, written a few lines above about the deposit cap:
       "a job priced at zero is one that has not been priced, not one that is
       free." Same rule, applied to the price itself. */
    serverPriced: money.total > 0.005,
    // Whether this job holds any priced line at all. Not used to change a
    // figure -- only to say WHY in the log when the guard below refuses, and
    // to tell the office whether the price fell because the material list is
    // gone or because somebody re-priced it.
    pricedLines: lines.length,
  };
}

/** One card of Good / Better / Best: this option, or a link to another. */
type QuoteOption = { label: string; total: number; current?: true; token?: string };
type OptionsRead = { options: QuoteOption[] | null; chosen: { label: string; token: string } | null };
const NO_OPTIONS: OptionsRead = { options: null, chosen: null };
type OptionRow = QuoteJob & {
  id: unknown; quote_token?: string | null; option_label?: string | null; quote_sent_at?: string | null;
  status?: string | null; phone?: string | null;
};

/**
 * This option is the one she said yes to: approved online or signed in person,
 * and not declined since (the page treats an approval later marked Declined as
 * dead -- declinedAfterYes -- so it must not hold the other options shut for
 * good). An approval the office's change withdrew (reapproval_required_at,
 * which clears quote_approved_at) still counts: that job may hold her deposit
 * and is waiting for her new yes, so the choice does not reopen under it.
 */
function optionAgreed(r: OptionRow): boolean {
  return !!(r.quote_approved_at || r.signed_at || r.reapproval_required_at) && r.status !== "DECLINED";
}

/**
 * May `r` be shown, with its link, on the page of `mine`? Every job has a
 * quote_token from the moment it is made, so without this a copy the office
 * was still pricing showed on the customer's open quote with a working link.
 * Only a quote that was SENT: the status every way of sending sets, or the
 * office's own stamp. Never a declined or finished one.
 * And only with the same phone check as the page she is on: the check is per
 * job, so a link to an option with no phone (or another one) would let whoever
 * holds this link approve there without the digits this one asks for.
 */
function optionOffered(r: OptionRow, mine: OptionRow): boolean {
  const sent = r.status === "SENT" || (r.status === "DRAFT" && !!r.quote_sent_at);
  if (!sent) return false;
  const a = phoneLast4s(r.phone).slice().sort().join(","), b = phoneLast4s(mine.phone).slice().sort().join(",");
  return a === b;
}

const optionAlreadyChosen = () =>
  json({
    code: "option_chosen",
    error: "Another option of this quote was already approved, so this one can't be. Contact your contractor to change it.",
  }, 409);

/**
 * The approval write was refused by supabase_r125_one_option_approved.sql:
 * its trigger raises SQLSTATE FF409 with the message 'option_chosen' when
 * another option of the group is already the chosen one.
 */
const refusedAsOptionChosen = (error: { code?: string; message?: string } | null | undefined) =>
  error?.code === "FF409" || /\boption_chosen\b/.test(String(error?.message ?? ""));

/**
 * GOOD / BETTER / BEST (plan item A4, supabase_r123_quote_options.sql).
 *
 * An option is a real job sharing jobs.option_group with this one, so each
 * card's figure is that job's own pageFigures total -- the figure its page
 * shows and its approval records. Listed: this company's jobs in the group,
 * not deleted, not cancelled, priced by the server, cheapest first; null
 * unless at least two remain and this job is one of them.
 *
 * `chosen`: another option was approved (online or signed in person). This
 * one then takes no approval and the page points to the chosen one; no cards.
 * Nothing here writes: the other options are not declined, so they never
 * count as lost quotes.
 *
 * Never throws, and any failure -- r123 not applied, a read refused -- is
 * "no options": the quote reads exactly as it did before options existed.
 */
async function readOptions(admin: ReturnType<typeof createClient>, job: { id: unknown; company_id: string }): Promise<OptionsRead> {
  try {
    const { data: me, error } = await admin.from("jobs").select("option_group").eq("id", job.id).maybeSingle();
    const group = (me as { option_group?: string | null } | null)?.option_group;
    if (error || !group) return NO_OPTIONS;
    const { data: rows, error: groupError } = await admin.from("jobs")
      .select(`${JOB_COLUMNS}, ${ACCEPTANCE_COLUMNS}, quote_token, option_label, quote_sent_at`)
      .eq("company_id", job.company_id).eq("option_group", group)
      .is("deleted_at", null).is("cancelled_at", null);
    if (groupError || !Array.isArray(rows)) return NO_OPTIONS;
    const all = rows as OptionRow[];
    const label = (r: OptionRow) => String(r.option_label ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const isToken = (t: unknown) => typeof t === "string" && /^[0-9a-f-]{36}$/.test(t);
    const mine = all.find((r) => r.id === job.id);
    const other = all.find((r) => r.id !== job.id && optionAgreed(r) && isToken(r.quote_token));
    if (other) return { options: null, chosen: { label: label(other), token: String(other.quote_token) } };
    if (!mine || optionAgreed(mine)) return NO_OPTIONS;
    const listed = all.filter((r) => r === mine || (isToken(r.quote_token) && optionOffered(r, mine)));
    if (listed.length < 2) return NO_OPTIONS;
    const priced = await Promise.all(listed.map(async (r) => ({ r, f: await pageFigures(admin, r) })));
    const options = priced
      .filter(({ f }) => f.ok && f.serverPriced)
      .sort((a, b) => a.f.total - b.f.total)
      .map(({ r, f }): QuoteOption => r.id === job.id
        ? { label: label(r), total: f.total, current: true }
        : { label: label(r), total: f.total, token: String(r.quote_token) });
    return options.length >= 2 && options.some((o) => o.current) ? { options, chosen: null } : NO_OPTIONS;
  } catch (e) {
    console.error("quote-view options", String((e as Error)?.message ?? e));
    return NO_OPTIONS;
  }
}

// ---------------------------------------------------------------------------
// A PRICE THAT COLLAPSED MUST NOT BECOME THE AGREED PRICE.
//
// Added 2 Oct 2026. On 1 Oct at 21:26 UTC a sync pass tombstoned every
// generated line on five of this company's jobs and re-priced them from an
// empty material list (OVERNIGHT_2026-10-01.md, the 03:00 section). On three
// of them a signature is on file for the real price and the live figure is
// labour and gates only:
//
//   signed 15,540.00  live  5,853.81   (37.7% -- her link has been opened)
//   signed 35,240.00  live 13,266.87   (37.7% -- her link has been opened)
//   signed    870.00  live    200.00   (23.0%)
//
// Those three are flagged re-approval-pending, which is exactly right -- the
// re-approval was raised on 28 Sep to collect MORE, a tax correction worth
// $1,522.22 across the three (supabase_a70_protect_exposed_quote_links.sql) --
// and quote-deposit.ts deliberately turns the anchor OFF while that flag is
// set, so the page shows the live figure. With the material list destroyed,
// the live figure is wreckage, and this function would have written it into
// jobs.accepted_total the moment she tapped Approve. Measured against the real
// rows with the real handler, not reasoned about: tests/a69-after-approval.test.mjs.
//
// So: an approval is REFUSED when the price it would record is below a figure
// this customer has already agreed to. Nothing is written, her earlier
// agreement stands untouched, and the office is told.
//
// WHICH FIGURE SHE AGREED TO: the higher of signed_contract_total (a signature
// the contractor physically holds, stamped with the price at the time) and
// accepted_total (an online approval, which this function writes). While a
// re-approval is pending, accepted_total still holds the pre-withdrawal price,
// which is the whole point -- that is the figure the withdrawal was asking her
// to revisit, not one to quietly undercut.
//
// WHY A REFUSAL IS THE SAFE DIRECTION, AND HOW HE CLEARS IT: the phone already
// takes the same position from the other side -- signatureIsStale blocks
// sending the estimate and the invoice whenever the signed total and the live
// total disagree, and the way out is to capture a new signature, which
// restamps signed_contract_total at the new price. This guard is that same rule
// on the customer's side of the link. A deliberate re-price DOWNWARD therefore
// needs a fresh signature at the new figure before she can approve it online,
// and that is a real cost -- see docs/AFTER_APPROVAL.md, which asks him whether
// he wants a tolerance band instead.
// ---------------------------------------------------------------------------

/**
 * How far below an agreed figure counts as below it.
 *
 * Fifty cents, which is NOT a tolerance band -- it is the same float-dust
 * allowance the quote_changed check a few lines down already uses, and the
 * smallest amount a card processor will take. It is deliberately the
 * STRICTEST setting: any real shortfall refuses. Nothing here invents a
 * percentage or a dollar band, because what counts as an acceptable drop in
 * price is the owner's decision and not a number to guess on his behalf.
 * docs/AFTER_APPROVAL.md asks him for it.
 */
const AGREED_PRICE_SHORTFALL_TOLERANCE = 0.5;

/**
 * THE ONE SHORTFALL THAT IS NOT A SHORTFALL: the same price under the old
 * engine's rounding.
 *
 * Until PRICING_ENGINE_VERSION 2026.10.1 the engine rounded every total UP to
 * the next ten (`Math.ceil(x/10)*10`), and the deployed office re-price still
 * does. So a job signed before that change carries a signed_contract_total up
 * to $9.99 above the exact figure its own lines come to, and the moment it is
 * re-priced on the current engine the page shows the exact one. That is not a
 * price that fell; it is the same price with the rounding taken off, and a
 * guard that refused it would refuse an honest approval on every job he signed
 * before 1 Oct.
 *
 * Measured, live: fixture job G's lines come to $7,735.45 against a signed
 * $7,740.00 -- exactly `ceil(7735.45/10)*10`. The three collapsed jobs do not
 * fit this shape and are not excused by it (5,853.81 rounds to 5,860, not to
 * 15,540).
 *
 * This is deliberately an exact test and not a tolerance band: it excuses a
 * difference ONLY when the agreed figure is precisely what the old engine
 * would have printed for the figure now on the page. No dollar amount or
 * percentage is being guessed at.
 */
const OLD_ENGINE_ROUND_UP_TO = 10;
const isOldEngineRounding = (agreed: number, recording: number) =>
  Math.abs(agreed - Math.ceil(recording / OLD_ENGINE_ROUND_UP_TO) * OLD_ENGINE_ROUND_UP_TO) <= 0.005;

/** A figure already agreed, and the shortfall against it. Null when there is none. */
type PriceShortfall = { agreed: number; recording: number; short: number };

/**
 * The figure this customer has already agreed to, if the price now on the page
 * is below it. Null means there is nothing to protect (no signature and no
 * earlier approval) or the price has not fallen.
 *
 * A non-finite or absent column reads as nothing agreed, which turns the guard
 * OFF rather than refusing every quote: a database without the column (the
 * no-acceptance read above) must behave exactly as this function did before.
 */
/**
 * The figure this customer has already agreed to, or 0 if there is none.
 *
 * The higher of a signature the contractor physically holds
 * (signed_contract_total, stamped with the price at the time) and an online
 * approval (accepted_total). Pulled out of priceShortfall on 20 Nov 2026
 * because the unpriced-approval guard needs the SAME answer, and two copies of
 * "what did she agree to" is the shape this project keeps getting wrong.
 */
function agreedPrice(job: QuoteJob): number {
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  return Math.max(num(job.signed_contract_total), num(job.accepted_total));
}

function priceShortfall(job: QuoteJob, recording: number): PriceShortfall | null {
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const agreed = agreedPrice(job);
  if (!(agreed > 0.005) || !Number.isFinite(recording)) return null;
  if (isOldEngineRounding(agreed, recording)) return null;
  const short = roundToCents(agreed - recording);
  return short > AGREED_PRICE_SHORTFALL_TOLERANCE ? { agreed, recording, short } : null;
}

/**
 * One notification to each of these phones, through Firebase's v1 API: a short-lived OAuth token minted
 * from the service account, then one message per phone. This is the code the "Quote approved" push has
 * always run, moved here unchanged so the alarm below can use the same one; it throws when no token can
 * be had, and one phone failing never stops the others.
 */
async function fcmNotify(
  // deno-lint-ignore no-explicit-any
  sa: any,
  toks: Array<{ token: string }>,
  title: string,
  body: string,
) {
  const jwtHeader = btoa(JSON.stringify({ alg: "RS256", typ: "JWT" }))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const now = Math.floor(Date.now() / 1000);
  const claims = btoa(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const keyDer = atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, ""));
  const keyBytes = new Uint8Array([...keyDer].map((c) => c.charCodeAt(0)));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key,
    new TextEncoder().encode(jwtHeader + "." + claims));
  const jwt = jwtHeader + "." + claims + "." +
    btoa(String.fromCharCode(...new Uint8Array(sig)))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const tokRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt,
    }),
  });
  const accessTok = (await tokRes.json()).access_token;
  if (accessTok) {
    await Promise.all(toks.map((t: { token: string }) =>
      fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessTok}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: t.token,
            /* A DATA MESSAGE, and HIGH priority, for the reasons
               quote-approval-email/office-push.ts sets out at length and
               FenceFlowMessagingService states from the other side: a
               notification message does NOT call onMessageReceived while the
               app is backgrounded, so the app never draws it on the channel the
               owner configured, never decides how it looks, and never calls
               autoSync.requestSync() -- and with no
               default_notification_channel_id in the manifest the SDK puts it
               on a channel it invented.

               This was the seventh and last sender in the repo still sending
               the notification shape, and it is the one a CUSTOMER triggers:
               somebody has just agreed to pay. A backgrounded phone -- which is
               nearly every phone, nearly always -- is exactly the case it has to
               work in.

               priority HIGH because the five working senders all set it and this
               never did: without it Doze can hold a data message until the phone
               is next woken, which for an alert about a price being agreed is
               indistinguishable from not sending it. */
            data: { title, body },
            android: { priority: "HIGH" },
          },
        }),
      }).catch(() => null)
    ));
  }
}

/**
 * The contract email could not even be asked for -- the sender is not deployed, its secret does not
 * match, or it did not answer -- so the sender could not tell the office itself. Push the phones that may
 * see the price (the email carries it), in words that match what is known. Only ever reached with the
 * trigger secret set, i.e. when the sender really was tried. Never throws.
 */
async function alarmOffice(
  admin: ReturnType<typeof createClient>,
  job: { company_id: string; customer_name?: string | null },
  mayHaveGone: boolean,
  // Another thing worth waking the money phones for, in its own words. The
  // audience, the "never throws" promise and the no-service-account early
  // return are all identical, so the price guard above borrows this rather
  // than growing a second copy of them. Absent means the contract-email
  // wording below, exactly as before.
  override?: { title: string; body: string },
) {
  try {
    const sa = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "null");
    if (!sa) return;
    const toks = await moneyDevices(admin, job.company_id);
    if (!toks.length) return;
    if (override) {
      await fcmNotify(sa, toks, override.title, override.body);
      return;
    }
    const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
    await fcmNotify(
      sa,
      toks,
      mayHaveGone ? "Contract email: could not confirm" : "Contract email NOT sent",
      mayHaveGone
        ? `${who} approved the quote. FenceFlowApp could not confirm the contract email went out: the email service did not answer. Check Sent in company email before sending it again.`
        : `${who} approved the quote, but the contract email was not sent: the email service could not be reached. Send it yourself, or ask them to download a copy from their quote link.`,
    );
  } catch (_e) { /* the approval stands, and the failure is already on the record */ }
}

/**
 * What the page may be told about the contract email, and ONLY this:
 *   sent       the mail provider accepted it (to is the address, masked)
 *   pending    it is still going, or may have gone: do not say it was sent, do not say it failed
 *   no_address there is no usable email address on the job
 *   not_sent   it was not sent
 * Never an error to the customer: her approval has landed whatever this says, and a page that
 * told her the email failed in a way that read as "the approval failed" would make her approve twice.
 */
type ContractEmail = { state: "sent" | "pending" | "no_address" | "not_sent"; to?: string };

/** Longest the approval waits for the email. Past it the answer is "pending" and the email carries on. */
const CONTRACT_EMAIL_WAIT_MS = 8000;

/**
 * Asks quote-approval-email to send the customer their contract, now that the approval has landed.
 *
 * This function does not send mail and holds no mail credential: the sender is its own function, behind
 * the NOTIFY_TRIGGER_SECRET door, and builds every word from the database. What is passed is the job and
 * the customer's language, nothing else -- the recipient, the figures and the deposit are not the request's.
 *
 * Never throws and never touches the approval. The other side CLAIMS before it sends (one row per
 * contract, unique), so the one repeat made after a network failure or a server error cannot send twice.
 * Whatever verdict the sender reaches (sent, failed, no address, unconfirmed...) it records itself and, when
 * it is not "sent", pushes the office about. What only this function can know is that the sender could not
 * be asked, or gave no verdict: then nobody else will say so, and this function does -- on the same table
 * where the sender is known not to have run, and by push (alarmOffice) in every such case.
 */
async function emailTheContract(
  admin: ReturnType<typeof createClient>,
  job: { id: string; sync_id: string; company_id: string; customer_name?: string | null },
  lang: unknown,
  acceptLanguage: string | null,
  approvedAt: string,
  // A change order she signed from the link: the sender sends her copy of THAT
  // order instead of the contract (approvedAt is then the order's signed_at).
  // Everything else below is the same, its words named for what it is.
  changeOrderId?: string,
): Promise<ContractEmail> {
  const what = changeOrderId ? "change order email" : "contract email";
  const seed = changeOrderId ? `co:${changeOrderId}:` : "";
  const alarm = (mayHaveGone: boolean) => {
    if (!changeOrderId) return alarmOffice(admin, job, mayHaveGone);
    const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
    return alarmOffice(admin, job, mayHaveGone, mayHaveGone
      ? { title: "Change order email: could not confirm",
        body: `${who} signed a change order. FenceFlowApp could not confirm their copy by email went out: the email service did not answer. Check Sent in company email before sending it again.` }
      : { title: "Change order email NOT sent",
        body: `${who} signed a change order, but their copy by email was not sent: the email service could not be reached. Send it yourself, or ask them to download a copy from their quote link.` });
  };
  // The sender was never called, so nothing was sent: write that down, where the office reads it.
  const recordNotCalled = async (code: string, reason: string) => {
    try {
      const digest = new Uint8Array(await crypto.subtle.digest(
        "SHA-256", new TextEncoder().encode(`unreached:${seed}${job.sync_id}:${approvedAt}`)));
      const key = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
      // THE ERROR IS A RETURN VALUE, NOT AN EXCEPTION. PostgREST hands back
      // { error } and throws nothing, so the catch below cannot fire on a
      // refused insert: the row would simply not appear, silently.
      //
      // Written while chasing "no contract email has ever been sent". Worth
      // recording what that actually turned out to be, because the next person
      // will chase it too -- and because the answer was that it mostly works.
      //
      // Of the six approvals on record, four predate quote-approval-email's
      // deployment (2026-10-02 17:17 UTC) and had no function to call. Of the
      // two after it, the 3 October one has no email address on the job, and
      // the sender DID run for it and wrote state 'no_address' -- the correct
      // verdict, and the only row in quote_approval_emails. The 2 October one
      // carries a signature file stamped 22 August, six weeks before its
      // quote_approved_at, so it is unlikely to be a fresh approval through
      // this path at all.
      //
      // So: one row, one correct verdict, and nothing yet that should have
      // produced a sent email and did not. The quiet was chronology and a
      // missing address, NOT a swallowed error.
      //
      // The check stays regardless, because the fog it removes is real: had the
      // insert been refused, there would have been no row and no log, and that
      // is indistinguishable from a feature nobody used.
      const { error } = await admin.from("quote_approval_emails").insert({
        company_id: job.company_id, job_sync_id: job.sync_id, contract_key: key, state: "failed",
        reason_code: code, reason, settled_at: new Date().toISOString(),
      });
      if (error) {
        console.error(
          `quote-view: could not record that the ${what} was not sent --`,
          error.code ?? "", error.message ?? String(error),
        );
      }
    } catch (e) {
      console.error(`quote-view: could not record that the ${what} was not sent`, String((e as Error)?.message ?? e));
    }
  };

  /* An approval that reached the sender but whose answer we never saw.
     Without this, the slow path leaves NOTHING behind: quote-view gives up
     waiting, returns "pending", and if the detached call is then cut off with
     the function instance there is no row, no log and no way to tell the
     attempt from an approval that never tried. One row saying "we asked and
     did not hear back" is the difference between a mystery and a lead. */
  const recordPending = async () => {
    try {
      const digest = new Uint8Array(await crypto.subtle.digest(
        "SHA-256", new TextEncoder().encode(`pending:${seed}${job.sync_id}:${approvedAt}`)));
      const key = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
      // 'unconfirmed', NOT 'sending'. This row can never be settled by anyone:
      // the sender claims the ledger under contractKey(facts) -- a hash of the
      // address, total, deposit and scope -- and this key is deliberately a
      // DIFFERENT one, because colliding with the sender's key could overwrite
      // or block the real verdict, which would be far worse than a stray note.
      //
      // So a 'sending' row here would sit claiming an email was in flight for
      // ever, with nothing in the system able to resolve it. 'unconfirmed' is
      // what quote-view actually knows -- it asked and did not hear back -- and
      // it is terminal, which is honest: this row is a note about THIS page's
      // attempt, not a claim on the contract.
      //
      // settled_at is set for the same reason: the question is closed as far as
      // this function is concerned, whatever the detached call went on to do.
      const { error } = await admin.from("quote_approval_emails").insert({
        company_id: job.company_id, job_sync_id: job.sync_id, contract_key: key,
        state: "unconfirmed", reason_code: "sender_did_not_answer",
        reason: "The sender was called and had not answered by the time the page replied. It may still have sent: look for a second row for this job carrying the sender's own verdict.",
        settled_at: new Date().toISOString(),
      });
      if (error && error.code !== "23505") {
        console.error(`quote-view: could not record the pending ${what} --`,
          error.code ?? "", error.message ?? String(error));
      }
    } catch (e) {
      console.error(`quote-view: could not record the pending ${what}`, String((e as Error)?.message ?? e));
    }
  };
  try {
    const secret = (Deno.env.get("NOTIFY_TRIGGER_SECRET") ?? "").trim();
    const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
    if (!secret || !base) {
      console.error(`quote-view: the ${what} was NOT sent -- NOTIFY_TRIGGER_SECRET or SUPABASE_URL is not set on this function`);
      await recordNotCalled("sender_not_configured", `${changeOrderId ? "Change order" : "Contract"} emails are not switched on for this server (the trigger secret is not set), so nothing was sent.`);
      return { state: "not_sent" };
    }
    const payload = JSON.stringify({
      job_id: job.id,
      ...(changeOrderId ? { change_order_id: changeOrderId } : {}),
      lang: typeof lang === "string" ? lang.slice(0, 8) : undefined,
      accept_language: (acceptLanguage ?? "").slice(0, 200),
    });
    const attempt = async (): Promise<{ status: number; answer: Record<string, unknown> } | null> => {
      try {
        const res = await fetch(`${base}/functions/v1/quote-approval-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-fenceflow-trigger": secret },
          body: payload,
        });
        return { status: res.status, answer: await res.json().catch(() => ({})) };
      } catch (_e) {
        return null;
      }
    };
    const call = (async () => {
      let r = await attempt();
      if (!r || r.status >= 500) r = await attempt();
      return r;
    })();
    // The runtime keeps the call alive after the answer goes out, so a slow send is not cut off with it.
    try {
      // deno-lint-ignore no-explicit-any
      (globalThis as any).EdgeRuntime?.waitUntil?.(call);
    } catch (_e) { /* no such runtime */ }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => { timer = setTimeout(() => resolve("late"), CONTRACT_EMAIL_WAIT_MS); });
    const r = await Promise.race([call, late]);
    clearTimeout(timer);
    if (r === "late") {
      // Written BEFORE returning, while this instance is certainly alive. The
      // detached call may still succeed and overwrite this with a real verdict;
      // if it does not, this row is the only evidence the attempt happened.
      await recordPending();
      return { state: "pending" };
    }
    // From here on, the sender either answered or did not. When it answered with a verdict (sent, failed,
    // no address...) it has already recorded it and told the office. When it could not be asked, or its
    // answer is not one, nobody else will -- so this function does, on the record and by push.
    if (!r) {
      console.error(`quote-view: could not reach quote-approval-email; the ${what} may not have been sent`);
      await alarm(true);
      return { state: "not_sent" };
    }
    if (r.status !== 200) {
      console.error(`quote-view: quote-approval-email answered ${r.status}; the ${what} may not have been sent`);
      // A refusal (the secret does not match, no such function, not configured) means it never ran, so
      // nothing was sent. A server error is unknown -- it may have run -- so no verdict is written for it.
      const neverRan = (r.status >= 400 && r.status < 500) || r.status === 503;
      if (neverRan) {
        await recordNotCalled("sender_unavailable", `The ${what} function could not be called (not deployed, or its secret does not match), so nothing was sent.`);
      }
      await alarm(!neverRan);
      return { state: "not_sent" };
    }
    const state = String(r.answer?.state ?? "");
    if (state === "sent") return { state: "sent", to: String(r.answer?.to ?? "") };
    if (state === "unconfirmed" || state === "sending") return { state: "pending" };
    if (state === "no_address") return { state: "no_address" };
    if (["failed", "not_priced", "skipped"].includes(state)) return { state: "not_sent" };
    // 200 with no verdict at all: nothing was recorded and nothing is known.
    console.error("quote-view: quote-approval-email answered 200 with no usable verdict");
    await alarm(true);
    return { state: "not_sent" };
  } catch (e) {
    console.error(`quote-view: ${what}`, String((e as Error)?.message ?? e));
    return { state: "not_sent" };
  }
}

/**
 * How long this quote is good for: quoteExpiryOf in _shared/quote-deposit.ts.
 * Its own read, so a database without the column yet answers "no expiry" and
 * nothing else on the page changes. null means the read failed for some other
 * reason: the page then shows no date, and an approval asks her to try again.
 */
async function readQuoteExpiry(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
): Promise<QuoteExpiry | null> {
  const { data, error } = await admin.from("jobs")
    .select("quote_sent_at, quote_last_sent_at").eq("id", job.id).maybeSingle();
  if (error) {
    if (/quote_last_sent_at/.test(String(error.message ?? ""))) return NO_EXPIRY;
    console.error("quote-view expiry", error.message);
    return null;
  }
  return quoteExpiryOf(job, data, Date.now());
}

// ---------------------------------------------------------------------------
// A CUSTOMER ASKS TO CANCEL (supabase_r84_customer_asks_to_cancel.sql).
//
// The owner's call, 12 Dec 2026: the customer can cancel it themselves. So the
// job is cancelled at once when the last four digits of their phone were checked
// and digging has not started, and the office is told. Otherwise the request
// waits for the office: with no phone to check, a forwarded link must not be able
// to stop a crew, and once digging has started only the office knows what work is
// owed. The office can bring the job back (supabase_r89).
// ---------------------------------------------------------------------------
const MAX_CANCEL_REASON_CHARS = 500;

/** Only a job somebody agreed to and that is not over. */
const canAskToCancel = (job: Record<string, unknown>) =>
  !job.cancelled_at && !["COMPLETED", "DECLINED"].includes(String(job.status)) &&
  !!(job.quote_approved_at || job.signed_at || job.reapproval_required_at);

const hasPhoneToCheck = (job: Record<string, unknown>) => String(job.phone ?? "").replace(/\D/g, "").length >= 4;
/** production_stage before anybody digs. */
const NOT_STARTED = "production_stage.is.null,production_stage.eq.MATERIALS";

/** Whether asking would cancel the job now. Any doubt is no: the office decides. */
async function cancelsAtOnce(admin: ReturnType<typeof createClient>, job: { id: string; phone?: unknown }): Promise<boolean> {
  if (!hasPhoneToCheck(job)) return false;
  try {
    const { data, error } = await admin.from("jobs").select("production_stage").eq("id", job.id).maybeSingle();
    if (error || !data) return false;
    const stage = (data as { production_stage?: string | null }).production_stage ?? null;
    return stage === null || stage === "MATERIALS";
  } catch (_e) {
    return false;
  }
}

/**
 * Whether a request is waiting: { askedAt } with null for none. null altogether
 * when it could not be read, which includes a database without r84: the page
 * then offers nothing.
 */
async function readCancelRequest(
  admin: ReturnType<typeof createClient>,
  job: { company_id: string; sync_id: string },
): Promise<{ askedAt: string | null } | null> {
  try {
    const { data, error } = await admin.from("job_cancel_requests").select("asked_at")
      .eq("company_id", job.company_id).eq("job_sync_id", job.sync_id)
      .is("resolved_at", null).maybeSingle();
    if (error) {
      if (!["PGRST205", "42P01"].includes(String(error.code ?? ""))) console.error("quote-view cancel request", error.message);
      return null;
    }
    return { askedAt: (data as { asked_at?: string } | null)?.asked_at ?? null };
  } catch (e) {
    console.error("quote-view cancel request", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * The answers the phone check takes for what is typed in a job's phone box:
 * the last four digits of each phone number in it.
 *
 * The box often holds more than a number: an extension ("555-010-4567 ext 12")
 * or two numbers ("555-010-4567 555-010-9999"). Taking the last four of every
 * digit in the box asked the first customer for "6712", which is nobody's
 * number: she typed 4567, was refused, and was locked out on the fifth try, so
 * she could not approve, decline, cancel or sign from her link. An extension
 * is never an answer; with two numbers either one's last four is.
 *
 * A box whose digits do not read as a phone number (under seven, or a long run
 * in no shape known here) keeps the old rule, the last four of all its digits,
 * so no job that could be checked before goes unchecked or cannot be passed.
 * Whether there is a phone to check at all is still decided by the callers
 * (four digits or more), not here.
 */
function phoneLast4s(text: unknown): string[] {
  // A phone's keyboard or a pasted number can hold a typographic dash.
  const box = String(text ?? "").replace(/[‐-―−]/g, "-");
  const only = (s: string) => s.replace(/\D/g, "");
  const found: string[] = [];
  for (const run of box.match(/\+?\(?\d[\d\s().-]{5,}\d/g) ?? []) {
    const n = only(run).length;
    if (n < 7) continue;
    // One number: seven or ten digits, eleven with the 1 in front, or one
    // written with another country's code.
    const whole = n === 7 || n === 10 || (n === 11 && /^\+?\(?1/.test(run));
    if (whole || /^\+(?!1)/.test(run)) { found.push(only(run).slice(-4)); continue; }
    // Several in one run (only spaces or dashes between them), or a number
    // with its extension ("555-4567 12" is nine digits, "555-010-4567 2"
    // eleven): read from the start as North American numbers, or else as
    // local ones. A few digits left over at the end are an extension; a run
    // that does not read that way keeps the old rule.
    const split = (one: RegExp): string[] | null => {
      const parts: string[] = [];
      let at = 0;
      for (;;) {
        one.lastIndex = at;
        const m = one.exec(run);
        if (!m) break;
        parts.push(m[0]);
        at = one.lastIndex;
        while (at < run.length && /[\s().-]/.test(run[at])) at++;
      }
      return parts.length && only(run.slice(at)).length < 7 ? parts : null;
    };
    const parts = split(/(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?!\d)/y) ??
      split(/\d{3}[\s.-]*\d{4}(?!\d)/y) ?? [run];
    for (const p of parts) found.push(only(p).slice(-4));
  }
  const all = only(box);
  if (!found.length && all.length >= 4) found.push(all.slice(-4));
  return [...new Set(found)];
}

/**
 * Spend one of the phone check's tries (quote_phone_try). "ok": a try was
 * spent and the digits may be compared; "locked": inside a lockout, or this try
 * started one; "refused": anything else, an error included (a counter that did
 * not record the try must not hand out a free guess). r124 makes each lockout
 * longer than the last and answers LOCKED_ALERT, once, on the try that starts
 * the second (eight wrong answers since the last right one): the money phones
 * are told, because only the office can ring the customer and ask.
 */
async function spendPhoneTry(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
): Promise<"ok" | "locked" | "refused"> {
  const gate = await admin.rpc("quote_phone_try", { jid: job.id });
  if (!gate.error && gate.data === "OK") return "ok";
  if (!gate.error && gate.data === "LOCKED_ALERT") {
    const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
    await alarmOffice(admin, job as { company_id: string; customer_name?: string | null }, false, {
      title: "Wrong phone digits on a quote link",
      body: `The quote link for ${who} has had 8 wrong answers to its phone check in a row. ` +
        `It is locked for an hour now, and longer after each further miss. If it was not them, ` +
        `the link may have been passed on: ring them before anything is signed.`,
    });
    return "locked";
  }
  // r126: each lockout of a whole day (the 25th wrong answer, and every fifth
  // after it: also the one that locks the link again after the office cleared
  // it). Told with the way out: only the office can lift it, after ringing
  // the customer. No count in the words: it is 25 the first time, more later.
  if (!gate.error && gate.data === "LOCKED_DAY") {
    const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
    await alarmOffice(admin, job as { company_id: string; customer_name?: string | null }, false, {
      title: "Quote link locked for a day",
      body: `The quote link for ${who} is now locked for 24 hours after repeated wrong answers to its phone check. ` +
        `Ring them: if it was them, an owner or manager can clear the lock on the job's Quote panel in the office.`,
    });
    return "locked";
  }
  return gate.data === "LOCKED" ? "locked" : "refused";
}

/**
 * The last four digits of the phone on the job, checked exactly as an approval
 * checks them and counted against the same five tries. null when they match or
 * when the job has no phone to check; otherwise the refusal to send.
 */
async function refusedByPhone(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
  phone4: unknown,
): Promise<Response | null> {
  const digits = String(job.phone ?? "").replace(/\D/g, "");
  if (digits.length < 4) return null;
  const locked = () => json({ error: "Too many attempts. Try again in a few minutes." }, 429);
  const wrong = () => json({ code: "phone_mismatch", error: "Those last four digits don't match our records." }, 400);
  if (job.quote_phone_locked_until && Date.parse(String(job.quote_phone_locked_until)) > Date.now()) return locked();
  const gate = await spendPhoneTry(admin, job);
  if (gate !== "ok") return gate === "locked" ? locked() : wrong();
  const typed = String(phone4 ?? "").replace(/\D/g, "");
  if (typed.length !== 4 || !phoneLast4s(job.phone).includes(typed)) return wrong();
  await admin.rpc("quote_phone_clear", { jid: job.id });
  return null;
}

/**
 * Ask create-payment-link to close the links already sent for this job: one in
 * an email stays payable, though this page and that function both refuse money
 * while the request waits. Not waited for, because each link is several calls to
 * Stripe or Square. One that stays open is tried again by the hourly step in
 * attention-sweep.yml, so a failure here is only logged.
 */
function closeLinksAlreadySent(token: string): void {
  const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  if (!base) return;
  const call = fetch(`${base}/functions/v1/create-payment-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quoteToken: token, closeOpenLinks: true }),
  }).then(
    (res) => { if (!res.ok) console.error("quote-view close links", res.status); },
    (e) => console.error("quote-view close links", String((e as Error)?.message ?? e)),
  );
  // Keeps the call alive after the customer has their answer.
  try {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(call);
  } catch (_e) { /* no such runtime */ }
}

/**
 * She said yes to one option: the links in the other options' letters would
 * still take a deposit for a fence she did not choose. Never throws; the hourly
 * step looks again.
 */
async function closeLinksOfOtherOptions(admin: ReturnType<typeof createClient>, job: { id: unknown; company_id: string }): Promise<void> {
  try {
    const { data: me, error } = await admin.from("jobs").select("option_group").eq("id", job.id).maybeSingle();
    const group = (me as { option_group?: string | null } | null)?.option_group;
    if (error || !group) return;
    const { data: rows } = await admin.from("jobs").select("id, quote_token")
      .eq("company_id", job.company_id).eq("option_group", group)
      .is("deleted_at", null).is("cancelled_at", null);
    for (const r of (rows ?? []) as { id: unknown; quote_token: unknown }[]) {
      if (r.id !== job.id && r.quote_token) closeLinksAlreadySent(String(r.quote_token));
    }
  } catch (e) {
    console.error("quote-view other options' links", String((e as Error)?.message ?? e));
  }
}

async function askToCancel(
  admin: ReturnType<typeof createClient>,
  // deno-lint-ignore no-explicit-any
  job: any,
  body: Record<string, unknown>,
  token: string,
): Promise<Response> {
  const notSaved = () =>
    json({ error: "We could not send your request just now. Please try again, or call your contractor." }, 500);
  // The page shows its cancelled notice for this code, whoever cancelled.
  if (job.cancelled_at) return json({ code: "job_cancelled", error: "This job is already cancelled." }, 409);
  if (!canAskToCancel(job)) {
    return json({ code: "cannot_ask_to_cancel", error: "This job can't be cancelled from here. Contact your contractor." }, 409);
  }
  // Before the phone check, so a repeat never spends one of the tries.
  const waiting = await readCancelRequest(admin, job);
  if (!waiting) return notSaved();
  if (waiting.askedAt) return json({ ok: true, askedAt: waiting.askedAt });

  const refusal = await refusedByPhone(admin, job, body.phone4);
  if (refusal) return refusal;

  const reason = String(body.reason ?? "").replace(INVISIBLE_CHARS, "").trim().slice(0, MAX_CANCEL_REASON_CHARS);
  const askedAt = new Date().toISOString();
  const { error } = await admin.from("job_cancel_requests").insert({
    company_id: job.company_id, job_sync_id: job.sync_id, asked_at: askedAt, reason: reason || null,
    phone_checked: hasPhoneToCheck(job),
  });
  // 23505: a second tab or a double tap got there first. That one told the office.
  if (error?.code === "23505") {
    return json({ ok: true, askedAt: (await readCancelRequest(admin, job))?.askedAt ?? askedAt });
  }
  if (error) {
    console.error("quote-view cancel request", error.message);
    return notSaved();
  }
  // The request first: it fixes the day the cancellation counts from, and if the
  // next write fails it is still there for the office. The conditions are in the
  // write itself, so a crew that starts digging meanwhile wins.
  let cancelledAt: string | null = null;
  if (hasPhoneToCheck(job)) {
    const { data: gone, error: goneError } = await admin.from("jobs")
      .update({ cancelled_at: askedAt, cancelled_by: null, cancellation_reason: reason || null,
        cancellation_code: "CUSTOMER_ONLINE" })
      .eq("id", job.id).eq("status", job.status).is("cancelled_at", null).or(NOT_STARTED).select("id");
    if (goneError) console.error("quote-view cancel", goneError.message);
    else if ((gone ?? []).length) {
      cancelledAt = askedAt;
      const { error: noteError } = await admin.from("job_cancel_requests").update({ cancelled_job: true })
        .eq("company_id", job.company_id).eq("job_sync_id", job.sync_id).is("resolved_at", null);
      if (noteError) console.error("quote-view cancel note", noteError.message);
    }
  }
  // After both writes: create-payment-link looks for them itself.
  closeLinksAlreadySent(token);
  const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
  if (cancelledAt) {
    await alarmOffice(admin, job, false, {
      title: "A customer cancelled their job",
      body: `${who} cancelled their job from the quote page.` +
        `${reason ? ` They wrote: "${reason.replace(/\s+/g, " ").slice(0, 120)}".` : ""} ` +
        "Stop any material order, and open the job to see what is kept and what to refund.",
    });
    return json({ ok: true, askedAt, cancelledAt });
  }
  await alarmOffice(admin, job, false, {
    title: "A customer wants to cancel",
    body: `${who} asked to cancel their job from the quote page.` +
      `${reason ? ` They wrote: "${reason.replace(/\s+/g, " ").slice(0, 120)}".` : ""} ` +
      "It is not cancelled yet: open the job in the office to confirm it, and hold any material order.",
  });
  return json({ ok: true, askedAt });
}

// ---------------------------------------------------------------------------
// A CUSTOMER SAYS NO (supabase_r87_customer_says_no_to_a_quote.sql).
//
// Only to a quote nobody agreed to; after that it is a request to cancel. There
// is nothing to confirm, so the job becomes DECLINED at once, which also stops
// the follow-up emails. Approving later still works and takes it back.
//
// Money counts as agreeing, as it does for the expiry: the page says a no "costs
// nothing", which is not its to promise while the company holds a payment.
// ---------------------------------------------------------------------------
const neverAgreed = (job: Record<string, unknown>) =>
  !(Number(job.amount_paid ?? 0) - Number(job.refunded_amount ?? 0) > 0.005) &&
  !job.cancelled_at && !job.quote_approved_at && !job.signed_at && !job.reapproval_required_at &&
  ["DRAFT", "SENT", "DECLINED"].includes(String(job.status));

/**
 * { declinedAt } with null when the customer may say no, their date when they
 * have, and null altogether when there is nothing to offer: no table yet, a
 * failed read, or a job the OFFICE marked declined, which is not the customer's
 * answer and must not be shown to them as one.
 */
async function readDecline(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
): Promise<{ declinedAt: string | null } | null> {
  if (!neverAgreed(job)) return null;
  try {
    const { data, error } = await admin.from("quote_declines").select("declined_at")
      .eq("company_id", job.company_id).eq("job_sync_id", job.sync_id).maybeSingle();
    if (error) {
      if (!["PGRST205", "42P01"].includes(String(error.code ?? ""))) console.error("quote-view decline", error.message);
      return null;
    }
    // A date left from before the quote was sent again is not today's answer.
    if (job.status !== "DECLINED") return { declinedAt: null };
    const at = (data as { declined_at?: string } | null)?.declined_at;
    return at ? { declinedAt: at } : null;
  } catch (e) {
    console.error("quote-view decline", String((e as Error)?.message ?? e));
    return null;
  }
}

/**
 * The language the page was read in (`?lang=`, which quote.html sends), so the
 * automatic follow-ups before any approval go out in it (send-follow-ups'
 * customerLang). One row per job, the last language read. Only en / es / fr;
 * anything else, no table yet (r130 not run) or a failed write leaves the page's
 * answer exactly as it was: this never throws and never refuses.
 */
async function rememberReaderLang(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
  raw: string | null,
): Promise<void> {
  const lang = String(raw ?? "").trim().slice(0, 2).toLowerCase();
  if (lang !== "en" && lang !== "es" && lang !== "fr") return;
  try {
    const { error } = await admin.from("quote_view_langs").upsert(
      { company_id: job.company_id, job_sync_id: job.sync_id, lang, seen_at: new Date().toISOString() },
      { onConflict: "company_id,job_sync_id" },
    );
    if (error && !["PGRST205", "42P01"].includes(String(error.code ?? ""))) {
      console.error("quote-view reader language", error.message);
    }
  } catch (e) {
    console.error("quote-view reader language", String((e as Error)?.message ?? e));
  }
}

async function declineQuote(
  admin: ReturnType<typeof createClient>,
  // deno-lint-ignore no-explicit-any
  job: any,
  body: Record<string, unknown>,
  token: string,
): Promise<Response> {
  const notSaved = () =>
    json({ error: "We could not send your answer just now. Please try again, or call your contractor." }, 500);
  const notHere = () =>
    json({ code: "cannot_decline", error: "This quote can't be declined from here. Contact your contractor." }, 409);
  if (job.cancelled_at) return json({ code: "job_cancelled", error: "This job is already cancelled." }, 409);
  if (!neverAgreed(job)) return notHere();
  // Before the phone check, so a repeat never spends one of the tries.
  const before = await readDecline(admin, job);
  if (before?.declinedAt) return json({ ok: true, declinedAt: before.declinedAt });
  if (!before) return job.status === "DECLINED" ? notHere() : notSaved();

  const refusal = await refusedByPhone(admin, job, body.phone4);
  if (refusal) return refusal;

  const reason = String(body.reason ?? "").replace(INVISIBLE_CHARS, "").trim().slice(0, MAX_CANCEL_REASON_CHARS);
  const declinedAt = new Date().toISOString();
  // The reason first: it counts for nothing until the job says DECLINED, so a
  // failure between the two leaves the quote open and she can try again.
  const { error } = await admin.from("quote_declines").upsert({
    company_id: job.company_id, job_sync_id: job.sync_id, declined_at: declinedAt, reason: reason || null,
    phone_checked: String(job.phone ?? "").replace(/\D/g, "").length >= 4,
  }, { onConflict: "company_id,job_sync_id" });
  if (error) {
    console.error("quote-view decline", error.message);
    return notSaved();
  }
  // Only the quote as it was read: not one approved, signed, cancelled or
  // moved on in the meantime.
  const { data: written, error: writeError } = await admin.from("jobs").update({ status: "DECLINED" })
    .eq("id", job.id).eq("status", job.status)
    .is("quote_approved_at", null).is("signed_at", null).is("cancelled_at", null).select("id");
  if (writeError) {
    console.error("quote-view decline", writeError.message);
    return notSaved();
  }
  if (!(written ?? []).length) {
    // A second tab that said the same thing first, or the job moved on.
    const { data: now } = await admin.from("jobs").select("status").eq("id", job.id).maybeSingle();
    return now?.status === "DECLINED" ? json({ ok: true, declinedAt }) : notHere();
  }
  // After the write: create-payment-link looks for the status itself.
  closeLinksAlreadySent(token);
  const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
  await alarmOffice(admin, job, false, {
    title: "A customer said no to a quote",
    body: `${who} declined the quote from their quote page.` +
      `${reason ? ` They wrote: "${reason.replace(/\s+/g, " ").slice(0, 120)}".` : ""} ` +
      "The job is now marked Declined. They can still approve it if they change their mind.",
  });
  return json({ ok: true, declinedAt });
}

// ---------------------------------------------------------------------------
// A CUSTOMER SIGNS A CHANGE ORDER FROM THEIR LINK.
//
// Until now only the phone could take the signature, so extra work agreed by
// phone call waited for somebody to drive out with it. The rules are the
// office's (website/js/lib/change-orders.mjs): orders count only once signed
// and only on top of an accepted price, so they are offered only while one
// stands. The row's own columns are written (signed_at, and the drawing under
// <company>/<job>/change-order/, the one folder a phone accepts as an order's
// signature), so every phone, the office and the bill read it as they read one
// signed on a phone. No SQL.
//
// The service role passes every trigger on change_orders, so this checks what
// crew_push_change_orders checks: the terms she signs are the terms she was
// shown, and a signature is never written over another.
// ---------------------------------------------------------------------------
const ORDER_FOR_CUSTOMER_COLUMNS =
  "id, description, additional_feet, additional_cost, signed_at, in_accepted_total, deleted_at, created_at, " +
  "signature_storage_path";

/** Whether this job's customer may sign extra work now. */
const customerMaySignOrders = (job: Record<string, unknown>) =>
  !job.cancelled_at && job.status !== "DECLINED" && job.accepted_total != null &&
  !job.reapproval_required_at && !!(job.quote_approved_at || job.signed_at);

type OrderRow = {
  id: string; description: string | null; additional_feet: number | null; additional_cost: number | null;
  signed_at: string | null; in_accepted_total: boolean | null; deleted_at: string | null; created_at?: string | null;
  signature_storage_path?: string | null;
};
/* Only a priced order is offered. A crew phone's order arrives at $0
   (crew_push_change_orders never writes money), and once signed its terms are
   frozen: signed at $0, the work could never be charged. The office's own rule
   is a charge above zero (orderTerms, jobCoNeedCharge). */
const hasCharge = (o: OrderRow) => (Number(o.additional_cost) || 0) > 0.005;
const orderOut = (o: OrderRow) => ({
  id: o.id,
  description: String(o.description ?? ""),
  feet: Number(o.additional_feet) || 0,
  // The charge only. material_cost is the contractor's working, like the lines.
  cost: Number(o.additional_cost) || 0,
});

/**
 * { open, signed } for the page, or null when there is nothing to offer or the
 * read failed (the total above already holds every signed order either way).
 * open: not signed, not removed, not inside the accepted price. signed: the
 * extra work signed on top of it, with the date.
 */
async function readOrdersForCustomer(
  admin: ReturnType<typeof createClient>,
  job: Record<string, unknown>,
): Promise<{ open: ReturnType<typeof orderOut>[]; signed: (ReturnType<typeof orderOut> & { signedAt: string })[] } | null> {
  if (!customerMaySignOrders(job)) return null;
  try {
    const { data, error } = await admin.from("change_orders").select(ORDER_FOR_CUSTOMER_COLUMNS)
      .eq("company_id", job.company_id).eq("job_sync_id", job.sync_id).is("deleted_at", null)
      .order("created_at");
    if (error) {
      console.error("quote-view change orders", error.message);
      return null;
    }
    const rows = ((data ?? []) as OrderRow[]).filter((o) => !o.deleted_at && !o.in_accepted_total);
    const open = rows.filter((o) => !o.signed_at && hasCharge(o)).map(orderOut);
    const signed = rows.filter((o) => !!o.signed_at).map((o) => ({ ...orderOut(o), signedAt: String(o.signed_at) }));
    return open.length || signed.length ? { open, signed } : null;
  } catch (e) {
    console.error("quote-view change orders", String((e as Error)?.message ?? e));
    return null;
  }
}

/** The terms on the row are the ones the page showed: words exactly, figures to the cent. */
const sameOrderTerms = (o: OrderRow, seen: Record<string, unknown>) =>
  String(o.description ?? "") === String(seen.description ?? "\u0000") &&
  Number.isFinite(Number(seen.cost)) && Math.abs((Number(o.additional_cost) || 0) - Number(seen.cost)) < 0.005 &&
  Number.isFinite(Number(seen.feet)) && Math.abs((Number(o.additional_feet) || 0) - Number(seen.feet)) < 0.005;

async function signChangeOrder(
  admin: ReturnType<typeof createClient>,
  // deno-lint-ignore no-explicit-any
  job: any,
  body: Record<string, unknown>,
  acceptLanguage: string | null = null,
): Promise<Response> {
  const tryAgain = () =>
    json({ error: "We could not save your signature just now. Please try again in a moment." }, 500);
  const notHere = () =>
    json({ code: "cannot_sign_order", error: "This change can't be signed from here. Contact your contractor." }, 409);
  const changed = () =>
    json({ code: "order_changed", error: "This change was updated after you opened the page. Reload it to see the current terms, then sign." }, 409);
  if (job.cancelled_at) return json({ code: "job_cancelled", error: "This job is already cancelled." }, 409);
  if (!customerMaySignOrders(job)) return notHere();
  // She asked to cancel and nobody has answered: no new work on top of it.
  const waiting = canAskToCancel(job) ? await readCancelRequest(admin, job) : null;
  if (waiting?.askedAt) return notHere();
  const orderId = String(body.orderId ?? "");
  if (!/^[0-9a-f-]{36}$/.test(orderId)) return notHere();
  // A drawing is the signature here: an order has no column for a typed name,
  // and it is what a phone takes for the same order.
  if (body.signatureDataUrl == null) {
    return json({ code: "signature_missing", error: "Draw your signature to sign this change." }, 400);
  }
  const decoded = decodeSignaturePng(body.signatureDataUrl);
  if (!decoded.ok) {
    return json({
      code: "signature_invalid",
      error: decoded.reason === "too_large"
        ? "That signature is too large to save. Clear it, draw a smaller one and try again."
        : "That doesn't look like a valid signature. Clear it and draw again.",
    }, 400);
  }

  const readOrder = () => admin.from("change_orders").select(ORDER_FOR_CUSTOMER_COLUMNS)
    .eq("id", orderId).eq("company_id", job.company_id).eq("job_sync_id", job.sync_id).maybeSingle();
  const { data: found, error: readError } = await readOrder();
  if (readError) {
    console.error("quote-view sign order read", readError.message);
    return tryAgain();
  }
  const order = found as OrderRow | null;
  if (!order || order.deleted_at || order.in_accepted_total) return notHere();
  // A second tab, or a press that did land: the first signature stands.
  if (order.signed_at) {
    return sameOrderTerms(order, body) ? json({ ok: true, signedAt: order.signed_at }) : changed();
  }
  // Before the phone check, so a stale page never spends one of the tries.
  if (!sameOrderTerms(order, body)) return changed();
  if (!hasCharge(order)) return notHere();

  const refusal = await refusedByPhone(admin, job, body.phone4);
  if (refusal) return refusal;

  // The drawing first, so a written row never points at nothing.
  const path = `${job.company_id}/${job.sync_id}/change-order/web-${orderId}-${Date.now()}.png`;
  const uploaded = await admin.storage.from("job-files")
    .upload(path, decoded.bytes, { contentType: "image/png", upsert: false });
  if (uploaded.error) {
    console.error("quote-view sign order upload", uploaded.error.message);
    return tryAgain();
  }
  const signedAt = new Date().toISOString();
  // Only the row as it was read: unsigned, not removed, the same terms.
  const { data: written, error: writeError } = await admin.from("change_orders")
    .update({ signed_at: signedAt, signature_storage_path: path })
    .eq("id", orderId).eq("company_id", job.company_id).eq("job_sync_id", job.sync_id)
    .is("signed_at", null).is("deleted_at", null)
    .eq("description", String(order.description ?? ""))
    .eq("additional_cost", Number(order.additional_cost) || 0)
    .eq("additional_feet", Number(order.additional_feet) || 0)
    .select("id");
  const dropDrawing = async () => {
    try {
      await admin.storage.from("job-files").remove([path]);
    } catch (_e) { /* an orphan drawing costs a few KB, nothing more */ }
  };
  let landedAt = signedAt;
  if (writeError) {
    console.error("quote-view sign order", writeError.message);
    // An error can be a reply lost after the write landed: never take away the
    // drawing a signed row points at. Unread, it stays too (a few KB).
    const { data: after, error: afterError } = await readOrder();
    const row = after as OrderRow | null;
    if (afterError) return tryAgain();
    if (!(row?.signed_at && row.signature_storage_path === path)) {
      await dropDrawing();
      return tryAgain();
    }
    landedAt = row.signed_at;
  } else if (!(written ?? []).length) {
    await dropDrawing();
    const { data: now } = await readOrder();
    const row = now as OrderRow | null;
    if (row?.signed_at && !row.deleted_at && sameOrderTerms(row, body)) return json({ ok: true, signedAt: row.signed_at });
    return row && !row.deleted_at && !row.in_accepted_total ? changed() : notHere();
  }

  const who = String(job.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A customer";
  const what = String(order.description ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const cost = (Number(order.additional_cost) || 0).toFixed(2);
  await alarmOffice(admin, job, false, {
    title: "A customer signed a change order",
    body: `${who} signed${what ? ` "${what}"` : " a change order"} ($${cost}) from their quote page. ` +
      "It is now part of what they owe.",
  });
  // Her copy by email, from the sender (its own door, ledger and office push;
  // one copy per signature). Only on the press that landed the signature: a
  // repeat answers above and sends nothing. Never throws, never unwrites it.
  const copyEmail = await emailTheContract(admin, job, body?.lang, acceptLanguage, landedAt, orderId);
  return json({ ok: true, signedAt: landedAt, copyEmail });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  const token = (url.searchParams.get("t") ?? "").trim();
  // A malformed token is not a lookup that found nothing; refuse it before
  // the database ever sees it.
  if (!/^[0-9a-f-]{36}$/.test(token)) return json({ error: "That link is not valid." }, 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let { data: job, error: jobError } = await admin
    .from("jobs")
    .select(`${JOB_COLUMNS}, ${ACCEPTANCE_COLUMNS}, ${SIGNATURE_COLUMN}`)
    .eq("quote_token", token)
    .maybeSingle();
  // supabase_quote_signature_patch.sql has not been applied yet, or this
  // function deployed before it was: step down to the select that doesn't
  // ask for the signature column. Conservative on purpose -- ANY error that
  // looks like a missing column (signature OR acceptance) drops the
  // signature half, so this never claims to be able to store a drawing it
  // cannot actually persist. canRecordSignature below is what tells the page
  // whether to show the drawing option at all.
  let canRecordSignature = true;
  if (jobError && (lacksSignatureColumn(jobError) || lacksAcceptanceColumns(jobError))) {
    canRecordSignature = false;
    ({ data: job, error: jobError } = await admin
      .from("jobs")
      .select(`${JOB_COLUMNS}, ${ACCEPTANCE_COLUMNS}`)
      .eq("quote_token", token)
      .maybeSingle());
  }
  // Deployed before supabase_r6_price_stability.sql: read as before, and
  // approve as before (without recording the figure) until the column lands.
  const canRecordAcceptance = !lacksAcceptanceColumns(jobError);
  if (!canRecordAcceptance) {
    ({ data: job, error: jobError } = await admin.from("jobs").select(JOB_COLUMNS).eq("quote_token", token).maybeSingle());
  }
  // A lookup that failed is not a quote that is gone. The page says "no longer
  // available" for a 404, and a homeowner told that does not come back.
  const tryAgain = (what: string) => {
    console.error("quote-view could not read", what);
    return json({ code: "try_again", error: "We could not load this quote just now. Please try again in a moment." }, 500);
  };
  if (jobError) return tryAgain("the job");
  if (!job || job.deleted_at) return json({ error: "That quote is no longer available." }, 404);

  // Suspension reaches the public pages too. This runs as the service role,
  // so the RESTRICTIVE not-suspended policies that lock a switched-off
  // company out of the app and the office never see these reads -- and a
  // suspended company's quote links went on working: viewable, approvable,
  // and pushing "Quote approved" to every phone on a company that was shut.
  // Same answer as a deleted job, on purpose: the homeowner is not the one
  // who needs to know why.
  /* FAILS CLOSED, and this was the FOURTH copy of the same mistake.
     create-payment-link's comment already called itself the third. The shape
     here dropped the error and asked `=== false`, which is a narrower question
     than "did this company say yes": company_allowed is a bare scalar
     subquery, so an id matching no row answers NULL, and a failed rpc gives
     undefined -- supabase-js does not throw. Neither is `false`, so both
     walked through.

     This was the worst place left for it, because it is the only one of the
     copies a HOMEOWNER reaches with no login: a suspended company's quote
     stayed viewable, approvable and signable, and "Quote approved" went on
     pushing to the phones of a company that was shut off. The homeowner then
     met a generic failure at the card step, AFTER approving.

     a215 now asks this of every company_allowed gate at once, so a fifth copy
     cannot be written quietly. */
  const { data: allowed, error: allowedError } = await admin
    .rpc("company_allowed", { cid: job.company_id });
  if (allowedError || allowed !== true) {
    if (allowedError) {
      console.error("quote-view: company_allowed", job.company_id, allowedError.message);
      return tryAgain("whether the company is active");
    }
    return json({ error: "That quote is no longer available." }, 404);
  }

  // ------------------------------------------------------------- approve ---
  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    if (body?.action === "ask_to_cancel") return await askToCancel(admin, job, body, token);
    if (body?.action === "decline") return await declineQuote(admin, job, body, token);
    if (body?.action === "sign_change_order") return await signChangeOrder(admin, job, body, req.headers.get("accept-language"));
    if (body?.action !== "approve") return json({ error: "Unknown action." }, 400);
    const name = String(body?.name ?? "").trim().slice(0, 120);
    if (name.length < 2) return json({ error: "Type your name to approve." }, 400);
    // Before the phone gate, so a refusal never spends one of her attempts.
    if (job.cancelled_at) return jobCancelled();
    // Another option of this job was chosen (r123): one fence, one yes.
    // Before the phone gate too, and nothing is written to either job.
    if (!job.quote_approved_at && (await readOptions(admin, job)).chosen) return optionAlreadyChosen();
    if (!job.quote_approved_at) {
      const expiry = await readQuoteExpiry(admin, job);
      if (!expiry) {
        return json({ error: "We could not record your approval just now. Please try again in a moment." }, 500);
      }
      if (expiry.expired) {
        return json({
          code: "quote_expired",
          error: "This quote has expired, so it can't be approved. Ask your contractor for an updated one.",
        }, 409);
      }
      // She asked to cancel and nobody has answered. An approval now would put a
      // new contract beside that request, and paying it is refused anyway.
      const waiting = canAskToCancel(job) ? await readCancelRequest(admin, job) : null;
      if (waiting?.askedAt) {
        return json({
          code: "cancel_requested",
          askedAt: waiting.askedAt,
          error: "You asked to cancel this job. Contact your contractor if you want to go ahead after all.",
        }, 409);
      }
    }

    // A drawn signature is OPTIONAL and rides ALONGSIDE the typed name above,
    // never instead of it -- a drawing alone is not identification, and
    // quote_approved_name stays "the name on record" everywhere else it is
    // read (job screens, the approval push below) regardless of which way the
    // customer signed. Checked here, before the phone gate spends an attempt
    // and before anything touches the database, so a bad payload never costs
    // the customer a guess or reaches storage.
    const rawSignature = body?.signatureDataUrl;
    let signatureBytes: Uint8Array | null = null;
    if (rawSignature != null) {
      if (!canRecordSignature) {
        // The migration in supabase_quote_signature_patch.sql has not run
        // (or this function predates it). Refusing loudly here is the whole
        // point of this feature's design: a signature the server cannot
        // persist must never be accepted and silently dropped.
        return json({
          code: "signature_unavailable",
          error: "Drawing a signature isn't available on this quote yet. Please type your name to approve, or reload the page.",
        }, 400);
      }
      const decoded = decodeSignaturePng(rawSignature);
      if (!decoded.ok) {
        return json({
          code: "signature_invalid",
          error: decoded.reason === "too_large"
            ? "That signature is too large to save. Clear it, draw a smaller signature, and try again -- or type your name instead."
            : "That doesn't look like a valid signature. Clear it and draw again, or type your name instead.",
        }, 400);
      }
      signatureBytes = decoded.bytes;
    }

    // First signature wins. A second approval must not overwrite whose name
    // is on the record.
    const justApproved = !job.quote_approved_at;

    // The figure the page shows right now (pageFigures -- the same function
    // the view below uses) is the price being agreed to, and it is recorded
    // with the approval, in the same UPDATE, so there is never an approved
    // quote without its price or a price without its approval.
    //
    // Read, and the stale-page check made, BEFORE the phone gate: after it, a
    // right guess sent with a wrong total answered quote_changed and a wrong
    // guess answered phone_mismatch, so the answer confirmed the digits without
    // approving anything. Both are pure reads; nothing is written or sent.
    let figures: Awaited<ReturnType<typeof pageFigures>> | null = null;
    if (justApproved) {
      figures = await pageFigures(admin, job);
      if (!figures.ok) {
        return json({ error: "We could not record your approval just now. Please try again in a moment." }, 500);
      }
      // A page may say which total it showed. If the contractor changed the
      // quote while it sat open, approving must not record a price the
      // homeowner never saw: they reload, see the new figure, and approve that.
      // A page that does not send it (every page cached before this) is
      // judged by the current figure, as before.
      const seen = Number(body?.total);
      if (body?.total != null && Number.isFinite(seen) && Math.abs(seen - figures.total) > 0.5) {
        return json({
          code: "quote_changed",
          error: "This quote was updated after you opened it. Reload the page to see the current price, then approve.",
        }, 409);
      }
      // The same for the deposit: her button says "Approve & pay" an amount.
      // Raised while her page sat open, she agreed to one and was sent to pay
      // another. A page that does not send it is judged as before.
      const seenDeposit = Number(body?.deposit);
      if (body?.deposit != null && Number.isFinite(seenDeposit) && Math.abs(seenDeposit - figures.money.asked) > 0.5) {
        return json({
          code: "quote_changed",
          error: "This quote was updated after you opened it. Reload the page to see the current deposit, then approve.",
        }, 409);
      }
    }

    // -------------------------------------------------- phone gate --------
    // A forwarded link lets anyone who has it -- a neighbour, a spouse who
    // was never the buyer, whoever the customer sent it to for an opinion --
    // sign for thousands of dollars. Only the approval step is gated; the
    // quote stays exactly as readable as it always was.
    //
    // The digits never reach the browser and the comparison never happens
    // there: the page holds nothing that decides the answer, so a client
    // patched to always say "match" still gets refused here.
    const phoneDigits = String(job.phone ?? "").replace(/\D/g, "");
    const hasPhone = phoneDigits.length >= 4;
    let approvedWithoutPhoneCheck = false;
    if (justApproved) {
      if (hasPhone) {
        const now = Date.now();
        const lockedUntilMs = job.quote_phone_locked_until
          ? Date.parse(job.quote_phone_locked_until)
          : 0;
        if (lockedUntilMs > now) {
          // Same shape of response as a wrong guess -- a lockout must not
          // read as a different, more informative kind of failure.
          return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        }

        // Spend an attempt BEFORE the digits are compared, and spend it in a
        // single UPDATE inside the database rather than read-here/write-back.
        // Reading the count and writing it back let N requests fired at once
        // all read the same number, so "five tries per fifteen minutes" never
        // bounded a burst -- and there are only ten thousand four-digit codes.
        // quote_phone_try() takes the row lock, so concurrent guesses queue up
        // instead of overlapping.
        const gate = await spendPhoneTry(admin, job);
        if (gate !== "ok") {
          // Anything that is not a clean OK is refused, an error included: a
          // counter that did not record the attempt must not hand out a free
          // guess. Only the lockout is told apart, and only by the status
          // code the caller already got for a lockout above.
          if (gate === "locked") {
            return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
          }
          return json({ code: "phone_mismatch", error: "Those last four digits don't match our records." }, 400);
        }

        const submitted = String(body?.phone4 ?? "").replace(/\D/g, "");
        if (submitted.length !== 4 || !phoneLast4s(job.phone).includes(submitted)) {
          // One sentence for "wrong digits", "no phone on file" (this branch
          // is never reached when there isn't one) and "quote not found"
          // (handled earlier, above). None of them may be told apart by
          // wording, or the wording itself becomes a way to learn the phone
          // number four attempts at a time. The code is the same for both too.
          return json({ code: "phone_mismatch", error: "Those last four digits don't match our records." }, 400);
        }
        // Right answer: a stranger's earlier near-misses on this same job
        // must not carry forward and count against the person who just got
        // it right.
        // Unconditional now: the attempt this request just spent is on the
        // row, so "there was nothing to clear" is no longer a state that can
        // happen here.
        await admin.rpc("quote_phone_clear", { jid: job.id });
      } else {
        // DECISION: a job with no phone on it cannot be gated by a phone
        // digit nobody collected. Refusing every such quote would strand a
        // real customer over a field their contractor forgot to fill in;
        // approving with no check at all -- silently -- is the exact bug
        // this feature exists to close, just moved one field over. So this
        // approval is allowed to go through unchecked, but that fact is
        // written to the row rather than left implicit, so a look at the
        // job afterwards shows the gate did not run instead of assuming it
        // did.
        approvedWithoutPhoneCheck = true;
      }
    }

    // Whether this request's approval is the one that landed. Only that one
    // tells the company's phones.
    let landed = false;
    // The timestamp this request wrote, so the contract email names the same approval.
    let approvedAtIso = "";
    let approvedBy = job.quote_approved_name || name;
    if (justApproved && figures) {
      // figures: read before the phone gate, above.
      // THE PRICE HAS COLLAPSED BELOW SOMETHING SHE ALREADY AGREED TO.
      //
      // Refuse, write nothing, leave the earlier agreement exactly where it
      // is, and tell the office. See the block comment on priceShortfall
      // above for what happened on 1 Oct and why this is the safe direction.
      //
      // Placed AFTER the quote_changed check on purpose: a stale page is the
      // commoner and milder problem and keeps its own, reassuring wording.
      // Placed BEFORE the signature upload so a refused approval never leaves
      // an orphan PNG in storage.
      /* THE SERVER HAS NO PRICE FOR THIS JOB, SO THERE IS NOTHING TO AGREE TO.
         (A4 finding #6, 20 Nov 2026.)

         Refused before the shortfall check below, because the shortfall check
         cannot see this case at all: it compares against a figure already
         agreed, and on a FIRST approval there is none. What would otherwise
         be recorded is the material lines plus tax -- no labour, no gates, no
         markup, no discount -- and billableTotal then bills that figure for
         ever.

         MEASURED before choosing a refusal over a correction: of the ten
         quote links ever sent, none went out on an unpriced job, and of the
         six jobs ever approved, none was approved unpriced. So this refuses
         something that has never happened and prevents it from starting,
         rather than repairing a state anyone is in.

         AND IT ASKS TWO QUESTIONS, NOT ONE. The first version asked only
         whether the SERVER had a price, and a69's fixture G is a real live
         shape where that is false and a price exists anyway: a job signed at
         $7,740 under the pre-2026.10.1 engine, whose contract_total is 0 and
         whose lines come to $7,735.45 exactly. The existing suite caught it.
         A signature the contractor holds IS an agreed price, and
         priceShortfall below already governs that case properly -- so this
         refuses only when nobody, server or customer, has ever named a
         figure, and the fallback is the only number in the room.

         The office is told, because the office is the only party that can fix
         it -- the customer cannot price the job. Same alarm channel and the
         same shape as the shortfall refusal below, for the same reason: a
         refusal with no remedy is just a wall. */
      if (canRecordAcceptance && !figures.serverPriced && !(agreedPrice(job) > 0.005)) {
        console.error(
          `quote-view REFUSED an approval on an unpriced job: ${job.id} -- the server holds ` +
            `no contract_total, so the only figure available is the material lines plus tax ` +
            `(${figures.total.toFixed(2)}, from ${figures.pricedLines} priced line(s)), which ` +
            `has no labour, gates, markup or discount in it`,
        );
        await alarmOffice(admin, job, false, {
          title: "A customer could not approve",
          body: `${job.customer_name || "A customer"} tried to approve, but this job has no ` +
            `price on it yet -- only its material list. FenceFlowApp refused rather than record ` +
            `materials and tax as the agreed price. Price the job, then ask them again.`,
        });
        return json({
          code: "quote_not_ready",
          // No figure to the customer. The number on the page is not a price
          // anybody set, and quoting it at her would make it look like one.
          error: "This quote isn't finished yet, so we can't record an approval on it. Your " +
            "contractor has been told and will send you the final price. Nothing has been " +
            "agreed and you have not been charged.",
        }, 409);
      }
      const shortfall = canRecordAcceptance ? priceShortfall(job, figures.total) : null;
      if (shortfall) {
        console.error(
          `quote-view REFUSED an approval below an agreed price: job ${job.id} would record ` +
            `${shortfall.recording.toFixed(2)} against an agreed ${shortfall.agreed.toFixed(2)} ` +
            `(short ${shortfall.short.toFixed(2)}); priced lines on the job: ${figures.pricedLines}` +
            (figures.pricedLines === 0
              ? " -- NO PRICED LINES, so this is the 1 Oct line-item loss, not a re-price"
              : ""),
        );
        // The same phones the contract-email alarm uses: the people who may
        // see a price. Never throws, and the refusal below stands either way.
        await alarmOffice(admin, job, false, {
          title: "A customer could not approve",
          body: `${job.customer_name || "A customer"} tried to approve, but the quote now shows ` +
            `$${shortfall.recording.toFixed(2)} against $${shortfall.agreed.toFixed(2)} already agreed. ` +
            `FenceFlowApp refused it rather than record the lower price. ` +
            (figures.pricedLines === 0
              ? "This job holds no priced lines -- its material list is missing."
              : "Re-price the job, or capture a new signature at the new price."),
        });
        return json({
          code: "price_below_agreed",
          // No figures to the customer. She is not the one who can judge
          // which of the two prices is right, and quoting both at her would
          // invite her to pick the lower one.
          error: "We can't record an approval on this quote right now -- the price on it doesn't match " +
            "what was agreed. Your contractor has been told and will be in touch. Nothing you had " +
            "already agreed to has changed.",
        }, 409);
      }
      // The drawing lands in storage BEFORE the approval row does, so a
      // successful UPDATE never points at bytes that don't exist. Scoped by
      // company and job the same way FileSync.kt scopes every other kind it
      // writes to this bucket, under a new "quote-signature" kind so it is
      // never confused with the crew's own write-once "signature" uploads.
      // If the upload fails, the whole approval refuses rather than record a
      // name with no drawing behind it when one was promised.
      let signaturePath: string | null = null;
      if (signatureBytes) {
        signaturePath = `${job.company_id}/${job.sync_id}/quote-signature/${Date.now()}.png`;
        const uploaded = await admin.storage.from("job-files")
          .upload(signaturePath, signatureBytes, { contentType: "image/png", upsert: false });
        if (uploaded.error) {
          console.error("quote-view signature upload", uploaded.error.message);
          return json({ error: "We could not save your signature just now. Please try again, or type your name instead." }, 500);
        }
      }
      const approval = {
        quote_approved_at: new Date().toISOString(),
        quote_approved_name: name,
        // Same UPDATE as the name and timestamp above -- never a signature
        // recorded without an approval, or an approval that silently drops
        // the signature it was sent with.
        // And never an OLD one: after a withdrawn approval the drawing made for
        // the earlier price is still on the row, and a yes given by typing a
        // name put it under the new price.
        ...(canRecordSignature ? { quote_approved_signature_path: signaturePath } : {}),
        ...(approvedWithoutPhoneCheck ? { quote_approved_without_phone_check: true } : {}),
        // Approval is acceptance. DRAFT/SENT move forward, and so does DECLINED:
        // a customer who said no and then approves has changed their mind, and a
        // job left as declined is filed under Lost while they wait for a crew.
        // Anything further along (completed) is left exactly where it is.
        ...(["DRAFT", "SENT", "DECLINED"].includes(job.status) ? { status: "ACCEPTED" } : {}),
      };
      // First signature wins, in the database rather than by the read above:
      // two approvals in flight at once both saw "not approved yet", and the
      // second used to overwrite the first's name. Only a row still
      // unapproved, and not cancelled since it was read above, is written.
      const write = (fields: Record<string, unknown>) =>
        admin.from("jobs").update(fields).eq("id", job.id).is("quote_approved_at", null)
          .is("cancelled_at", null).select("id");
      let written = await write(canRecordAcceptance ? { ...approval, accepted_total: figures.total } : approval);
      if (written.error && lacksAcceptanceColumns(written.error)) written = await write(approval);
      // Another option of this quote was approved between the read at the top
      // and this write (two phones, the same second). The read cannot see
      // that; the database refuses the write itself (r125's trigger, which
      // queues the approvals of one group). Same answer as the read's refusal.
      // The drawing uploaded above belongs to an approval that never was.
      if (written.error && refusedAsOptionChosen(written.error)) {
        if (signaturePath) {
          try { await admin.storage.from("job-files").remove([signaturePath]); } catch (_e) { /* an orphan file, not a record */ }
        }
        return optionAlreadyChosen();
      }
      // This used to be fire-and-forget: a failed write still answered "ok",
      // and the homeowner saw a thank-you for an approval that never landed.
      if (written.error) {
        console.error("quote-view approve", written.error.message);
        return json({ error: "We could not record your approval just now. Please try again in a moment." }, 500);
      }
      landed = (written.data ?? []).length > 0;
      if (landed) approvedAtIso = approval.quote_approved_at;
      if (!landed) {
        if (signaturePath) {
          try { await admin.storage.from("job-files").remove([signaturePath]); } catch (_e) { /* an orphan file, not a record */ }
        }
        // Cancelled while she was approving, or somebody else's approval landed
        // first. Theirs stands; say whose.
        const { data: now } = await admin.from("jobs").select("quote_approved_name, cancelled_at").eq("id", job.id).maybeSingle();
        if (now?.cancelled_at) return jobCancelled();
        approvedBy = now?.quote_approved_name || approvedBy;
      }
    }
    if (landed) await closeLinksOfOtherOptions(admin, job);
    // The whole point of an approval is somebody hearing about it. Every
    // phone that can open this job gets the push the moment the name goes on
    // the record; failures are swallowed because the approval itself must
    // never fail for want of a notification.
    //
    // Only on the approval that actually landed, though. This sat outside the
    // guard above and fired on every request, with an attacker-supplied name
    // at the front of it -- so anyone holding a forwarded quote link could
    // buzz every phone in the company in a loop until the crew turned
    // notifications off and stopped seeing real job alerts.
    //
    // And only the people who can open the job: the same audience as
    // notify-job-change's "Quote accepted" (../_shared/push-recipients.ts).
    // It carries no amount, so the crew on this job are told too; crew on
    // other jobs are not. Until 2026-09-22 it went to every device in the
    // company. The lead is read here because the quote's own read does not
    // select it; if that read fails the lead is simply not told.
    if (landed) try {
      const sa = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "null");
      if (sa) {
        const { data: lead } = await admin
          .from("jobs").select("assigned_employee_sync_id").eq("id", job.id).maybeSingle();
        const toks = await jobDevices(admin, job.company_id,
          standingJobEvent({ ...job, assigned_employee_sync_id: lead?.assigned_employee_sync_id }, "ACCEPTED"));
        if (toks.length) {
          await fcmNotify(sa, toks, "Quote approved 🎉", `${name} approved the quote for ${job.customer_name || "the job"}.`);
        }
      }
    } catch (_e) { /* the approval stands regardless */ }

    // The contract, by email, to the address on the job -- only for the approval that landed (a re-opened
    // link, a second tab or a forwarded copy never gets here with landed true). The approval is already
    // written and nothing below can unwrite it: emailTheContract never throws and never changes the status.
    const contractEmail = landed
      ? await emailTheContract(admin, job, body?.lang, req.headers.get("accept-language"), approvedAtIso)
      : null;

    return json({ ok: true, approvedBy, ...(contractEmail ? { contractEmail } : {}) });
  }

  // ---------------------------------------------------------------- view ---
  // WHICH fence line changed, for the re-approval notice.
  //
  // jobs.reapproval_reason is already on the row and was tried first. It is a
  // full English sentence written by the trigger, and the page's own notice
  // already says the same two things in the reader's language -- the drawing
  // changed, approve again -- so printing it gave a Spanish reader the request
  // twice with half of it in English. The run's label is the one part they did
  // not already have, and a name the owner typed reads the same in every
  // language, so that is what goes on the wire.
  //
  // Newest unresolved withdrawal, matching what the notice is about. Empty
  // string when there is none, or when the run had no label -- the page falls
  // back to its plain wording rather than printing an empty gap.
  let reapprovalRunLabel = "";
  if (job.reapproval_required_at) {
    const { data: withdrawal } = await admin
      .from("quote_reapprovals")
      .select("run_label")
      .eq("job_id", job.id)
      .is("resolved_at", null)
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle();
    reapprovalRunLabel = String(withdrawal?.run_label ?? "").trim();
  }

  const [{ data: company, error: companyError }, figures, { data: runs, error: runsError },
         { data: houseMarkers }, { data: conn, error: connError },
         signatureUrl, paymentMethods, jobPayLink, plan, license, expiryRead, cancelRequest, decline,
         changeOrders] =
    await Promise.all([
      admin.from("companies").select("name, phone, email, logo_path").eq("id", job.company_id).single(),
      pageFigures(admin, job),
      admin.from("fence_runs")
        .select("label, fence_type, color_or_finish, points_encoded, gates_encoded, " +
          "closed_loop, panel_height_ft, post_spacing_ft, manual_linear_feet, " +
          "wood_style, aluminum_style, fabric_height_ft, split_rail_count, is_teardown")
        .eq("company_id", job.company_id)
        .eq("job_sync_id", job.sync_id).is("deleted_at", null),
      // WHERE THE HOUSE IS. The page centres the aerial photo on the geocoded
      // address, and the address is the house -- so without this the fence can
      // only be drawn through the middle of it, which is how a back-yard fence
      // came to read as a fence across the front.
      //
      // kind = HOUSE and nothing else, on purpose. The other eight kinds are
      // the contractor's own notes about the site -- an easement he cannot
      // build in, a utility he has to dig around -- and a customer's quote
      // link is not where those belong. x/y only: a marker's free-text label
      // is his note to himself too.
      //
      // Same scoping as the runs read directly above (company + job sync id,
      // not-deleted) and the same admin client, so this reaches exactly the
      // rows that quote already shows a drawing of. No policy changes.
      admin.from("site_markers")
        .select("kind, x, y")
        .eq("company_id", job.company_id)
        .eq("job_sync_id", job.sync_id)
        .eq("kind", "HOUSE").is("deleted_at", null),
      admin.from("payment_connections")
        .select("processor, external_id, access_token")
        .eq("company_id", job.company_id).maybeSingle(),
      // Only ever set when canRecordSignature read it in the first place, so
      // this is never asked to sign a path from a column this deploy cannot
      // see.
      canRecordSignature ? approvedSignatureUrl(admin, job.quote_approved_signature_path) : Promise.resolve(null),
      // Its own read, deliberately NOT a column added to the companies select
      // above: that select answers for the company's name, and a database
      // without payment settings (or a failed read) must never blank it.
      readPaymentMethods(admin, job.company_id),
      // His own payment link for THIS job. Read raw; whether it is fit to
      // show is decided below, where the figures exist.
      readJobPayLink(admin, job.id),
      // Which plan was bought, for the card button only. Its own read, for the
      // reason readPlan gives. The value is never put in the response: the
      // object below is built field by field, and this one is not a field.
      readPlan(admin, job.company_id),
      // The licence number for the header. Its own read; see readLicense.
      readLicense(admin, job.company_id),
      readQuoteExpiry(admin, job),
      canAskToCancel(job) ? readCancelRequest(admin, job) : Promise.resolve(null),
      readDecline(admin, job),
      readOrdersForCustomer(admin, job),
    ]);

  // A quote with a piece missing looks like a finished one: a total without the
  // extra work she signed for, no fence on the drawing, nobody's name on it, no
  // card button. So the page asks her to try again instead. The house marker
  // only moves the drawing on the photo, so it is let go.
  if (!figures.ok) return tryAgain("the price");
  if (runsError) return tryAgain("the fence lines");
  if (companyError) return tryAgain("the company");
  if (connError) return tryAgain("the card connection");

  // The first open is worth knowing about; later opens are just reading.
  // Not the office's own Open (quote.html passes its &office=1 on): the owner
  // checking the quote is not her first look, and "sent, not opened" and the
  // "you looked but did not answer" nudge both read this stamp. Anyone may add
  // the mark; all it does is leave this one stamp unwritten.
  if (!job.quote_viewed_at && url.searchParams.get("office") !== "1") {
    await admin.from("jobs").update({ quote_viewed_at: new Date().toISOString() })
      .eq("id", job.id);
  }
  await rememberReaderLang(admin, job, url.searchParams.get("lang"));

  // The price and the deposit: pageFigures, the one function the approve
  // step above records from.
  const { total, money } = figures;
  const deposit = money.asked;

  // Whether pressing Approve would be refused (priceShortfall above). Sent so
  // the page can say so instead of offering a button that answers 409: on two
  // of the three affected jobs the customer has already opened her link, and
  // the first thing she would do is press it. A code, never the two figures --
  // see the refusal above for why she is not shown them.
  /* Whether pressing Approve would be refused, and WHICH refusal.
     `quote_not_ready` is checked first because it is checked first in the
     handler above: a job with no price has no agreed figure to fall below,
     so priceShortfall would answer null and the page would offer a button
     that can only answer 409. */
  const cancelled = !!job.cancelled_at;
  // Good / Better / Best (r123). A cancelled quote offers no choice.
  const optionsRead = cancelled ? NO_OPTIONS : await readOptions(admin, job);
  const { validUntil, expired } = cancelled ? NO_EXPIRY : expiryRead ?? NO_EXPIRY;
  // Neither asks for money: the price she sees is not one she can still take.
  const closed = cancelled || expired;
  const approvalBlocked = cancelled
    ? "job_cancelled"
    : expired
    ? "quote_expired"
    // Another option was approved: the POST refuses this one the same way.
    : optionsRead.chosen && !job.quote_approved_at
    ? "option_chosen"
    : !canRecordAcceptance || job.quote_approved_at
    ? null
    : !figures.serverPriced && !(agreedPrice(job) > 0.005)
      ? "quote_not_ready"
      : priceShortfall(job, total)
        ? "price_below_agreed"
        : null;

  // The fence is up, so what is due is the rest of the price, not the deposit.
  // Only once she agreed, online or by signing in person: create-payment-link
  // refuses this link until then, and a button that can only be refused is not a
  // way to pay.
  const signedContract = !approvalBlocked && signedInPerson(job);
  const workFinished = !closed && job.status === "COMPLETED" && (!!job.quote_approved_at || signedContract);

  // HIS OWN PAYMENT LINK, or nothing.
  //
  // THE RULE IS THE AMOUNT. A payment link bills the figure it was created
  // for, for ever -- Stripe does not take it down when the price changes, and
  // neither does Square. The phone already knows this: the Email Link button
  // it replaces was DISABLED whenever payment_link_amount had drifted from
  // what was due (linkIsStale in JobDetailScreen). Putting the link on a page
  // that is re-read every time she opens it would otherwise mean the one
  // surface that always shows the current price also carries a button that
  // charges last week's.
  //
  // So it is shown only when it still asks for the right money:
  //   - amount == 0: an open link he typed (a Square or PayPal page where she
  //     enters the amount). Nothing to go stale; shown.
  //   - amount == what is due: the link and the page agree; shown.
  //   - anything else: WITHHELD. Not a warning on her page -- a figure she was
  //     never told about does not become her problem. He sees the stale notice
  //     in the office and on the phone, where it can be fixed.
  //
  // Nothing due means nothing to pay, and payHowModel hides the whole section
  // in that case anyway; the link is dropped here too so the page is never
  // handed one it would have to know not to draw.
  // She approved, and the office then marked the job Declined: the price stays,
  // and nothing asks for money. Declined with no approval is different: she may
  // still approve, which makes the job Accepted, and then pay.
  const declinedAfterYes = job.status === "DECLINED" && !!job.quote_approved_at;
  const payLink = (() => {
    if (!jobPayLink || closed || declinedAfterYes) return null;
    const due = Number(workFinished ? money.balance : money.due);
    if (!(due > 0.005)) return null;
    const amount = Number(jobPayLink.amount);
    if (amount > 0.005 && Math.abs(amount - due) > 0.005) return null;
    // The URL only. NOT the amount: this page's own rule is that no figure is
    // restated anywhere a second copy could come to disagree with the first,
    // and the figure is already on it twice over.
    return jobPayLink.url;
  })();

  // Whether the deposit button can do anything, which is NOT the same question
  // as "has this company connected a processor" -- see paymentsReadyFrom, where
  // create-payment-link's own branches are written out and the reason the
  // Stripe arm reads backwards from the obvious is given at length.
  // A cancelled job or an expired quote asks for nothing, whatever is connected.
  const paymentsReady = !closed && !declinedAfterYes && paymentsReadyFrom(conn, plan);

  // Signed here rather than in the Promise.all above because it needs the
  // company row that read answers with. One extra round trip on a page that
  // already makes seven, and it cannot fail the response: companyLogoUrl
  // swallows its own errors and answers null.
  // The trust block's read rides alongside: neither can fail the response.
  const [logoUrl, trust] = await Promise.all([
    companyLogoUrl(admin, (company as { logo_path?: string } | null)?.logo_path),
    cancelled ? Promise.resolve(null) : readTrust(admin, job.company_id),
  ]);

  return json({
    company: {
      name: company?.name ?? "", phone: company?.phone ?? "", email: company?.email ?? "",
      // null, not "", when there is no logo or it could not be signed: the
      // page tests for a URL and draws nothing when there isn't one. The raw
      // storage path is never sent -- it would be useless to a browser and is
      // not the customer's business either way.
      logoUrl,
      // "" when none is set or the read failed; the page then shows no line.
      license,
    },
    customerName: job.customer_name,
    address: job.address,
    // Deliberately NO line items. The parts list -- 103 bags of concrete at
    // $4.75, panels at $52.35 -- is the contractor's working, and handing it
    // over invites pricing the job from a hardware-store receipt. The
    // customer buys a fence, not a bill of materials: they get what they are
    // getting and what it costs, enforced here rather than hidden by CSS.
    //
    // subtotal, tax and taxRate used to ride along in this object. Nothing on
    // the page ever read them, and subtotal IS the material cost -- so anyone
    // who opened the browser's network tab, or anyone the link was forwarded
    // to, could subtract it from the total and read the labour and margin
    // before sitting down to negotiate. The comment above was already the
    // right rule; the line under it was breaking it.
    total,
    deposit,
    // What pressing the button would actually collect. Differs from
    // [deposit] once part of it has been paid, and the page needs both: the
    // deposit is what was agreed, the amount due is what is left.
    depositDue: money.due,
    depositPayable: money.payable,
    // What is left on the whole job. The page used to subtract the deposit
    // ASKED from the total and call that the balance, which is a different
    // number from the one every other surface shows and contradicted the
    // page's own "paid in full" line. One label, one meaning.
    balanceDue: money.balance,
    approvedAt: job.quote_approved_at,
    // The drawing changed after this quote was approved, so the approval was
    // withdrawn and the customer has to say yes again. The page shows this
    // above the approve button; the approve step itself is unchanged -- same
    // phone gate, same typed name, same link.
    reapprovalRequiredAt: job.reapproval_required_at,
    // The label only, never jobs.reapproval_reason: see the comment where this
    // is read. Sending the sentence too would just invite the page to print it.
    reapprovalRunLabel,
    // Why approving would be refused, or null: "job_cancelled",
    // "quote_expired" (past validUntil), "quote_not_ready" (no price yet) or "price_below_agreed" (the price has
    // fallen below a figure already agreed). The page draws a notice and hides
    // the approve controls.
    approvalBlocked,
    // Whether the approve step needs to ask for the last four digits of the
    // job's phone number. A boolean saying a phone is on file is not the
    // phone number -- this is the one fact about it the page is allowed to
    // hold, and it is not enough to guess the digits from.
    phoneGateRequired: String(job.phone ?? "").replace(/\D/g, "").length >= 4,
    // The survey canvas draws on a 20px/ft grid unless the job was calibrated
    // against a known measurement; the 3D view must use the same number or
    // the fence is built at the wrong size entirely.
    pxPerFoot: Number(job.calibration_pixels_per_foot) || 20,
    approvedBy: job.quote_approved_name,
    // Whether this deploy can actually store a drawn signature right now --
    // false until supabase_quote_signature_patch.sql is applied. The page
    // shows the "draw your signature" option only when this is true, so a
    // customer is never offered a control that would silently drop what they
    // drew.
    signatureCaptureReady: canRecordSignature,
    // A short-lived signed URL, never the raw storage path -- job-files is a
    // private bucket. Null before an approval, or when it was typed rather
    // than drawn.
    approvedSignatureUrl: signatureUrl,
    paymentsReady,
    // How else this company asks to be paid. Public by design -- see
    // publicPaymentMethods() for exactly what, and why bank details are in it.
    // Left out entirely when the read failed; "" / false per method otherwise.
    // There is NO card-fee field: create-payment-link adds no fee to a
    // customer's payment (stripeFee = 0), so nothing here may say there is one.
    ...(paymentMethods ? { paymentMethods } : {}),
    // Only on a cancelled job: the page says so and offers nothing to approve
    // or pay. The methods go out empty (over the line above), so a page cached
    // from before cancelledAt existed draws no way to pay either.
    ...(cancelled ? { cancelledAt: job.cancelled_at } : {}),
    ...(closed || declinedAfterYes ? { paymentMethods: publicPaymentMethods(null) } : {}),
    // Only when true: the page then promises no next step after the deposit.
    ...(declinedAfterYes ? { paymentsStopped: true } : {}),
    // Only when true: the page's pay button then asks for balanceDue.
    ...(workFinished ? { workFinished } : {}),
    // Since when, insured, warranty, reviews: only what the company set and
    // could be true (trustFrom). No key when none; none on a cancelled job.
    ...(trust ? { trust } : {}),
    // Good / Better / Best: [{label, total, current}|{label, total, token}],
    // each total that option's own priced figure. Only while none is chosen.
    ...(optionsRead.options ? { options: optionsRead.options } : {}),
    // The option she already approved, which this page then points to.
    ...(approvalBlocked === "option_chosen" ? { optionChosen: optionsRead.chosen } : {}),
    // The day the work is booked for, for the page's "where your job stands"
    // strip. Only once she agreed (online or signed in person) and while the
    // job still stands: a quote she has not said yes to has no booking to
    // tell her about, and a cancelled or declined job has none left.
    ...(job.scheduled_date && !closed && !declinedAfterYes && (job.quote_approved_at || signedContract)
      ? { scheduledDate: job.scheduled_date } : {}),
    // Only on a finished job signed in person: the page says so instead of
    // asking her to approve a fence that is already standing.
    ...(workFinished && signedContract ? { signedAt: job.signed_at } : {}),
    // A calendar date (YYYY-MM-DD), only while the quote can expire at all.
    ...(validUntil ? { validUntil } : {}),
    // Only when the customer may ask to cancel and a request can be recorded.
    // askedAt is null until they have.
    // `now`: asking cancels the job at once, so the page says so first.
    ...(cancelRequest ? { cancelRequest: { ...cancelRequest, now: !cancelRequest.askedAt && await cancelsAtOnce(admin, job) } } : {}),
    // Only on a quote nobody agreed to that has not run out. declinedAt is null
    // until the customer says no.
    ...(decline && !closed ? { decline } : {}),
    // His own payment link, when it still asks for the right money. See the
    // payLink block above for the rule; absent means "do not draw one".
    ...(payLink ? { payLink } : {}),
    // Extra work to sign, and extra work signed on top of the accepted price
    // (readOrdersForCustomer). Absent when there is none, nothing may be signed,
    // or the job is closed.
    ...(changeOrders && !closed && !cancelRequest?.askedAt ? { changeOrders } : {}),
    // Teardown runs ride along too. The old fence is half the sales pitch:
    // the customer sees the weathered thing they hate standing in the yard,
    // then removes it with one tap and looks at the new one alone.
    runs: (runs ?? []).map((r) => ({
      teardown: !!r.is_teardown,
      label: r.label,
      type: r.fence_type,
      finish: r.color_or_finish,
      points: r.points_encoded,
      gates: r.gates_encoded,
      closed: !!r.closed_loop,
      // Chain link keeps its height in its own column, and panel_height_ft is
      // never empty. The rule of _shared/fence-height.ts; a669 holds them equal.
      heightFt: (r.fence_type === "CHAIN_LINK" && Number(r.fabric_height_ft)) || Number(r.panel_height_ft) || Number(r.fabric_height_ft) || 6,
      postSpacingFt: Number(r.post_spacing_ft) || 8,
      manualFeet: Number(r.manual_linear_feet) || 0,
      woodStyle: r.wood_style, aluminumStyle: r.aluminum_style,
      splitRails: Number(r.split_rail_count) || 2,
    })),
    // The house, in the same drawing pixels as a run's points, so the page can
    // put the address under it instead of under the fence's middle. Normally
    // one row or none; the page refuses to guess when there are two (see
    // sceneHouseAnchor) and says on screen that the position is approximate.
    markers: (houseMarkers ?? []).map((m) => ({
      kind: String(m.kind),
      x: Number(m.x) || 0,
      y: Number(m.y) || 0,
    })),
  });
});
