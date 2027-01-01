// Asks a homeowner to pay a deposit or an invoice.
//
// This is payment for a physical service, so it is allowed to live inside the
// Android app -- Google Play billing rules do not apply and Google takes no
// cut. Only the FenceFlowApp subscription itself has to stay on the website.
//
// Secrets: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  CHANGE_ORDER_COLUMNS,
  CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  changeOrderInputs,
  currentSquareToken,
  depositFigures,
  missingAcceptanceFlag,
  quoteEndsAt,
  quoteExpiryOf,
  signedInPerson,
} from "../_shared/quote-deposit.ts";
import type { ChangeOrderInput } from "../_shared/quote-deposit.ts";

const STRIPE = "https://api.stripe.com/v1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

// ---- the price the customer accepted -------------------------------------
//
// jobs.accepted_total (supabase_r6_price_stability.sql) is what the customer
// agreed to pay: the quote page's total when they approved online, the
// signed figure when they signed on the phone. While that acceptance stands,
// the balance and every cap below are measured against it -- plus change
// orders signed since -- and not against contract_total, which old phone
// builds went on moving after acceptance: job 4598 was signed at $9,710 and
// asked against $13,410, Marco was signed at $19,810 with a $10,930 link
// against $9,300. The rule is billableTotal in _shared/quote-deposit.ts,
// reached through depositFigures().total, so this file and quote-view (which
// shows the homeowner the same figures) read exactly one rule.

/**
 * Read beside a job's money whenever it is billed. quote_approved_at is not
 * here because both reads below already select it.
 */
const ACCEPTANCE_COLUMNS = "accepted_total, signed_at, reapproval_required_at";

/**
 * Whether a read failed only because this database has no accepted_total yet
 * -- the function deployed before the migration. The caller then reads its
 * old column list and bills against contract_total exactly as it did before,
 * instead of refusing every link until the SQL lands.
 */
export function lacksAcceptanceColumns(error: { message?: string } | null | undefined): boolean {
  return /accepted_total/.test(String(error?.message ?? ""));
}

type AcceptanceRow = {
  accepted_total?: number | string | null;
  signed_at?: string | null;
  quote_approved_at?: string | null;
  reapproval_required_at?: string | null;
};

/**
 * The acceptance half of depositFigures' input for one job. The change orders
 * are read only when an accepted figure is recorded -- they matter to no
 * other job, so a job accepted before accepted_total existed costs no extra
 * read and gains no new way to fail. Null when they were needed and could not
 * be read: the caller refuses, like every other failed read here, rather than
 * billing a total that silently leaves signed extra work out.
 */
async function acceptanceFor(
  admin: ReturnType<typeof createClient>,
  companyId: string,
  jobSyncId: string,
  job: AcceptanceRow,
): Promise<{
  acceptedTotal: number | null;
  signedAt: string | null;
  quoteApprovedAt: string | null;
  reapprovalRequiredAt: string | null;
  changeOrders: ChangeOrderInput[];
} | null> {
  const acceptedTotal = job.accepted_total == null ? null : Number(job.accepted_total);
  let changeOrders: ChangeOrderInput[] = [];
  if (acceptedTotal != null) {
    // in_accepted_total says which orders the accepted price already
    // contains, so they are not billed on top of it a second time. A
    // database without the column yet is read the old way.
    const read = (columns: string) => admin
      .from("change_orders")
      .select(columns)
      .eq("company_id", companyId)
      .eq("job_sync_id", jobSyncId);
    let { data, error } = await read(CHANGE_ORDER_COLUMNS);
    if (error && missingAcceptanceFlag(error)) ({ data, error } = await read(CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG));
    if (error || !Array.isArray(data)) return null;
    changeOrders = changeOrderInputs(data);
  }
  return {
    acceptedTotal,
    signedAt: job.signed_at ?? null,
    quoteApprovedAt: job.quote_approved_at ?? null,
    reapprovalRequiredAt: job.reapproval_required_at ?? null,
    changeOrders,
  };
}

/**
 * What the office may bill against while a re-approval is pending, or null
 * when nothing overrides the normal (depositFigures) rule.
 *
 * billableTotal() -- reached through depositFigures() -- deliberately falls
 * back to the LIVE contract_total once acceptance.reapprovalRequiredAt is
 * set: "the old accepted figure does not stand" (quote-deposit.ts), which is
 * correct for a figure meant to show what the drawing prices out to today.
 * It is wrong for a CAP on what may be BILLED, because the live figure is
 * exactly the one the customer has not agreed to. The safe reading: nobody
 * -- office or homeowner -- may raise a charge above the price the customer
 * last actually agreed to while that agreement stands withdrawn. So the cap
 * used for billing is accepted_total itself, not the live fallback.
 *
 * accepted_total is untouched by a withdrawal -- reapp_withdraw_approval's
 * own UPDATE deliberately never writes it ("a withdrawal freezes the price
 * exactly where it was", supabase_reapproval_on_drawing_change.sql) -- so it
 * is still there to cap against even though quote_approved_at, the timestamp
 * billableTotal's own date arithmetic needs, was cleared along with it.
 *
 * Null (no override) when reapprovalRequiredAt is not set -- the ordinary
 * case, left to depositFigures() exactly as before -- or when there is no
 * positive accepted_total to anchor to, which leaves the existing "nothing
 * anchors the price: contract_total" fallback as the only option, same as a
 * job accepted before the column existed.
 */
export function reapprovalBillingCap(
  acceptance: { acceptedTotal: number | null; reapprovalRequiredAt: string | null } | null,
): number | null {
  if (!acceptance?.reapprovalRequiredAt) return null;
  const accepted = Number(acceptance.acceptedTotal);
  return Number.isFinite(accepted) && accepted > 0.005 ? accepted : null;
}

/** Stripe's API is form-encoded, not JSON. */
async function stripe(
  path: string,
  form: Record<string, string>,
  account?: string,
  idempotencyKey?: string,
) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${Deno.env.get("STRIPE_SECRET_KEY")}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  /* Stripe replays the FIRST result for a repeated key for 24 hours, which is
     what makes a double-tap one charge rather than two. Only the off-session
     charge sends one: a payment LINK made twice is put right by the second
     look in makeLink (handOut), whereas a charge takes the money on the spot. */
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  // When the company has connected its own Stripe account, the charge is
  // created on that account so the money lands with them, not with us.
  if (account) headers["Stripe-Account"] = account;

  const res = await fetch(`${STRIPE}${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams(form),
  });
  const body = await res.json();
  if (!res.ok) {
    throw Object.assign(new Error(body?.error?.message ?? "Stripe rejected the request"), {
      // A plain no. Not one: a 5xx, a 409 (the first try is still running) and
      // a 429 (too busy to look). An earlier try may have gone through.
      refused: res.status < 500 && res.status !== 409 && res.status !== 429,
    });
  }
  return body;
}

/**
 * Stripe said no, as against not answering. Only a no proves that nothing was
 * charged: a dropped connection, an unreadable reply or a 5xx proves nothing.
 */
const stripeRefused = (e: unknown): boolean => (e as { refused?: unknown } | null)?.refused === true;

/** Stripe's reads are GETs with the parameters in the query string. */
async function stripeGet(path: string, query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${STRIPE}${path}${qs ? `?${qs}` : ""}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${Deno.env.get("STRIPE_SECRET_KEY")}` },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? "Stripe rejected the request");
  return body;
}

// ---- links already open on the job ---------------------------------------
//
// A job could carry several live payment links at once, and the over-owed cap
// below only counted money that had already SETTLED. Two links that each
// passed on their own could together ask the customer for more than the job
// owes -- on 2026-09-21 one $200 job held a $336.82 balance link and a $160
// deposit link, both payable, and another held two identical $4,937.93 links
// four minutes apart. Stripe payment links do not expire.
//
// Two rules now, both here rather than in any client:
//
//  * The cap counts what is already being asked for. Settled money, plus the
//    links that will stay open, plus this request, may not exceed what the job
//    owes.
//  * A new link REPLACES the open ones of the same kind on the same job. The
//    old link is switched off at the processor first, and only then is its row
//    marked superseded. If the processor will not confirm, no new link is
//    made: a row reading "superseded" while its link still takes money is
//    worse than two honest rows, and two live links is the fault itself.

/** One open (status = pending) job_payments row, as makeLink reads it. */
type OpenLink = {
  id: string;
  kind: string;
  amount_cents: number | string;
  processor?: string | null;
  livemode?: boolean | null;
  stripe_id?: string | null;
  external_id?: string | null;
};

type LivePair = { stripe: boolean; square: boolean };

type LinkPlan =
  | { ok: true; replace: OpenLink[] }
  | { ok: false; code: string; stillOwedCents: number; openCents: number };

/**
 * Whether each processor is taking real money right now. Read from the key's
 * own prefix and the Square environment -- never logged.
 */
function liveNow(): LivePair {
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  return {
    stripe: /^(sk|rk)_live_/.test(key),
    square: (Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production",
  };
}

/**
 * Can this open link still take money that would count against the job?
 *
 * A test-mode link cannot once the processor is running live: it accepts only
 * test cards, and the webhooks refuse to book a test payment into the ledger
 * (record-payment.ts, stripe-webhook's livemode check), so it can never move
 * what the job owes. Everything else counts -- including a live link while
 * the key is a test key, and a processor this function does not recognise.
 */
export function stillTakesMoney(row: OpenLink, live: LivePair): boolean {
  const processor = String(row?.processor ?? "stripe").toLowerCase();
  const runningLive = processor === "square" ? live.square
    : processor === "stripe" ? live.stripe
    : false;
  return !(runningLive && row?.livemode !== true);
}

/**
 * Was this link made in the mode its processor is running in right now?
 *
 * Stricter than stillTakesMoney, which also counts a live link under a test
 * key (it could still take real money, so the cap must see it). Handing a link
 * BACK needs the modes to match exactly: a test link under a live key declines
 * every real card, and a live link under a test key charges one while we are
 * not recording real money. A missing livemode reads as test, as it does
 * everywhere else here. A processor this function does not know never matches.
 */
export function sameModeAsKey(row: OpenLink, live: LivePair): boolean {
  const processor = String(row?.processor ?? "stripe").toLowerCase();
  const runningLive = processor === "square" ? live.square
    : processor === "stripe" ? live.stripe
    : null;
  if (runningLive === null) return false;
  return (row?.livemode === true) === runningLive;
}

/** A pending row the hand-back lookup found: an open link plus its URL. */
type ReuseCandidate = OpenLink & { payment_url?: string | null };

/**
 * Pure apart from the check it is handed. Picks the open link that may be
 * handed back as it is, or null when none may.
 *
 * A row qualifies only if it was made in the processor's current mode (see
 * sameModeAsKey), can still take money (stillTakesMoney), and the processor
 * itself confirms, when asked now, that the link is still active. The mode
 * test runs first and costs nothing, so a live key is never sent to ask about
 * a test-mode link it cannot see.
 *
 * A check that throws is a no, never a yes: the caller then makes a new link
 * under the normal cap and replacement rules, which retire the rows passed
 * over here. So nothing that fails this test can block a correct new link.
 */
export async function pickReusableLink(
  rows: ReuseCandidate[],
  live: LivePair,
  confirmActive: (row: ReuseCandidate) => Promise<boolean>,
): Promise<ReuseCandidate | null> {
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.payment_url) continue;
    if (!sameModeAsKey(row, live) || !stillTakesMoney(row, live)) continue;
    let active = false;
    try {
      active = (await confirmActive(row)) === true;
    } catch (e) {
      console.error("create-payment-link reuse check", row?.id, e instanceof Error ? e.message : String(e));
      active = false;
    }
    if (active) return row;
  }
  return null;
}

/**
 * Stripe: is this payment link still active, in the key's own mode? A read
 * only -- nothing is changed. Stripe will not show a key an object from the
 * other mode, so a mismatch normally fails the read; the livemode test is here
 * in case the row's own record of its mode is wrong.
 */
async function stripeLinkStillActive(row: OpenLink, live: LivePair): Promise<boolean> {
  const id = String(row.stripe_id ?? "").trim();
  if (!id.startsWith("plink_")) return false;
  const link = await stripeGet(`/payment_links/${encodeURIComponent(id)}`, {});
  return link?.id === id && link?.active === true && (link?.livemode === true) === live.stripe;
}

/**
 * Square: is the order behind this link still OPEN on the connected account?
 * Deleting a Square payment link cancels its order and paying it completes
 * the order, so OPEN is the state in which the link still takes money. The row
 * keeps the order id, which is what this reads. Without the current Square
 * token there is no way to ask, and that is a no.
 */
async function squareLinkStillActive(
  row: OpenLink,
  host: string,
  token: string | null | undefined,
): Promise<boolean> {
  if (!token) return false;
  const orderId = String(row.external_id ?? "").trim();
  if (!orderId) return false;
  const res = await fetch(`${host}/v2/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${token}`, "Square-Version": "2025-01-23" },
  });
  const body = await res.json().catch(() => ({}));
  return res.ok && String(body?.order?.id ?? "") === orderId && body?.order?.state === "OPEN";
}

/**
 * Do two kinds ask for the same money? The phone records the rest of the price
 * as "final"; the office and the quote page record it as "balance". Read as two
 * debts, an open link from one refused the other as "more than this job owes",
 * and the office's balance letter went out with no way to pay.
 */
export function sameAsk(a: unknown, b: unknown): boolean {
  const name = (k: unknown) => (String(k) === "final" ? "balance" : String(k));
  return name(a) === name(b);
}

/**
 * Pure. Decides whether a request may go ahead, given the job's settled money
 * and the links already open on it, and which open links it would replace.
 *
 * Same-kind links (see sameAsk) are not counted: they are the ones this request replaces,
 * and counting them would refuse every corrected deposit. Other kinds stay
 * open, so they are counted -- unless they can no longer take real money.
 *
 * Silent when the contract total is unknown, exactly as before: a job with no
 * total yet is normal early on. The replacement still happens then.
 */
export function planOpenLinks(
  job: { contract_total?: unknown; amount_paid?: unknown; refunded_amount?: unknown } | null,
  open: OpenLink[],
  // `everything`: this asks for all that is left, so it covers every open link.
  request: { kind: string; amountCents: number; everything?: boolean },
  live: LivePair,
): LinkPlan {
  const rows = Array.isArray(open) ? open : [];
  const replaces = (r: OpenLink) => request.everything === true || sameAsk(r.kind, request.kind);
  const replace = rows.filter(replaces);
  const staying = rows.filter((r) => !replaces(r) && stillTakesMoney(r, live));
  const openCents = staying.reduce(
    (sum, r) => sum + Math.max(0, Math.round(Number(r.amount_cents) || 0)), 0);

  const contractTotal = Number(job?.contract_total ?? 0);
  if (contractTotal > 0) {
    const netPaid = Math.max(0,
      Number(job?.amount_paid ?? 0) - Number(job?.refunded_amount ?? 0));
    // Dollars in the jobs table, cents on the wire. Getting this backwards
    // would either refuse every honest request or cap nothing at all.
    const stillOwedCents = Math.round((contractTotal - netPaid) * 100);
    if (stillOwedCents <= 0) {
      return { ok: false, code: "paid_in_full", stillOwedCents, openCents };
    }
    // A pound of slack for rounding between the two units, and no more.
    if (request.amountCents + openCents > stillOwedCents + 100) {
      return {
        ok: false,
        code: openCents > 0 ? "over_owed_with_open_links" : "over_owed",
        stillOwedCents,
        openCents,
      };
    }
  }
  return { ok: true, replace };
}

/**
 * Switches off each link and only then marks its row superseded, in that
 * order, stopping at the first failure. The processor calls and the database
 * write are passed in, so the ordering is testable without either.
 *
 * A link that can no longer take money (see stillTakesMoney) is marked without
 * a processor call: a live key cannot even see a test-mode link to switch it
 * off, and refusing on that would block every replacement after go-live.
 *
 * markSuperseded answers false when the row was no longer pending -- it was
 * paid, or another request replaced it, in the moment between reading and
 * writing. That also stops: the cap was worked out against a state that has
 * just changed.
 */
export async function supersedeOpenLinks(
  rows: OpenLink[],
  deps: {
    takesMoney: (row: OpenLink) => boolean;
    switchOff: (row: OpenLink) => Promise<void>;
    markSuperseded: (row: OpenLink) => Promise<boolean>;
  },
): Promise<{ ok: true; ids: string[] } | { ok: false; code: string; row: OpenLink; detail: string }> {
  const ids: string[] = [];
  for (const row of rows) {
    if (deps.takesMoney(row)) {
      try {
        await deps.switchOff(row);
      } catch (e) {
        return { ok: false, code: "old_link_still_open", row, detail: e instanceof Error ? e.message : String(e) };
      }
    }
    let marked = false;
    try {
      marked = await deps.markSuperseded(row);
    } catch (e) {
      return { ok: false, code: "old_link_not_recorded", row, detail: e instanceof Error ? e.message : String(e) };
    }
    if (!marked) {
      return { ok: false, code: "open_link_changed", row, detail: "the earlier request was no longer open" };
    }
    ids.push(String(row.id));
  }
  return { ok: true, ids };
}

/**
 * Stripe: deactivate the Payment Link, then expire any checkout already opened
 * from it. Deactivating only stops NEW visits to the URL; a customer who
 * already had the checkout page open could otherwise still pay it.
 */
async function switchOffStripeLink(row: OpenLink): Promise<void> {
  const id = String(row.stripe_id ?? "").trim();
  if (!id.startsWith("plink_")) {
    throw new Error("the earlier link has no Stripe payment link id on record");
  }
  const link = await stripe(`/payment_links/${encodeURIComponent(id)}`, { active: "false" });
  if (link?.active !== false) {
    throw new Error("Stripe did not confirm the earlier link is switched off");
  }
  const open = await stripeGet("/checkout/sessions", { payment_link: id, status: "open", limit: "100" });
  for (const s of open?.data ?? []) {
    await stripe(`/checkout/sessions/${encodeURIComponent(String(s?.id ?? ""))}/expire`, {});
  }
  if (open?.has_more) {
    throw new Error("the earlier link has more open checkouts than one pass can close");
  }
}

/**
 * Square: delete the payment link, which also cancels its order.
 *
 * The row keeps the ORDER id (that is what Square's webhook reports), not the
 * link id DELETE needs, so the link is found by listing. A link that is not in
 * a complete listing counts as gone only if its order reads CANCELED on this
 * same account -- a listing from a different, reconnected Square account would
 * also come back without it, and that must not read as "switched off".
 */
async function switchOffSquareLink(
  row: OpenLink,
  host: string,
  token: string | null | undefined,
): Promise<void> {
  if (!token) {
    throw new Error("Square is no longer connected, so the earlier Square link cannot be switched off");
  }
  const orderId = String(row.external_id ?? "").trim();
  if (!orderId) throw new Error("the earlier link has no Square order id on record");
  const headers = { Authorization: `Bearer ${token}`, "Square-Version": "2025-01-23" };

  let linkId = "";
  let cursor = "";
  let pages = 0;
  do {
    const q = new URLSearchParams({ limit: "1000" });
    if (cursor) q.set("cursor", cursor);
    const res = await fetch(`${host}/v2/online-checkout/payment-links?${q}`, { headers });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.errors?.[0]?.detail ?? "Square would not list the payment links");
    }
    linkId = String((body?.payment_links ?? [])
      .find((l: any) => String(l?.order_id ?? "") === orderId)?.id ?? "");
    cursor = String(body?.cursor ?? "");
    pages++;
  } while (!linkId && cursor && pages < 20);

  if (linkId) {
    const res = await fetch(`${host}/v2/online-checkout/payment-links/${encodeURIComponent(linkId)}`, {
      method: "DELETE",
      headers,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.errors?.[0]?.detail ?? "Square would not delete the earlier payment link");
    }
    return;
  }
  if (cursor) throw new Error("Square has too many payment links to find the earlier one");

  const res = await fetch(`${host}/v2/orders/${encodeURIComponent(orderId)}`, { headers });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.order?.state === "CANCELED") return;
  throw new Error("Square has no payment link for the earlier request and its order is not cancelled");
}

/** An open link as the check after recording reads it. */
type RacingLink = ReuseCandidate & { created_at?: string | null };

/**
 * Pure. Two requests that were in flight together each made a link of the same
 * kind. Which one stands?
 *
 * Both requests run this on the same rows and must agree, so it looks only at
 * what the database stamped. The newest request decides the AMOUNT, because a
 * new link replaces an older one here when the two are minutes apart too.
 * Among links for that amount the oldest stands: it may already be open in
 * front of the customer. The id settles a tie. The stamps are compared as text,
 * which keeps the microseconds a Date would drop.
 */
export function linkThatStands<T extends RacingLink>(rows: T[]): T | null {
  const key = (r: T) => `${r.created_at ?? ""}|${r.id}`;
  const oldestFirst = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  const newest = oldestFirst.at(-1);
  if (!newest) return null;
  return oldestFirst.find((r) => Number(r.amount_cents) === Number(newest.amount_cents)) ?? null;
}

/** Square's API for the mode this function is running in. */
const squareHostFor = (live: LivePair): string =>
  live.square ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";

/** The company's Square token, renewed first if it is due. Null when they are not on Square. */
async function squareTokenFor(
  admin: ReturnType<typeof createClient>,
  // deno-lint-ignore no-explicit-any
  conn: any,
  live: LivePair,
): Promise<string | null> {
  if (String(conn?.processor ?? "").toLowerCase() !== "square") return null;
  return await currentSquareToken(admin, conn, {
    host: squareHostFor(live),
    fetch,
    clientId: Deno.env.get("SQUARE_APPLICATION_ID"),
    clientSecret: Deno.env.get("SQUARE_APPLICATION_SECRET"),
  });
}

/**
 * What supersedeOpenLinks needs to switch a link off for real: the processor
 * that made it, then its row. One copy, so a link closed by a cancellation and
 * one replaced by a newer link are closed the same way.
 */
function openLinkDeps(
  admin: ReturnType<typeof createClient>,
  companyId: string,
  live: LivePair,
  squareToken: string | null | undefined,
) {
  return {
    takesMoney: (row: OpenLink) => stillTakesMoney(row, live),
    switchOff: async (row: OpenLink): Promise<void> => {
      const p = String(row.processor ?? "stripe").toLowerCase();
      if (p === "stripe") return await switchOffStripeLink(row);
      if (p === "square") return await switchOffSquareLink(row, squareHostFor(live), squareToken);
      throw new Error(`there is no way to switch off a ${p} link`);
    },
    markSuperseded: async (row: OpenLink): Promise<boolean> => {
      // Only a row still pending. One the webhook has just marked paid
      // must stay paid, and must stop this request.
      const { data, error } = await admin.from("job_payments")
        .update({ status: "superseded" })
        .eq("id", row.id)
        .eq("company_id", companyId)
        .eq("status", "pending")
        .select("id");
      if (error) throw new Error(error.message);
      return Array.isArray(data) && data.length > 0;
    },
  };
}

/** What quoteExpiryOf reads, plus the cancellation. */
const EXPIRY_COLUMNS = "cancelled_at, status, quote_sent_at, quote_last_sent_at, quote_approved_at, " +
  "reapproval_required_at, signed_at, accepted_total, signed_contract_total, amount_paid";

/**
 * When this job's quote ran out (ms), or null while it has not. A cancelled job
 * has rules of its own, so its quote never counts as run out here.
 */
// deno-lint-ignore no-explicit-any
function quoteRanOutAt(job: any): number | null {
  if (!job || job.cancelled_at) return null;
  const { validUntil, expired } = quoteExpiryOf(job, job, Date.now());
  return expired && validUntil ? quoteEndsAt(validUntil) : null;
}

/** A database without supabase_r84_customer_asks_to_cancel.sql has no requests. */
const noRequestsTable = (error: { code?: unknown } | null | undefined): boolean =>
  ["PGRST205", "42P01"].includes(String(error?.code ?? ""));

/** No new job is started after this long: one job can take several slow calls,
 *  and Supabase ends a function at 150 s. The next hour goes on from here. */
const STALE_SWEEP_MS = 60_000;

/** The hourly step leaves a newer link on a Declined job alone. No date says
 *  when a job was declined, and a fresh quote to somebody who said no gets its
 *  link while the office is still writing the letter, before the status moves. */
const DECLINED_LINK_GRACE_MS = 24 * 3_600_000;

/**
 * Close every payment link nobody should be paying any more:
 *
 *  - on a quote that has run out. The quote page stops taking money on that day
 *    by itself, but a link in an email does not expire. Every kind of link
 *    counts: with no deposit asked for, a quote letter carries one for the whole
 *    price;
 *  - on a cancelled or deleted job. Those are closed when it happens, but that
 *    is one attempt, and a processor can refuse it. Nothing else tries again,
 *    and on a deleted job nothing shows the link. On a cancelled job a link made
 *    after the cancellation stays: it may ask for the part that was kept;
 *  - on a Declined job, once the link is a day old (DECLINED_LINK_GRACE_MS);
 *  - on a job whose customer asked to cancel and has no answer yet. quote-view
 *    asks for those at once, and this is the second try. A link the office made
 *    after the request stays;
 *  - on an option of a quote whose customer said yes to another option.
 *
 * It starts from the open links, which are few, and not from old jobs, which
 * only grow in number. The answer is counts only, because it is printed in a
 * public log.
 */
async function closeStaleLinks(admin: ReturnType<typeof createClient>): Promise<Response> {
  const started = Date.now();
  const unreadable = (what: string, why: string) => {
    console.error("create-payment-link stale links", what, why);
    return json({ error: `could not read ${what}` }, 500);
  };

  const withLink = new Map<string, { companyId: string; jobSyncId: string }>();
  const key = (company: unknown, job: unknown) => `${company}|${String(job).toLowerCase()}`;
  const PAGE = 500;
  for (let after = "";;) {
    let query = admin.from("job_payments")
      .select("id, company_id, job_sync_id, payment_url")
      .eq("status", "pending");
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id").limit(PAGE);
    if (error || !Array.isArray(data)) return unreadable("the open links", error?.message ?? "no rows array");
    for (const r of data) {
      // job_sync_id is text here and a uuid on jobs: one that is not a uuid
      // would fail the whole read below.
      if (!r.payment_url || !/^[0-9a-f-]{36}$/i.test(String(r.job_sync_id))) continue;
      withLink.set(key(r.company_id, r.job_sync_id), { companyId: String(r.company_id), jobSyncId: String(r.job_sync_id) });
    }
    if (data.length < PAGE) break;
    after = String(data[data.length - 1].id);
  }

  const ids = [...new Set([...withLink.values()].map((j) => j.jobSyncId))];
  const stale: { companyId: string; jobSyncId: string; openedBefore: number; why: WhyClose }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const readJobs = (columns: string) => admin.from("jobs")
      .select(`company_id, sync_id, deleted_at, ${columns}`)
      .in("sync_id", ids.slice(i, i + 100))
      .limit(1000);
    let { data, error } = await readJobs(EXPIRY_COLUMNS);
    // Before supabase_r83_quotes_expire.sql is run no quote expires.
    if (error && /quote_last_sent_at/.test(String(error.message ?? ""))) ({ data, error } = await readJobs("cancelled_at, status"));
    if (error || !Array.isArray(data)) return unreadable("the jobs", error?.message ?? "no rows array");
    // Companies can share a job id, so 100 ids can be more than 100 jobs. A
    // thousand has never happened; if it does, say so and miss none quietly.
    if (data.length >= 1000) return unreadable("the jobs", "more jobs share these ids than one read can hold");
    const { data: asks, error: asksError } = await admin.from("job_cancel_requests")
      .select("company_id, job_sync_id")
      .in("job_sync_id", ids.slice(i, i + 100))
      .is("resolved_at", null)
      .limit(1000);
    if (asksError && !noRequestsTable(asksError)) return unreadable("the requests to cancel", asksError.message);
    const asked = new Set((asks ?? []).map((r) => key(r.company_id, r.job_sync_id)));
    // One of several options she has not agreed to. Whether she chose another is
    // asked when its turn comes. A database without r123 has none.
    const { data: options, error: optionsError } = await admin.from("jobs")
      .select("company_id, sync_id, option_group, quote_approved_at")
      .in("sync_id", ids.slice(i, i + 100))
      .limit(1000);
    if (optionsError && !/option_group/.test(String(optionsError.message ?? ""))) return unreadable("the quote options", optionsError.message);
    const optional = new Set((options ?? []).filter((r) => r.option_group && !r.quote_approved_at)
      .map((r) => key(r.company_id, r.sync_id)));
    for (const job of data as unknown as Record<string, unknown>[]) {
      // A sync_id is unique per company only, so the pair has to match.
      const found = withLink.get(key(job.company_id, job.sync_id));
      if (!found) continue;
      if (job.deleted_at) stale.push({ ...found, why: "over", openedBefore: Infinity });
      else if (job.cancelled_at) stale.push({ ...found, why: "over", openedBefore: Date.parse(String(job.cancelled_at)) });
      else if (job.status === "DECLINED") stale.push({ ...found, why: "over", openedBefore: started - DECLINED_LINK_GRACE_MS });
      else if (asked.has(key(job.company_id, job.sync_id))) stale.push({ ...found, why: "asked", openedBefore: Infinity });
      else if (quoteRanOutAt(job) != null) stale.push({ ...found, why: "expired", openedBefore: Infinity });
      else if (optional.has(key(job.company_id, job.sync_id))) stale.push({ ...found, why: "option", openedBefore: Infinity });
    }
  }

  // In a random order, so links a processor keeps refusing cannot use up the
  // time every hour and leave the same others waiting for ever.
  const order = stale.map((j) => ({ j, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.j);
  let closed = 0, stillOpen = 0, failed = 0, left = 0;
  for (const { companyId, jobSyncId, openedBefore, why } of order) {
    if (Date.now() - started > STALE_SWEEP_MS) { left++; continue; }
    // Reads the job again, so one sent, agreed to or restored since is left alone.
    const res = await closeLinksOnCancelledJob(admin, companyId, jobSyncId, openedBefore, why)
      .catch((e) => json({ error: e instanceof Error ? e.message : String(e) }, 500));
    const answer = await res.json();
    if (res.ok) { closed += answer.closed; stillOpen += answer.stillOpen.length; continue; }
    if (res.status === 404 || res.status === 409) continue;
    console.error("create-payment-link stale links", jobSyncId, answer.error);
    failed++;
  }
  const counts = { closed, stillOpen, left };
  return failed ? json({ error: `${failed} job(s) could not be checked`, ...counts }, 500) : json({ ok: true, ...counts });
}

/**
 * The quote link's own close on a Declined job leaves alone the links made after
 * the customer said no (quote_declines, r87). With no such date the office
 * marked it Declined, and the office and the database closed the links at that
 * moment, so this door is only a later try and keeps the hourly step's day of
 * grace. A failed read is that too: closing fewer is the side a stranger
 * holding the token cannot use.
 */
async function linksOpenedBeforeHerNo(
  admin: ReturnType<typeof createClient>,
  job: { company_id: unknown; sync_id: unknown },
): Promise<number> {
  const grace = Date.now() - DECLINED_LINK_GRACE_MS;
  const { data, error } = await admin.from("quote_declines").select("declined_at")
    .eq("company_id", job.company_id).eq("job_sync_id", job.sync_id).maybeSingle();
  if (error && !["PGRST205", "42P01"].includes(String(error.code ?? ""))) console.error("create-payment-link decline", error.message);
  const at = Date.parse(String((data as { declined_at?: string } | null)?.declined_at ?? ""));
  return Number.isFinite(at) ? Math.min(at, Date.now()) : grace;
}

/** Constant-time compare of a shared secret, as in attention-sweep. */
function secretMatches(supplied: string, expected: string): boolean {
  if (supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** The first of `names` holding more than white space, trimmed; "" when none does.
 *  `own ?? shared` fell back only when the own name was ABSENT, so an own secret
 *  set blank shut the clock out (503 or 401 every run, nobody told). a821; the
 *  same few lines are in attention-sweep and send-follow-ups, inline because
 *  the tests load each file with its own fixed list of imports. */
function firstSecret(...names: string[]): string {
  for (const name of names) {
    const value = (Deno.env.get(name) ?? "").trim();
    if (value) return value;
  }
  return "";
}

/** Cancelled, deleted or Declined, the quote ran out, the customer asked to
 *  cancel, or she said yes to another option of the same quote. */
type WhyClose = "over" | "expired" | "asked" | "option";

/**
 * GOOD / BETTER / BEST: when did she say yes to ANOTHER option of this job's
 * quote (ms), or null while no other option is chosen or this one is itself
 * agreed. Every option's letter carries its own link, so the deposit for the
 * fence she did not choose stayed payable: the money landed on the wrong job
 * and the chosen one went on asking. Agreed is quote-view's optionAgreed and
 * r125's rule. Without r123's columns there are no options. Throws when it
 * cannot be read.
 */
async function otherOptionChosenAt(
  admin: ReturnType<typeof createClient>,
  companyId: string,
  jobSyncId: string,
): Promise<number | null> {
  const { data: me, error } = await admin.from("jobs")
    .select("option_group, quote_approved_at, signed_at, reapproval_required_at")
    .eq("company_id", companyId).eq("sync_id", jobSyncId).maybeSingle();
  if (error && /option_group/.test(String(error.message ?? ""))) return null;
  if (error) throw new Error(error.message);
  if (!me?.option_group || me.quote_approved_at || me.signed_at || me.reapproval_required_at) return null;
  const { data: group, error: groupError } = await admin.from("jobs")
    .select("sync_id, status, deleted_at, cancelled_at, quote_approved_at, signed_at, reapproval_required_at")
    .eq("company_id", companyId).eq("option_group", me.option_group);
  if (groupError || !Array.isArray(group)) throw new Error(groupError?.message ?? "no rows array");
  // deno-lint-ignore no-explicit-any
  for (const o of group as any[]) {
    if (o.sync_id === jobSyncId || o.deleted_at || o.cancelled_at || o.status === "DECLINED") continue;
    const at = Date.parse(String(o.quote_approved_at ?? o.signed_at ?? o.reapproval_required_at ?? ""));
    if (Number.isFinite(at)) return at;
  }
  return null;
}

/**
 * A job was cancelled, deleted or marked Declined: switch off every payment
 * link still open on it. With `why` "expired" it does the same for a quote that has run
 * out (closeStaleLinks), and with "asked" for a job whose customer asked to
 * cancel and is still waiting, and with "option" for an option she did not
 * choose. All are judged here from the database, and leave alone a link made
 * after that moment: the office sent that one on purpose.
 *
 * Processor links do not expire, so one sent before the cancellation could
 * still be paid in full afterwards. Only ever on a job the DATABASE says is in
 * one of those states; the request's word is not enough to close a live job's links.
 *
 * Not behind the subscription or plan checks in makeLink: those decide who may
 * raise money, and this only stops money being taken.
 *
 * Every link is tried, one at a time, so one Stripe refuses does not leave the
 * rest open. A row with no payment_url is a saved-card charge already under
 * way, not a link, and is left for the webhook. Safe to repeat, and safe to
 * run twice at once: the office page and the database both ask.
 *
 * `openedBefore` (ms) leaves newer links alone. The database's request can land
 * late, and the office may by then have sent a link for the part that was kept.
 */
async function closeLinksOnCancelledJob(
  admin: ReturnType<typeof createClient>,
  companyId: string,
  jobSyncId: string,
  openedBefore = Infinity,
  why: WhyClose = "over",
): Promise<Response> {
  const { data: job, error: jobError } = await admin.from("jobs")
    .select(why === "expired" ? EXPIRY_COLUMNS : why === "asked" || why === "option" ? "status" : "cancelled_at, deleted_at, status")
    .eq("company_id", companyId)
    .eq("sync_id", jobSyncId)
    .maybeSingle();
  const { data: waiting, error: waitingError } = why !== "asked"
    ? { data: null, error: null }
    : await admin.from("job_cancel_requests")
      .select("asked_at")
      .eq("company_id", companyId)
      .eq("job_sync_id", jobSyncId)
      .is("resolved_at", null)
      .maybeSingle();
  const askedError = noRequestsTable(waitingError) ? null : waitingError;
  const { data: rows, error: rowsError } = await admin.from("job_payments")
    .select("id, kind, amount_cents, processor, livemode, stripe_id, external_id, payment_url, created_at")
    .eq("company_id", companyId)
    .eq("job_sync_id", jobSyncId)
    .eq("status", "pending");
  const { data: conn, error: connError } = await admin.from("payment_connections")
    .select("company_id, processor, external_id, access_token, refresh_token, token_expires_at")
    .eq("company_id", companyId)
    .maybeSingle();
  if (jobError || askedError || rowsError || connError || !Array.isArray(rows)) {
    console.error("create-payment-link close links",
      jobError?.message ?? askedError?.message ?? rowsError?.message ?? connError?.message ?? "no rows array");
    return json({
      code: "open_links_unreadable",
      error: "Could not check which payment links are open on this job, so none were closed. Try again in a moment.",
    }, 500);
  }
  if (!job) return json({ code: "job_not_found", error: "That job was not found." }, 404);
  if (why === "expired") {
    const ranOut = quoteRanOutAt(job);
    if (ranOut == null) return json({ code: "quote_not_expired", error: "This quote has not expired." }, 409);
    openedBefore = ranOut;
  } else if (why === "asked") {
    // Once the fence is up the job went ahead, and she owes the balance whether
    // or not anybody closed the request. Door two reads it the same way.
    if (!waiting || job.status === "COMPLETED") {
      return json({ code: "no_cancel_request", error: "No request to cancel is waiting on this job." }, 409);
    }
    openedBefore =Date.parse(String(waiting.asked_at));
  } else if (why === "option") {
    const chosenAt = await otherOptionChosenAt(admin, companyId, jobSyncId);
    if (chosenAt == null) return json({ code: "no_other_option_chosen", error: "No other option of this quote has been chosen." }, 409);
    openedBefore = chosenAt;
  } else if (!job.cancelled_at && !job.deleted_at && job.status !== "DECLINED") {
    return json({ code: "job_not_cancelled", error: "This job is not cancelled or declined, so its payment links were left open." }, 409);
  }

  const live = liveNow();
  const deps = openLinkDeps(admin, companyId, live, await squareTokenFor(admin, conn, live));
  let closed = 0;
  const stillOpen: { kind: string; amountCents: number }[] = [];
  const toClose = (rows as RacingLink[])
    // An unreadable date counts as old: on a job that is over, closing is the safe side.
    .filter((r) => r.payment_url && !(Date.parse(String(r.created_at ?? "")) > openedBefore));
  for (const row of toClose) {
    let done = await supersedeOpenLinks([row], deps);
    // Once more: the other request may have closed it at the processor between
    // our read and our write, which Square answers with an error.
    if (!done.ok && done.code === "old_link_still_open") done = await supersedeOpenLinks([row], deps);
    if (done.ok) { closed++; continue; }
    console.error("create-payment-link close links", done.code, row.id, done.detail);
    // Paid or replaced in the moment between reading and writing: not open.
    // Closed by the other request counts as closed, so the office is told so.
    if (done.code === "open_link_changed") {
      const { data: after } = await admin.from("job_payments").select("status")
        .eq("id", row.id).eq("company_id", companyId).maybeSingle();
      if (after?.status === "superseded") closed++;
      continue;
    }
    stillOpen.push({ kind: String(row.kind), amountCents: Number(row.amount_cents) || 0 });
  }
  return json({ closed, stillOpen });
}

/**
 * The most a cancelled job may still be asked for in total: the amount kept,
 * frozen by the database when it was cancelled (r71). Null when the job is
 * live, or when no kept amount was ever recorded -- "not known" is not zero,
 * and the ordinary cap then applies as it did before.
 */
export function cancelledBillingCap(
  job: { cancelled_at?: unknown; cancellation_retained?: unknown } | null,
): number | null {
  if (!job?.cancelled_at || job.cancellation_retained == null) return null;
  const kept = Number(job.cancellation_retained);
  return Number.isFinite(kept) ? Math.max(0, kept) : null;
}

/** The refusal each plan or replacement failure turns into, per door. */
function openLinkRefusal(
  code: string,
  facts: { stillOwedCents?: number; openCents?: number; kind?: string; amountCents?: number; detail?: string },
  publicDoor: boolean,
): Response {
  const d = (cents: number | undefined) => (Number(cents ?? 0) / 100).toFixed(2);
  const status = code === "open_link_changed" ? 409
    : code === "old_link_still_open" || code === "old_link_not_recorded" ? 502
    : 400;
  // The homeowner's quote page is trilingual and shows its own translated
  // "could not open the payment page" sentence whenever no error text comes
  // back. None of these has anything the homeowner can act on except asking
  // their contractor, so they get that sentence in their own language rather
  // than a paragraph in English written for the office.
  if (publicDoor) return json({ code }, status);

  const still = d(facts.stillOwedCents);
  const open = d(facts.openCents);
  const room = Number(facts.stillOwedCents ?? 0) - Number(facts.openCents ?? 0);
  const earlier = `The earlier ${facts.kind ?? ""} link on this job (${d(facts.amountCents)})`;
  const messages: Record<string, string> = {
    over_owed_with_open_links: room >= 50
      ? `This job still owes ${still}, and payment links already open on it ask for ${open}, ` +
        `so a new link can ask for at most ${d(room)}. Check the amount before asking the customer for it.`
      : `Payment links already open on this job ask for ${open}, which covers everything it still owes ` +
        `(${still}). Another link would ask the customer for more than they owe.`,
    old_link_still_open:
      `${earlier} could not be switched off, so a new one was not made -- two open links could ask ` +
      `the customer for more than they owe. Try again in a moment. (${facts.detail ?? ""})`,
    old_link_not_recorded:
      `${earlier} was switched off but could not be recorded as replaced, so a new one was not made. ` +
      `Try again in a moment.`,
    open_link_changed:
      `${earlier} changed while this one was being made -- it may just have been paid. ` +
      `Reload the job and check what is still owed before asking again.`,
  };
  return json({ code, error: messages[code] ?? "Could not make the payment link. Try again." }, status);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Which door the caller came through decides what an error may say. Outside
  // the try, because the catch reads it.
  let publicDoor = false;
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));

    // ---- door two: a homeowner holding a quote link ----------------------
    //
    // The token authorises exactly one thing: paying THIS job's own deposit
    // or balance. The amount comes from the job row, never from the request
    // -- a homeowner picks whether to pay, not how much a deposit is.
    if (body?.quoteToken) {
      publicDoor = true;
      const tok = String(body.quoteToken).trim();
      if (!/^[0-9a-f-]{36}$/.test(tok)) return json({ code: "quote_unavailable", error: "That link is not valid." }, 400);
      const tokenColumns =
        "sync_id, company_id, customer_name, deposit_amount, contract_total, amount_paid, refunded_amount, deleted_at, quote_approved_at, cancelled_at, status";
      let { data: qjob, error: qjobError } = await admin
        .from("jobs")
        .select(`${tokenColumns}, ${ACCEPTANCE_COLUMNS}`)
        .eq("quote_token", tok).maybeSingle();
      if (qjobError && lacksAcceptanceColumns(qjobError)) {
        ({ data: qjob, error: qjobError } = await admin.from("jobs").select(tokenColumns).eq("quote_token", tok).maybeSingle());
      }
      // A lookup that failed is not a quote that is gone.
      if (qjobError) {
        console.error("create-payment-link quote", qjobError.message);
        return json({ code: "quote_unreadable" }, 500);
      }
      const unavailable = () => json({ code: "quote_unavailable", error: "That quote is no longer available." }, 404);
      if (!qjob || qjob.deleted_at) return unavailable();

      // quote-view, the moment she asks to cancel. Holding the token is enough,
      // because it closes nothing unless her request is in the database, and
      // then this door takes no money either. The amounts stay out of the answer.
      // Above the approval check: a contract signed in person can be cancelled too.
      // A cancelled job's links are closed by the office, the database or the clock.
      if (body.closeOpenLinks === true) {
        if (qjob.cancelled_at) return json({ code: "job_cancelled" }, 409);
        // Or the moment she says no: the job is Declined by then. Only links made
        // before her no: one the office made since, for a fresh quote, is not
        // hers to close, and anyone with the token can send this.
        const declined = qjob.status === "DECLINED";
        let done = await closeLinksOnCancelledJob(admin, qjob.company_id, qjob.sync_id,
          declined ? await linksOpenedBeforeHerNo(admin, qjob) : Infinity, declined ? "over" : "asked");
        // Or the moment she says yes to another option of the same quote.
        if (done.status === 409) {
          const other = await closeLinksOnCancelledJob(admin, qjob.company_id, qjob.sync_id, Infinity, "option");
          if (other.status !== 409) done = other;
        }
        return done.ok ? json({ ok: true }) : await withoutOfficeWords(done);
      }

      // Paying is a commitment, so it goes behind the same door as approving.
      //
      // Approving now asks for the last four digits of the phone on the job,
      // because a forwarded link let anyone commit to thousands of dollars.
      // This door never checked anything of the kind: it took a token and
      // handed back a live checkout page. The page happens to approve first,
      // but that ordering lived only in the page's own JavaScript -- a request
      // sent straight to this function skipped it entirely, and produced a
      // real payment link for a job nobody had agreed to buy.
      //
      // Requiring the approval stamp closes it without a second copy of the
      // phone check: nothing can be approved without passing that, so nothing
      // can be paid without having passed it either.
      //
      // Same wording as an unavailable quote, deliberately. A stranger
      // probing tokens learns nothing from the difference between "no such
      // quote" and "that one has not been approved yet".
      if (!qjob.quote_approved_at) {
        // One other yes counts: a contract signed in person, once the fence is
        // up, for the balance only. Nobody is being committed to anything
        // there; it is a debt that already exists.
        const owesOnSignedContract = body.kind === "balance" && qjob.status === "COMPLETED" && signedInPerson(qjob);
        if (!owesOnSignedContract) {
          // She did approve, and the office's change to the drawing withdrew it
          // (reapp_withdraw_approval). Her page, opened before that, still
          // shows the button; "no longer available" told her the quote was
          // gone. The token holder already sees the withdrawal on quote-view,
          // so saying it here tells a stranger nothing new.
          if (!qjob.reapproval_required_at) return unavailable();
          if (qjob.cancelled_at) return json({ code: "job_cancelled" }, 409);
          if (qjob.status === "DECLINED") return json({ code: "quote_unavailable" }, 409);
          return json({ code: "reapproval_pending", error: "The price changed after you approved it. Please approve the new price first." }, 409);
        }
      }

      // The office cancelled this job (a date; the status and the approval stay
      // as they were). A code only: quote.html says it in her own language.
      if (qjob.cancelled_at) return json({ code: "job_cancelled" }, 409);
      // Approved, and then marked Declined by the office. Approving a quote that
      // was declined first makes it Accepted, so that customer is not stopped.
      if (qjob.status === "DECLINED") return json({ code: "quote_unavailable" }, 409);

      // She asked to cancel and the office has not answered (r84). Her page
      // hides the button then, but one opened before she asked still shows it.
      // A database without r84 has no such requests; any other failed read
      // refuses, like every read here. The office door is left alone: the
      // office can see the request and may still ask for what is owed.
      // Not once the fence is up: the job went ahead, whether or not anybody
      // closed the request, and her page is asking her for the balance.
      const { data: asked, error: askedError } = qjob.status === "COMPLETED"
        ? { data: null, error: null }
        : await admin.from("job_cancel_requests")
          .select("asked_at")
          .eq("company_id", qjob.company_id)
          .eq("job_sync_id", qjob.sync_id)
          .is("resolved_at", null)
          .maybeSingle();
      if (askedError && !noRequestsTable(askedError)) {
        console.error("create-payment-link cancel request", askedError.message);
        return json({ code: "cancel_request_unreadable" }, 500);
      }
      if (asked) return json({ code: "cancel_requested", askedAt: asked.asked_at }, 409);

      const kindWanted = body.kind === "balance" ? "balance" : "deposit";
      // What is actually still owed, for either button.
      //
      // The deposit branch used to ignore money already received entirely, so
      // the quote page went on offering the same deposit after it had been
      // paid -- and pressing it charged the homeowner a second time for the
      // same thing. A deposit is a part of the price, not a separate fee, so
      // it is reduced by what has come in exactly as the balance is, and can
      // never exceed the total of the job.
      // The deposit half of this is the shared rule, so what the quote page
      // shows and what this charges cannot come apart again.
      //
      // Both halves are measured against what the customer accepted while
      // that acceptance stands (depositFigures().total -- see the top of this
      // file), so the balance a homeowner pays is the price they agreed to
      // plus the extra work they signed for, never a later recompute.
      const acceptance = await acceptanceFor(admin, qjob.company_id, qjob.sync_id, qjob);
      if (!acceptance) {
        console.error("create-payment-link change orders unreadable", qjob.sync_id);
        return json({ code: "owed_unreadable" }, 500);
      }
      const deposit = depositFigures({
        depositAmount: qjob.deposit_amount,
        contractTotal: qjob.contract_total,
        amountPaid: qjob.amount_paid,
        refundedAmount: qjob.refunded_amount,
        ...acceptance,
      });
      // deposit.balance is already `Math.max(0, total - netPaid)` with netPaid
      // itself floored at zero -- depositFigures does both in one place so
      // nobody has to redo this arithmetic. A second copy here used to redo it
      // WITHOUT the floor (dollars = total - (amount_paid - refunded_amount)),
      // so a job whose refunded_amount exceeds amount_paid -- reachable
      // because the ledger trigger sums paid and refunded rows independently
      // with nothing tying them together -- computed a NEGATIVE netPaid,
      // inflated "what's owed" above the real total, and got the resulting
      // request bounced by makeLink()'s own (correctly floored) cap: a
      // homeowner who genuinely owes the whole accepted total could not pay
      // it, refused with "that is more than this job still owes" on a job
      // that was not paid in full. Using the one figure depositFigures already
      // returns fixes it without a second definition of "what is owed".
      const dollars = kindWanted === "deposit"
        ? deposit.due
        : deposit.balance;
      const cents = Math.round(dollars * 100);
      if (cents < 50) return json({ code: "nothing_to_pay", error: "There is nothing to pay on this quote yet." }, 400);

      return await withoutOfficeWords(await makeLink(admin, {
        companyId: qjob.company_id,
        jobSyncId: qjob.sync_id,
        amount: cents,
        kind: kindWanted,
        description: "Fence work — " + (qjob.customer_name || "deposit"),
        publicDoor: true,
      }));
    }

    // ---- door three: the database, when a job is cancelled or deleted ------
    //
    // supabase_r85_cancelling_anywhere_closes_the_links.sql. A phone cancels
    // and deletes with a plain write to jobs, so no office page is there to ask.
    // The secret lives in Vault and is checked there. It opens one thing:
    // closing links on a job the database itself says is over.
    const triggerSecret = req.headers.get("x-fenceflow-close-links");
    if (triggerSecret !== null) {
      const { data: allowed, error: doorError } = await admin
        .rpc("close_links_door_ok", { p_secret: triggerSecret.trim() });
      if (doorError) console.error("create-payment-link close links door", doorError.message);
      if (doorError || allowed !== true) return json({ error: "unauthorized" }, 401);
      const openedBefore = Date.parse(String(body?.openedBefore ?? ""));
      if (!body?.companyId || !body?.jobSyncId || !Number.isFinite(openedBefore)) {
        return json({ error: "companyId, jobSyncId and openedBefore are required" }, 400);
      }
      return await closeLinksOnCancelledJob(
        admin, String(body.companyId), String(body.jobSyncId), openedBefore);
    }

    // ---- door four: the hourly clock, for links nobody should pay ----------
    //
    // .github/workflows/attention-sweep.yml, with the secret that workflow
    // already holds. It opens one thing: closing links on jobs the database
    // itself says have expired, are over, or have a customer waiting to cancel.
    // The request names no job.
    const clockSecret = req.headers.get("x-fenceflow-trigger");
    if (clockSecret !== null) {
      const expected = firstSecret("ATTENTION_SWEEP_TRIGGER_SECRET", "NOTIFY_TRIGGER_SECRET");
      if (!expected) return json({ error: "not configured" }, 503);
      if (!secretMatches(clockSecret, expected)) return json({ error: "unauthorized" }, 401);
      if (body?.closeStaleLinks !== true) return json({ error: "closeStaleLinks is required" }, 400);
      return await closeStaleLinks(admin);
    }

    // ---- door one: the office, signed in ---------------------------------
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No login sent with the request" }, 401);

    // Validate the caller's token explicitly. Handing the header to a client
    // and calling getUser() with no argument does not reliably read it, which
    // is why a properly signed-in user was still being told "Not signed in".
    // The identity always comes from the token, never from the request body --
    // otherwise anyone could bill on behalf of any company.
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    const { data: userData, error: authError } = await admin.auth.getUser(jwt);
    const uid = userData?.user?.id;
    if (!uid) {
      return json({ error: `Login not accepted: ${authError?.message ?? "unknown"}` }, 401);
    }

    const { data: profile } = await admin
      .from("profiles").select("company_id, role").eq("id", uid).single();
    if (!profile?.company_id) return json({ error: "No company" }, 403);
    if (!["OWNER", "MANAGER"].includes(profile.role)) {
      return json({ error: "Only an owner or manager can request payment" }, 403);
    }

    const { jobSyncId, amountCents, kind = "deposit", description = "Fence work" } = body;

    if (body?.closeOpenLinks === true) {
      if (!jobSyncId) return json({ error: "No job was named." }, 400);
      return await closeLinksOnCancelledJob(admin, profile.company_id, String(jobSyncId));
    }

    const amount = Math.round(Number(amountCents));
    if (!jobSyncId || !Number.isFinite(amount) || amount < 50) {
      return json({ error: "Amount must be at least $0.50" }, 400);
    }

    return await makeLink(admin, {
      companyId: profile.company_id, jobSyncId, amount, kind, description,
      /* Only the office reaches this line at all -- door two returned far
         above -- so this is the single place an off-session charge can be
         asked for. */
      chargeSavedCard: body?.chargeSavedCard === true,
      clientChargeId: body?.clientChargeId ? String(body.clientChargeId) : undefined,
    });
  } catch (e) {
    // The real reason goes to the function log, where somebody who can act
    // on it will read it. A homeowner holding a quote link gets a code, and
    // the page says it in their language; a signed-in contractor gets the
    // processor's own wording, which is usually the instruction they need
    // ("reconnect Square"). Neither gets a table name.
    console.error("create-payment-link", (e as Error).message);
    return json(publicDoor ? { code: PAGE_NOT_OPENED } : { error: (e as Error).message }, 500);
  }
});

const PAGE_NOT_OPENED = "payment_page_unavailable";

/**
 * makeLink's answer as a homeowner may see it. Its refusals are written for the
 * office ("reconnect Square from the Billing tab") or are the processor's own
 * words about the contractor's account. She gets the code, which quote.html
 * says in her language, and the sentence goes to the log. Done once on the way
 * out, so a refusal added later cannot reach her either. The one sentence kept
 * is the waiting new price, which is worded for her and names what she agreed to.
 */
async function withoutOfficeWords(res: Response): Promise<Response> {
  if (res.ok) return res;
  const { code, error, askedAt } = await res.json().catch(() => ({})) as { code?: string; error?: string; askedAt?: string };
  console.error("create-payment-link quote page", res.status, code ?? "", error ?? "");
  // askedAt is her own date: the page says when she asked to cancel.
  return json({
    code: code ?? PAGE_NOT_OPENED,
    ...(code === "reapproval_pending" ? { error } : {}),
    ...(code === "cancel_requested" ? { askedAt } : {}),
  }, res.status);
}

/**
 * The one implementation of "produce a checkout for this job on this
 * company's own processor" -- both doors land here, so the homeowner's
 * deposit and the office's request cannot drift apart.
 */
async function makeLink(
  admin: ReturnType<typeof createClient>,
  a: {
    companyId: string;
    jobSyncId: string;
    amount: number;
    kind: string;
    description: string;
    publicDoor?: boolean;
    /* Take it off the card the deposit saved instead of producing a link for
       her to pay. Set only by the office door; see the charge branch below. */
    chargeSavedCard?: boolean;
    /* The office's own id for this press of the button, so a double-tap is
       one charge. Required with chargeSavedCard. */
    clientChargeId?: string;
  },
): Promise<Response> {
  try {
    const profile = { company_id: a.companyId };
    const { jobSyncId, amount, kind, description } = a;
    const publicDoor = a.publicDoor === true;
    /* Belt and braces: door two returns long before it could reach makeLink
       with this set, but a homeowner-triggered off-session charge of her own
       card is the one thing that must be impossible by construction rather
       than by reading the call sites. */
    const chargeSavedCard = a.chargeSavedCard === true && !publicDoor;

    const { data: company, error: companyError } = await admin
      .from("companies")
      .select("name, stripe_account_id, subscription_plan, auto_charge_balance")
      .eq("id", profile.company_id).single();
    /* A FAILED READ IS NOT A COMPANY ON A LEGACY PLAN.
       This error used to be dropped. `company` is then undefined, which makes
       subscription_plan "" -- and "" PASSES the Solo paywall a few lines
       below, because a blank plan is how a hand-granted company from before
       plans is spelled. It would also name the customer's Stripe product
       "Fence work -- FenceFlowApp" rather than the contractor's business. */
    if (companyError) {
      console.error("create-payment-link company read", companyError.message);
      return json(publicDoor ? { code: "company_unreadable" } : {
        code: "company_unreadable",
        error: "Could not read your company's settings, so no payment was requested. Try again in a moment.",
      }, 500);
    }

    /* KEEP THE CARD FOR THE BALANCE -- only when this company has asked for
       it, and only on a deposit. See supabase_r40_auto_charge_balance.sql for
       why this is opt in and why the agreement cannot be collected later.

       A missing column reads as false rather than throwing: a company row
       written before r40 must not break the one path that takes money. */
    const keepCardForBalance = company?.auto_charge_balance === true && kind === "deposit";

    // No card fee on a customer's payment link. companies.pass_card_fee is
    // FenceFlowApp's own setting for the company's subscription price (see
    // create-checkout-session), not a surcharge a contractor passes on. The
    // fee_cents plumbing stays at zero so older rows and refunds still work.
    const stripeFee = 0;

    // Both gates sit ABOVE the processor branch and above the reuse of an
    // open link. They used to sit at the bottom, in the platform-Stripe path
    // only -- so a company that had connected Square walked straight past
    // them: a suspended company kept billing through us, and a Solo company
    // got the card payments the Crew plan is sold on, for the price of
    // choosing Square. The processor is a detail; who may raise money is not.
    // A company that is switched off may not raise money through us. This
    // function runs as the service role, so RLS is not watching it -- without
    // this check a suspended or lapsed company kept billing its customers
    // through FenceFlowApp while its own account was shut.
    /* FAILS CLOSED, and this is the third copy of the same mistake --
       lead-intake and send-follow-ups both had it. The error was dropped and
       the test was `=== false`. company_allowed is a bare scalar subquery, so
       an id matching no row returns NULL, and a failed RPC gives undefined:
       neither is `false`, so both walked through the gate whose own comment
       above says a shut company kept billing its customers. mail-send's shape
       is the one that closes the NULL case too. */
    const { data: entitled, error: entitledError } = await admin
      .rpc("company_allowed", { cid: profile.company_id });
    if (entitledError || entitled !== true) {
      if (entitledError) {
        console.error("create-payment-link company_allowed", entitledError.message);
      }
      /* The HOMEOWNER may be standing at this door, and this sentence is
         written for the office -- it names the Billing tab. openLinkRefusal
         and the outer catch both take care of this; these two refusals did
         not, and quote.html prints whatever `error` it is handed. A customer
         should not learn their contractor's account is in arrears. */
      return json(publicDoor ? { code: "company_not_active" } : {
        code: "company_not_active",
        error: "This FenceFlowApp account is not active. Check the Billing tab.",
      }, 403);
    }

    // Card payments are sold with the Crew plan. Enforced here rather than in
    // any client, because a client that forgets is not a paywall. A blank plan
    // is a hand-granted company from before plans existed -- no cap applies.
    if ((company?.subscription_plan ?? "").toLowerCase() === "solo") {
      // Which plan the contractor bought is their business, not their
      // customer's. The code is enough for the page to say something of its
      // own in the reader's language.
      return json(publicDoor ? { code: "card_not_on_this_plan" } : {
        code: "card_not_on_this_plan",
        error: "Card payments are part of the Crew plan. Upgrade in the dashboard's Billing tab.",
      }, 403);
    }

    // A link may not ask for more than the job still owes.
    //
    // The office door takes its amount from the request body and checked only
    // that it was a number of at least fifty cents. Nothing recomputed it and
    // nothing capped it, so whatever the client sent became a real charge on a
    // real card. A report already exists that finds links exceeding the
    // contract total, which means this was known to be possible -- but a report
    // finds it after the customer has been asked, and by then it is a phone
    // call from somebody who trusted the number.
    //
    // This is not about a dishonest contractor. An owner overcharging their own
    // customer is their business, not a privilege they lack. It is about the
    // ordinary mistake: the app and the quote page disagree about what a
    // part-paid deposit means -- one offers the rest of the deposit, the other
    // the rest of the job -- so Request Payment can raise a five-figure link
    // when somebody meant to ask for a few hundred.
    //
    // Deliberately silent when the total is unknown. A job with no contract
    // total yet is normal early on, and refusing a deposit because the job has
    // not been priced would break the common case to prevent an unusual one.
    // The customer-facing door never trusts a supplied figure, it recomputes
    // from stored data -- but it still goes through the open-link half below,
    // because a deposit it computes correctly can still sit beside a balance
    // link the office sent.
    //
    // A failed read refuses rather than passing. The job read used to discard
    // its error, so a read that failed looked exactly like a job with no total
    // -- the one state in which the cap waves everything through. The
    // open-links read is held to the same rule: failing must not read as
    // "nothing open".
    //
    // The cap is measured against what the customer accepted while that
    // acceptance stands, not against a contract_total an old phone build may
    // have moved since (see the top of this file). The read falls back to the
    // old column list only when the database has no accepted_total yet.
    // cancelled_at and cancellation_retained arrived in the same migration (r45).
    const jobColumns = "contract_total, amount_paid, refunded_amount, quote_approved_at, cancelled_at, cancellation_retained, status, deleted_at";
    let { data: jobRow, error: jobReadError } = await admin
      .from("jobs")
      .select(`${jobColumns}, ${ACCEPTANCE_COLUMNS}`)
      .eq("company_id", profile.company_id)
      .eq("sync_id", jobSyncId)
      .maybeSingle();
    if (jobReadError && lacksAcceptanceColumns(jobReadError)) {
      ({ data: jobRow, error: jobReadError } = await admin
        .from("jobs")
        .select(jobColumns)
        .eq("company_id", profile.company_id)
        .eq("sync_id", jobSyncId)
        .maybeSingle());
    }
    const { data: openLinks, error: openReadError } = await admin
      .from("job_payments")
      .select("id, kind, amount_cents, processor, livemode, stripe_id, external_id")
      .eq("company_id", profile.company_id)
      .eq("job_sync_id", jobSyncId)
      .eq("status", "pending");
    if (jobReadError || openReadError || !Array.isArray(openLinks)) {
      console.error("create-payment-link open links",
        jobReadError?.message ?? openReadError?.message ?? "no rows array");
      return json(publicDoor ? { code: "open_links_unreadable" } : {
        code: "open_links_unreadable",
        error: "Could not check what this job already owes and has open, so no link was made. Try again in a moment.",
      }, 500);
    }

    // No such job is not a job without a price. The cap below is silent on a
    // missing total, so any figure went through here, and the money could not
    // be recorded against anything. The usual cause is a job made on a phone
    // that has not synced yet, so that is what the sentence says.
    if (!jobRow) {
      return json(publicDoor ? { code: "quote_unavailable" } : {
        code: "job_not_found",
        error: "This job is not in the cloud yet, so no payment was requested. Let the phone finish syncing, then try again.",
      }, 404);
    }
    // Before anything is made or charged: the second look in handOut closes a
    // link on a deleted job, but a saved-card charge never reaches it.
    if (jobRow.deleted_at) {
      return json(publicDoor ? { code: "quote_unavailable" } : {
        code: "job_deleted",
        error: "This job was deleted, so no payment was requested. Restore it first if the customer still owes something.",
      }, 409);
    }

    // Cancelled in the moment between door two's own check and this read.
    if (publicDoor && jobRow?.cancelled_at) return json({ code: "job_cancelled" }, 409);

    // Taking money off a saved card with nobody present needs a job that is
    // still on. An ordinary link is left alone: the company may be owed part of
    // a cancelled job, and the customer decides whether to pay a link.
    if (chargeSavedCard && jobRow?.cancelled_at) {
      return json({
        code: "job_cancelled",
        error: "This job is cancelled, so the saved card was not charged. If the customer still owes something, send a payment link instead.",
      }, 409);
    }

    // The same failed-read rule for the change orders an accepted price needs.
    const acceptance = jobRow ? await acceptanceFor(admin, profile.company_id, jobSyncId, jobRow) : null;
    if (jobRow && !acceptance) {
      console.error("create-payment-link change orders unreadable", jobSyncId);
      return json(publicDoor ? { code: "open_links_unreadable" } : {
        code: "open_links_unreadable",
        error: "Could not check what this job already owes and has open, so no link was made. Try again in a moment.",
      }, 500);
    }
    // planOpenLinks caps against contract_total; hand it the billable figure
    // in that slot, so its tested arithmetic is unchanged and only the total
    // it measures against moves.
    //
    // While a re-approval is pending (acceptance.reapprovalRequiredAt set),
    // billableTotal() -- called through depositFigures() below -- deliberately
    // falls back to the LIVE contract_total: "the old accepted figure does not
    // stand" (quote-deposit.ts). That is correct for a figure meant to show
    // what the drawing prices out to today, but wrong for a CAP on what may be
    // billed, because the live figure is exactly the one the customer has not
    // agreed to -- that is what a pending re-approval means. Door two (the
    // homeowner's own quoteToken link, above) never reaches this arithmetic at
    // all in that state: reapp_withdraw_approval() clears quote_approved_at to
    // null when it sets reapproval_required_at, so door two's own
    // `if (!qjob.quote_approved_at)` refuses it first (reapproval_pending). Door one
    // (here) has no equivalent gate, so nothing stopped it from billing the
    // live, un-agreed figure -- real money, on two real jobs (James Bond:
    // signed $35,240, live $36,290; John Beaunissant: signed $15,540, live
    // $16,000), both with a re-approval pending and nothing paid.
    //
    // The chosen behaviour: nobody -- office or homeowner -- may raise a
    // charge above the price the customer last actually agreed to while that
    // agreement is withdrawn. So the cap here is accepted_total itself, not
    // billableTotal()'s live fallback, whenever a re-approval is pending.
    // accepted_total is untouched by the withdrawal (reapp_withdraw_approval's
    // own UPDATE deliberately never writes it -- "a withdrawal freezes the
    // price exactly where it was"), so it is still there to cap against even
    // though quote_approved_at -- the timestamp billableTotal's own date
    // arithmetic needs -- was cleared along with it. This is deliberately NOT
    // a silent clamp: a request that exceeds the accepted price is REFUSED
    // below with a reason the office can act on, never quietly reduced to
    // accepted_total and billed anyway -- billing $35,240 on a job the office
    // believes is $36,290 would be its own kind of wrong. A request that does
    // NOT exceed the accepted price still goes through normally: a deposit or
    // a balance within what was already agreed needs no fresh approval.
    //
    // Untouched by this: a job with no re-approval pending (reapprovalRequiredAt
    // is falsy, so this branch is skipped entirely and depositFigures() runs
    // exactly as before); a job with no accepted_total on record, where there
    // is nothing yet to anchor a cap to and the existing "nothing anchors the
    // price: contract_total" fallback still applies; a signed change order
    // that legitimately raises the accepted price (billableTotal's own
    // change-order arithmetic is untouched -- this only replaces its
    // reapproval-pending escape hatch, not its normal path); a deposit link, a
    // balance link, and the Square path as well as the Stripe one, since all
    // of them share this same billedJob and the same planOpenLinks() call.
    //
    // A CANCELLED job is capped at the amount kept, whatever was agreed before:
    // the rest of the price is for a fence that will not be built. A kept amount
    // of zero is refused here, because planOpenLinks reads a zero total as "not
    // priced yet" and would let any figure through.
    const keptCap = cancelledBillingCap(jobRow);
    if (keptCap != null && keptCap <= 0.005) {
      return json({
        code: "cancelled_nothing_owed",
        error: "This job is cancelled and nothing was kept, so there is nothing to ask the customer for.",
      }, 400);
    }
    const reapprovalCap = reapprovalBillingCap(acceptance);
    const billedJob = jobRow && keptCap != null
      ? { ...jobRow, contract_total: keptCap }
      : jobRow && acceptance
      ? {
        ...jobRow,
        contract_total: reapprovalCap ?? depositFigures({
          depositAmount: 0,
          contractTotal: jobRow.contract_total,
          amountPaid: 0,
          refundedAmount: 0,
          ...acceptance,
        }).total,
      }
      : jobRow;

    const live = liveNow();
    // Door two works its balance out as everything still owed. The office types
    // its own figure, which may be for part of it.
    // Only once the fence is up, the one case quote.html asks for the balance
    // (quote-view's workFinished). Before that, anyone holding the link could
    // send {kind:"balance"} and switch off every open link on the job, the
    // deposit link the office emailed included, and the office's next deposit
    // request was then refused as more than owed. Earlier, a balance from this
    // door replaces only balance links and counts the others like any request.
    const everything = publicDoor && sameAsk(kind, "balance") && jobRow.status === "COMPLETED";
    const plan = planOpenLinks(billedJob, openLinks as OpenLink[], { kind, amountCents: amount, everything }, live);
    if (!plan.ok) {
      // First, so a job cancelled while a re-approval was pending is never told
      // to go and get the new price approved.
      if (keptCap != null) {
        if (plan.code === "over_owed_with_open_links") return openLinkRefusal(plan.code, plan, publicDoor);
        return json({
          code: plan.code,
          error: plan.code === "paid_in_full"
            ? `This job is cancelled, and the ${keptCap.toFixed(2)} you kept is already paid. Nothing further is owed.`
            : `This job is cancelled, so the customer owes only what you kept (${keptCap.toFixed(2)}). ` +
              `${(plan.stillOwedCents / 100).toFixed(2)} of that is still unpaid.`,
        }, 400);
      }
      // Name the reapproval reason explicitly rather than letting this read
      // as an ordinary over-owed typo to fix: "that is more than this job
      // still owes" invites lowering the number and trying again, which is
      // still billing money nobody has agreed to. "waiting for the customer
      // to approve a new price" tells the office the actual next step.
      if (reapprovalCap != null && (plan.code === "over_owed" || plan.code === "over_owed_with_open_links")) {
        return json({
          code: "reapproval_pending",
          error: publicDoor
            ? "The price changed after you approved it. Please approve the new price first. " +
              "You have agreed to " + reapprovalCap.toFixed(2) + " so far."
            : "This job is waiting for the customer to approve a new price, so a link cannot ask for " +
            "more than the " + reapprovalCap.toFixed(2) + " they already agreed to. Ask them to approve " +
            "the new drawing, or lower the amount.",
        }, 400);
      }
      if (plan.code === "over_owed") {
        return json({
          code: plan.code,
          error: "That is more than this job still owes (" +
            (plan.stillOwedCents / 100).toFixed(2) +
            "). Check the amount before asking the customer for it.",
        }, 400);
      }
      if (plan.code === "paid_in_full") {
        return json({
          code: plan.code,
          error: "This job is already paid in full. Nothing further is owed.",
        }, 400);
      }
      return openLinkRefusal(plan.code, plan, publicDoor);
    }

    // Which processor this company takes card payments through.
    //
    // One place decides, so adding a third means adding a branch here and a
    // webhook, not rethinking the flow. The credential lives in
    // payment_connections, which no client can read -- only this function,
    // holding the service role. Read before the reuse below, because
    // switching off an older Square link needs the same token.
    const { data: conn, error: connError } = await admin
      .from("payment_connections")
      .select("company_id, processor, external_id, access_token, refresh_token, token_expires_at, display_name")
      .eq("company_id", profile.company_id)
      .maybeSingle();
    // Unreadable is not "none": that goes on to our own Stripe account, so a
    // contractor on Square would have had the money taken somewhere else.
    if (connError) {
      console.error("create-payment-link connection", connError.message);
      return json(publicDoor ? { code: "processor_unreadable" } : {
        code: "processor_unreadable",
        error: "Could not check how your business takes card payments, so no link was made. Try again in a moment.",
      }, 500);
    }
    const processor = (conn?.processor ?? "none").toLowerCase();
    const squareToken = await squareTokenFor(admin, conn, live);
    const squareHost = squareHostFor(live);

    // Switch off the given open links (see supersedeOpenLinks), or say why not.
    const replaceOpenLinks = async (rows: OpenLink[]): Promise<{ refused: Response } | { ids: string[] }> => {
      if (!rows.length) return { ids: [] };
      const done = await supersedeOpenLinks(rows, openLinkDeps(admin, profile.company_id, live, squareToken));
      if (done.ok) return { ids: done.ids };
      console.error("create-payment-link supersede", done.code, done.row?.id, done.detail);
      return {
        refused: openLinkRefusal(done.code, {
          kind: String(done.row?.kind ?? ""),
          amountCents: Number(done.row?.amount_cents ?? 0),
          detail: done.detail,
        }, publicDoor),
      };
    };

    // Look again once the new link is recorded, and only then hand one out.
    //
    // Everything above was decided on a read taken before the link existed. Two
    // tabs pressing Pay together both read "nothing open" and both made a link,
    // and the customer could pay the same deposit twice. Each request records
    // its link FIRST and reads SECOND, so whichever reads last sees both, and
    // linkThatStands makes them agree on the one to keep.
    //
    // The same read catches a deposit and a balance made together that ask for
    // more than the job owes, and a job cancelled in between. The office sets
    // cancelled_at before it asks for open links to be closed, so a link that
    // missed that sweep sees the date here.
    //
    // Whenever this refuses it closes its own link: nobody has been given it.
    const handOut = async (
      mine: { processor: "stripe" | "square"; stripe_id?: string; external_id?: string; payment_url: string },
      answer: Record<string, unknown>,
    ): Promise<Response> => {
      const deps = openLinkDeps(admin, profile.company_id, live, squareToken);
      const refuse = async (response: Response): Promise<Response> => {
        try {
          await deps.switchOff({ id: "", kind, amount_cents: amount, ...mine });
          // By its URL: the row's id is not known here, and the read that would
          // have given it may be the thing that failed.
          const { error } = await admin.from("job_payments")
            .update({ status: "superseded" })
            .eq("company_id", profile.company_id)
            .eq("job_sync_id", jobSyncId)
            .eq("payment_url", mine.payment_url)
            .eq("status", "pending");
          if (error) throw new Error(error.message);
        } catch (e) {
          // Its row is still pending, so the next request for this job sees it
          // and closes it or hands it back.
          console.error("create-payment-link close own link", jobSyncId, e instanceof Error ? e.message : String(e));
        }
        return response;
      };
      const changed = (row?: OpenLink) => refuse(openLinkRefusal("open_link_changed", {
        kind: String(row?.kind ?? kind), amountCents: Number(row?.amount_cents ?? amount),
      }, publicDoor));

      const { data: jobNow, error: jobNowError } = await admin.from("jobs")
        .select("cancelled_at, deleted_at, status")
        .eq("company_id", profile.company_id)
        .eq("sync_id", jobSyncId)
        .maybeSingle();
      const { data: rowsNow, error: rowsNowError } = await admin.from("job_payments")
        .select("id, kind, amount_cents, processor, livemode, stripe_id, external_id, payment_url, created_at")
        .eq("company_id", profile.company_id)
        .eq("job_sync_id", jobSyncId)
        .eq("status", "pending");
      if (jobNowError || rowsNowError || !Array.isArray(rowsNow)) {
        console.error("create-payment-link second look",
          jobNowError?.message ?? rowsNowError?.message ?? "no rows array");
        return await refuse(json(publicDoor ? { code: "open_links_unreadable" } : {
          code: "open_links_unreadable",
          error: "Could not check what this job already owes and has open, so no link was made. Try again in a moment.",
        }, 500));
      }

      // Only when it happened since the first read: the office may still ask
      // for the amount kept on a job that was already cancelled.
      if ((jobNow?.cancelled_at && !jobRow?.cancelled_at) || jobNow?.deleted_at) {
        return await refuse(json(publicDoor ? { code: "job_cancelled" } : {
          code: "job_cancelled",
          error: "This job was cancelled or deleted while the link was being made, so the link was closed.",
        }, 409));
      }

      // Marked Declined since the first read. A job that was Declined already is
      // the office making the link for a fresh quote.
      if (jobNow?.status === "DECLINED" && jobRow?.status !== "DECLINED") {
        return await refuse(json(publicDoor ? { code: "quote_unavailable" } : {
          code: "job_declined",
          error: "This job was marked Declined while the link was being made, so the link was closed.",
        }, 409));
      }

      // She asked to cancel in another tab since door two looked. Asking closes
      // the links it finds, and this one may have been recorded just after.
      // The same question door two asks, for the same door only.
      if (publicDoor && jobNow?.status !== "COMPLETED") {
        const { data: askedNow, error: askedNowError } = await admin.from("job_cancel_requests")
          .select("asked_at")
          .eq("company_id", profile.company_id)
          .eq("job_sync_id", jobSyncId)
          .is("resolved_at", null)
          .maybeSingle();
        if (askedNowError && !noRequestsTable(askedNowError)) {
          console.error("create-payment-link second look", askedNowError.message);
          return await refuse(json({ code: "cancel_request_unreadable" }, 500));
        }
        if (askedNow) return await refuse(json({ code: "cancel_requested", askedAt: askedNow.asked_at }, 409));
      }

      const rows = rowsNow as RacingLink[];
      const planNow = planOpenLinks(billedJob, rows, { kind, amountCents: amount }, live);
      if (!planNow.ok) return await refuse(openLinkRefusal(planNow.code, planNow, publicDoor));

      const sameKind = rows.filter((r) => sameAsk(r.kind, kind) && stillTakesMoney(r, live));
      // No URL means a saved card is being charged for this very thing.
      const charging = sameKind.find((r) => !r.payment_url);
      if (charging) return await changed(charging);

      const stands = linkThatStands(sameKind);
      // Nothing standing: ours was already replaced by a later request.
      if (!stands || Number(stands.amount_cents) !== amount) return await changed(stands ?? undefined);

      for (const row of sameKind.filter((r) => r.id !== stands.id)) {
        const done = await supersedeOpenLinks([row], deps);
        if (done.ok) continue;
        if (done.code === "open_link_changed") {
          // The other request is closing the same one. Paid is another matter.
          const { data: after } = await admin.from("job_payments")
            .select("status")
            .eq("id", row.id)
            .eq("company_id", profile.company_id)
            .maybeSingle();
          if (after?.status === "superseded") continue;
          return await changed(row);
        }
        console.error("create-payment-link second look", done.code, row.id, done.detail);
        return await refuse(openLinkRefusal(done.code, {
          kind: String(row.kind), amountCents: Number(row.amount_cents), detail: done.detail,
        }, publicDoor));
      }
      return json(stands.payment_url === mine.payment_url ? answer : { url: stands.payment_url });
    };

    // Already asked for, and not yet paid? Hand back the same link.
    //
    // A homeowner pressing "Pay deposit" twice made two rows carrying the same
    // order id, and the webhook gave up on finding two where it expected one.
    //
    // THAT PART IS HISTORY, and the reason is kept as history rather than as a
    // reason: square-webhook now orders by created_at and takes limit(1), and
    // the database carries a unique index on (processor, external_id) where
    // external_id <> '', so two such rows can neither exist nor confuse the
    // webhook. The guard stays because the other half of it was never about
    // the webhook -- two live links for one job is a homeowner who can pay
    // twice -- but a comment that justifies a guard with a fault that has been
    // fixed is how a guard gets removed by somebody who checks.
    //
    // Deliberately before the processor is chosen. The first version of this
    // guard sat inside the Square branch because that is where the audit found
    // the fault; testing it produced two Stripe rows carrying one order id
    // within the minute. The defect was never Square's, it was this function's.
    //
    // Only a link in the processor's current mode that the processor says is
    // still active (pickReusableLink). This lookup used to hand back whatever
    // pending row matched on job, kind and amount. After go-live that included
    // a TEST-mode link: HTTP 200, no processor call, and a checkout that
    // declines the customer's real card. Rows passed over here are not an
    // error -- the request carries on to a new link, and the normal
    // replacement below retires them.
    const { data: openRows } = await admin
      .from("job_payments")
      .select("id, kind, payment_url, processor, livemode, stripe_id, external_id")
      // Scoped to the company, and that is not decoration. A job's sync_id is
      // generated on a phone and the database only makes it unique PER COMPANY
      // -- jobs_company_sync_id_idx is on (company_id, sync_id), not on sync_id
      // alone. So two companies can hold the same job id, and this lookup
      // matched on job id, kind and amount with no company at all. It could
      // hand one company's contractor a live checkout link belonging to another
      // company's customer. Every other query in this file that touches
      // job_sync_id was already scoped; this one was the exception.
      .eq("company_id", profile.company_id)
      .eq("job_sync_id", jobSyncId)
      .eq("amount_cents", amount)
      // A link made before the fee setting changed must not be handed out.
      .or("processor.eq.square,fee_cents.eq." + stripeFee)
      // No deleted_at filter: this table has no such column, and asking for
      // one made the whole query fail, which left the guard silently never
      // firing. Found by testing it rather than by reading it back.
      .eq("status", "pending")
      // More than one, so a stale row that happens to come first cannot hide
      // a good one behind it. Each candidate may cost one processor read.
      .limit(10);
    const reusable = await pickReusableLink(
      // The kind is tested here, not in the query: see sameAsk.
      (Array.isArray(openRows) ? (openRows as ReuseCandidate[]) : []).filter((r) => sameAsk(r.kind, kind)),
      live,
      async (row) => {
        const p = String(row.processor ?? "stripe").toLowerCase();
        if (p === "stripe") return await stripeLinkStillActive(row, live);
        if (p === "square") {
          return await squareLinkStillActive(row, squareHost, squareToken);
        }
        return false;
      },
    );
    if (reusable) {
      // Handing it back is not a new link, but any OTHER open link of the
      // same kind is a duplicate beside it -- a double-tap from before this
      // guard, or two requests that raced past it -- and would let the
      // customer pay the same thing twice. Those are switched off first, by
      // the same rule a new link follows; if they cannot be, nothing is
      // handed out.
      const reusedId = String(reusable.id ?? "");
      const dupes = plan.replace.filter((r) => String(r.id) !== reusedId);
      const dupesOff = await replaceOpenLinks(dupes);
      if ("refused" in dupesOff) return dupesOff.refused;
      return json({ url: reusable.payment_url });
    }

    if (processor === "square") {
      if (!conn?.access_token || !conn?.external_id) {
        return json({
          error: "Square is your chosen card processor but the account is not connected yet. " +
                 "Connect it from the Billing tab, or take this payment as cash, check or " +
                 "card by phone and record it on the job.",
        }, 409);
      }

      const host = (Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production"
        ? "https://connect.squareup.com"
        : "https://connect.squareupsandbox.com";

      // Which of the merchant's locations to bill against. Square requires
      // one, and a merchant can have several: prefer the one Square itself
      // marks as the main location, which is what a fencing contractor means
      // by "my business", then a physical one, then whatever is active. This
      // used to take the first ACTIVE in Square's response order while the
      // comment claimed it took the main one -- a multi-location merchant
      // could have deposits booked against the wrong location, which moves
      // their Square reporting and their deposit routing.
      const locRes = await fetch(`${host}/v2/locations`, {
        headers: {
          Authorization: `Bearer ${squareToken}`,
          "Square-Version": "2025-01-23",
        },
      });
      const locBody = await locRes.json().catch(() => ({}));
      /* SAY WHICH THING IS WRONG. locRes.ok was never checked, and a refused
         response carries no `locations`, so a DEAD TOKEN produced the message
         below -- "check the account is fully set up in Square" -- about an
         account that is perfectly set up. squareTokenFor renews the token
         before it expires, so what is left here is access that cannot be
         renewed: the contractor ended it at Square, or it lapsed before
         renewing existed. Connecting again is the only fix, and the message
         names the button that does it. */
      if (!locRes.ok) {
        const dead = locRes.status === 401 || locRes.status === 403;
        return json({
          error: dead
            ? "Square is no longer accepting this connection. Press \"Connect Square again\" in the " +
              "Billing tab, or take this payment as cash, check or card by phone and record it on the job."
            : "Square could not be reached just now, so no payment request was made. " +
              "Try again in a minute.",
        }, dead ? 409 : 502);
      }
      const active = (locBody?.locations ?? []).filter((l: any) => l.status === "ACTIVE");
      const locationId = (
        active.find((l: any) => l.is_main_location === true) ??
        active.find((l: any) => l.type === "PHYSICAL") ??
        active[0]
      )?.id;
      if (!locationId) {
        return json({
          error: "Square did not return an active location for your account. " +
                 "Check the account is fully set up in Square, then try again.",
        }, 502);
      }

      // The older links of this kind go first -- after everything above that
      // can still refuse, and before a new link exists.
      const replacedSq = await replaceOpenLinks(plan.replace);
      if ("refused" in replacedSq) return replacedSq.refused;

      // Unchanged when nothing was replaced, so a double-tap still repeats the
      // same key and Square still refuses the second. When a link WAS
      // replaced the key has to move: asking for $A, then $B, then $A again
      // would otherwise replay the first $A link -- the one just deleted --
      // and leave the job with no live link at all.
      //
      // The same goes for a link closed earlier, when its quote ran out or the
      // job was cancelled: the old key would bring the closed link back, and it
      // could not be recorded. If this read fails the old key is used, and the
      // worst case is that refusal.
      let retired = replacedSq.ids;
      if (!retired.length) {
        const { data: shut, error: shutError } = await admin.from("job_payments")
          .select("id")
          .eq("company_id", profile.company_id)
          .eq("job_sync_id", jobSyncId)
          .eq("processor", "square")
          .eq("kind", kind)
          .eq("amount_cents", amount)
          .eq("status", "superseded");
        if (shutError) console.error("create-payment-link closed links", shutError.message);
        retired = (shut ?? []).map((r: { id: unknown }) => String(r.id));
      }
      const idemSource = `${jobSyncId}-${kind}-${amount}` +
        (retired.length ? `-replaces-${[...retired].sort().join(",")}` : "");
    const idemDigest = await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(idemSource));
    const idemKey = [...new Uint8Array(idemDigest)]
      .map((n) => n.toString(16).padStart(2, "0")).join("").slice(0, 45);

    const linkRes = await fetch(`${host}/v2/online-checkout/payment-links`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${squareToken}`,
          "Square-Version": "2025-01-23",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // Square rejects a repeat of the same key, which is what stops a
          // double-tap becoming two payment requests for one job.
          //
          // Hashed rather than truncated. A job id is 36 characters and
          // "-deposit-" is nine, which is exactly the 45 the key was being cut
          // to -- so the amount, the one part that distinguishes one request
          // from the next, was sliced off every time. Change a deposit from
          // $3,680 to $5,000, send it again, and Square returned the original
          // $3,680 link while our own records said $5,000 was pending.
          idempotency_key: idemKey,
          quick_pay: {
            name: `${description} -- ${company?.name ?? "FenceFlowApp"}`,
            price_money: { amount, currency: "USD" },
            location_id: locationId,
          },
        }),
      });
      const linkBody = await linkRes.json().catch(() => ({}));
      const link = linkBody?.payment_link;
      if (!linkRes.ok || !link?.url) {
        const why = linkBody?.errors?.[0]?.detail ?? "Square would not create the payment link.";
        return json({ error: why }, 502);
      }
      /* REFUSED RATHER THAN RECORDED UNMATCHABLY. external_id is NOT NULL
         DEFAULT '' and the unique index on (processor, external_id)
         deliberately excludes '', so an empty id used to insert cleanly and
         this function answered 200 with a live checkout URL. square-webhook
         matches payments on (processor, external_id) and can never match an
         empty one: the customer pays, the money reaches the merchant, nothing
         is recorded against the job, and the balance still reads in full.
         Defensive -- Square returns order_id for quick_pay -- but the failure
         mode is a paid job that looks unpaid, so it refuses instead. */
      const squareOrderId = String(link.order_id ?? link.id ?? "").trim();
      if (!squareOrderId) {
        return json({
          error: "Square created a checkout page but did not give it an order number, " +
                 "so it could not be tied to this job and has not been sent. Try again.",
        }, 502);
      }

      // The mapping back, recorded BEFORE the customer can pay.
      //
      // Square's webhook arrives carrying its own ids and nothing of ours, so
      // this row is the only thing that can say which job the money belongs
      // to. Writing it after handing out the link would leave a window where a
      // fast payment could not be placed.
      const { error: insertError } = await admin.from("job_payments").insert({
        company_id: profile.company_id,
        job_sync_id: jobSyncId,
        kind,
        amount_cents: amount,
        // Lower case, like every other row in this table. The column has no
        // check constraint, so 'usd' and 'USD' both store happily and any
        // report that groups or filters by it silently splits one currency in
        // two. Square's OWN api field above stays upper case: that is ISO, and
        // theirs to specify.
        currency: "usd",
        status: "pending",
        payment_url: link.url,
        processor: "square",
        external_id: squareOrderId,
        livemode: (Deno.env.get("SQUARE_ENVIRONMENT") ?? "sandbox") === "production",
      });
      if (insertError) {
        // Two tabs at once send Square the same key, and Square gives both the
        // same link. The second cannot record it twice (one row per order), but
        // it is the same open link for the same amount, so it is the right one
        // to hand back. The request that recorded it does the second look.
        const { data: twin } = await admin.from("job_payments")
          .select("payment_url")
          .eq("company_id", profile.company_id)
          .eq("job_sync_id", jobSyncId)
          .eq("processor", "square")
          .eq("external_id", squareOrderId)
          .eq("status", "pending")
          .maybeSingle();
        if (twin?.payment_url) return json({ url: twin.payment_url });
        console.error("create-payment-link insert", insertError.message);
        return json({
          error: "The payment link was created but could not be recorded against the job, " +
                 "so it has not been sent. Try again.",
        }, 500);
      }

      return await handOut(
        { processor: "square", external_id: squareOrderId, payment_url: link.url },
        { url: link.url },
      );
    }

    const account = conn?.external_id || company?.stripe_account_id || undefined;

    // A connected account is refused rather than quietly taking money we
    // cannot record.
    //
    // Setting Stripe-Account creates the payment link on the company's OWN
    // Stripe account, which is the point -- the money lands with them. But
    // Stripe then raises checkout.session.completed on THAT account, and
    // stripe-webhook is a platform endpoint that never looks at
    // event.account. The event does not arrive. So the homeowner pays, the
    // money reaches the contractor, and nothing on our side ever hears about
    // it: the job_payments row sits on "Waiting" for ever, the ledger never
    // gets its row, and the job on the phone keeps showing the full balance
    // owing. The customer insisting they already paid is the only way anybody
    // finds out.
    //
    // No company has connected an account yet, so nothing has been lost. This
    // refuses the first one instead of losing their first payment. Making it
    // work needs a Connect webhook endpoint and an event.account branch in
    // stripe-webhook that resolves the company by connected account id --
    // that is a feature, not a line of code, and it should be built
    // deliberately rather than discovered.
    if (account) {
      return json({
        error: "Card payments through your own Stripe account are not switched on yet. " +
               "Payments would reach your bank but would not be recorded against the job, " +
               "so the balance would stay wrong. Contact FenceFlowApp and we will set it up.",
      }, 501);
    }

    // The older links of this kind go first -- after everything above that
    // can still refuse, and before any Stripe object for the new one exists.
    const replaced = await replaceOpenLinks(plan.replace);
    if ("refused" in replaced) return replaced.refused;

    /* ---- the balance, taken off the card the deposit saved ---------------

       Reached only after the whole gauntlet above: the open-links plan, the
       over-owed cap and the re-approval cap have all passed, and any older
       link for this kind has been switched off. So `amount` here is a figure
       this job may be billed, which is the only reason it is safe to take it
       without asking her again. */
    if (chargeSavedCard) {
      if (!a.clientChargeId) {
        return json({ error: "No charge id was sent, so the card was not charged." }, 400);
      }

      /* Read on its own rather than widened into the jobColumns select above,
         so the ordinary link path cannot be affected by this at all -- not by
         a missing column, not by a failed read. */
      const { data: cardJob, error: cardReadError } = await admin
        .from("jobs")
        .select("stripe_customer_id, stripe_payment_method_id, card_consent_at, card_brand, card_last4")
        .eq("company_id", profile.company_id)
        .eq("sync_id", jobSyncId)
        .maybeSingle();
      if (cardReadError) {
        console.error("create-payment-link card read", cardReadError.message);
        return json({ error: "Could not check the card on file, so nothing was charged. Try again in a moment." }, 500);
      }

      /* card_consent_at is the permission, and its absence refuses even when
         a customer and a card are both stored. A stored card says Stripe CAN
         charge it; only the timestamp says she was told it WOULD be. */
      if (!cardJob?.card_consent_at || !cardJob?.stripe_payment_method_id || !cardJob?.stripe_customer_id) {
        return json({
          code: "no_saved_card",
          error: "There is no card on file for this job that the customer agreed could be charged, " +
                 "so nothing was charged. Email them for the balance instead.",
        }, 409);
      }

      let intent;
      const charge = () => stripe("/payment_intents", {
        amount: String(amount),
        currency: "usd",
        customer: String(cardJob.stripe_customer_id),
        payment_method: String(cardJob.stripe_payment_method_id),
        /* off_session says she is not here to authenticate, and confirm
           says take it now. Together they are what the agreement she gave
           at the deposit actually buys. */
        off_session: "true",
        confirm: "true",
        description,
        "metadata[job_sync_id]": jobSyncId,
        "metadata[company_id]": profile.company_id,
        "metadata[kind]": kind,
        "metadata[off_session]": "true",
      }, account, "ff-charge-" + a.clientChargeId);
      try {
        /* No answer is asked again once, with the SAME key: Stripe then repeats
           what it did the first time, so this can never be a second charge. */
        intent = await charge().catch((e) => {
          if (stripeRefused(e)) throw e;
          console.error("create-payment-link off-session charge, asking again", jobSyncId, String((e as Error)?.message ?? e));
          return charge();
        });
      } catch (e) {
        /* Still no answer. Saying "not charged" here got the customer charged
           again by the next press, which carries a new key. The code is the one
           the office page already stops on; if the money did move, the webhook
           records it on the job by itself. */
        if (!stripeRefused(e)) {
          console.error("create-payment-link off-session charge, no answer", jobSyncId, String((e as Error)?.message ?? e));
          return json({
            code: "charge_unrecorded",
            error: "Stripe did not answer, so we do not know whether the card was charged. " +
                   "Do not charge it again yet: wait a few minutes and see whether the payment shows on the job.",
          }, 502);
        }
        /* A card that needs her present fails HERE, which is the expected
           unhappy path rather than a bug: the office is told in words it can
           act on, and the balance email is the way through. */
        const why = String((e as Error).message ?? e);
        console.error("create-payment-link off-session charge", jobSyncId, why);
        return json({
          code: "charge_declined",
          error: "The card on file was not charged: " + why +
                 " Email the customer for the balance instead.",
        }, 402);
      }

      /* Recorded pending, never paid. Stripe's webhook credits it when the
         money is actually there -- the same rule the whole money path runs
         on, and the reason a payment that later reverses cannot leave this
         job reading settled. */
      const { error: chargeInsertError } = await admin.from("job_payments").insert({
        company_id: profile.company_id,
        job_sync_id: jobSyncId,
        kind,
        amount_cents: amount,
        currency: "usd",
        status: "pending",
        payment_url: "",
        processor: "stripe",
        fee_cents: stripeFee,
        // No link exists, so the payment intent IS the handle the webhook
        // matches on.
        external_id: String(intent.id ?? ""),
        livemode: intent.livemode === true,
      });
      if (chargeInsertError) {
        /* ONE CASE THAT IS NOT A FAILURE: the webhook got here first.

           This insert happens AFTER the charge is confirmed, so Stripe's
           payment_intent.succeeded can arrive before it. The webhook now
           writes the row itself from the intent's metadata when it finds
           none, and that row carries the same external_id -- which collides
           with this insert on the unique (processor, external_id) index.

           The money is charged AND recorded in that case, so telling the
           office "charged but not recorded, do not charge again" would be
           alarming and wrong. Checked by reading the row back rather than by
           parsing the error text, so it is the state of the books that
           decides, not a message Postgres is free to reword. */
        const { data: already } = await admin.from("job_payments")
          .select("id, status")
          .eq("processor", "stripe")
          .eq("external_id", String(intent.id ?? ""))
          .maybeSingle();
        if (!already) {
          /* The money may well have moved. Loud, and said plainly, because the
             books and Stripe now disagree and a person has to reconcile it. */
          console.error("create-payment-link charge insert", jobSyncId,
            String(intent.id ?? ""), chargeInsertError.message);
          return json({
            code: "charge_unrecorded",
            error: "The card was charged but the payment could not be recorded against the job. " +
                   "Do not charge again -- contact FenceFlowApp with this job so it can be put right.",
          }, 500);
        }
        console.log("create-payment-link: the webhook recorded this charge first",
          jobSyncId, String(intent.id ?? ""));
      }

      return json({
        charged: true,
        id: String(intent.id ?? ""),
        status: String(intent.status ?? ""),
        amountCents: amount,
        cardBrand: cardJob.card_brand ?? null,
        cardLast4: cardJob.card_last4 ?? null,
        livemode: intent.livemode === true,
      });
    }

    // Create the product inline with the price. This used to be a separate
    // /products call first: three sequential Stripe round trips on top of a
    // cold start was slow enough to look like the button did nothing.
    const price = await stripe("/prices", {
      "product_data[name]": `${description} -- ${company?.name ?? "FenceFlowApp"}`,
      unit_amount: String(amount),
      currency: "usd",
    }, account);

    const feePrice = stripeFee > 0 ? await stripe("/prices", {
      "product_data[name]": "Card processing fee",
      unit_amount: String(stripeFee),
      currency: "usd",
    }, account) : null;

    const linkFields = {
      "line_items[0][price]": price.id,
      "line_items[0][quantity]": "1",
      /* ONE PAYMENT PER LINK, ENFORCED BY STRIPE ITSELF.

         A Payment Link is reusable by default and nothing here deactivated
         it after it was paid -- the only deactivation in this file is on the
         replacement path, and the webhook never calls it. So a customer who
         paid a $2,000 deposit could reopen the emailed link and pay again:
         Stripe would hold $4,000, the books would say $2,000, and nobody
         would be told, because the webhook's own idempotency guard treats
         the second completed session as a duplicate delivery and does
         nothing.

         Stripe refusing the second checkout is the half that prevents the
         money moving at all. The webhook's second half -- recording an
         unexpected second payment loudly instead of silently -- is what
         catches it if this ever fails or an older link is still out there. */
      "restrictions[completed_sessions][limit]": "1",
      /* THE CARD IS KEPT, AND SHE IS TOLD SO ABOVE THE PAY BUTTON.

         setup_future_usage=off_session is what lets the balance be taken
         later without her present; customer_creation=always gives the card
         somebody to belong to, because Stripe will not keep one otherwise.

         The sentence is deliberately plain and names the condition -- when
         the work is finished -- rather than saying "for future payments",
         which tells her nothing about when or how much. */
      ...(keepCardForBalance ? {
        "customer_creation": "always",
        "payment_intent_data[setup_future_usage]": "off_session",
        "custom_text[submit][message]":
          "By paying, you agree that " + String(company?.name ?? "we").slice(0, 60) +
          " may charge this same card for the remaining balance once the work is finished." +
          " You will be emailed a receipt each time.",
      } : {}),
      ...(feePrice ? {
        "line_items[1][price]": feePrice.id,
        "line_items[1][quantity]": "1",
      } : {}),
      "metadata[job_sync_id]": jobSyncId,
      "metadata[company_id]": profile.company_id,
      "metadata[kind]": kind,
      /* So the webhook knows this particular payment carried an agreement.
         Read from the event rather than from the company's setting at the
         time the money lands: the setting may have been turned off in
         between, and what matters is what SHE was told when she paid. */
      ...(keepCardForBalance ? { "metadata[keeps_card]": "true" } : {}),
    };

    /* THE RESTRICTION IS BEST-EFFORT, AND ONLY THE RESTRICTION.

       restrictions[completed_sessions][limit] is a documented, long-standing
       Payment Links parameter, and the rest of this file proves the bracket
       convention works. But it is a parameter added on 20 Nov 2026 to a call
       that every customer payment goes through, and the failure mode if any
       connected account or API version refuses it is that NOBODY can be sent
       a payment link at all -- three days before a campaign whose point is
       getting customers who pay.

       So: if the only thing wrong with the request is the restriction, the
       link is created without it and the office is not told, because the
       webhook's half of this fix (recording a second payment loudly instead
       of silently) stands either way. A link with no restriction is what
       every link in a customer's inbox already is.

       Narrow on purpose. It retries ONLY when Stripe names `restrictions` in
       the error, so a declined account, a bad price or an outage still fails
       the way it always did rather than being quietly retried into a
       different request. */
    let link;
    try {
      link = await stripe("/payment_links", linkFields, account);
    } catch (e) {
      const why = String((e as Error).message ?? e);
      if (!/restrictions/i.test(why)) throw e;
      const { "restrictions[completed_sessions][limit]": _dropped, ...withoutRestriction } = linkFields;
      console.error("create-payment-link: Stripe refused the single-use restriction, " +
        "creating the link without it --", why);
      link = await stripe("/payment_links", withoutRestriction, account);
    }

    const { error: insertError } = await admin.from("job_payments").insert({
      company_id: profile.company_id,
      job_sync_id: jobSyncId,
      kind,
      amount_cents: amount,
      fee_cents: stripeFee,
      // Stated, not left to the column default. The default happens to be the
      // same today; a row whose currency depends on a default is a row that
      // changes meaning if the default ever does.
      currency: "usd",
      status: "pending",
      payment_url: link.url,
      stripe_id: link.id,
      // Recorded at creation, not inferred later. Whether this is real money
      // is a property of the key that made the link, and a job's balance is
      // summed within one mode so a test payment can never credit a live job.
      livemode: link.livemode === true,
    });
    if (insertError) {
      console.error("create-payment-link insert", insertError.message);
      throw new Error("Could not record the payment request. Try again in a moment.");
    }

    // Report which mode the key is operating in. Test and live keys behave
    // identically right up until a real card is charged, and the only visible
    // difference is a test card being declined -- which reads like a broken
    // integration, not like "this is billing real money".
    return await handOut(
      { processor: "stripe", stripe_id: link.id, payment_url: link.url },
      { url: link.url, id: link.id, livemode: link.livemode === true },
    );
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 400);
  }
}

/** Card fee passed to the customer, in cents: gross-up of 2.9% + 30c, capped at 3% of the amount. */
export function cardFeeCents(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  const grossUp = Math.ceil((amountCents + 30) / (1 - 0.029)) - amountCents;
  const cap = Math.floor(amountCents * 0.03);
  return Math.max(0, Math.min(grossUp, cap));
}
