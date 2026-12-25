/**
 * Pure decision logic for sales follow-up automation. Touches nothing
 * Deno-only (no Deno.serve, no Deno.env, no fetch, no clock of its own --
 * every function here takes "now" as a parameter) so tests/follow-ups.test.mjs
 * can import it under plain Node, the same reason invite-crew-email.ts is
 * split out of invite-crew/index.ts.
 *
 * send-follow-ups/index.ts is the impure half: it fetches rows, calls these
 * functions to decide, and does the actual DB writes / Resend calls.
 */

// For send-follow-ups, whose test harnesses allow only a few modules.
export {
  CHANGE_ORDER_COLUMNS, CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  changeOrderInputs, depositFigures, missingAcceptanceFlag, quoteExpiryOf,
} from "./quote-deposit.ts";
export { buildJobEmail, jobEmailRefusal } from "./email-templates.ts";

export type FollowUpKind =
  | "new_lead_not_contacted"
  | "quote_sent_no_view"
  | "quote_viewed_not_approved"
  | "approved_no_deposit"
  | "job_done_review"
  | "drawing_changed"
  | "balance_unpaid"
  | "install_reminder"
  | "quote_expiring";

export const FOLLOW_UP_KINDS: FollowUpKind[] = [
  "new_lead_not_contacted",
  "quote_sent_no_view",
  "quote_viewed_not_approved",
  "approved_no_deposit",
  "job_done_review",
  "drawing_changed",
  "balance_unpaid",
  "install_reminder",
  "quote_expiring",
];

/** "Your fence is N days away": N may be 1 to this (r128 clamps it the same). */
export const INSTALL_REMINDER_MAX_DAYS = 7;

/** "The price holds until …" goes 1 to this many days before the last day (r131
 *  clamps it the same). */
export const QUOTE_EXPIRING_MAX_DAYS = 7;

/**
 * How long after completion a review request may still go out.
 *
 * NOT a preference -- a blast guard. The setting is off by default, so the
 * day it is switched on, every job finished since r47 shipped would be
 * eligible at once and the night's run would ask all of them (up to the
 * daily cap, then the rest tomorrow). A review request three weeks late is
 * worth little anyway; one that arrives for a fence built four months ago
 * reads as a mistake. Jobs older than this are never chased.
 */
export const REVIEW_MAX_AGE_DAYS = 30;

/** The same guard for "your drawing changed": switching it on must not write
 *  to customers about changes made months ago. */
export const CHANGE_MAX_AGE_DAYS = 14;

/** A finished job that is not paid in full: at most three letters, a week
 *  apart, and none once the job has been finished for 60 days. After that it is
 *  a phone call, and switching this on must not write about last season. */
export const BALANCE_MAX_LETTERS = 3;
export const BALANCE_EVERY_DAYS = 7;
export const BALANCE_MAX_AGE_DAYS = 60;

export interface FollowUpSettings {
  enabled: boolean;
  new_lead_not_contacted_enabled: boolean;
  quote_sent_no_view_enabled: boolean;
  quote_viewed_not_approved_enabled: boolean;
  approved_no_deposit_enabled: boolean;
  job_done_review_enabled: boolean;
  drawing_changed_enabled: boolean;
  balance_unpaid_enabled: boolean;
  new_lead_not_contacted_hours: number;
  quote_sent_no_view_days: number;
  quote_viewed_not_approved_days: number;
  approved_no_deposit_days: number;
  job_done_review_days: number;
  drawing_changed_hours: number;
  balance_unpaid_days: number;
  /** r128. Missing on an older database: then never on. */
  install_reminder_enabled?: boolean;
  /** Days BEFORE the install date, 1 to INSTALL_REMINDER_MAX_DAYS. */
  install_reminder_days?: number;
  /** r131. Missing on an older database: then never on. */
  quote_expiring_enabled?: boolean;
  /** Days BEFORE the quote's last day, 1 to QUOTE_EXPIRING_MAX_DAYS. */
  quote_expiring_days?: number;
  /** Where the review is left. Blank means no request can be sent. */
  review_url: string;
  quiet_hours_start: number; // 0-23, local
  quiet_hours_end: number; // 0-23, local
  timezone: string;
  daily_cap: number;
}

export const DEFAULT_SETTINGS: FollowUpSettings = {
  enabled: false,
  new_lead_not_contacted_enabled: false,
  quote_sent_no_view_enabled: false,
  quote_viewed_not_approved_enabled: false,
  approved_no_deposit_enabled: false,
  job_done_review_enabled: false,
  drawing_changed_enabled: false,
  balance_unpaid_enabled: false,
  new_lead_not_contacted_hours: 4,
  quote_sent_no_view_days: 2,
  quote_viewed_not_approved_days: 3,
  approved_no_deposit_days: 2,
  job_done_review_days: 3,
  drawing_changed_hours: 2,
  balance_unpaid_days: 7,
  install_reminder_enabled: false,
  install_reminder_days: 2,
  quote_expiring_enabled: false,
  quote_expiring_days: 3,
  review_url: "",
  quiet_hours_start: 21,
  quiet_hours_end: 8,
  timezone: "America/New_York",
  daily_cap: 25,
};

/** The subset of a `jobs` row this module needs to decide anything. */
export interface FollowUpJob {
  sync_id: string;
  status: string;
  customer_name?: string | null;
  email?: string | null;
  first_contact_at?: string | null;
  quote_sent_at?: string | null;
  /** r83: the last time it went out. Missing on an older database. */
  quote_last_sent_at?: string | null;
  quote_viewed_at?: string | null;
  quote_approved_at?: string | null;
  deposit_amount?: number | null;
  amount_paid?: number | null;
  opted_out_at?: string | null;
  is_test_fixture?: boolean | null;
  deleted_at?: string | null;
  quote_token?: string | null;
  /** When the status first became COMPLETED (r47's trigger). Null on every
   *  job finished before that shipped -- deliberately not backfilled. */
  completed_at?: string | null;
  /** When the review request went out. The marker on the job screen. */
  review_email_sent_at?: string | null;
  /** Set when the job was cancelled; nothing is sent about it after that. */
  cancelled_at?: string | null;
  /** Signed on the phone. quote_approved_at is only the online yes. */
  signed_at?: string | null;
  /** A drawing change withdrew the approval; the page asks for it again. */
  reapproval_required_at?: string | null;
  updated_at?: string | null;
  /** The install date (a moment on the company's day: the phone writes 8:00). */
  scheduled_date?: string | null;
}

export interface DueFollowUp {
  kind: FollowUpKind;
  /** Folds into follow_up_log's uniqueness so a job re-entering the same
   *  condition later (re-quoted, re-approved) is a new occurrence rather
   *  than blocked forever by the first send. Built from the timestamp that
   *  started this occurrence's clock. */
  stageKey: string;
}

const hoursSince = (iso: string, now: Date): number =>
  (now.getTime() - new Date(iso).getTime()) / 3_600_000;
const daysSince = (iso: string, now: Date): number => hoursSince(iso, now) / 24;

/**
 * Which (if any) follow-up kind is due for this job right now, given the
 * company's settings. Returns null when nothing is due -- including when
 * the job is opted out, a test fixture, soft-deleted, or the global switch
 * is off. Quiet hours and the daily cap are NOT checked here (they are
 * cross-job / cross-time concerns); see isQuietHour() and the cap check in
 * the caller.
 *
 * `untold`: sync_ids of jobs whose customer has not yet been told that a
 * drawing change withdrew the approval (quote_reapprovals; it is not on the
 * job). Without it "drawing_changed" is never due.
 *
 * `owed`: what is left to pay on finished jobs, by sync_id, worked out by the
 * caller because it takes the change orders. Without it "balance_unpaid" is
 * never due.
 *
 * `reminded`: [installReminderKeys] of the reminders already sent. Without it
 * "install_reminder" is never due.
 *
 * `lastDays`: each open quote's last day (quoteExpiryOf's validUntil,
 * YYYY-MM-DD), by sync_id; a quote that never runs out is not in it. Without it
 * "quote_expiring" is never due.
 */
export function dueFollowUp(
  job: FollowUpJob, settings: FollowUpSettings, now: Date,
  untold: ReadonlySet<string> | null = null, owed: ReadonlyMap<string, number> | null = null,
  reminded: ReadonlySet<string> | null = null, lastDays: ReadonlyMap<string, string> | null = null,
): DueFollowUp | null {
  if (!settings.enabled) return null;
  if (job.deleted_at) return null;
  if (job.is_test_fixture) return null;
  if (job.opted_out_at) return null;
  if (!job.email) return null;
  // Over, whichever side ended it. Cancelling leaves the status as it was, so
  // both have to be asked: every rule below would otherwise go on chasing.
  if (job.cancelled_at || job.status === "DECLINED") return null;

  // Order matters: a job is checked against exactly one condition, the
  // furthest-along one that applies, so a quote that has been both sent
  // and approved-without-deposit only ever gets the deposit nudge, not
  // also a stale "quote sent" nudge for a quote that is no longer pending.

  /* THE WORK IS FINISHED: ask for a review.
     First, because completion is the furthest-along state there is. A
     finished job that still shows an unpaid deposit therefore gets this
     instead of the deposit nudge -- for one run only: the review is sent
     once and then review_email_sent_at takes it out of the running, so the
     money nudge resumes the next night. Reversing the two would be worse,
     because the deposit nudge repeats forever and would postpone the review
     indefinitely.
     Three separate reasons this returns null, each of which has to be here:
       - review_url blank: there is nothing to ask the customer to click, so
         the letter would have a dead button. Checked here rather than left
         to the sender, so the log row is never claimed for a send that
         cannot happen.
       - review_email_sent_at set: asked once already. The follow_up_log row
         also blocks a resend for this stage_key, but this guard survives a
         log cleanup and is what the job screen reads.
       - cancelled_at set: a job can be completed and then cancelled. Asking
         that customer to review us publicly is the last thing to do.
     And the status must still say COMPLETED: completed_at is the FIRST
     completion and is not cleared when a job is reopened (r47), so a job
     marked complete by mistake, or reopened to fix a gate, was still asked
     for a review three days later with the work unfinished. It is asked once
     it is complete again, while the first completion is inside the window. */
  if (
    settings.job_done_review_enabled &&
    (settings.review_url || "").trim() !== "" &&
    job.status === "COMPLETED" &&
    job.completed_at &&
    !job.review_email_sent_at &&
    !job.cancelled_at &&
    daysSince(job.completed_at, now) >= settings.job_done_review_days &&
    daysSince(job.completed_at, now) <= REVIEW_MAX_AGE_DAYS
  ) {
    return { kind: "job_done_review", stageKey: job.completed_at };
  }

  /* FINISHED AND NOT PAID IN FULL. This answers for every finished job while it
     is on, due or not, so the deposit nudge below cannot ask for the same money
     a second time. The stage names the letter: a run that missed a week sends
     the one that week is for, not all of them at once. No letter without a
     quote page, which is where the customer sees what is left, nor while a
     changed drawing has put the price itself in question. */
  if (settings.balance_unpaid_enabled && owed && job.status === "COMPLETED" && job.completed_at) {
    const late = daysSince(job.completed_at, now) - settings.balance_unpaid_days;
    if (
      late < 0 || daysSince(job.completed_at, now) > BALANCE_MAX_AGE_DAYS ||
      !job.quote_token || job.reapproval_required_at || !((owed.get(job.sync_id) ?? 0) >= 1)
    ) return null;
    const letter = Math.min(BALANCE_MAX_LETTERS, Math.floor(late / BALANCE_EVERY_DAYS) + 1);
    return { kind: "balance_unpaid", stageKey: `${job.completed_at}#${letter}` };
  }

  /* THE INSTALL DATE IS NEAR: remind the customer, once per date.
     Ahead of the deposit nudge, because the day is close and the letter says
     what to clear before the crew comes; once it is sent (`reminded`) the job
     falls through to the rules below, so neither letter holds the other up.
     Only a job the customer agreed to (signed, approved online, or marked
     accepted) and nobody has to approve again: a date on a draft is a pencil
     mark. The stage is the date itself, so a job moved to another day is
     reminded of the new one. Never about a day already begun, and switching it
     on writes only to jobs whose day is still ahead.
     "Days before" are the company's calendar days (review 25 Dec): it was hours
     before the start, so a 10:00 start was reminded at 08:00 that morning, and
     a start moved from 08:00 to 07:00 on the same day was reminded again. */
  if (settings.install_reminder_enabled && reminded && job.scheduled_date && job.status !== "COMPLETED") {
    const agreed = !job.reapproval_required_at &&
      (job.status === "ACCEPTED" || !!job.signed_at || !!job.quote_approved_at);
    const ahead = companyDay(job.scheduled_date, settings.timezone) - companyDay(now, settings.timezone);
    const days = Math.min(INSTALL_REMINDER_MAX_DAYS, Math.max(1, Number(settings.install_reminder_days) || 2));
    if (agreed && ahead >= 1 && ahead <= days && !remindedOnThatDay(reminded, job.sync_id, job.scheduled_date, settings.timezone)) {
      return { kind: "install_reminder", stageKey: job.scheduled_date };
    }
  }

  if (
    settings.approved_no_deposit_enabled &&
    job.quote_approved_at &&
    (job.deposit_amount ?? 0) > 0.005 &&
    (job.amount_paid ?? 0) < 0.005 &&
    daysSince(job.quote_approved_at, now) >= settings.approved_no_deposit_days
  ) {
    return { kind: "approved_no_deposit", stageKey: job.quote_approved_at };
  }

  // Everything below asks for an answer. Nobody is asked who already gave one
  // in person or on the phone, unless a drawing change has put the question
  // again. The caller leaves out quotes that have run out: their date is not in
  // every database yet (r83).
  const saidYes = job.status === "COMPLETED" ||
    (!job.reapproval_required_at && (!!job.signed_at || job.status === "ACCEPTED"));
  if (saidYes) return null;

  /* THE DRAWING CHANGED AFTER THE YES: ask for it again. While that letter is
     still to be sent no nudge goes out: "still thinking it over?" is the wrong
     thing to say to somebody who had said yes. It waits its hours so several
     changes make one letter, and waits for a job edited within the last hour,
     though never more than a day for that. */
  const changedAt = untold && settings.drawing_changed_enabled && job.quote_token && !job.quote_approved_at
    ? job.reapproval_required_at : null;
  if (changedAt && untold?.has(job.sync_id) && daysSince(changedAt, now) <= CHANGE_MAX_AGE_DAYS) {
    const waited = hoursSince(changedAt, now);
    const settled = !job.updated_at || hoursSince(job.updated_at, now) >= 1 || waited >= 24;
    return waited >= settings.drawing_changed_hours && settled
      ? { kind: "drawing_changed", stageKey: changedAt } : null;
  }
  // A quote sent again (r83) is a new question: somebody who opened the old one
  // weeks ago gets the full wait from the new one, not a reminder within the
  // hour. Only the wait moves. stageKey stays, so nobody is written to twice.
  const waitingSince = (at: string): string =>
    job.quote_last_sent_at && new Date(job.quote_last_sent_at) > new Date(at) ? job.quote_last_sent_at : at;
  // Once told, the days until a reminder count from the change.
  const viewedAt = changedAt && job.quote_viewed_at && new Date(changedAt) > new Date(job.quote_viewed_at)
    ? changedAt : job.quote_viewed_at;

  /* THE PRICE RUNS OUT SOON: say until when, once per last day (Ideas
     2026-12-25). Ahead of the two nudges below: in her last days this is the
     one letter, and once it is sent (the claim then refuses it) nothing else
     goes until the quote runs out or she answers. Only a quote that went out
     with a link and has waited a day since it was last sent, so a short-lived
     quote is not chased the hour it is sent. The stage is the last day, so a
     quote sent again (a new last day) can be reminded again. The last day
     itself counts: the page takes a yes all of it. */
  const lastDay = settings.quote_expiring_enabled && lastDays ? lastDays.get(job.sync_id) : undefined;
  if (lastDay && job.quote_token && job.quote_sent_at && !job.quote_approved_at && !job.reapproval_required_at) {
    const left = Math.floor(Date.parse(lastDay) / 86_400_000) - companyDay(now, settings.timezone);
    const days = Math.min(QUOTE_EXPIRING_MAX_DAYS, Math.max(1, Number(settings.quote_expiring_days) || 3));
    if (left >= 0 && left <= days && daysSince(waitingSince(job.quote_sent_at), now) >= 1) {
      return { kind: "quote_expiring", stageKey: lastDay };
    }
  }

  if (
    settings.quote_viewed_not_approved_enabled &&
    viewedAt &&
    !job.quote_approved_at &&
    daysSince(waitingSince(viewedAt), now) >= settings.quote_viewed_not_approved_days
  ) {
    return { kind: "quote_viewed_not_approved", stageKey: viewedAt };
  }

  if (
    settings.quote_sent_no_view_enabled &&
    job.quote_sent_at &&
    !job.quote_viewed_at &&
    !job.quote_approved_at &&
    daysSince(waitingSince(job.quote_sent_at), now) >= settings.quote_sent_no_view_days
  ) {
    return { kind: "quote_sent_no_view", stageKey: job.quote_sent_at };
  }

  // first_contact_at absent is the actual signal; created_at (kept optional
  // on FollowUpJob so the other three kinds don't need to supply it) is
  // what measures "how long has this sat uncontacted".
  const createdAt = (job as any).created_at as string | undefined;
  if (
    settings.new_lead_not_contacted_enabled &&
    (job.status === "DRAFT" || job.status === "SENT") &&
    !job.first_contact_at &&
    // first_contact_at is a button in the office. A customer who has the quote
    // has been answered, pressed or not: "someone will be in touch shortly"
    // must not follow it.
    !job.quote_sent_at &&
    !job.quote_viewed_at &&
    createdAt &&
    hoursSince(createdAt, now) >= settings.new_lead_not_contacted_hours
  ) {
    return { kind: "new_lead_not_contacted", stageKey: createdAt };
  }

  return null;
}

/** One job's one install date, by the moment and not the spelling of it. */
const reminderKey = (syncId: string, iso: string): string => `${syncId}|${new Date(iso).getTime()}`;

/** A moment's calendar day in the company's zone, as a day number (NaN for no date). */
const companyDay = (at: string | Date, timezone: string): number => {
  const t = new Date(at).getTime();
  return Math.floor((t + approximateUtcOffsetHours(timezone, new Date(t)) * 3_600_000) / 86_400_000);
};

/** Was this job reminded of an install on the same company day as `iso`? A
 *  start time changed within the day is the same visit, not a new reminder. */
const remindedOnThatDay = (reminded: ReadonlySet<string>, syncId: string, iso: string, timezone: string): boolean => {
  const day = companyDay(iso, timezone);
  for (const key of reminded) {
    const bar = key.lastIndexOf("|");
    if (key.slice(0, bar) === syncId && companyDay(new Date(Number(key.slice(bar + 1))), timezone) === day) return true;
  }
  return false;
};

/** The install reminders already sent, for [dueFollowUp]'s `reminded`. */
export function installReminderKeys(
  log: readonly { job_sync_id: string; kind: string; stage_key?: string | null }[],
): Set<string> {
  return new Set(log.filter((r) => r.kind === "install_reminder" && r.stage_key)
    .map((r) => reminderKey(r.job_sync_id, String(r.stage_key))));
}

/**
 * Jobs whose last letter about the balance is less than a week old. The stage
 * says which letter a date is for, not when the one before it went: switched on
 * six days into a letter's week, the next one would follow a day later. The
 * caller leaves these out of `owed`.
 */
export function balanceWrittenLately(
  log: readonly { job_sync_id: string; kind: string; sent_at: string }[], now: Date,
): Set<string> {
  return new Set(log.filter((r) => r.kind === "balance_unpaid" && daysSince(r.sent_at, now) < BALANCE_EVERY_DAYS)
    .map((r) => r.job_sync_id));
}

/**
 * True when `now`, interpreted in `timezoneOffsetHours` (a fixed UTC offset
 * standing in for the company's timezone -- see the caller for why a full
 * IANA conversion is not done here), falls inside [start, end). Handles the
 * wrap-past-midnight case (start=21, end=8).
 */
export function isQuietHour(
  now: Date,
  quietStart: number,
  quietEnd: number,
  timezoneOffsetHours: number,
): boolean {
  const localHour = (((now.getUTCHours() + timezoneOffsetHours) % 24) + 24) % 24;
  if (quietStart === quietEnd) return false; // degenerate config: never quiet
  if (quietStart < quietEnd) {
    return localHour >= quietStart && localHour < quietEnd;
  }
  // wraps midnight, e.g. 21 -> 8
  return localHour >= quietStart || localHour < quietEnd;
}

/** Hours from UTC in `timezone` at the moment `now`, daylight saving included.
 *
 *  This was a fixed table of summer offsets, so from November to March "quiet
 *  until 8" ended at seven in the morning and customers were emailed then.
 *  A zone nobody can read counts as -5, as it always did. Same code in
 *  website/js/lib/follow-ups.mjs. */
export function approximateUtcOffsetHours(timezone: string, now: Date = new Date()): number {
  // No zone at all would mean this machine's own, which is nobody's choice.
  if (!timezone) return -5;
  try {
    const p: Record<string, number> = {};
    for (const { type, value } of new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    }).formatToParts(now)) p[type] = Number(value);
    const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    return (local - Math.floor(now.getTime() / 60_000) * 60_000) / 3600_000;
  } catch {
    return -5;
  }
}

/** Given how many follow-ups a company has already sent today (any kind),
 *  is there room for one more under its daily cap? */
export function underDailyCap(sentToday: number, dailyCap: number): boolean {
  return sentToday < dailyCap;
}
