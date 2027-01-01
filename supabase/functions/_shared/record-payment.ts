/**
 * Money arrived. Write it down, once, the same way for every processor.
 *
 * Stripe and Square tell us about a cleared payment in completely different
 * shapes, but what has to happen afterwards is identical: put a row in the
 * ledger, rebuild the job's paid figure from that ledger, and tell the phones.
 *
 * This exists as one module because the alternative is two implementations of
 * "how much has this customer paid", and this product has already been through
 * that once -- the app and the website worked the same figure out differently
 * and a job read $42,301 paid against $10,755 of records. One place, or it
 * happens again with a third processor.
 *
 * Everything here runs as the service role, so Row Level Security is not
 * watching. That is deliberate and it is why the callers must verify their
 * webhook signature BEFORE calling in.
 */

// For square-webhook, which takes everything it shares about payments from here.
export { currentSquareToken } from "./square-token.ts";
import {
  billableTotal,
  CHANGE_ORDER_COLUMNS,
  CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  changeOrderInputs,
  missingAcceptanceFlag,
} from "./quote-deposit.ts";

/**
 * A money write that is allowed to fail loudly.
 *
 * supabase-js does not throw when a write fails -- it returns { error } --
 * so every write below used to be awaited and ignored. A ledger row that
 * failed on a constraint or an outage still let this module return
 * { recorded: true }, and both webhooks answer the processor with whatever
 * this returns: Stripe or Square got a 200, never retried, and a cleared
 * payment or refund existed only in the processor's own dashboard. This is
 * the same mustWrite each webhook already applies to its own local writes;
 * it belongs here too because the ledger and job writes that matter most --
 * the ones both processors share -- live in this file, not in either caller.
 * Throwing here reaches each caller's top-level catch, which answers 500,
 * and both processors retry a 500. Retrying is safe because every write in
 * this module is an upsert keyed on the processor's own id, or an update
 * scoped to one job.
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
 * The read half of mustWrite: the rows, or a throw.
 *
 * A failed read also comes back as { data: null, error }, and every caller
 * here reads null as "there is no such row": not ours, nothing to book, answer
 * 200. So one database hiccup while a payment, a refund or a chargeback was
 * being looked up lost it for good, because the processor never retries a 200.
 * Null from this function means the row is not there. Not knowing throws, the
 * webhook answers 500, and the processor asks again.
 */
// deno-lint-ignore no-explicit-any
export async function mustRead(what: string, p: PromiseLike<{ data: any; error: unknown }>): Promise<any> {
  const { data, error } = await p;
  if (error) {
    const detail = typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
    console.error("payment read failed:", what, detail);
    throw new Error("could not " + what + ": " + detail);
  }
  return data;
}

export interface ClearedPayment {
  /** Which company the money belongs to. */
  companyId: string;
  /** The job it pays for, by the app's own sync id. */
  jobSyncId: string;
  /** Whole currency units, not cents. */
  amount: number;
  /** A stable id from the processor, so a replayed webhook cannot double-count. */
  externalId: string;
  /** 'stripe' | 'square' -- only used to make the ledger row readable. */
  processor: string;
  /** False for a test/sandbox payment. Test money never touches the books. */
  liveMode: boolean;
}

/**
 * Processors report the smallest unit, and which unit depends on the
 * currency. A yen amount divided by a hundred is simply wrong.
 */
export function minorToMajor(amountMinor: number, currency: string): number {
  const zeroDecimal = ["JPY", "KRW", "VND", "CLP", "ISK"];
  return zeroDecimal.includes(String(currency ?? "").toUpperCase()) ? amountMinor : amountMinor / 100;
}

/**
 * WHAT A JOB'S PAYMENT STATUS SHOULD BE, DECIDED IN ONE PLACE.
 *
 * There were three answers to this question in this codebase and they did not
 * agree. recordClearedPayment ranked and only ever raised; recordRefund ranked
 * and only ever lowered; and the Stripe webhook's own applyPaymentToJob wrote
 * a flat "DEPOSIT_PAID" with no rank at all -- so a $50 Stripe payment on a job
 * already PAID_IN_FULL stepped it BACKWARDS, and the office and the quote page
 * then told a settled customer they still owed money.
 *
 * That is the shape this project keeps meeting: two routes to one number. One
 * function, called by all three.
 *
 * `direction` is the half that genuinely differs and so stays a parameter
 * rather than being guessed from the figures:
 *   "up"   -- money arrived; the status may rise but must never fall, because
 *             the phone may have promoted the job on a total this server does
 *             not have.
 *   "down" -- money left; the status may fall but must never rise, because a
 *             refund cannot make a job more paid.
 *
 * A job with no contract_total -- one this server has never priced -- lands on
 * DEPOSIT_PAID whenever any net money is held, which is what both callers did
 * before: the `total > 0` guard is what decides that.
 */
export function nextPaymentStatus(args: {
  netPaid: number;
  contractTotal: number;
  current: string;
  direction: "up" | "down";
}): string {
  const RANK: Record<string, number> = { UNPAID: 0, DEPOSIT_PAID: 1, PAID_IN_FULL: 2 };
  const total = Number(args.contractTotal || 0);
  const net = Number(args.netPaid || 0);
  const wanted = net <= 0.005 ? "UNPAID"
    : (total > 0 && net >= total - 0.005) ? "PAID_IN_FULL"
    : "DEPOSIT_PAID";
  const current = String(args.current ?? "UNPAID");
  const wantedRank = RANK[wanted] ?? 0;
  const currentRank = RANK[current] ?? 0;
  if (args.direction === "up") return wantedRank > currentRank ? wanted : current;
  return wantedRank < currentRank ? wanted : current;
}

/** What a booking reads of the job beside its own columns: the acceptance. */
const ACCEPTANCE_COLUMNS = "accepted_total, signed_at, quote_approved_at, reapproval_required_at";

/**
 * One job, read for a money write: `columns` plus the acceptance columns
 * [paidInFullAt] needs. A database the price-stability columns never reached
 * (supabase_r6_price_stability.sql) is read with `columns` alone, so the
 * function books exactly as it did before rather than refusing every payment
 * until the SQL lands. Null means no such job; a failed read throws.
 */
// deno-lint-ignore no-explicit-any
export async function readJobForMoney(admin: any, what: string, companyId: string, jobSyncId: string,
  columns: string): Promise<any> {
  const read = (cols: string) => admin.from("jobs")
    .select(cols)
    .eq("company_id", companyId)
    .eq("sync_id", jobSyncId)
    .maybeSingle();
  let res = await read(columns + ", " + ACCEPTANCE_COLUMNS);
  if (res?.error && /accepted_total/.test(String(res.error?.message ?? ""))) res = await read(columns);
  return mustRead(what, Promise.resolve(res));
}

/**
 * THE FIGURE "PAID IN FULL" IS MEASURED AGAINST: what the customer agreed to.
 *
 * billableTotal (quote-deposit.ts), the rule the phone (JobMoney.billableTotal),
 * the office, the quote page and every payment link already bill against: the
 * accepted price plus extra work signed since, while an acceptance stands;
 * contract_total otherwise. The status used to be decided against
 * contract_total alone, which moves after acceptance (a price-job commit, an
 * old phone's live recompute): a job agreed at $9,710 whose contract_total
 * drifted to $13,410 stayed "Deposit paid" after the whole $9,710 came in, and
 * one that drifted down read "Paid in full" on a deposit and dropped off the
 * unpaid lists.
 *
 * The change orders are read only for a job whose accepted price stands (no
 * other job needs them), and a failed read throws: billing a total that
 * silently leaves signed extra work out is a guess, and the processor retries
 * a 500.
 */
// deno-lint-ignore no-explicit-any
export async function paidInFullAt(admin: any, companyId: string, jobSyncId: string, job: any): Promise<number> {
  const contractTotal = Number(job?.contract_total || 0);
  // No acceptance standing: billableTotal answers contract_total whatever the
  // orders say, so a payment is not held up on a read nothing would use.
  if (job?.accepted_total == null || job.reapproval_required_at || !(job.signed_at || job.quote_approved_at)) return contractTotal;
  const read = (cols: string) => admin.from("change_orders")
    .select(cols)
    .eq("company_id", companyId)
    .eq("job_sync_id", jobSyncId);
  let res = await read(CHANGE_ORDER_COLUMNS);
  if (res?.error && missingAcceptanceFlag(res.error)) res = await read(CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG);
  const orders = await mustRead("read the job's change orders", Promise.resolve(res));
  return billableTotal({
    depositAmount: null,
    contractTotal,
    amountPaid: null,
    refundedAmount: null,
    acceptedTotal: Number(job.accepted_total),
    signedAt: job.signed_at ?? null,
    quoteApprovedAt: job.quote_approved_at ?? null,
    reapprovalRequiredAt: job.reapproval_required_at ?? null,
    changeOrders: changeOrderInputs(orders),
  });
}

export interface ProcessorRefund {
  companyId: string;
  jobSyncId: string;
  /** Whole currency units, POSITIVE. The ledger row is written negative. */
  amount: number;
  /** The processor's own refund id -- stable across webhook retries. */
  refundId: string;
  processor: string;
  liveMode: boolean;
  reason?: string;
  /** When the refund was asked for at the processor (ms). It can complete weeks later. */
  madeAt?: number;
}

export interface RecordOutcome {
  recorded: boolean;
  reason: string;
  /** The company's paid total for that job afterwards, when there was one. */
  paidAfter?: number;
}

/**
 * THE DAY MONEY MOVED, AND THE NOTE, ARE WRITTEN ONCE.
 *
 * A processor tells us about the same money again -- a retry, Square's
 * payment.updated whenever anything about a completed payment changes, and
 * Stripe's refund.updated days after refund.created, when the bank's reference
 * arrives. The ledger upserts carried `received_at: now` and a fresh note every
 * time, so a deposit taken in November and refunded in part in December moved
 * to December in the ledger (one month's income lost it, the next gained it)
 * and a note the office had written on the row was wiped.
 *
 * On a conflict Postgres writes only the columns that are sent, so for a row
 * that is already there this answers nothing to send: the amount may still be
 * put right, the day and the note stay. Read or thrown, as everywhere here: a
 * failed look is not "not there yet".
 */
// deno-lint-ignore no-explicit-any
export async function firstTelling(admin: any, companyId: string, ledgerId: string,
  note: string): Promise<{ received_at?: string; note?: string }> {
  const known = await mustRead("look for this money in the ledger", admin.from("payment_records")
    .select("sync_id")
    .eq("company_id", companyId)
    .eq("sync_id", ledgerId)
    .maybeSingle());
  return known ? {} : { received_at: new Date().toISOString(), note };
}

export async function recordClearedPayment(
  admin: any,
  p: ClearedPayment,
): Promise<RecordOutcome> {
  if (!p.companyId || !p.jobSyncId) {
    return { recorded: false, reason: "no company or job on the payment" };
  }

  // A test payment is a test.
  //
  // Test and live money live in the same tables, and summing across both once
  // left a real job reading $57,240 paid against a $10,595 contract. The
  // direction of that error is what makes it dangerous: after go-live a
  // sandbox payment would credit a real customer as having paid, and the job
  // would show settled with no money moved.
  if (!p.liveMode) {
    return { recorded: false, reason: "sandbox payment, deliberately not booked" };
  }

  // The ledger row first, and it does not depend on the job existing.
  //
  // The app creates a job on the phone and uploads it on its next sync, so a
  // payment link sent from the office can easily be paid before the job row
  // reaches the cloud. Writing the ledger first means the money is recorded
  // either way, and the app rebuilds the paid figure from the ledger when the
  // job finally arrives.
  // The day it came is written once: see firstTelling.
  const ledgerId = `${p.processor}-${p.externalId}`;
  const once = await firstTelling(admin, p.companyId, ledgerId, "");
  await mustWrite("record the payment in the ledger",
    admin.from("payment_records").upsert({
    sync_id: ledgerId,
    company_id: p.companyId,
    job_sync_id: p.jobSyncId,
    amount: p.amount,
    method: "CARD",
    ...once,
    reference: p.externalId,
    recorded_by: p.processor === "square" ? "Square" : "Stripe",
  }, { onConflict: "company_id,sync_id" }));

  // Summed from the ledger rather than incremented, so a replayed webhook or a
  // manual correction cannot drift the total -- and so cash and cheque count
  // alongside the card, which is the same rule the app uses.
  const { data: ledger, error: ledgerError } = await admin.from("payment_records")
    .select("amount")
    .eq("company_id", p.companyId)
    .eq("job_sync_id", p.jobSyncId)
    .is("deleted_at", null);
  /* A FAILED READ IS NOT AN EMPTY LEDGER.
     This error used to be dropped. data comes back null, the reduce below
     makes that 0, and the job is then written amount_paid: 0 through a
     mustWrite that SUCCEEDS -- so a cleared payment left the job reading
     nothing paid and the webhook answered 200, which means Stripe never
     retried it.
     Throwing reaches the webhook's catch, which answers 500, and Stripe
     retries with backoff for hours. That is safe precisely because the
     ledger upsert above is keyed on the processor's own id: the retry
     re-upserts the same row and recomputes the total. */
  if (ledgerError) {
    throw new Error("could not read the ledger to total this job: " + ledgerError.message);
  }
  const paid = (ledger ?? []).reduce(
    (sum: number, r: any) => sum + Math.max(0, Number(r.amount || 0)), 0);

  // contract_total, refunded_amount and payment_status (and the acceptance,
  // readJobForMoney) join the read so the status below can be decided rather
  // than assumed. recordRefund reads the same for the same purpose.
  const job = await readJobForMoney(admin, "read the job this payment is for", p.companyId, p.jobSyncId,
    "id, sync_id, company_id, customer_name, deposit_amount, contract_total, refunded_amount, payment_status");

  if (!job) {
    return {
      recorded: true,
      reason: "ledger written; the job has not synced from the phone yet",
      paidAfter: paid,
    };
  }

  /* THE STATUS MOVES UP, OR IT DOES NOT MOVE.

     This used to write "DEPOSIT_PAID" flat, on the stated grounds that the
     server "does not have" the contract total and should not guess. It does:
     recordRefund, below, reads job.contract_total and ranks against it. The
     consequence was a job already PAID_IN_FULL being stepped BACKWARDS by its
     own balance payment -- the office and the quote page then both telling a
     settled customer they still owe money.

     recordRefund's ladder, mirrored. A payment may only raise the status; a
     refund may only lower it; neither can undo the other. A job with no
     contract_total -- never priced on the server -- still lands on
     DEPOSIT_PAID exactly as before, because the `total > 0` guard is what
     decides that, so nothing changes for a job this server has not priced. */
  const nextStatus = nextPaymentStatus({
    netPaid: paid - Number(job.refunded_amount || 0),
    contractTotal: await paidInFullAt(admin, p.companyId, p.jobSyncId, job),
    current: String(job.payment_status ?? "UNPAID"),
    direction: "up",
  });

  await mustWrite("mark the job paid",
    admin.from("jobs").update({
    amount_paid: paid,
    // Only when it moves. Square tells about the payment again around its
    // refund, and sending back the status read a moment ago put "Paid in full"
    // over the "Unpaid" the refund had just written.
    ...(nextStatus === job.payment_status ? {} : { payment_status: nextStatus }),
    // Latches the figure read-only in the app: what the processor reports is
    // the record, and typing over it is a discrepancy, not a correction.
    payments_from_processor: true,
    // No updated_at. That column is the edit clock last-edit-wins compares,
    // and money arriving is not an edit: bumping it here made the cloud row
    // "newer" than whatever a crew phone had changed offline, so that change
    // lost the race and was overwritten. Phones learn about the money from
    // the amount itself and from the ledger, never from the clock.
  }).eq("id", job.id));
  await settleAfterPayment(admin, p.companyId, p.jobSyncId, job.id, paid,
    nextStatus === job.payment_status ? null : nextStatus);

  return { recorded: true, reason: "recorded against the job", paidAfter: paid };
}

/**
 * How long after "Record refund" a refund made at the processor still means
 * that one. Counted from when it was MADE there: a refund can stay pending for
 * weeks, and is told to us as money gone only at the end of them.
 */
const BY_HAND_REFUND_MS = 7 * 86_400_000;

/**
 * THE SAME REFUND, ALREADY WRITTEN DOWN ON THE PHONE.
 *
 * The phone's "Record refund" says it only records, and sends the owner to the
 * processor's dashboard for the money itself. He did both, as told: his row and
 * the webhook's stood side by side, $500 back read as $1,000, and the balance
 * link asked the customer for the difference.
 *
 * His row is taken for this refund when it is on the same job, for the same
 * amount, from a week before the refund at most, and names no refund yet. It
 * then carries the processor's id, so a second refund of the same amount is its
 * own row, and the same one told again finds it. The phone writes such rows as
 * OTHER with no reference. A chargeback is nobody's "Record refund" and never
 * matches.
 */
// deno-lint-ignore no-explicit-any
async function refundRecordedByHand(admin: any, r: ProcessorRefund): Promise<{ sync_id: string; reference: string | null } | null> {
  if (!r.refundId || r.refundId.startsWith("dispute-")) return null;
  const rows = await mustRead("look for a refund recorded by hand", admin.from("payment_records")
    .select("sync_id, amount, method, reference, received_at")
    .eq("company_id", r.companyId)
    .eq("job_sync_id", r.jobSyncId)
    .is("deleted_at", null));
  // deno-lint-ignore no-explicit-any
  const same = (rows ?? []).filter((row: any) => row.method === "OTHER" &&
    Math.abs(Number(row.amount) + Math.abs(Number(r.amount))) < 0.005);
  const now = Date.now(), madeAt = Number.isFinite(r.madeAt) ? Math.min(Number(r.madeAt), now) : now;
  // deno-lint-ignore no-explicit-any
  return same.find((row: any) => row.reference === r.refundId) ??
    // deno-lint-ignore no-explicit-any
    same.find((row: any) => {
      const written = Date.parse(String(row.received_at));
      return !row.reference && written >= madeAt - BY_HAND_REFUND_MS && written <= now + BY_HAND_REFUND_MS;
    }) ?? null;
}

/**
 * Puts the processor's id on the row he recorded by hand for this refund. True
 * when a row carries it now, false when there is none to take.
 *
 * Only while the row still names no refund: another refund of the same amount,
 * told at the same moment, may have taken it since it was read. So may this
 * very refund, told twice at once (created and updated), which is why a turn
 * that was lost looks again.
 */
// deno-lint-ignore no-explicit-any
async function claimRefundByHand(admin: any, r: ProcessorRefund): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    const row = await refundRecordedByHand(admin, r);
    if (!row) return false;
    if (row.reference === r.refundId) return true;
    const mark = admin.from("payment_records").update({ reference: r.refundId })
      .eq("company_id", r.companyId).eq("sync_id", row.sync_id);
    const marked = await mustRead("mark the refund already in the ledger",
      (row.reference == null ? mark.is("reference", null) : mark.eq("reference", row.reference)).select("sync_id"));
    if ((marked ?? []).length > 0) return true;
  }
  return false;
}

/**
 * After a payment's total is written on the job: is it still the total?
 *
 * The webhook adds up the ledger, reads the job, and then writes. A payment or
 * a refund that landed in between had its own, right total overwritten by ours.
 * Read again after the write, anything that was in the ledger by then is seen,
 * and anything later is added up by the ledger's own trigger.
 */
// deno-lint-ignore no-explicit-any
export async function settleAfterPayment(admin: any, companyId: string, jobSyncId: string, jobId: unknown,
  written: number, raisedTo: string | null): Promise<void> {
  for (let tries = 0; tries < 5; tries++) {
    const rows = await mustRead("add the ledger up again", admin.from("payment_records")
      .select("amount").eq("company_id", companyId).eq("job_sync_id", jobSyncId).is("deleted_at", null));
    // deno-lint-ignore no-explicit-any
    const paid = (rows ?? []).reduce((sum: number, r: any) => sum + Math.max(0, Number(r.amount || 0)), 0);
    if (Math.abs(paid - written) <= 0.005) break;
    await mustWrite("correct the job's paid total", admin.from("jobs").update({ amount_paid: paid }).eq("id", jobId));
    written = paid;
  }
  if (!raisedTo) return;
  // The status we wrote was decided before that moment: a refund may have
  // lowered it since, or a second part payment made the job paid in full.
  const job = await readJobForMoney(admin, "read the job again after the payment", companyId, jobSyncId,
    "id, amount_paid, refunded_amount, contract_total, payment_status");
  if (job?.payment_status !== raisedTo) return;
  const money = {
    netPaid: Number(job.amount_paid || 0) - Number(job.refunded_amount || 0),
    contractTotal: await paidInFullAt(admin, companyId, jobSyncId, job),
  };
  const up = nextPaymentStatus({ ...money, current: raisedTo, direction: "up" });
  const should = nextPaymentStatus({ ...money, current: up, direction: "down" });
  if (should !== raisedTo) {
    await mustWrite("put the status right after money in the same moment",
      admin.from("jobs").update({ payment_status: should }).eq("id", jobId));
  }
}

/**
 * A job has room for one dispute, and a customer can dispute the deposit and
 * the balance. True when writing this one would take another that is still open
 * off the job, and with it the office's warning that it needs an answer: this
 * one is decided, or is the older of the two. Two are told apart by the moment
 * they were opened; without it (0 or NaN) they count as the same one.
 */
export function coversAnOpenDispute(known: { dispute_opened_at?: string | null; dispute_closed_at?: string | null } | null,
  openedAt: number, closed: boolean): boolean {
  if (!known?.dispute_opened_at || known.dispute_closed_at || !(openedAt > 0)) return false;
  const shown = Date.parse(known.dispute_opened_at);
  return shown !== openedAt && (closed || openedAt < shown);
}

/**
 * A chargeback the company won: the money is back in the ledger, and the status
 * the chargeback lowered goes back up with it. Without this a settled job stayed
 * on the unpaid lists until somebody opened it on a phone.
 */
// deno-lint-ignore no-explicit-any
export async function raiseStatusAfterMoneyCameBack(admin: any, companyId: string, jobSyncId: string): Promise<void> {
  const job = await readJobForMoney(admin, "read the job the money came back to", companyId, jobSyncId,
    "id, amount_paid, refunded_amount, contract_total, payment_status");
  if (!job) return;
  const current = String(job.payment_status ?? "UNPAID");
  const should = nextPaymentStatus({
    netPaid: Number(job.amount_paid || 0) - Number(job.refunded_amount || 0),
    contractTotal: await paidInFullAt(admin, companyId, jobSyncId, job),
    current,
    direction: "up",
  });
  if (should !== current) {
    await mustWrite("step the job's payment status back up",
      admin.from("jobs").update({ payment_status: should }).eq("id", job.id));
  }
}

/**
 * A refund that was booked, or recorded on the phone while it was still
 * pending, and then failed: the customer's bank would not take it, and the
 * processor put the money back in the company's balance. The job went on
 * reading $500 short, and the balance link asked her for money she had never
 * been given.
 *
 * Booked back the way a won chargeback is: a row of its own beside the refund,
 * and only when a refund of ours is there to reverse, for what it took. That
 * row carries the refund's id as its reference, whether the webhook wrote it
 * or took over the one recorded on the phone.
 */
// deno-lint-ignore no-explicit-any
export async function recordRefundCameBack(admin: any, r: ProcessorRefund): Promise<void> {
  // A test refund never took anything, and must not take his row either.
  if (!r.refundId || !r.liveMode) return;
  const find = async () => {
    const rows = await mustRead("look for the refund that failed", admin.from("payment_records")
      .select("sync_id, amount")
      .eq("company_id", r.companyId)
      .eq("job_sync_id", r.jobSyncId)
      .eq("reference", r.refundId)
      .is("deleted_at", null));
    // deno-lint-ignore no-explicit-any
    return (rows ?? []).find((row: any) => Number(row.amount) < 0);
  };
  let taken = await find();
  if (!taken && await claimRefundByHand(admin, r)) taken = await find();
  if (!taken) return;
  const ledgerId = `${r.processor}-refund-returned-${r.refundId}`;
  const once = await firstTelling(admin, r.companyId, ledgerId, "the refund did not go through");
  await mustWrite("book the refund that came back",
    admin.from("payment_records").upsert({
      sync_id: ledgerId,
      company_id: r.companyId,
      job_sync_id: r.jobSyncId,
      amount: Math.abs(Number(taken.amount)),
      method: "CARD",
      ...once,
      reference: r.refundId,
      recorded_by: r.processor === "square" ? "Square" : "Stripe",
    }, { onConflict: "company_id,sync_id" }));
  await raiseStatusAfterMoneyCameBack(admin, r.companyId, r.jobSyncId);
}

/**
 * Money went back. Write it down the way the app already does.
 *
 * A refund issued in the Square or Stripe dashboard used to reach FenceFlowApp
 * only if somebody remembered to press "Record refund" on the phone; until
 * then the job went on showing the pre-refund balance, the office showed
 * Paid in Full, and the next reminder asked the customer for money they had
 * just been given back. The app's own refund is a payment_records row with a
 * NEGATIVE amount and nothing else special (PaymentRecord.isRefund is
 * amount < 0), and the ledger trigger already derives amount_paid and
 * refunded_amount from every row -- so the whole job here is one row, keyed
 * on the processor's refund id so a retried webhook cannot book it twice.
 *
 * What the trigger does not touch is payment_status. The phones move it
 * forward when money arrives; nothing moved it back when money left, and a
 * job read Paid in Full on the website after a full refund until a phone
 * happened to open it. This settles it downward -- never upward: a refund
 * can only ever make a job less paid.
 */
export async function recordRefund(
  admin: any,
  r: ProcessorRefund,
): Promise<RecordOutcome> {
  if (!r.companyId || !r.jobSyncId) {
    return { recorded: false, reason: "no company or job on the refund" };
  }
  if (!r.liveMode) {
    return { recorded: false, reason: "sandbox refund, deliberately not booked" };
  }
  if (!(Number(r.amount) > 0)) {
    return { recorded: false, reason: "no amount on the refund" };
  }

  const ledgerId = `${r.processor}-refund-${r.refundId}`;
  const once = await firstTelling(admin, r.companyId, ledgerId, String(r.reason ?? ""));
  // once.received_at: this refund has no row of its own yet.
  if (!once.received_at || !(await claimRefundByHand(admin, r))) {
    await mustWrite("record the refund in the ledger",
      admin.from("payment_records").upsert({
      sync_id: ledgerId,
      company_id: r.companyId,
      job_sync_id: r.jobSyncId,
      amount: -Math.abs(Number(r.amount)),
      method: "CARD",
      ...once,
      reference: r.refundId,
      recorded_by: r.processor === "square" ? "Square" : "Stripe",
    }, { onConflict: "company_id,sync_id" }));
  }

  // The trigger has already rebuilt the cached figures from the ledger by the
  // time the upsert returns, so these are post-refund numbers.
  const job = await readJobForMoney(admin, "read the job this refund is for", r.companyId, r.jobSyncId,
    "id, amount_paid, refunded_amount, contract_total, payment_status");
  if (!job) {
    return { recorded: true, reason: "refund in the ledger; the job has not synced from the phone yet" };
  }

  const net = Number(job.amount_paid || 0) - Number(job.refunded_amount || 0);
  const current = String(job.payment_status ?? "UNPAID");
  const should = nextPaymentStatus({
    netPaid: net,
    contractTotal: await paidInFullAt(admin, r.companyId, r.jobSyncId, job),
    current,
    direction: "down",
  });
  if (should !== current) {
    // payment_status is on the trigger's quiet list: this does not move the
    // edit clock, so it cannot overwrite an offline edit on a phone.
    await mustWrite("step the job's payment status down after a refund",
      admin.from("jobs").update({ payment_status: should }).eq("id", job.id));
    return { recorded: true, reason: `refund recorded; ${current} -> ${should}`, paidAfter: net };
  }
  return { recorded: true, reason: "refund recorded", paidAfter: net };
}
