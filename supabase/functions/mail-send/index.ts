/**
 * mail-send -- sends one email from the office: through a company mailbox's
 * own SMTP server (port 465, implicit TLS), or as "FenceFlowApp mail" through
 * Resend under the company's name.
 *
 *   POST {
 *     client_send_id: uuid,                  one per compose window
 *     from_account_id: uuid | "fenceflow",   a live mailbox of the company
 *     to: string[], cc?: string[], bcc?: string[],
 *     subject: string, text: string,         plain text; the HTML is made from it
 *     reply_to_message_id?: uuid,            the mail_messages row being answered
 *     forward_of_message_id?: uuid,          ...or forwarded (not both)
 *     forward_attachment_idx?: number[],     that message's STORED attachments to include
 *     attachment_paths?: string[],           <company>/outgoing/<you>/<uuid>/<name> in mail-files
 *     job_sync_id?: uuid                     also links the thread to this job
 *   }
 *
 * THE ANSWER. Once the send has been recorded (the claim, below) every answer
 * carries `state`, and `state` is what the office must go by. message_id is
 * the mail_messages row, not the Message-ID header.
 *
 *   200 {ok:true, state:"sent", message_id, thread_id}
 *   200 {ok:<state=="sent">, duplicate:true, state, message_id, thread_id, send_error?}
 *         this client_send_id was used before; NOTHING was sent this time
 *   4xx/5xx {error_code, message, detail?, state:"failed", message_id, thread_id}
 *         certainly not sent. To try again, use a NEW client_send_id: the old
 *         one answers "duplicate" from now on.
 *   502 {error_code, message, state:"sending", unconfirmed:true, message_id, thread_id}
 *         it may have gone out. Say "could not confirm; check Sent before
 *         sending again", never "failed".
 *   4xx/5xx {error_code, message, detail?}   (no state)
 *         refused before anything was recorded or sent.
 *
 * WHO. mailCaller() is the whole gate (getUser on the bearer, then
 * can_use_company_mail() asked with the caller's own token, exactly true).
 * Anyone who passes may send from any live mailbox of their own company: the
 * account, the message being answered and the thread are all read through
 * the CALLER's client first, so RLS proves they are that company's before the
 * service role goes near a password or a file.
 *
 * FROM IS NEVER THE REQUEST'S. A mailbox sends as its own address, MAIL FROM
 * included, with its display name (or the company's name). FenceFlowApp mail
 * sends as the company's name on the bare address inside MAIL_FROM. Nothing
 * in the request can name a sender, add a header or reach the SMTP envelope:
 * addresses are refused, never repaired, if they carry a line break, space or
 * bracket (mime-build.ts), and Bcc exists only in the envelope (SMTP) or in
 * Resend's own bcc field, never as a header.
 *
 * CLAIM BEFORE SENDING. The message is written to mail_messages through
 * mail_ingest with send_state 'sending' BEFORE a byte goes to a mail server.
 * mail_ingest de-duplicates on (company, client_send_id) under the company's
 * advisory lock, so a double click, a retried request or two tabs can send a
 * message at most once. Then:
 *  - accepted -> 'sent';
 *  - refused, or failed before any of the message went out -> 'failed';
 *  - no verdict once the message was on its way (the connection dropped
 *    after DATA began, Resend timed out or answered 5xx) -> left 'sending'.
 *    That fails toward not sending twice: the office says "check Sent".
 *
 * RATE. note_mail_event records the attempt and counts the hour; the day is
 * counted without recording (mail_event_count), so a send is never counted
 * twice. The same figures either way since 21 Oct 2026 -- 60 an hour and 300
 * a day per company, whichever service carries it (limits.ts says why there is
 * a number at all, and why it is not about cost). Refused attempts count, so
 * hammering the button burns the budget. An answer that is not a number
 * refuses the send.
 *
 * ATTACHMENTS go through storage, never the request: the office uploads to
 * its own <company>/outgoing/<uid>/<uuid>/ folder (the one INSERT policy on
 * mail-files) and names the paths here. Each path must be exactly that shape
 * with the caller's own company and user id; a forwarded attachment must be
 * one the forwarded message has stored under the caller's company. At most 5,
 * 10 MB together. They are read with the service role only after those
 * checks, and the sent message's row points at the same objects so it can be
 * opened later from Sent.
 *
 * THE PASSWORD is read from Vault (mail_secret_get, service role only) after
 * the gate, handed to the SMTP (and, after sending, IMAP) sign-in and to
 * redact(), and to nothing else. It is never logged, stored or returned;
 * both clients hide their AUTH/LOGIN lines and redact every server line, and
 * anything written to send_error or last_error is redacted again here. A
 * refused password marks the mailbox auth_failed, which stops the schedule
 * presenting it again (the lockout rule) and refuses further sends until the
 * owner enters a new one.
 *
 * STORED HOSTS ARE CHECKED AGAIN, not trusted from the row: a preset mailbox
 * must still name its provider's own servers, and a custom one is
 * re-validated and re-resolved -- any private address refuses it -- before
 * any socket opens (hosts.ts). Failures to reach a custom host are collapsed
 * the way mail-connect collapses them (errors.forCustomHost).
 *
 * AFTER AN SMTP SEND, in the background (EdgeRuntime.waitUntil), one IMAP
 * session: \Answered on the message being answered when it lives in this
 * same mailbox's inbox, and the Sent copy. Zoho files what its SMTP sends
 * unless told not to, Gmail always does; for anyone else the first send
 * waits, looks for the copy by its Message-ID, and APPENDs one only if it is
 * still missing after a second look, remembering the answer in
 * smtp_saves_sent. A copy that turns up later re-binds FenceFlowApp's row
 * through mail_ingest (by Message-ID) instead of duplicating it.
 *
 * FENCEFLOW MAIL replies go to the company's email, or -- once receiving is
 * configured AND proven by a signed webhook -- back into FenceFlowApp through
 * <inbound_token>.<thread reply_token>@MAIL_INBOUND_DOMAIN. With neither
 * there is nowhere honest for a reply to land (it would reach FenceFlowApp's own
 * mailbox carrying another company's customer), so the send is refused. The
 * Resend call carries the row id as its Idempotency-Key.
 */

import { corsHeaders, errorResponse, isUuid, json, loadAccountAsCaller, mailCaller, readJsonBody, triggerCaller } from "../_shared/mail/caller.ts";
import type { MailCaller } from "../_shared/mail/caller.ts";
import { permissionFor } from "../_shared/job-push.ts";
import { accountStatusFor, errorBody, forCustomHost, MailError, MESSAGES, redact } from "../_shared/mail/errors.ts";
import type { MailErrorCode } from "../_shared/mail/errors.ts";
import { denoResolver, resolveAndCheck, resolvePreset, validateCustomHost, ZOHO_REGIONS } from "../_shared/mail/hosts.ts";
import type { MailHosts, Resolver } from "../_shared/mail/hosts.ts";
import { ImapClient, openSession, setFlag } from "../_shared/mail/imap-client.ts";
import {
  ATTACHMENTS_TOTAL_MAX_BYTES,
  IMAP_PORT,
  MAX_ATTACHMENTS,
  MAX_RECIPIENTS_RESEND,
  MAX_RECIPIENTS_SMTP,
  RESEND_SENDS_PER_DAY,
  RESEND_SENDS_PER_HOUR,
  SMTP_PORT,
  SMTP_SENDS_PER_DAY,
  SMTP_SENDS_PER_HOUR,
  STORED_HTML_MAX_BYTES,
  STORED_TEXT_MAX_BYTES,
} from "../_shared/mail/limits.ts";
import { addressText, capUtf8, counterpartEmails, parentIdsOf, snippetOf, storageContentType } from "../_shared/mail/message-meta.ts";
import type { MailAddress } from "../_shared/mail/message-meta.ts";
import {
  buildMime,
  buildResendEmail,
  cleanDisplayName,
  cleanFilename,
  buildBrevoEmail,
  composeBody,
  fenceflowFooter,
  fenceflowFrom,
  normalizeAddress,
  safeContentType,
  validateSendFields,
} from "../_shared/mail/mime-build.ts";
import type { SendFields } from "../_shared/mail/mime-build.ts";
import { setPayloadReplyTo } from "../_shared/mail/mime-build.ts";
import { fenceflowReplyTo, newMessageId, replyThreading } from "../_shared/mail/reply.ts";
import { isUnconfirmed, sendMessage, SmtpClient } from "../_shared/mail/smtp-client.ts";
import { connectTls } from "../_shared/mail/tls-transport.ts";
import type { ConnectOptions, MailTransport } from "../_shared/mail/tls-transport.ts";
import { isSandbox, sandboxMessage } from "../_shared/sandbox.ts";

type Row = Record<string, unknown>;

const FN = "mail-send";
const BUCKET = "mail-files";
const DEFAULT_MAIL_API_URL = "https://api.resend.com/emails";
/** Brevo's transactional endpoint. Overridable by BREVO_API_URL for tests. */
const DEFAULT_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

// ---------------------------------------------------------------------------
// Numbers that belong to this function alone. Everything shared is in
// limits.ts.
// ---------------------------------------------------------------------------

/** One SMTP send, connect to QUIT. A 10 MB message takes seconds; this
 *  leaves the rest of the gateway's 150 s for the database work around it. */
export const SMTP_SEND_SESSION_MS = 60_000;
/** Longest wait for Resend's answer. No answer by then is "could not
 *  confirm", never "failed": it may have been accepted. */
export const RESEND_TIMEOUT_MS = 30_000;
/** The after-send IMAP session (\Answered, the Sent copy). */
export const SENT_COPY_SESSION_MS = 40_000;
/** The first send from a mailbox waits this long before looking for the copy
 *  its server may have filed in Sent... */
export const SENT_COPY_FIRST_WAIT_MS = 3_000;
/** ...and, when it is not there yet, this much longer before concluding the
 *  server does not keep one. Appending too early means a duplicate in Sent
 *  on every send from then on. */
export const SENT_COPY_SECOND_WAIT_MS = 4_000;
/** Characters of Resend's answer read. It is a small JSON object. */
const RESEND_ANSWER_MAX_CHARS = 4_000;
/** Stored for a send whose outcome is unknown; the office shows it on the row. */
export const UNCONFIRMED_NOTE = "FenceFlowApp could not confirm this email was sent. Check Sent before sending it again.";

/** Codes that mean the mailbox refused its password: the account becomes
 *  auth_failed so neither the schedule nor the next send presents it again. */
const CREDENTIAL_CODES: ReadonlySet<MailErrorCode> = new Set<MailErrorCode>(["auth_failed", "smtp_auth_failed", "imap_disabled_or_plan"]);

// ---------------------------------------------------------------------------
// What the function needs from the outside world, so the Node tests can give
// it fake mail servers, a fake Resend, a fake clock and call the real handler
// exactly as the gateway does.
// ---------------------------------------------------------------------------

export interface SendDeps {
  connect: (opts: ConnectOptions) => Promise<MailTransport>;
  resolver: Resolver | null;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  env: (name: string) => string | undefined;
  uuid: () => string;
  /** Work allowed to finish after the answer. Returns null when the runtime
   *  keeps it alive by itself (EdgeRuntime.waitUntil); otherwise returns the
   *  work for the handler to await before answering. */
  background: (work: Promise<void>) => Promise<void> | null;
}

// deno-lint-ignore no-explicit-any
const denoGlobal = (): any => (globalThis as any).Deno;

export function productionDeps(): SendDeps {
  return {
    connect: connectTls,
    resolver: denoResolver(),
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    env: (name) => denoGlobal()?.env?.get(name) ?? undefined,
    uuid: () => crypto.randomUUID(),
    background: (work) => {
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt && typeof rt.waitUntil === "function") {
        rt.waitUntil(work);
        return null;
      }
      return work;
    },
  };
}

function envOf(deps: SendDeps, name: string): string {
  return String(deps.env(name) ?? "").trim();
}

// ---------------------------------------------------------------------------
// The request.
// ---------------------------------------------------------------------------

export interface SendRequest {
  clientSendId: string;
  /** A mailbox id, or "fenceflow". */
  fromAccount: string;
  replyToMessageId: string | null;
  forwardOfMessageId: string | null;
  forwardIdx: number[];
  attachmentPaths: string[];
  jobSyncId: string | null;
  /**
   * Drop the grey address printed under each button in the letter.
   *
   * Only the quote email asks for this: its recipient asked for the quote,
   * knows the company, and is being shown two buttons whose addresses are
   * long enough to bury the letter. Everything else keeps the address on
   * show, so default false and nothing but a strict `true` turns it off.
   */
  hideCtaUrl: boolean;
}

function optionalUuid(v: unknown, what: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (!isUuid(v)) throw new MailError("bad_request", `Invalid ${what}.`);
  return v.toLowerCase();
}

function optionalList(v: unknown, what: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new MailError("bad_request", `${what} must be a list.`);
  if (v.length > MAX_ATTACHMENTS) throw new MailError("bad_request", `At most ${MAX_ATTACHMENTS} attachments.`);
  return v;
}

/**
 * An uploaded attachment's path, or bad_request. Exactly
 * <company>/outgoing/<uid>/<uuid>/<name>, with the caller's own company and
 * user id -- the shape the storage INSERT policy allowed them to write, so
 * nobody can send a colleague's upload, another company's file or anything
 * mail-message stored for an inbox.
 */
export function outgoingPath(raw: unknown, companyId: string, uid: string): string {
  const refuse = () => new MailError("bad_request", "An attachment is not one you uploaded. Attach it again.");
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 1024) throw refuse();
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1f\x7f\\]/.test(raw)) throw refuse();
  const parts = raw.split("/");
  if (parts.length !== 5) throw refuse();
  const [company, outgoing, owner, folder, name] = parts;
  if (company !== companyId || outgoing !== "outgoing" || owner !== uid || !isUuid(folder)) throw refuse();
  if (!name || name === "." || name === ".." || name.length > 255) throw refuse();
  return raw;
}

/** A stored attachment's path from a message row: inside the caller's
 *  company, no empty, "." or ".." segment, nothing odd in it. The row was
 *  written by our own service role; this is the second lock on the door. */
export function storedPathInCompany(raw: unknown, companyId: string): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 1024) return null;
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1f\x7f\\]/.test(raw)) return null;
  const parts = raw.split("/");
  if (parts.length < 3 || parts[0] !== companyId) return null;
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return raw;
}

/** Everything in the request except the recipients, subject and text, which
 *  are checked once the sending path (and so the recipient cap) is known. */
export function parseRequest(body: Row, caller: { companyId: string; uid: string }): SendRequest {
  if (!isUuid(body.client_send_id)) throw new MailError("bad_request", "Missing client_send_id.");
  const from = body.from_account_id;
  let fromAccount: string;
  if (from === "fenceflow") fromAccount = "fenceflow";
  else if (isUuid(from)) fromAccount = from.toLowerCase();
  else throw new MailError("bad_request", "Choose the mailbox to send from.");

  const replyToMessageId = optionalUuid(body.reply_to_message_id, "message to reply to");
  const forwardOfMessageId = optionalUuid(body.forward_of_message_id, "message to forward");
  if (replyToMessageId && forwardOfMessageId) throw new MailError("bad_request", "Reply or forward, not both.");

  const idx = optionalList(body.forward_attachment_idx, "forward_attachment_idx");
  if (idx.length && !forwardOfMessageId) throw new MailError("bad_request", "Attachments can only be forwarded from a forwarded email.");
  const forwardIdx: number[] = [];
  for (const i of idx) {
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= 50 || forwardIdx.includes(i)) {
      throw new MailError("bad_request", "Invalid attachment to forward.");
    }
    forwardIdx.push(i);
  }

  const attachmentPaths: string[] = [];
  for (const p of optionalList(body.attachment_paths, "attachment_paths")) {
    const path = outgoingPath(p, caller.companyId, caller.uid);
    if (attachmentPaths.includes(path)) throw new MailError("bad_request", "The same file is attached twice.");
    attachmentPaths.push(path);
  }
  if (forwardIdx.length + attachmentPaths.length > MAX_ATTACHMENTS) {
    throw new MailError("bad_request", `At most ${MAX_ATTACHMENTS} attachments.`);
  }

  return {
    clientSendId: String(body.client_send_id).toLowerCase(),
    fromAccount,
    replyToMessageId,
    forwardOfMessageId,
    forwardIdx,
    attachmentPaths,
    jobSyncId: optionalUuid(body.job_sync_id, "job"),
    hideCtaUrl: body.hide_cta_url === true,
  };
}

// ---------------------------------------------------------------------------
// Which servers a stored mailbox may be reached at.
// ---------------------------------------------------------------------------

/**
 * The SMTP and IMAP hosts of a stored mailbox, re-vetted now. A preset row
 * must name exactly what hosts.ts would pick for its address today (in any
 * offered Zoho region); a custom row is validated and resolved again, so a
 * name re-pointed at a private address since it was connected is refused
 * before any socket opens. Ports are 993 and 465 or nothing.
 */
export async function hostsFor(row: Row, resolver: Resolver | null): Promise<MailHosts> {
  const provider = String(row.provider ?? "");
  const imapHost = String(row.imap_host ?? "").trim().toLowerCase();
  const smtpHost = String(row.smtp_host ?? "").trim().toLowerCase();
  if (Number(row.imap_port) !== IMAP_PORT || Number(row.smtp_port) !== SMTP_PORT) {
    throw new MailError("host_not_allowed", "Only ports 993 and 465 are used.");
  }
  if (provider === "zoho" || provider === "gmail") {
    const regions = provider === "zoho" ? Object.keys(ZOHO_REGIONS) : ["us"];
    const matches = regions.some((region) => {
      try {
        const h = resolvePreset(provider, String(row.email_address ?? ""), region);
        return h.imapHost === imapHost && h.smtpHost === smtpHost;
      } catch {
        return false;
      }
    });
    if (!matches) throw new MailError("host_not_allowed", "The stored server is not the provider's own.");
    return { provider, imapHost, smtpHost, imapPort: IMAP_PORT, smtpPort: SMTP_PORT, custom: false };
  }
  if (provider !== "custom") throw new MailError("host_not_allowed");
  const imap = validateCustomHost(imapHost);
  const smtp = validateCustomHost(smtpHost);
  await Promise.all([resolveAndCheck(imap, resolver), resolveAndCheck(smtp, resolver)]);
  return { provider: "custom", imapHost: imap, smtpHost: smtp, imapPort: IMAP_PORT, smtpPort: SMTP_PORT, custom: true };
}

// ---------------------------------------------------------------------------
// Database. Reads that decide what the caller may touch go through their own
// client (RLS); every service-role query filters company_id itself.
// ---------------------------------------------------------------------------

const PARENT_COLUMNS =
  "id, company_id, account_id, thread_id, folder_role, source, uidvalidity, uid, message_id_header, parent_ids, attachments, is_answered";

/** The message being answered or forwarded, read under the caller's RLS. */
async function loadParent(caller: MailCaller, id: string): Promise<Row> {
  const { data, error } = await caller.userClient
    .from("mail_messages").select(PARENT_COLUMNS).eq("id", id).eq("company_id", caller.companyId).maybeSingle();
  if (error) throw new MailError("server_error");
  if (!data) throw new MailError("not_found", "The email you are answering was not found.");
  return data as Row;
}

const TOKEN_RE = /^[a-f0-9]{12,32}$/;

/** A thread's reply_token, through whichever client is given (the caller's
 *  for a parent's thread; the service role for the thread the claim made). */
async function threadToken(
  client: MailCaller["userClient"],
  companyId: string,
  threadId: unknown,
): Promise<string | null> {
  if (!isUuid(threadId)) return null;
  const { data, error } = await client
    .from("mail_threads").select("reply_token").eq("id", threadId).eq("company_id", companyId).maybeSingle();
  if (error) throw new MailError("server_error");
  const token = (data as Row | null)?.reply_token;
  return typeof token === "string" && TOKEN_RE.test(token) ? token : null;
}

interface PriorSend {
  id: string;
  thread_id: string;
  send_state: string | null;
  send_error: string | null;
}

/** A send already recorded under this client_send_id, if any. */
async function priorSend(caller: MailCaller, clientSendId: string): Promise<PriorSend | null> {
  const { data, error } = await caller.userClient
    .from("mail_messages").select("id, thread_id, send_state, send_error")
    .eq("company_id", caller.companyId).eq("client_send_id", clientSendId).maybeSingle();
  if (error) throw new MailError("server_error");
  return (data as PriorSend | null) ?? null;
}

/** One send from the ledger: the hour recorded and counted, the day counted.
 *  Anything but a number refuses: an empty answer read as "under the limit"
 *  is how limits vanish. */
async function spendSend(caller: MailCaller, kind: "send_smtp" | "send_resend"): Promise<void> {
  const perHour = kind === "send_smtp" ? SMTP_SENDS_PER_HOUR : RESEND_SENDS_PER_HOUR;
  const perDay = kind === "send_smtp" ? SMTP_SENDS_PER_DAY : RESEND_SENDS_PER_DAY;
  const { data: hour, error } = await caller.admin.rpc("note_mail_event", {
    p_company: caller.companyId,
    p_actor: caller.uid,
    p_kind: kind,
    p_window: "1 hour",
  });
  if (error || typeof hour !== "number") throw new MailError("server_error");
  if (hour > perHour) {
    throw new MailError("rate_limited", `Company email sends at most ${perHour} emails an hour and ${perDay} a day this way.`);
  }
  const { data: day, error: dayError } = await caller.admin.rpc("mail_event_count", {
    p_company: caller.companyId,
    p_kind: kind,
    p_window: "1 day",
  });
  if (dayError || typeof day !== "number") throw new MailError("server_error");
  if (day > perDay) {
    throw new MailError("rate_limited", `Company email sends at most ${perHour} emails an hour and ${perDay} a day this way.`);
  }
}

/** The mailbox's app password, or auth_failed (recorded on the account) when
 *  none is stored. */
async function readSecret(caller: MailCaller, account: Row): Promise<string> {
  const { data, error } = await caller.admin.rpc("mail_secret_get", { p_account: String(account.id) });
  if (error) throw new MailError("server_error");
  if (typeof data !== "string" || !data) {
    const missing = new MailError("auth_failed", "No app password is stored for this mailbox. The owner can enter a new one in Settings.");
    await recordCredentialFailure(caller, account, missing, []);
    throw missing;
  }
  return data;
}

/** A refused password, written to the account so the office shows it and the
 *  schedule stops presenting it. Best effort: the refusal itself is what the
 *  sender is told. Never revives a disconnected mailbox. */
async function recordCredentialFailure(caller: MailCaller, account: Row, err: MailError, secrets: ReadonlyArray<string>): Promise<void> {
  if (!CREDENTIAL_CODES.has(err.code)) return;
  try {
    const { error } = await caller.admin.from("mail_accounts").update({
      status: accountStatusFor(err.code),
      last_error_code: err.code,
      last_error: redact(err.detail, secrets) || MESSAGES[err.code],
      last_error_at: new Date().toISOString(),
    }).eq("id", String(account.id)).eq("company_id", caller.companyId).neq("status", "disconnected");
    if (error) console.error(`${FN}: could not record a refused password`);
  } catch {
    console.error(`${FN}: could not record a refused password`);
  }
}

interface Claimed {
  messageId: string;
  threadId: string;
  inserted: boolean;
}

/** Records the send ('sending') before anything goes out. inserted=false
 *  means this client_send_id was already there: send nothing. */
async function claim(caller: MailCaller, accountId: string, row: Row): Promise<Claimed> {
  const { data, error } = await caller.admin.rpc("mail_ingest", { p_account: accountId, p_rows: [row] });
  if (error) throw new MailError("server_error", "Could not record the email before sending it.");
  const hit = Array.isArray(data) && data.length === 1 ? (data[0] as Row) : null;
  if (!hit || !isUuid(hit.message_id) || !isUuid(hit.thread_id) || typeof hit.inserted !== "boolean") {
    throw new MailError("server_error", "Recording the email gave an unexpected answer.");
  }
  return { messageId: String(hit.message_id), threadId: String(hit.thread_id), inserted: hit.inserted };
}

/** The outcome, written only while the row is still 'sending' (a sync that
 *  found the server's Sent copy may already have marked it sent). Tried twice;
 *  a failure is logged, not thrown: what happened to the email is what the
 *  sender must be told. */
async function settle(caller: MailCaller, claimed: Claimed, patch: Row): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await caller.admin.from("mail_messages").update(patch)
        .eq("id", claimed.messageId).eq("company_id", caller.companyId).eq("send_state", "sending");
      if (!error) return;
    } catch {
      // Tried again below.
    }
  }
  console.error(`${FN}: could not record how a send ended`);
}

async function markAnswered(caller: MailCaller, messageId: string): Promise<void> {
  const { error } = await caller.admin.from("mail_messages").update({ is_answered: true })
    .eq("id", messageId).eq("company_id", caller.companyId);
  if (error) console.error(`${FN}: could not mark the answered email`);
}

// ---------------------------------------------------------------------------
// Attachments.
// ---------------------------------------------------------------------------

interface Gathered {
  filename: string;
  /** As labelled by whoever stored it; cleaned again for each use. */
  type: string;
  content: Uint8Array;
  storagePath: string;
}

async function download(caller: MailCaller, path: string): Promise<{ content: Uint8Array; type: string }> {
  const missing = () => new MailError("bad_request", "An attachment could not be found. Attach it again.");
  let blob: Blob | null;
  try {
    const { data, error } = await caller.admin.storage.from(BUCKET).download(path);
    if (error) throw missing();
    blob = data;
  } catch {
    throw missing();
  }
  if (!blob) throw missing();
  if (blob.size > ATTACHMENTS_TOTAL_MAX_BYTES) throw new MailError("too_large", "Attachments are larger than 10 MB in total.");
  return { content: new Uint8Array(await blob.arrayBuffer()), type: blob.type };
}

/** Forwarded attachments first (in the order asked for), then uploads. The
 *  10 MB total is checked after every file, so a batch stops at the first
 *  one that crosses it. */
async function gatherAttachments(caller: MailCaller, req: SendRequest, parent: Row | null): Promise<Gathered[]> {
  const out: Gathered[] = [];
  let total = 0;
  const add = (g: Gathered) => {
    total += g.content.length;
    if (total > ATTACHMENTS_TOTAL_MAX_BYTES) throw new MailError("too_large", "Attachments are larger than 10 MB in total.");
    out.push(g);
  };

  if (req.forwardIdx.length) {
    const stored = parent && Array.isArray(parent.attachments) ? (parent.attachments as Row[]) : [];
    for (const idx of req.forwardIdx) {
      const a = stored.find((x) => x && typeof x === "object" && x.idx === idx);
      const path = a && a.state === "stored" ? storedPathInCompany(a.storage_path, caller.companyId) : null;
      if (!a || !path) {
        throw new MailError("bad_request", "That attachment is not available to forward. Open the email first, or attach the file again.");
      }
      const file = await download(caller, path);
      add({ filename: cleanFilename(a.filename), type: String(a.content_type ?? file.type ?? ""), content: file.content, storagePath: path });
    }
  }
  for (const path of req.attachmentPaths) {
    const file = await download(caller, path);
    add({ filename: cleanFilename(path.slice(path.lastIndexOf("/") + 1)), type: file.type, content: file.content, storagePath: path });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The message and its row.
// ---------------------------------------------------------------------------

/**
 * In-Reply-To and References. A reply carries both (RFC 5322 3.6.4). A
 * forward carries References only: the recipient's mail program starts a new
 * conversation, while FenceFlowApp keeps it in the thread it came from (the
 * claim names that thread's reply_token).
 */
function threadingFor(req: SendRequest, parent: Row | null): { inReplyTo: string | null; references: string[] } {
  if (!parent) return { inReplyTo: null, references: [] };
  const t = replyThreading({
    message_id_header: typeof parent.message_id_header === "string" ? parent.message_id_header : null,
    parent_ids: Array.isArray(parent.parent_ids) ? (parent.parent_ids as string[]) : [],
  });
  return req.forwardOfMessageId ? { inReplyTo: null, references: t.references } : t;
}

interface ClaimInput {
  req: SendRequest;
  uid: string;
  fields: SendFields;
  from: { name: string; address: string };
  replyTo: string | null;
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  body: { text: string; html: string };
  attachments: Gathered[];
  sizeBytes: number;
  now: Date;
  /** Domains that are FenceFlowApp's own (the inbound reply domain). */
  ownDomains: string[];
  replyToken: string | null;
}

const bare = (address: string): MailAddress => ({ name: "", address });

/**
 * The mail_ingest row for a send, in the key names supabase_mail.sql reads.
 * The row is the Sent view's copy of the message: the body is cached (so it
 * opens without a server round trip), the attachments point at the objects
 * that were sent. Bcc recipients are not shown as a header anywhere, but do
 * count as counterparts, so a blind copy to a customer still links the
 * thread to their job.
 */
export function claimRow(i: ClaimInput): Row {
  const to = i.fields.to.map(bare);
  const cc = i.fields.cc.map(bare);
  const bcc = i.fields.bcc.map(bare);
  const text = capUtf8(i.body.text, STORED_TEXT_MAX_BYTES);
  const html = capUtf8(i.body.html, STORED_HTML_MAX_BYTES);
  const nowIso = i.now.toISOString();
  const refs = i.references.map((r) => `<${r}>`).join(" ");
  return {
    folder_role: "sent",
    source: "fenceflow_send",
    client_send_id: i.req.clientSendId,
    send_state: "sending",
    message_id_header: i.messageId,
    parent_ids: parentIdsOf(i.inReplyTo ? `<${i.inReplyTo}>` : null, refs, i.messageId),
    from_address: i.from.address.toLowerCase(),
    from_name: i.from.name || null,
    to_list: to,
    cc_list: cc,
    reply_to_list: i.replyTo ? [bare(i.replyTo)] : [],
    to_text: addressText([...to, ...cc]),
    counterpart_emails: counterpartEmails([to, cc, bcc], { addresses: [i.from.address], domains: i.ownDomains }),
    subject: i.fields.subject,
    sent_at: nowIso,
    received_at: nowIso,
    size_bytes: i.sizeBytes,
    has_attachments: i.attachments.length > 0,
    is_seen: true,
    snippet: snippetOf(i.fields.text),
    body_state: "cached",
    body_text: text.text,
    body_html: html.text,
    body_truncated: text.truncated || html.truncated,
    attachments: i.attachments.map((a, idx) => ({
      idx,
      filename: a.filename,
      content_type: storageContentType(a.type),
      size: a.content.length,
      content_id: null,
      disposition: "attachment",
      storage_path: a.storagePath,
      state: "stored",
    })),
    sent_by: i.uid,
    job_sync_id: i.req.jobSyncId,
    ...(i.replyToken ? { reply_token: i.replyToken } : {}),
  };
}

// ---------------------------------------------------------------------------
// Answers.
// ---------------------------------------------------------------------------

function duplicateAnswer(prior: PriorSend | null, claimed: Claimed | null): Response {
  const state = prior?.send_state ?? "sending";
  return json({
    ok: state === "sent",
    duplicate: true,
    state,
    message_id: prior?.id ?? claimed?.messageId ?? null,
    thread_id: prior?.thread_id ?? claimed?.threadId ?? null,
    ...(prior?.send_error && state !== "sent" ? { send_error: prior.send_error } : {}),
  });
}

/** Certainly not sent. The row says why, redacted. */
async function failed(caller: MailCaller, claimed: Claimed, err: MailError, secrets: ReadonlyArray<string>): Promise<Response> {
  const body = errorBody(err, secrets);
  await settle(caller, claimed, {
    send_state: "failed",
    send_error: redact(`${MESSAGES[err.code]}${body.detail ? ` ${body.detail}` : ""}`, secrets),
  });
  if (err.status >= 500) console.error(`${FN}: send failed (${err.code})`);
  return json({ ...body, state: "failed", message_id: claimed.messageId, thread_id: claimed.threadId }, err.status);
}

/** Maybe sent. The row stays 'sending', with a note saying so. */
async function unconfirmed(caller: MailCaller, claimed: Claimed, e: unknown, secrets: ReadonlyArray<string>): Promise<Response> {
  const err = e instanceof MailError ? e : new MailError("connect_failed");
  await settle(caller, claimed, { send_error: UNCONFIRMED_NOTE });
  console.error(`${FN}: send outcome unknown (${err.code})`);
  return json(
    { ...errorBody(err, secrets), state: "sending", unconfirmed: true, message_id: claimed.messageId, thread_id: claimed.threadId },
    502,
  );
}

function sentAnswer(claimed: Claimed): Response {
  return json({ ok: true, state: "sent", message_id: claimed.messageId, thread_id: claimed.threadId });
}

// ---------------------------------------------------------------------------
// After an SMTP send: \Answered and the Sent copy.
// ---------------------------------------------------------------------------

/** A folder path fit for the columns that hold one. */
function usablePath(v: unknown): string | null {
  const s = typeof v === "string" ? v : "";
  // deno-lint-ignore no-control-regex
  return s && s.length <= 300 && !/[\x00-\x1f\x7f]/.test(s) ? s : null;
}

function uidOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,10}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 4294967295 ? n : null;
}

/** Where the answered message lives on the server, when FenceFlowApp can mark
 *  it: an inbox message of the SAME mailbox that sent the reply, not yet
 *  answered. Another mailbox's message is left alone (it would mean a second
 *  sign-in for a cosmetic flag), and a DB-only mark would be undone by that
 *  mailbox's next sync. */
function answerTarget(parent: Row | null, account: Row): { uidValidity: number; uid: number } | null {
  if (!parent || parent.source !== "imap" || parent.folder_role !== "inbox" || parent.is_answered === true) return null;
  if (String(parent.account_id ?? "") !== String(account.id)) return null;
  const uidValidity = uidOf(parent.uidvalidity);
  const uid = uidOf(parent.uid);
  return uidValidity !== null && uid !== null ? { uidValidity, uid } : null;
}

async function inboxPath(caller: MailCaller, accountId: string): Promise<string> {
  const { data, error } = await caller.admin
    .from("mail_folder_state").select("path").eq("account_id", accountId).eq("role", "inbox").maybeSingle();
  if (error) throw new MailError("server_error");
  return usablePath((data as Row | null)?.path) ?? "INBOX";
}

/**
 * Makes sure the Sent folder holds a copy of what was just sent: looks for
 * it by Message-ID and APPENDs one only if it is missing. When it is not yet
 * known whether this server files its own copies (`patient`), it looks a
 * second time after SENT_COPY_SECOND_WAIT_MS before deciding it does not;
 * the caller has already waited SENT_COPY_FIRST_WAIT_MS before connecting.
 */
export async function ensureSentCopy(
  imap: ImapClient,
  path: string,
  messageId: string,
  message: Uint8Array,
  patient: boolean,
  sleep: (ms: number) => Promise<void>,
): Promise<"found" | "appended"> {
  await imap.examine(path);
  if ((await imap.uidSearchMessageId(messageId)).length) return "found";
  if (patient) {
    await sleep(SENT_COPY_SECOND_WAIT_MS);
    // A fresh EXAMINE, so a copy filed meanwhile is certainly seen.
    await imap.examine(path);
    if ((await imap.uidSearchMessageId(messageId)).length) return "found";
  }
  await imap.append(path, message, ["\\Seen"]);
  return "appended";
}

interface FollowUp {
  caller: MailCaller;
  deps: SendDeps;
  account: Row;
  hosts: MailHosts;
  password: string;
  messageId: string;
  message: Uint8Array;
  parent: Row | null;
}

/** Never throws, never logs more than a code: it runs after the answer. */
async function afterSmtpSend(f: FollowUp): Promise<void> {
  const { account, caller } = f;
  const savesSent = account.smtp_saves_sent === true ? true : account.smtp_saves_sent === false ? false : null;
  const sentFolder = usablePath(account.sent_folder);
  const needCopy = account.provider !== "gmail" && savesSent !== true && sentFolder !== null;
  const answer = answerTarget(f.parent, account);
  if (!needCopy && !answer) return;

  let imap: ImapClient | null = null;
  try {
    if (needCopy && savesSent === null) await f.deps.sleep(SENT_COPY_FIRST_WAIT_MS);
    imap = new ImapClient(await f.deps.connect({
      hostname: f.hosts.imapHost,
      port: f.hosts.imapPort,
      limits: { sessionDeadlineMs: SENT_COPY_SESSION_MS },
    }));
    await openSession(imap, { username: String(account.username ?? ""), password: f.password });

    if (answer && f.parent) {
      try {
        const path = await inboxPath(caller, String(account.id));
        const done = await setFlag(imap, { path, uidValidity: answer.uidValidity, uid: answer.uid, flag: "\\Answered", on: true });
        if (done === "ok") await markAnswered(caller, String(f.parent.id));
      } catch (e) {
        console.error(`${FN}: could not mark the answered email (${e instanceof MailError ? e.code : "unexpected"})`);
      }
    }

    if (needCopy && sentFolder) {
      const outcome = await ensureSentCopy(imap, sentFolder, f.messageId, f.message, savesSent === null, f.deps.sleep);
      const learned = outcome === "found";
      if (savesSent !== learned) {
        const { error } = await caller.admin.from("mail_accounts").update({ smtp_saves_sent: learned })
          .eq("id", String(account.id)).eq("company_id", caller.companyId).neq("status", "disconnected");
        if (error) console.error(`${FN}: could not remember whether the server keeps sent mail`);
      }
    }
    await imap.logout();
  } catch (e) {
    const err = e instanceof MailError ? e : new MailError("server_error");
    await recordCredentialFailure(caller, account, err, [f.password]);
    console.error(`${FN}: the step after sending failed (${err.code})`);
  } finally {
    imap?.close();
  }
}

// ---------------------------------------------------------------------------
// Sending from a company mailbox.
// ---------------------------------------------------------------------------

async function viaMailbox(caller: MailCaller, deps: SendDeps, req: SendRequest, body: Row, account: Row, secrets: string[]): Promise<Response> {
  if (account.status === "disconnected") throw new MailError("not_found", "That mailbox is disconnected. The owner can connect it again in Settings.");
  if (account.status === "auth_failed") {
    // Presenting a password the server already refused is how mailboxes get
    // locked; nothing is tried until the owner enters a new one.
    throw new MailError("auth_failed", "This mailbox's app password stopped working. The owner can enter a new one in Settings.");
  }
  const fields = validateSendFields(body, MAX_RECIPIENTS_SMTP);
  const parentId = req.replyToMessageId ?? req.forwardOfMessageId;
  const parent = parentId ? await loadParent(caller, parentId) : null;
  const replyToken = parent ? await threadToken(caller.userClient, caller.companyId, parent.thread_id) : null;

  const prior = await priorSend(caller, req.clientSendId);
  if (prior) return duplicateAnswer(prior, null);

  await spendSend(caller, "send_smtp");
  const hosts = await hostsFor(account, deps.resolver);
  const password = await readSecret(caller, account);
  secrets.push(password);
  const attachments = await gatherAttachments(caller, req, parent);

  const from = {
    name: cleanDisplayName(account.display_name) || cleanDisplayName(caller.companyName),
    address: normalizeAddress(account.email_address),
  };
  const now = new Date(deps.now());
  const messageId = newMessageId(from.address, deps.uuid());
  const threading = threadingFor(req, parent);
  // The letterhead goes on the company's own mailbox sends too, not only on
  // FenceFlowApp mail: it is their logo on their letter either way, and a quote
  // that looks like the company's paperwork from one address and like software
  // output from the other would be the odder of the two.
  const composed = composeBody({
    text: fields.text,
    signature: typeof account.signature === "string" ? account.signature : null,
    logoUrl: await logoUrlFor(caller),
    logoAlt: caller.companyName,
    brandColor: await brandColorFor(caller),
    hideCtaUrl: req.hideCtaUrl,
  });
  const built = buildMime({
    from,
    to: fields.to,
    cc: fields.cc,
    subject: fields.subject,
    text: composed.text,
    html: composed.html,
    messageId,
    inReplyTo: threading.inReplyTo,
    references: threading.references,
    date: now,
    attachments: attachments.map((a) => ({ filename: a.filename, contentType: safeContentType(a.type), content: a.content })),
  });

  const claimed = await claim(caller, String(account.id), claimRow({
    req,
    uid: caller.uid,
    fields,
    from,
    // NOT a bug, and NOT the same gap as viaFenceflow's reply-to (below):
    // `from.address` here is the mailbox's own real, connected address
    // (account.email_address, re-vetted by hostsFor a few lines up), not a
    // shared platform address. A reply to this message already lands in
    // that mailbox with no header needed -- buildMime() above is never
    // given a replyTo either, so nothing overrides it on the wire. Setting
    // this to caller.companyEmail (companies.email) would be the wrong
    // fix: it would point replies at whatever the office typed as its
    // customer-facing contact address, which can legitimately differ from
    // the mailbox actually sending this message, and would silently stop
    // replies from reaching this inbox. See tests/mail-send.test.mjs,
    // "mailbox: no Reply-To is added even though the company has its own
    // email on file", which fails if this is ever changed to do that.
    replyTo: null,
    messageId,
    inReplyTo: threading.inReplyTo,
    references: threading.references,
    body: composed,
    attachments,
    sizeBytes: built.bytes.length,
    now,
    ownDomains: [],
    replyToken,
  }));
  if (!claimed.inserted) return duplicateAnswer(await priorSend(caller, req.clientSendId), claimed);

  try {
    const client = new SmtpClient(await deps.connect({
      hostname: hosts.smtpHost,
      port: hosts.smtpPort,
      limits: { sessionDeadlineMs: SMTP_SEND_SESSION_MS },
    }));
    await sendMessage(
      client,
      { username: String(account.username ?? ""), password },
      { from: from.address, recipients: [...fields.to, ...fields.cc, ...fields.bcc] },
      built.bytes,
    );
  } catch (e) {
    // Once DATA began, only the server knows; and an exception that is not
    // one of ours cannot say where it happened. Both fail toward "maybe".
    if (isUnconfirmed(e) || !(e instanceof MailError)) return await unconfirmed(caller, claimed, e, secrets);
    const err = hosts.custom ? forCustomHost(e, "smtp") : e;
    await recordCredentialFailure(caller, account, err, secrets);
    return await failed(caller, claimed, err, secrets);
  }

  await settle(caller, claimed, { send_state: "sent", send_error: null });
  if (parent?.source === "resend_inbound") await markAnswered(caller, String(parent.id));
  const pending = deps.background(afterSmtpSend({
    caller,
    deps,
    account,
    hosts,
    password,
    messageId,
    message: built.bytes,
    parent,
  }));
  if (pending) await pending;
  return sentAnswer(claimed);
}

// ---------------------------------------------------------------------------
// Sending as FenceFlowApp mail (Resend).
// ---------------------------------------------------------------------------

/** Thrown when Resend may have accepted the message: no answer, a timeout, a
 *  5xx, or a 409 about the idempotency key. */
class DeliveryUnknown extends MailError {
  constructor(code: MailErrorCode, detail = "") {
    super(code, detail);
    this.name = "DeliveryUnknown";
  }
}

const PROVIDER_ID_RE = /^[A-Za-z0-9._:-]{1,200}$/;

/** What Resend said, as one short clean line, for the sender to read. */
function resendSaid(answer: unknown): string {
  const m = (answer as Row | null)?.message;
  return typeof m === "string" ? m.slice(0, 200) : "";
}

/**
 * POSTs one email to Resend. Returns its id (null if the answer had none).
 * A 4xx other than 409 is a definite refusal; anything that may have been
 * accepted throws DeliveryUnknown. Logs the status only: the answer may name
 * recipients, and the key is never in anything logged or returned.
 */
async function postToResend(deps: SendDeps, url: string, key: string, payload: Row, idempotencyKey: string): Promise<string | null> {
  let res: Response;
  try {
    res = await deps.fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch (e) {
    const name = String((e as { name?: unknown })?.name ?? "");
    throw new DeliveryUnknown(/timeout|abort/i.test(name) ? "timeout" : "connect_failed", "No answer from FenceFlowApp mail.");
  }
  let answer: unknown = null;
  try {
    answer = JSON.parse((await res.text()).slice(0, RESEND_ANSWER_MAX_CHARS));
  } catch {
    // The status is what decides; the body only adds detail.
  }
  if (res.ok) {
    const id = (answer as Row | null)?.id;
    return typeof id === "string" && PROVIDER_ID_RE.test(id) ? id : null;
  }
  const said = resendSaid(answer);
  if (res.status >= 500 || res.status === 409) {
    console.error(`${FN}: FenceFlowApp mail answered ${res.status}`);
    throw new DeliveryUnknown("server_busy", said);
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`${FN}: FenceFlowApp mail refused the server's key (${res.status})`);
    throw new MailError("not_configured", "FenceFlowApp mail refused the server's key.");
  }
  if (res.status === 429) throw new MailError("rate_limited", "FenceFlowApp mail is busy. Try again in a minute.");
  if (res.status === 413) throw new MailError("too_large", said);
  throw new MailError("send_rejected", said);
}

/**
 * Which service carries FenceFlowApp mail today.
 *
 * One row, read per send. 'resend' is the default and is what was hardcoded
 * before this existed, so a database that has never been touched sends exactly
 * as it always did -- and a read that FAILS answers 'resend' for the same
 * reason: the fallback has to be the provider that is already configured and
 * already paid for, never the one that might have no key.
 */
type Sender = "resend" | "brevo";

async function senderProvider(caller: MailCaller): Promise<{ primary: Sender; fallback: Sender | null }> {
  const asSender = (v: unknown): Sender | null => {
    const s = String(v ?? "").trim();
    return s === "brevo" ? "brevo" : s === "resend" ? "resend" : null;
  };
  // TWO READS, NOT ONE, AND THE REASON IS NOT TIDINESS.
  //
  // This was a single select of "sender_provider, fallback_provider" whose
  // error arm returned { primary: "resend", fallback: null }. The reasoning
  // above is right about a MISSING ROW and wrong about a FAILED QUERY, and an
  // unapplied migration produces the second: supabase_r21_mail_fallback.sql
  // adds fallback_provider and is not in supabase/dev/apply-order.txt, so on a
  // database without it PostgREST answers "column does not exist" -- and that
  // error threw away the sender the platform admin had actually CHOSEN, along
  // with the fallback it was asking about.
  //
  // The visible result was a disagreement nobody could explain: the admin
  // panel reads admin_mail_sender(), which reads sender_provider on its own
  // and so would still say "brevo", while every message went out through
  // resend. "A read that fails answers resend" is a safe default for a column
  // that might be unset; it is not a safe default for a column the query
  // simply asked for wrongly.
  //
  // So the primary is read by itself, from a column that certainly exists
  // (admin_mail_sender() has read it since r27), and the fallback is asked for
  // separately and allowed to be absent. A database with r21 applied behaves
  // exactly as before.
  let primary: Sender = "resend";
  try {
    const { data, error } = await caller.admin
      .from("mail_platform_settings").select("sender_provider").eq("id", 1).maybeSingle();
    if (!error) primary = asSender((data as Row | null)?.sender_provider) ?? "resend";
  } catch { /* leave the default */ }

  let fallback: Sender | null = null;
  try {
    const { data, error } = await caller.admin
      .from("mail_platform_settings").select("fallback_provider").eq("id", 1).maybeSingle();
    // An error here means the column is not there yet, which is "no fallback
    // configured" -- the same answer as a null, and NOT a reason to doubt the
    // primary read above.
    if (!error) fallback = asSender((data as Row | null)?.fallback_provider);
  } catch { /* no fallback */ }

  // A fallback equal to the primary is not a fallback; the table refuses it,
  // and this refuses it again rather than retrying the same account.
  return { primary, fallback: fallback && fallback !== primary ? fallback : null };
}

/** The key a provider sends with, or "" when it has none configured. */
function providerKey(deps: SendDeps, provider: Sender): string {
  return provider === "brevo" ? envOf(deps, "BREVO_API_KEY") : envOf(deps, "MAIL_API_KEY");
}

/**
 * The chosen service, unless it has no key here and the other one does.
 *
 * On 13 December 2026 the sender was switched to Brevo before Brevo had a key,
 * and every company's mail stopped although Resend was set up and idle. With no
 * key nothing has been handed to anybody, so using the other service cannot
 * send a letter twice. With neither key the choice stands, and the refusal
 * names the service that was chosen.
 */
export function usableSenders(
  deps: SendDeps,
  chosen: { primary: Sender; fallback: Sender | null },
): { primary: Sender; fallback: Sender | null } {
  if (providerKey(deps, chosen.primary)) return chosen;
  const other: Sender = chosen.primary === "brevo" ? "resend" : "brevo";
  return providerKey(deps, other) ? { primary: other, fallback: null } : chosen;
}

/**
 * Whether a refusal is one the OTHER service could still carry.
 *
 * The list is short on purpose, and the exclusion is the whole design:
 * DeliveryUnknown -- a timeout, a dropped connection, a 5xx -- never reaches
 * here, because the message MAY have gone and sending it again through the
 * other service is how a customer receives the same quote twice. There is no
 * way to find out which happened, so the honest answer is to leave it
 * 'sending' and say "check Sent".
 *
 * too_large is excluded for the opposite reason: the other service will refuse
 * it as well, so a second attempt only costs time.
 */
function worthFallingBackTo(e: unknown): boolean {
  if (!(e instanceof MailError)) return false;
  return e.code === "rate_limited" || e.code === "not_configured" || e.code === "send_rejected";
}

/**
 * Brevo's transactional API, with the same promises postToResend makes.
 *
 * THE PROMISES, because they are what the caller's error handling is built on
 * and they matter more than the field names:
 *
 *  - No answer at all (a timeout, a dropped connection) throws DeliveryUnknown,
 *    NOT a failure. The message may be on its way, and "failed" would invite a
 *    retry that sends it twice. mail-send leaves such a message 'sending' and
 *    the office says "check Sent".
 *  - A 5xx is also DeliveryUnknown for the same reason.
 *  - A refused key is not_configured, so it reads as the server being set up
 *    wrong rather than as the user doing something wrong.
 *  - Anything else is send_rejected with Brevo's own words, which is what
 *    reaches the person who pressed the button.
 *
 * Brevo has no idempotency key, which Resend does. It is not needed here: the
 * message is claimed in mail_messages under (company, client_send_id) BEFORE
 * this is called, so a retried REQUEST never reaches this function twice. The
 * window it would cover -- this function being called twice for one claim --
 * does not exist.
 */
async function postToBrevo(deps: SendDeps, url: string, key: string, payload: Row): Promise<string | null> {
  let res: Response;
  try {
    res = await deps.fetch(url, {
      method: "POST",
      headers: {
        "api-key": key,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch (e) {
    const name = String((e as { name?: unknown })?.name ?? "");
    throw new DeliveryUnknown(/timeout|abort/i.test(name) ? "timeout" : "connect_failed", "No answer from FenceFlowApp mail.");
  }
  let answer: unknown = null;
  try {
    answer = JSON.parse((await res.text()).slice(0, RESEND_ANSWER_MAX_CHARS));
  } catch {
    // The status decides; the body only adds detail.
  }
  if (res.ok) {
    // Brevo answers with a MESSAGE-ID, not an opaque token: something like
    // <201705101337.3487@smtp-relay.mailin.fr>. PROVIDER_ID_RE was written for
    // Resend's UUIDs and rejects the angle brackets and the @, so taking it as
    // it comes stored NULL every time -- and provider_message_id is how a
    // bounce or a complaint is later traced back to the message that caused
    // it. Unwrapped and checked for the shape it actually has.
    const raw = (answer as Row | null)?.messageId;
    const id = typeof raw === "string" ? raw.trim().replace(/^<|>$/g, "") : "";
    return id && BREVO_ID_RE.test(id) ? id : null;
  }
  const said = brevoSaid(answer);
  if (res.status >= 500) {
    console.error(`${FN}: Brevo answered ${res.status}`);
    throw new DeliveryUnknown("server_busy", said);
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`${FN}: Brevo refused the server's key (${res.status})`);
    throw new MailError("not_configured", "FenceFlowApp mail refused the server's key.");
  }
  if (res.status === 429) throw new MailError("rate_limited", "FenceFlowApp mail is busy. Try again in a minute.");
  if (res.status === 413) throw new MailError("too_large", said);
  throw new MailError("send_rejected", said);
}

/**
 * A Message-ID as Brevo returns one, with the brackets already off: local part,
 * @, domain. Deliberately not PROVIDER_ID_RE, which is Resend's shape, and
 * deliberately not "anything": this is stored and later shown, so it is checked.
 */
const BREVO_ID_RE = /^[A-Za-z0-9._:+=/-]{1,180}@[A-Za-z0-9.-]{1,60}$/;

/** Brevo's own words about a refusal, capped. Its errors are {code, message}. */
function brevoSaid(answer: unknown): string {
  const a = answer as { message?: unknown; code?: unknown } | null;
  const m = typeof a?.message === "string" ? a.message : "";
  const c = typeof a?.code === "string" ? a.code : "";
  const said = (m || c).trim();
  return said ? said.slice(0, 300) : "The mail service refused the message.";
}

/** The company's FenceFlowApp-mail account, created on first use by the RPC
 *  (race-safe; PostgREST cannot upsert against a partial unique index). */
/**
 * The company's letterhead as a URL an inbox can load, or null.
 *
 * A YEAR, where the quote page signs for an hour, and the difference is the
 * medium: a page re-fetches its own URL every time it opens, and a letter does
 * not. An email read in March carrying a URL signed in October must still show
 * the logo, and nothing can re-sign it after it has been sent. One year is the
 * honest trade -- long enough that nobody meets a broken image, short enough
 * that a URL out of an old forwarded email does not work for ever.
 *
 * The URL is a capability, which is the one thing worth saying out loud about
 * a private bucket: anyone holding it can fetch that image. It is the company's
 * own logo -- the thing they print on a yard sign -- so that is the intended
 * audience anyway.
 *
 * Signed with the SERVICE ROLE but scoped by the caller's own company id,
 * which is the rule every other admin read in this function keeps: the path
 * came from caller.companyLogoPath, and that was read under the caller's RLS
 * in mailCaller().
 *
 * Never throws and never blocks a send. A letter that goes without its
 * letterhead is a letter; a letter refused because a picture could not be
 * signed is a job that stalls.
 */
const LOGO_URL_TTL_SECONDS = 60 * 60 * 24 * 365;

/**
 * The company's own colour for its letters, or null.
 *
 * One read, one key -- company_settings also holds the labour rate, the
 * markup and the minimum charge, and a letter has no business seeing any of
 * them. Returned raw: composeBody is the one place that decides what counts
 * as a colour, so a value that is not #rrggbb falls back there rather than
 * being judged twice in two places that could disagree.
 *
 * A failure answers null. A letter that goes out in the default steel blue
 * is a letter; one that does not go out because a colour could not be read
 * is a quote the customer never sees.
 */
async function brandColorFor(caller: MailCaller): Promise<string | null> {
  try {
    const { data, error } = await caller.admin
      .from("company_settings")
      .select("brand_color:settings->brand_color")
      .eq("company_id", caller.companyId)
      .maybeSingle();
    if (error) return null;
    const v = (data as { brand_color?: unknown } | null)?.brand_color;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

async function logoUrlFor(caller: MailCaller): Promise<string | null> {
  const path = String(caller.companyLogoPath ?? "").trim();
  if (!path) return null;
  // Belt and braces on top of the policy: the first segment of the path is the
  // company, and the service role does not enforce that for us.
  if (!path.startsWith(caller.companyId + "/")) {
    console.error("mail-send logo: path is not inside the caller's company folder");
    return null;
  }
  try {
    const { data } = await caller.admin.storage
      .from("company-logos").createSignedUrl(path, LOGO_URL_TTL_SECONDS);
    return data?.signedUrl ?? null;
  } catch (e) {
    console.error("mail-send logo", String((e as Error)?.message ?? e));
    return null;
  }
}

async function fenceflowAccount(caller: MailCaller, address: string): Promise<string> {
  const { data, error } = await caller.admin.rpc("mail_fenceflow_account", { p_company: caller.companyId, p_email: address });
  if (error || !isUuid(data)) throw new MailError("server_error");
  return data;
}

/** Replies come back into FenceFlowApp only once receiving is configured AND a
 *  signed webhook has proven it -- the same test mail-connect's status uses. */
async function inboundState(caller: MailCaller, deps: SendDeps): Promise<{ ready: boolean; domain: string }> {
  const domain = envOf(deps, "MAIL_INBOUND_DOMAIN").toLowerCase();
  if (!domain || !envOf(deps, "RESEND_WEBHOOK_SECRET") || !envOf(deps, "RESEND_RECEIVING_KEY")) return { ready: false, domain };
  const { data, error } = await caller.admin
    .from("mail_platform_settings").select("inbound_verified_at").eq("id", 1).maybeSingle();
  if (error) throw new MailError("server_error");
  return { ready: Boolean((data as Row | null)?.inbound_verified_at), domain };
}

async function viaFenceflow(caller: MailCaller, deps: SendDeps, req: SendRequest, body: Row, secrets: string[]): Promise<Response> {
  // WHICH SERVICE CARRIES IT. Everything else in this function is the same
  // either way -- where replies go, the claim, the de-duplication, the rate
  // limit, the attachments, the threading. Only the last step differs, which
  // is the whole reason the choice lives here and not in a second copy of all
  // of it.
  const { primary: provider, fallback } = usableSenders(deps, await senderProvider(caller));
  const key = providerKey(deps, provider);
  const mailFrom = envOf(deps, "MAIL_FROM");
  if (!key || !mailFrom) {
    // Named, because "not set up" for a provider somebody deliberately
    // switched to is a different thing to fix than a server that was never
    // configured at all.
    throw new MailError(
      "not_configured",
      provider === "brevo"
        ? "Brevo is selected as the sender but BREVO_API_KEY is not set on the server."
        : "FenceFlowApp mail is not set up on the server.",
    );
  }
  secrets.push(key);
  const from = fenceflowFrom(caller.companyName, mailFrom, envOf(deps, "MAIL_FROM_NAME") || "FenceFlowApp");
  const fields = validateSendFields(body, MAX_RECIPIENTS_RESEND);
  const parentId = req.replyToMessageId ?? req.forwardOfMessageId;
  const parent = parentId ? await loadParent(caller, parentId) : null;
  const parentToken = parent ? await threadToken(caller.userClient, caller.companyId, parent.thread_id) : null;

  // Where replies go is settled before anything is recorded or spent: with
  // nowhere honest for them to land, the send is refused outright.
  const inbound = await inboundState(caller, deps);
  let accountId: string | null = inbound.ready ? await fenceflowAccount(caller, from.address) : null;
  let inboundToken: string | null = null;
  if (accountId) {
    const { data, error } = await caller.admin
      .from("mail_accounts").select("inbound_token").eq("id", accountId).eq("company_id", caller.companyId).maybeSingle();
    if (error) throw new MailError("server_error");
    const t = (data as Row | null)?.inbound_token;
    inboundToken = typeof t === "string" ? t : null;
  }
  const replyInput = {
    inboundReady: inbound.ready,
    inboundDomain: inbound.domain,
    inboundToken,
    replyToken: parentToken,
    companyEmail: caller.companyEmail,
  };
  const reply = fenceflowReplyTo(replyInput);
  if (reply.mode === "unavailable") {
    throw new MailError("bad_request", "Add your business email in Settings first, so replies to FenceFlowApp mail have somewhere to go.");
  }

  const prior = await priorSend(caller, req.clientSendId);
  if (prior) return duplicateAnswer(prior, null);
  accountId ??= await fenceflowAccount(caller, from.address);

  await spendSend(caller, "send_resend");
  const attachments = await gatherAttachments(caller, req, parent);

  const now = new Date(deps.now());
  const messageId = newMessageId(from.address, deps.uuid());
  const threading = threadingFor(req, parent);
  const composed = composeBody({
    text: fields.text,
    footer: fenceflowFooter(caller.companyName),
    logoUrl: await logoUrlFor(caller),
    logoAlt: caller.companyName,
    hideCtaUrl: req.hideCtaUrl,
  });
  const mail = {
    from,
    to: fields.to,
    cc: fields.cc,
    bcc: fields.bcc,
    replyTo: reply.replyTo,
    subject: fields.subject,
    text: composed.text,
    html: composed.html,
    messageId,
    inReplyTo: threading.inReplyTo,
    references: threading.references,
    attachments: attachments.map((a) => ({ filename: a.filename, content: a.content })),
  };
  // The SAME checks either way: both builders call the same address parsing,
  // the same recipient cap and the same attachment limits, so a message one
  // provider would refuse is refused by the other for the same reason.
  const payload = provider === "brevo" ? buildBrevoEmail(mail) : buildResendEmail(mail);
  // A brand-new thread has no reply_token until the claim makes it, so an
  // inbound Reply-To is completed after the claim.
  const finalReplyLater = reply.mode === "inbound" && !parentToken;

  const claimed = await claim(caller, accountId, claimRow({
    req,
    uid: caller.uid,
    fields,
    from,
    replyTo: finalReplyLater ? null : reply.replyTo,
    messageId,
    inReplyTo: threading.inReplyTo,
    references: threading.references,
    body: composed,
    attachments,
    sizeBytes: attachments.reduce((n, a) => n + a.content.length, 0) + new TextEncoder().encode(composed.text + composed.html).length,
    now,
    ownDomains: inbound.domain ? [inbound.domain] : [],
    replyToken: parentToken,
  }));
  if (!claimed.inserted) return duplicateAnswer(await priorSend(caller, req.clientSendId), claimed);

  let replyTo = reply.replyTo;
  try {
    if (finalReplyLater) {
      const token = await threadToken(caller.admin, caller.companyId, claimed.threadId);
      replyTo = fenceflowReplyTo({ ...replyInput, replyToken: token }).replyTo;
      if (!replyTo) throw new MailError("server_error", "No address for replies.");
      // The two providers spell this field differently; said once, in
      // mime-build, so neither can be updated and the other forgotten.
      setPayloadReplyTo(payload, provider, replyTo);
    }
  } catch (e) {
    return await failed(caller, claimed, e instanceof MailError ? e : new MailError("server_error"), secrets);
  }

  // One place that knows how each service is posted to, so the first attempt
  // and the fallback cannot drift apart.
  const post = (which: Sender, withKey: string, body: Row) =>
    which === "brevo"
      ? postToBrevo(deps, envOf(deps, "BREVO_API_URL") || DEFAULT_BREVO_API_URL, withKey, body)
      : postToResend(deps, envOf(deps, "MAIL_API_URL") || DEFAULT_MAIL_API_URL, withKey, body, `fenceflow-mail-${claimed.messageId}`);

  let providerId: string | null;
  try {
    providerId = await post(provider, key, payload);
  } catch (e) {
    if (e instanceof DeliveryUnknown) return await unconfirmed(caller, claimed, e, secrets);

    // THE OTHER SERVICE, but only when the first certainly did not send.
    //
    // The message is already claimed, so this is the SAME mail_messages row
    // going out through a different transport -- not a second message, and not
    // a second client_send_id. The payload is rebuilt because the two shapes
    // differ, with the Reply-To that was actually settled above rather than
    // the one the first build started from.
    const second = fallback && worthFallingBackTo(e) ? fallback : null;
    const secondKey = second ? providerKey(deps, second) : "";
    if (second && secondKey) {
      secrets.push(secondKey);
      console.error(`${FN}: ${provider} refused (${(e as MailError).code}); trying ${second}`);
      const retryPayload = second === "brevo" ? buildBrevoEmail(mail) : buildResendEmail(mail);
      if (replyTo) setPayloadReplyTo(retryPayload, second, replyTo);
      try {
        providerId = await post(second, secondKey, retryPayload);
        await settle(caller, claimed, {
          send_state: "sent",
          send_error: null,
          ...(providerId ? { provider_message_id: providerId } : {}),
          ...(finalReplyLater && replyTo ? { reply_to_list: [bare(replyTo)] } : {}),
        });
        if (parent?.source === "resend_inbound") await markAnswered(caller, String(parent.id));
        return sentAnswer(claimed);
      } catch (e2) {
        // The fallback's own answer decides now. An unknown answer from IT is
        // still unknown -- the same rule, one service along.
        if (e2 instanceof DeliveryUnknown) return await unconfirmed(caller, claimed, e2, secrets);
        return await failed(caller, claimed, e2 instanceof MailError ? e2 : new MailError("server_error"), secrets);
      }
    }
    return await failed(caller, claimed, e instanceof MailError ? e : new MailError("server_error"), secrets);
  }

  await settle(caller, claimed, {
    send_state: "sent",
    send_error: null,
    ...(providerId ? { provider_message_id: providerId } : {}),
    ...(finalReplyLater && replyTo ? { reply_to_list: [bare(replyTo)] } : {}),
  });
  if (parent?.source === "resend_inbound") await markAnswered(caller, String(parent.id));
  return sentAnswer(claimed);
}

/** By the sender the request names. The scheduled door comes through here too,
 *  so a letter sent later takes the same path as one sent by hand. */
async function sendParsed(caller: MailCaller, deps: SendDeps, req: SendRequest, body: Row, secrets: string[]): Promise<Response> {
  if (req.fromAccount === "fenceflow") return await viaFenceflow(caller, deps, req, body, secrets);
  const account = await loadAccountAsCaller(caller, req.fromAccount);
  if (account.kind === "fenceflow") return await viaFenceflow(caller, deps, req, body, secrets);
  if (account.kind !== "imap") throw new MailError("bad_request", "Choose the mailbox to send from.");
  return await viaMailbox(caller, deps, req, body, account, secrets);
}

// ---------------------------------------------------------------------------
// The scheduled door: a draft with a time on it.
// ---------------------------------------------------------------------------
/**
 * SCHEDULED SEND. A row in mail_drafts with send_at set is an email waiting
 * for its moment; this sweeps the ones that are due and sends each through the
 * ordinary FenceFlowApp path, so a scheduled letter is the same letter with the
 * same guarantees as one sent by hand.
 *
 * Swept every five minutes by GitHub Actions, which is the shortest interval
 * Actions offers and therefore the granularity a scheduled email has here.
 * There is no pg_cron on this project.
 *
 * THE CLAIM IS WHAT STOPS A DOUBLE SEND, twice over. The update that marks a
 * row 'sending' carries `is("send_state", null)` as its own condition, so of
 * two overlapping runs exactly one wins the row and the other sees no row
 * come back. And every scheduled row already carries the client_send_id it
 * was given when it was SCHEDULED, so even a sender that dies after handing
 * the letter to the provider cannot send a second copy: mail-send refuses the
 * same client_send_id twice, and a retry carries the same one.
 *
 * WHAT IS REFUSED RATHER THAN SENT, and why each refusal is the safe answer:
 *
 *  - A draft naming a mailbox that is not its own company's. mail_drafts'
 *    insert policy checks the author and the company but NOT that account_id
 *    belongs to that company, and a cron has no RLS to notice. So the mailbox
 *    is read by id AND by the draft's company, after the author is shown to
 *    belong to that company today. That is what mail_accounts' own read policy
 *    asks, and it is the only thing that lets a letter go from a mailbox here.
 *    A mailbox since disconnected, or whose password stopped working, sends
 *    nothing: the letter never goes from another address instead.
 *
 *  - A reply or a forward. mail-send threads those by the MESSAGE being
 *    answered, and mail_drafts records only the thread. Sending one anyway
 *    would land a reply outside its conversation.
 *
 *  - An author who is no longer allowed to send: gone, now CREW, or moved to
 *    another company. company_allowed() is re-asked too, so a company that
 *    has stopped paying does not get FenceFlowApp spending its Resend quota on a
 *    letter queued before it lapsed.
 *
 *    can_use_company_mail() reads auth.uid(), which is null here, so the gate
 *    is asked again in its own terms by mayStillUseMail(): SEE_MONEY through
 *    permissionFor (job-push.ts, the copy of has_permission a test holds to
 *    the SQL), then the owner's "Company email" switch in mail_access. Until
 *    29 Dec neither was asked, and a letter went out for somebody whose mail
 *    the owner had since switched off; its draft is readable by its author
 *    alone, so nobody else could stop it.
 *
 *  - A letter about a job that ended after it was written, or a quote for a
 *    job that is already over. Nobody is watching when this goes, and "here is
 *    your quote" the morning after a cancellation is the letter that must not.
 *    See refuseIfJobIsOver().
 *
 * THE ADMIN CLIENT STANDS IN FOR THE AUTHOR'S, which is only safe because of
 * those refusals: with no attachment and no parent message, every id this path
 * touches comes from the draft row itself -- a row RLS only let its own author
 * write, in their own company -- and the one id RLS did not vouch for, the
 * mailbox, is looked up inside that company only.
 */
const SCHEDULED_SECRET = "MAIL_SCHEDULED_TRIGGER_SECRET";

/** One run's worth. A backlog is drained over the following runs, not in one. */
const SCHEDULED_BATCH = 25;

/** No new letter is started after this much of a run. The gateway stops a run
 *  at 150 s and one mailbox send may take SMTP_SEND_SESSION_MS; a run killed in
 *  the middle of one leaves "may have been sent" on a letter. Whatever is not
 *  started is still due, and goes with the next sweep. */
export const SCHEDULED_RUN_MS = 60_000;

/**
 * A stored address list as mail-send wants it: an array.
 *
 * mail_drafts keeps to/cc/bcc as the text he typed, and addressList() refuses
 * anything that is not already a list -- so the splitting happens here, on the
 * same separators the office accepts (comma, semicolon, newline). Each address
 * is still validated downstream by normalizeAddress; this only divides them.
 */
function storedAddresses(text: unknown): string[] {
  return String(text ?? "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** A claim this old belongs to a run that died: the gateway stops one long before. */
const SCHEDULED_CLAIM_DEAD_MS = 15 * 60_000;

/** How late a letter that met trouble may still go. After this it says so on
 *  the draft instead: "see you at 8" must not arrive in the afternoon. */
const SCHEDULED_LATE_MS = 3 * 60 * 60_000;

/** Why one scheduled draft was not sent. Stored on the row, shown by the office. */
class ScheduledRefusal extends Error {}

/** The database did not answer, and nothing went out. Nobody is watching a
 *  scheduled email, so one bad moment puts it back for the next sweep rather
 *  than ending it; its client_send_id is what makes trying again safe. */
class ScheduledRetry extends ScheduledRefusal {}

/** The email went, or may have, and the draft could not be brought up to date.
 *  The row stays claimed; a later sweep reads what happened and finishes. */
class ScheduledUnfinished extends Error {}

/**
 * Refuses a scheduled letter whose job has ended.
 *
 * A QUOTE is refused whenever the job is cancelled, deleted or declined: its
 * link no longer takes an approval, or the customer has already said no.
 *
 * ANY OTHER LETTER is refused only when the job was cancelled or deleted after
 * the letter was last saved. One written afterwards ("your refund is on its
 * way") knows about the cancellation, so it goes. mail_drafts.updated_at is
 * that last save: the office writes it on every save, and the sweep's own
 * claim leaves it alone.
 *
 * A request to cancel that is still waiting stops letters saved before it.
 */
async function refuseIfJobIsOver(admin: MailCaller["admin"], draft: Row, companyId: string): Promise<void> {
  const isQuote = isUuid(draft.quote_send_for);
  const jobSyncId = isQuote ? draft.quote_send_for : draft.job_sync_id;
  if (!isUuid(jobSyncId)) return;
  const { data: job, error } = await admin
    .from("jobs").select("status, cancelled_at, deleted_at")
    .eq("sync_id", String(jobSyncId)).eq("company_id", companyId).maybeSingle();
  if (error) throw new ScheduledRetry("The job this email is about could not be read.");
  if (!job) {
    if (isQuote) throw new ScheduledRefusal("The job this quote is for no longer exists.");
    return;
  }
  const savedAt = Date.parse(String(draft.updated_at ?? ""));
  const endedSince = (at: unknown): boolean => {
    if (!at) return false;
    // An unreadable save time cannot prove the letter came after, so it stops.
    return isQuote || !(savedAt > Date.parse(String(at)));
  };
  if (endedSince(job.cancelled_at)) throw new ScheduledRefusal("Not sent: this job was cancelled.");
  if (endedSince(job.deleted_at)) throw new ScheduledRefusal("Not sent: this job was deleted.");
  if (isQuote && String(job.status ?? "") === "DECLINED") {
    throw new ScheduledRefusal("Not sent: the customer declined this job.");
  }

  // Asked to cancel, and nobody has answered (r84). A letter saved before she
  // asked was written to a customer who was going ahead. One saved since goes,
  // quote or not: the office's own page shows the request. A database without
  // the table has no such requests.
  const { data: asked, error: askedError } = await admin
    .from("job_cancel_requests").select("asked_at")
    .eq("company_id", companyId).eq("job_sync_id", String(jobSyncId))
    .is("resolved_at", null).maybeSingle();
  if (askedError && !["PGRST205", "42P01"].includes(String(askedError.code ?? ""))) {
    throw new ScheduledRetry("The job this email is about could not be read.");
  }
  if (asked && !(savedAt > Date.parse(String(asked.asked_at)))) {
    throw new ScheduledRefusal("Not sent: the customer asked to cancel this job. Answer them first, then schedule it again.");
  }
}

/**
 * can_use_company_mail() (supabase_mail.sql) for a named person: SEE_MONEY,
 * and OWNER, or their mail_access row, or MANAGER with no row. CREW, the
 * company and its standing are asked by the caller. An unread switch is not a
 * yes: the letter waits for the next sweep.
 */
async function mayStillUseMail(admin: MailCaller["admin"], profile: Row, authorId: string, companyId: string): Promise<boolean> {
  const role = String(profile.role ?? "");
  if (!permissionFor(role, String(profile.permission_overrides ?? ""), "SEE_MONEY")) return false;
  if (role === "OWNER") return true;
  const { data: access, error } = await admin
    .from("mail_access").select("allowed")
    .eq("company_id", companyId).eq("profile_id", authorId).maybeSingle();
  if (error) throw new ScheduledRetry("Whether the sender may still use company email could not be read.");
  return access ? access.allowed === true : role === "MANAGER";
}

async function sendOneScheduled(
  admin: MailCaller["admin"],
  deps: SendDeps,
  draft: Row,
  secrets: string[],
  triedBefore: boolean,
): Promise<void> {
  const companyId = String(draft.company_id ?? "");
  const authorId = String(draft.author_id ?? "");
  const kind = String(draft.kind ?? "").toLowerCase();

  // WHAT HAPPENED LAST TIME COMES FIRST. An earlier sweep may have sent this
  // and died before writing it down; the checks below would then say "not
  // sent: this job was cancelled" about an email the customer has.
  if (triedBefore && isUuid(draft.client_send_id)) {
    const { data: prior, error } = await admin
      .from("mail_messages").select("send_state, send_error")
      .eq("company_id", companyId).eq("client_send_id", String(draft.client_send_id).toLowerCase()).maybeSingle();
    if (error) throw new ScheduledUnfinished("the earlier send could not be read");
    if (prior?.send_state === "sent") return await finishScheduled();
    if (prior) throw new ScheduledRefusal(String(prior.send_error || UNCONFIRMED_NOTE));
    if (tooLate(draft, deps)) {
      throw new ScheduledRefusal("Not sent: FenceFlowApp had a problem at the scheduled time, and it is now too late to send it without asking you.");
    }
  }

  if (kind === "reply" || kind === "forward") {
    throw new ScheduledRefusal("A reply or forward cannot be scheduled yet.");
  }
  if (!isUuid(draft.client_send_id)) {
    throw new ScheduledRefusal("This scheduled email has no send id, so it cannot be sent safely.");
  }

  // The author, as they stand NOW -- not as they stood when this was queued.
  const { data: profile, error: profileError } = await admin
    .from("profiles").select("company_id, role, permission_overrides").eq("id", authorId).maybeSingle();
  if (profileError) throw new ScheduledRetry("The sender's account could not be read.");
  if (!profile) throw new ScheduledRefusal("The person who scheduled this no longer has an account.");
  const role = String(profile.role ?? "");
  if (role === "CREW") throw new ScheduledRefusal("The person who scheduled this may no longer send mail.");
  if (String(profile.company_id ?? "") !== companyId) {
    throw new ScheduledRefusal("The person who scheduled this has moved to another company.");
  }
  if (!(await mayStillUseMail(admin, profile, authorId, companyId))) {
    throw new ScheduledRefusal("Not sent: the person who scheduled this no longer has company email.");
  }

  const { data: allowed, error: allowedError } = await admin.rpc("company_allowed", { cid: companyId });
  if (allowedError) throw new ScheduledRetry("The company's standing could not be read.");
  if (allowed !== true) throw new ScheduledRefusal("This company's FenceFlowApp account is not active.");

  const { data: company, error: companyError } = await admin
    .from("companies").select("name, email, logo_path, is_sandbox").eq("id", companyId).maybeSingle();
  if (companyError) throw new ScheduledRetry("The company could not be read.");
  if (!company) throw new ScheduledRefusal("The company could not be read.");
  // Belt and braces: a sandbox cannot hold a mail_accounts row since r64, so it
  // should never reach here at all. Said out loud anyway, because "it cannot
  // happen" is how the half-applied guard goes unnoticed.
  if (isSandbox(company, "the message")) throw new ScheduledRefusal(sandboxMessage("the message"));

  await refuseIfJobIsOver(admin, draft, companyId);

  const email = String(company.email ?? "").trim();
  const caller: MailCaller = {
    uid: authorId,
    companyId,
    role,
    isOwner: role === "OWNER",
    companyName: String(company.name ?? "").trim(),
    companyEmail: email || null,
    companyLogoPath: String(company.logo_path ?? "").trim(),
    // See the note above: the refusals are what make this safe.
    userClient: admin,
    admin,
  };

  const body: Row = {
    client_send_id: String(draft.client_send_id),
    from_account_id: draft.account_id ? String(draft.account_id) : "fenceflow",
    to: storedAddresses(draft.to_text),
    cc: storedAddresses(draft.cc_text),
    bcc: storedAddresses(draft.bcc_text),
    subject: draft.subject ?? "",
    text: draft.body ?? "",
    hide_cta_url: draft.hide_cta_url === true,
    ...(isUuid(draft.job_sync_id) ? { job_sync_id: String(draft.job_sync_id) } : {}),
  };

  const parsed = parseRequest(body, caller);
  const answer = await sendParsed(caller, deps, parsed, body, secrets);
  const said = await answer.clone().json().catch(() => ({})) as Row;
  if (said.state !== "sent") {
    // "sending" is the answer that may have gone out, so the draft must not
    // read as a plain failure: somebody would send it again.
    throw new ScheduledRefusal(
      said.state === "sending" ? UNCONFIRMED_NOTE
        : String(said.send_error ?? said.message ?? "The provider did not take the message."),
    );
  }
  await finishScheduled();

  // THE QUOTE STAMP, which the screen does when it sends by hand and nothing
  // would do here: a scheduled quote that went out while the job still read
  // "not sent" would leave the follow-up rules counting from nothing and the
  // contract total still drifting. A re-send writes the first date back
  // unchanged: naming the column is what restarts the quote's 30 days
  // (supabase_r83_quotes_expire.sql). The status only ever advances out of
  // DRAFT -- an ACCEPTED job is not dragged back to Quote Sent.
  //
  // THE JOB BEFORE THE DRAFT. A draft marked sent is never looked at again, so
  // it is marked only once the job has its stamp.
  async function finishScheduled(): Promise<void> {
    if (isUuid(draft.quote_send_for)) {
      const { data: job, error } = await admin
        .from("jobs").select("id, quote_sent_at, status")
        .eq("sync_id", String(draft.quote_send_for)).eq("company_id", companyId).maybeSingle();
      if (error) throw new ScheduledUnfinished("the quoted job could not be read");
      if (job) {
        const patch: Row = { quote_sent_at: job.quote_sent_at ?? new Date(deps.now()).toISOString() };
        if (String(job.status ?? "") === "DRAFT") patch.status = "SENT";
        const { error: stampError } = await admin.from("jobs").update(patch).eq("id", job.id);
        if (stampError) throw new ScheduledUnfinished("the quoted job could not be stamped");
      }
    }
    const { error } = await admin.from("mail_drafts")
      .update({ send_state: "sent", send_error: null })
      .eq("id", String(draft.id));
    if (error) throw new ScheduledUnfinished("the draft could not be marked sent");
  }
}

/** Too long after its time for a letter to go without somebody being asked. */
function tooLate(draft: Row, deps: SendDeps): boolean {
  return !(deps.now() - Date.parse(String(draft.send_at ?? "")) <= SCHEDULED_LATE_MS);
}

async function sweepScheduled(req: Request, deps: SendDeps, secrets: string[]): Promise<Response> {
  const { admin } = await triggerCaller(req, SCHEDULED_SECRET);
  const nowIso = new Date(deps.now()).toISOString();

  // A run that died left its row claimed, and every later sweep passed it by:
  // "sending now" for ever, and never sent. Put back, it is due again below.
  const { error: freeError } = await admin.from("mail_drafts")
    .update({ send_state: null })
    .eq("send_state", "sending")
    .not("send_at", "is", null)
    .lte("send_attempted_at", new Date(deps.now() - SCHEDULED_CLAIM_DEAD_MS).toISOString());
  if (freeError) console.error(`${FN}: could not free the claims of a dead sweep`);

  const { data: due, error } = await admin
    .from("mail_drafts")
    .select("id, send_attempted_at")
    .not("send_at", "is", null)
    .lte("send_at", nowIso)
    .is("send_state", null)
    .order("send_at", { ascending: true })
    .limit(SCHEDULED_BATCH);
  if (error) throw new MailError("server_error", error.message);

  let sent = 0;
  let failed = 0;
  let claimedByAnother = 0;
  let putBack = 0;
  let unfinished = 0;
  let unclaimed = 0;
  let leftForNext = 0;

  // The step after a mailbox send signs in to that mailbox again. One at a
  // time: a burst of sign-ins is how a mail server comes to refuse them.
  const startedAt = deps.now();
  let afterSend: Promise<void> | null = null;
  const sweepDeps: SendDeps = { ...deps, background: (work) => (afterSend = work, deps.background(work)) };

  for (const [i, row] of (due ?? []).entries()) {
    if (afterSend) await afterSend;
    afterSend = null;
    if (deps.now() - startedAt > SCHEDULED_RUN_MS) {
      leftForNext = (due ?? []).length - i;
      break;
    }
    // THE CLAIM. `is("send_state", null)` is the compare-and-swap: two
    // overlapping runs cannot both get the row back.
    const { data: claimed, error: claimError } = await admin
      .from("mail_drafts")
      .update({ send_state: "sending", send_attempted_at: nowIso })
      .eq("id", String(row.id))
      .is("send_state", null)
      .select("*")
      .maybeSingle();
    if (claimError) {
      // Not "another run has it". Either it is still waiting, or the claim
      // landed unheard and is freed above once it is old enough.
      unclaimed++;
      console.error(`${FN}: could not claim a scheduled email`);
      continue;
    }
    if (!claimed) {
      claimedByAnother++;
      continue;
    }
    try {
      await sendOneScheduled(admin, sweepDeps, claimed as Row, secrets, Boolean(row.send_attempted_at));
      sent++;
    } catch (e) {
      if (e instanceof ScheduledUnfinished) {
        unfinished++;
        console.error(`${FN}: a scheduled email is still claimed: ${e.message}`);
        continue;
      }
      // server_error (or a mailbox's server name that could not be looked up)
      // out of the ordinary path is thrown before anything is posted;
      // afterwards it answers with a state instead.
      const blip = e instanceof ScheduledRetry ||
        (e instanceof MailError && (e.code === "server_error" || e.code === "dns_failed"));
      if (blip && !tooLate(claimed as Row, deps)) {
        putBack++;
        const { error: backError } = await admin.from("mail_drafts")
          .update({ send_state: null }).eq("id", String(claimed.id)).eq("send_state", "sending");
        if (backError) console.error(`${FN}: could not put a scheduled email back`);
        continue;
      }
      failed++;
      const why = e instanceof ScheduledRefusal
        ? e.message
        : e instanceof MailError
        // The detail is what says which mailbox trouble, and who can fix it.
        ? `${MESSAGES[e.code]}${e.detail ? ` ${e.detail}` : ""}`
        : "The scheduled email could not be sent.";
      // 'failed' and a reason, never back to null: a row that keeps failing
      // must stop being retried for ever and start being visible instead.
      const { error: failError } = await admin.from("mail_drafts")
        .update({ send_state: "failed", send_error: redact(why, secrets) })
        .eq("id", String(claimed.id));
      if (failError) console.error(`${FN}: could not record why a scheduled email was not sent`);
    }
  }

  const counts = {
    due: (due ?? []).length, sent, failed, claimed_by_another: claimedByAnother,
    put_back: putBack, unfinished, unclaimed, left_for_next: leftForNext,
  };
  // A database that refuses the claim sends nothing, and that must not be green.
  if (unclaimed) return json({ error_code: "server_error", message: "Some scheduled email could not be claimed.", ...counts }, 500);
  return json({ ok: true, ...counts });
}

// ---------------------------------------------------------------------------
// The door.
// ---------------------------------------------------------------------------

export async function handleRequest(req: Request, deps: SendDeps = productionDeps()): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error_code: "bad_request", message: MESSAGES.bad_request }, 405);

  // Every secret this request comes to hold, for redacting whatever goes back.
  const secrets: string[] = [];
  try {
    // THE SCHEDULED DOOR IS ASKED FIRST, and only when the header is actually
    // present: a request without it falls through to the ordinary session
    // door exactly as before, so nothing about sending by hand changes. The
    // secret itself is compared in constant time by triggerCaller, and an
    // unset secret refuses everything rather than opening the door.
    if (req.headers.get("x-fenceflow-trigger")) return await sweepScheduled(req, deps, secrets);
    // Who is asking comes first: nobody's body is read before the gate.
    const caller = await mailCaller(req);
    const body = await readJsonBody(req);
    const parsed = parseRequest(body, caller);
    return await sendParsed(caller, deps, parsed, body, secrets);
  } catch (e) {
    return errorResponse(FN, e, secrets);
  }
}

// Deno serves; under Node (tests/mail-send.test.mjs) there is no Deno.serve
// and the handler is called directly with fake dependencies.
if (typeof denoGlobal()?.serve === "function") denoGlobal().serve((req: Request) => handleRequest(req));
