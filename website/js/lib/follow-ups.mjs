/* Pure sales follow-up decision logic, mirrored from
   supabase/functions/_shared/follow-up-logic.ts so the office "what would
   send right now" preview computes off the SAME rules send-follow-ups
   actually fires, without the office page trying to import a .ts file a
   browser cannot execute (Deno-erasable TypeScript, not plain JS -- and this
   page has no build step to strip the types).

   DUPLICATION, NOT A SECOND SOURCE OF TRUTH: every function below must stay
   byte-for-byte equivalent (modulo TS type annotations) to its counterpart
   in supabase/functions/_shared/follow-up-logic.ts. If one changes, change
   both -- tests/follow-ups-office.test.mjs and tests/follow-ups.test.mjs
   each exercise their own copy with the same cases so a drift between the
   two shows up as one file's tests passing and the other's failing.

   No DOM, no Supabase, no clock of its own -- "now" is always passed in. */

export const FOLLOW_UP_KINDS = [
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

/** Must equal INSTALL_REMINDER_MAX_DAYS in the server copy (and r128's clamp). */
export const INSTALL_REMINDER_MAX_DAYS = 7;

/** Must equal QUOTE_EXPIRING_MAX_DAYS in the server copy (and r131's clamp). */
export const QUOTE_EXPIRING_MAX_DAYS = 7;

/** Must equal REVIEW_MAX_AGE_DAYS in the server copy. See it for why. */
export const REVIEW_MAX_AGE_DAYS = 30;

/** Must equal CHANGE_MAX_AGE_DAYS in the server copy. */
export const CHANGE_MAX_AGE_DAYS = 14;

/** Must equal the three in the server copy. */
export const BALANCE_MAX_LETTERS = 3;
export const BALANCE_EVERY_DAYS = 7;
export const BALANCE_MAX_AGE_DAYS = 60;

export const DEFAULT_SETTINGS = {
  enabled: false,
  new_lead_not_contacted_enabled: false,
  quote_sent_no_view_enabled: false,
  quote_viewed_not_approved_enabled: false,
  approved_no_deposit_enabled: false,
  new_lead_not_contacted_hours: 4,
  quote_sent_no_view_days: 2,
  quote_viewed_not_approved_days: 3,
  approved_no_deposit_days: 2,
  job_done_review_enabled: false,
  job_done_review_days: 3,
  drawing_changed_enabled: false,
  drawing_changed_hours: 2,
  balance_unpaid_enabled: false,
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

const hoursSince = (iso, now) => (now.getTime() - new Date(iso).getTime()) / 3_600_000;
const daysSince = (iso, now) => hoursSince(iso, now) / 24;

/** One job's one install date, by the moment and not the spelling of it. */
const reminderKey = (syncId, iso) => `${syncId}|${new Date(iso).getTime()}`;

/** A moment's calendar day in the company's zone, as a day number. Same as the server copy. */
const companyDay = (at, timezone) => {
  const t = new Date(at).getTime();
  return Math.floor((t + approximateUtcOffsetHours(timezone, new Date(t)) * 3_600_000) / 86_400_000);
};

/** Reminded of an install on the same company day? Same as the server copy. */
const remindedOnThatDay = (reminded, syncId, iso, timezone) => {
  const day = companyDay(iso, timezone);
  for (const key of reminded) {
    const bar = key.lastIndexOf("|");
    if (key.slice(0, bar) === syncId && companyDay(new Date(Number(key.slice(bar + 1))), timezone) === day) return true;
  }
  return false;
};

/** The install reminders already sent, for dueFollowUp's `reminded`. Same as
    the server copy. */
export function installReminderKeys(log) {
  return new Set((log || []).filter((r) => r.kind === "install_reminder" && r.stage_key)
    .map((r) => reminderKey(r.job_sync_id, String(r.stage_key))));
}

/** Jobs whose last letter about the balance is less than a week old; left out of
    `owed` below. Same as the server copy, which says why. */
export function balanceWrittenLately(log, now) {
  return new Set(log.filter((r) => r.kind === "balance_unpaid" && daysSince(r.sent_at, now) < BALANCE_EVERY_DAYS)
    .map((r) => r.job_sync_id));
}

/** Which (if any) follow-up kind is due for this job right now, given the
    company's settings. Returns null when nothing is due -- including when
    the job is opted out, a test fixture, soft-deleted, or the global switch
    is off. Quiet hours and the daily cap are NOT checked here; see
    isQuietHour() and the caller. Same precedence order as the server copy:
    a job is checked against exactly one condition, the furthest-along one
    that applies. `untold`: sync_ids of jobs whose customer has not yet been
    told that the drawing changed; without it "drawing_changed" is never due.
    `owed`: Map of sync_id to what is left to pay on a finished job; without it
    "balance_unpaid" is never due. `reminded`: installReminderKeys() of the
    reminders already sent; without it "install_reminder" is never due.
    `lastDays`: Map of sync_id to an open quote's last day (YYYY-MM-DD); without
    it "quote_expiring" is never due. */
export function dueFollowUp(job, settings, now, untold = null, owed = null, reminded = null, lastDays = null) {
  if (!settings.enabled) return null;
  if (job.deleted_at) return null;
  if (job.is_test_fixture) return null;
  if (job.opted_out_at) return null;
  if (!job.email) return null;
  // Over, whichever side ended it. Cancelling leaves the status as it was, so
  // both have to be asked: every rule below would otherwise go on chasing.
  if (job.cancelled_at || job.status === "DECLINED") return null;

  /* The work is finished: ask for a review. First, because completion is
     the furthest-along state. Kept character-for-character in step with
     _shared/follow-up-logic.ts -- the test file asserts both agree. */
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

  // Finished and not paid in full: up to three letters, a week apart. While it
  // is on it answers for every finished job. The reasons are in the server copy.
  if (settings.balance_unpaid_enabled && owed && job.status === "COMPLETED" && job.completed_at) {
    const late = daysSince(job.completed_at, now) - settings.balance_unpaid_days;
    if (
      late < 0 || daysSince(job.completed_at, now) > BALANCE_MAX_AGE_DAYS ||
      !job.quote_token || job.reapproval_required_at || !((owed.get(job.sync_id) ?? 0) >= 1)
    ) return null;
    const letter = Math.min(BALANCE_MAX_LETTERS, Math.floor(late / BALANCE_EVERY_DAYS) + 1);
    return { kind: "balance_unpaid", stageKey: `${job.completed_at}#${letter}` };
  }

  // The install date is near: remind the customer, once per date, ahead of the
  // deposit nudge. Only an agreed job nobody has to approve again; never a day
  // already begun; days are the company's calendar days. The reasons are in
  // the server copy.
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

  // The drawing changed after the yes: ask for it again, once things settle,
  // and no nudge before that. The reasons are in the server copy.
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
  const waitingSince = (at) =>
    job.quote_last_sent_at && new Date(job.quote_last_sent_at) > new Date(at) ? job.quote_last_sent_at : at;
  // Once told, the days until a reminder count from the change.
  const viewedAt = changedAt && job.quote_viewed_at && new Date(changedAt) > new Date(job.quote_viewed_at)
    ? changedAt : job.quote_viewed_at;

  // The price runs out soon: once per last day, ahead of the two nudges below,
  // a day after it was last sent at the earliest. The reasons are in the server copy.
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

  const createdAt = job.created_at;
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

/** True when `now`, interpreted in `timezoneOffsetHours`, falls inside
    [start, end). Handles the wrap-past-midnight case (start=21, end=8). */
export function isQuietHour(now, quietStart, quietEnd, timezoneOffsetHours) {
  const localHour = (((now.getUTCHours() + timezoneOffsetHours) % 24) + 24) % 24;
  if (quietStart === quietEnd) return false;
  if (quietStart < quietEnd) {
    return localHour >= quietStart && localHour < quietEnd;
  }
  return localHour >= quietStart || localHour < quietEnd;
}

/** Hours from UTC in `timezone` at the moment `now`, daylight saving included.
    A zone nobody can read counts as -5. Same code, and the reason for it, in
    supabase/functions/_shared/follow-up-logic.ts. */
export function approximateUtcOffsetHours(timezone, now = new Date()) {
  if (!timezone) return -5;
  try {
    const p = {};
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
    is there room for one more under its daily cap? */
export function underDailyCap(sentToday, dailyCap) {
  return sentToday < dailyCap;
}

/** How many of these follow_up_log rows were sent today, on the COMPANY's
    calendar: the day the sender's cap is counted in (localDayStartUtc). */
export function countSentToday(log, settings, now) {
  const offset = approximateUtcOffsetHours(settings.timezone, now);
  const dayOf = (t) => Math.floor((t + offset * 3_600_000) / 86_400_000);
  const today = dayOf(now.getTime());
  return (log || []).filter((r) => dayOf(new Date(r.sent_at).getTime()) === today).length;
}

/** Office-preview convenience: which jobs would get a follow-up sent right
    now if the rules were live, in the same order the edge function would
    reach them (jobs array order), honoring quiet hours and the daily cap
    the identical way send-follow-ups does -- a cap that's already reached
    stops everything but the "drawing changed" letter, which is news about her
    own job and does not count toward the cap. This is
    read-only: it never claims a follow_up_log row and never sends anything.
    `sentToday` is the count already read from follow_up_log for today, and
    `log` its rows: a letter already sent for this stage is not sent again.
    `lastDays` as dueFollowUp's. */
export function previewDueFollowUps(jobs, settings, now, sentToday, untold = null, owed = null, log = [], lastDays = null) {
  const reminded = installReminderKeys(log);
  if (!settings.enabled) return [];
  const offset = approximateUtcOffsetHours(settings.timezone, now);
  if (isQuietHour(now, settings.quiet_hours_start, settings.quiet_hours_end, offset)) {
    return [];
  }
  let remaining = settings.daily_cap - (sentToday || 0);

  const sent = new Set((log || []).map((r) => `${r.job_sync_id}|${r.kind}|${r.stage_key}`));
  const out = [];
  for (const job of jobs || []) {
    const due = dueFollowUp(job, settings, now, untold, owed, reminded, lastDays);
    const counts = due?.kind !== "drawing_changed";
    if (!due || (counts && remaining <= 0)) continue;
    if (sent.has(`${job.sync_id}|${due.kind}|${due.stageKey}`)) continue;
    out.push({ job_sync_id: job.sync_id, kind: due.kind, stageKey: due.stageKey });
    if (counts) remaining -= 1;
  }
  return out;
}
