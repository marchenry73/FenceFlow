// Sales follow-up automation -- the part that acts.
//
// Companies with configurable settings, off by default (follow_up_settings,
// supabase_followups_settings.sql). This function finds jobs whose real
// timestamps (quote_sent_at, quote_viewed_at, quote_approved_at,
// first_contact_at) mean a follow-up is due, and emails the customer --
// via Resend, from the COMPANY's own name, same sender pattern as
// invite-crew (`senderWithName`), reply-to the COMPANY's own address --
// resolved by _shared/mail/customer-reply.ts, not read straight out of
// companies.email: its FenceFlowApp routing address when receiving is proven,
// else companies.email, else this company is skipped for the run (see
// "no reply address" below). A nudge whose answer reaches FenceFlowApp's own
// mailbox instead of the company is not a nudge worth sending.
//
// RUNBOOK -- how this gets invoked. There is no pg_cron in this project
// (checked: `select extname from pg_extension` on 2026-09-17 lists pg_net
// but not pg_cron). So this is NOT wired to any schedule yet -- see the
// "SCHEDULING" comment near the bottom of this file for what to set up
// when the owner is ready to turn it on for real. Nothing in this repo
// currently calls this function automatically.
//
// Safety rules, each with a reason a mistake here would be expensive:
//   - service role only, one door: NOTIFY-style shared-secret header
//     (`x-fenceflow-trigger`), same constant-time compare as
//     notify-job-change, because this function can email every customer of
//     every company and must not be reachable by a guessed URL.
//   - per-company settings + global `enabled` switch, both re-checked here,
//     never trusted from a cached/earlier read.
//   - quiet hours: a job otherwise due during quiet hours is skipped this
//     run, not dropped -- it is picked up the next run once quiet hours end.
//   - hard daily cap per company, counted from follow_up_log itself (the
//     log IS the count), so the cap cannot drift from what was actually sent.
//   - never a job.is_test_fixture=true job (office and phone hide these;
//     emailing one would be emailing a fictional customer or, worse, a real
//     inbox somebody reused for a fixture).
//   - never a suspended/expired company (company_allowed RPC) -- a company
//     that has stopped paying does not get FenceFlowApp spending its Resend
//     quota on their behalf.
//   - never an opted-out job (jobs.opted_out_at).
//   - the log row is claimed (`insert ... on conflict do nothing`) BEFORE
//     the email is sent, exactly the automation_runs / follow_up_log
//     pattern documented in supabase_followups_log.sql -- a crash after the
//     claim and before the send fails toward "logged, maybe not sent"
//     rather than "sent twice", the safer direction for a sales nudge.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  BALANCE_EVERY_DAYS,
  CHANGE_ORDER_COLUMNS,
  CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  DEFAULT_SETTINGS,
  FollowUpJob,
  FollowUpSettings,
  approximateUtcOffsetHours,
  balanceWrittenLately,
  buildJobEmail,
  changeOrderInputs,
  depositFigures,
  dueFollowUp,
  INSTALL_REMINDER_MAX_DAYS,
  installReminderKeys,
  isQuietHour,
  jobEmailRefusal,
  missingAcceptanceFlag,
  quoteExpiryOf,
} from "../_shared/follow-up-logic.ts";
import { customerReplyTo } from "../_shared/mail/customer-reply.ts";
import { isSandbox } from "../_shared/sandbox.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Constant-time compare -- same reasoning as notify-job-change/index.ts:
 *  `a === b` on a secret leaks timing on the first mismatched character. */
function secretMatches(supplied: string | null, expected: string): boolean {
  if (!supplied || supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** The first of `names` holding more than white space, trimmed; "" when none does.
 *  `own ?? shared` fell back only when the own name was ABSENT, so an own secret
 *  set blank shut the clock out (503 or 401 every run, nobody told). a821; the
 *  same few lines are in attention-sweep and create-payment-link, inline because
 *  the tests load each file with its own fixed list of imports. */
function firstSecret(...names: string[]): string {
  for (const name of names) {
    const value = (Deno.env.get(name) ?? "").trim();
    if (value) return value;
  }
  return "";
}

/** "Acme Fence <noreply@x>" -- copied verbatim from invite-crew/index.ts so
 *  the two functions cannot drift on how a company's display name is
 *  sanitized before going into a From header. */
function senderWithName(name: string, address: string): string {
  const clean = name.replace(/[\r\n<>"]/g, "").trim().slice(0, 70);
  if (!clean || address.includes("<")) return address;
  return `"${clean}" <${address}>`;
}

const escapeHtml = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Resend's default limit is 2 requests a second per account. This loop used
// to send as fast as the round trips allowed, so any run with more than a
// couple of due follow-ups met 429s -- and each refused one kept its claimed
// follow_up_log row, which meant it was never tried again and never sent.
const MIN_SEND_GAP_MS = 550;

// Supabase answers 504 for any function that has not responded within 150 s
// (its request idle timeout), and the workflow reads that as a failed run.
// Paced as above, a backlog -- up to daily_cap (25) per enabled company --
// can take longer than that. So the run stops claiming new sends once this
// much time has gone and returns normally; nothing unsent was claimed, so
// whatever is left is still due, and the next hourly run sends it.
const RUN_BUDGET_MS = 100_000;
// And no single send may eat the margin: an unanswered request is abandoned
// after this long and handled like any other "could not reach" (claim kept).
// Worst case after the last budget check is two of these plus the 429 wait,
// about 37 s, which still answers inside the 150 s.
const SEND_TIMEOUT_MS = 15_000;

/**
 * What a refusal from the mail provider means for the claimed log row.
 *
 *   release  -- the provider certainly did not send it (bad key, unverified
 *               domain, rate limit or quota). The claim is deleted so the
 *               next run tries again once the cause is fixed, and the run
 *               stops sending: every further attempt would fail the same way.
 *   keep     -- a problem with this one message (a malformed address). The
 *               claim stays, so a bad address is not retried every hour.
 *   unknown  -- the provider may or may not have sent it (5xx). The claim
 *               stays -- "logged, maybe not sent" beats "sent twice", the
 *               rule this file already follows for a crash mid-send -- and
 *               the run stops, because the provider is not answering sanely.
 *
 * Everything but "keep" is a real failure of the scheduler, reported with an
 * `error` in the response so the workflow run fails and somebody hears of it.
 * A refused send used to be logged to the console and nowhere else: the run
 * went green while nothing was going out.
 */
function refusalKind(status: number): "release" | "keep" | "unknown" {
  if (status === 401 || status === 403 || status === 429) return "release";
  if (status >= 500) return "unknown";
  return "keep";
}

/** Tries a write twice. Says whether it landed. */
// deno-lint-ignore no-explicit-any
async function twice(what: string, write: () => any): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await write();
    if (!error) return true;
    console.error("send-follow-ups: " + what, error.message);
  }
  return false;
}

/**
 * "YOUR DRAWING CHANGED" IS CLAIMED ON quote_reapprovals, not follow_up_log.
 *
 * follow_up_log is what the daily cap counts, and news about somebody's own
 * job must not use up the nudges (r81 says why at length). So `tell_tried_at`
 * (r86) is the claim, taken before sending, and `told_at` is written only once
 * the provider has accepted the letter. The office reads told_at: a letter
 * that was refused still reads "not told" there, and the alert stays up.
 *
 * Every outstanding change on the job is claimed together; one letter covers
 * them. None left means the customer approved, or the office wrote first.
 */
// deno-lint-ignore no-explicit-any
async function claimChange(db: any, companyId: string, jobSyncId: string) {
  return await db.from("quote_reapprovals")
    .update({ tell_tried_at: new Date().toISOString() })
    .eq("company_id", companyId).eq("job_sync_id", jobSyncId)
    .is("resolved_at", null).is("told_at", null).is("tell_tried_at", null)
    .select("id, run_label");
}

/** The language of the contract email this customer was last sent, which is the
 *  language she approved in. Before any approval, the language she last read
 *  her quote page in (quote_view_langs, r130), so the first nudges are in her
 *  language too. English when there is neither or they can't be read, and
 *  when they do not answer in LANG_LOOKUP_MS: it is asked after the letter's
 *  log row is claimed, so a read that never answered held the whole run until
 *  the platform ended it, and that letter was never sent (a818; the receipt's
 *  twin is a815). */
const LANG_LOOKUP_MS = 4000;

// deno-lint-ignore no-explicit-any
async function customerLang(db: any, companyId: string, jobSyncId: string): Promise<Lang> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Lang>((done) => {
    timer = setTimeout(() => {
      console.error("send-follow-ups: read the customer's language", jobSyncId, `no answer in ${LANG_LOOKUP_MS} ms`);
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
    const { data, error } = await db.from("quote_approval_emails")
      .select("lang").eq("company_id", companyId).eq("job_sync_id", jobSyncId)
      .not("lang", "is", null).order("attempted_at", { ascending: false }).limit(1);
    if (error) console.error("send-follow-ups: read the customer's language", jobSyncId, error.message);
    const approved = known(data?.[0]?.lang);
    if (approved) return approved;
    const read = await db.from("quote_view_langs")
      .select("lang").eq("company_id", companyId).eq("job_sync_id", jobSyncId).limit(1);
    // Before r130 the table is not there: English, as before, and nothing to log.
    if (read.error && !lacksTable(read.error)) {
      console.error("send-follow-ups: read the quote page's language", jobSyncId, read.error.message);
    }
    return known(read.data?.[0]?.lang) ?? "en";
  } catch (e) {
    console.error("send-follow-ups: read the customer's language", jobSyncId, String((e as Error)?.message ?? e));
    return "en";
  }
}

/** PostgREST's "no such table" (before its migration ran). */
function lacksTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42P01" || error.code === "PGRST205" ||
    /does not exist|could not find the table/i.test(error.message ?? ""));
}

/**
 * The UTC instant at which the COMPANY's own day started.
 *
 * `offsetHours` is the same fixed offset isQuietHour is given, so the daily
 * cap's day and the quiet window are cut by one clock. They used not to be:
 * the cap counted from UTC midnight while quiet hours ran on
 * settings.timezone, which hands every company away from Greenwich a stretch
 * of its own evening in which the cap quietly starts again.
 */
function localDayStartUtc(now: Date, offsetHours: number): string {
  const local = new Date(now.getTime() + offsetHours * 3600_000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - offsetHours * 3600_000).toISOString();
}

/**
 * Reads every row, not the first thousand.
 *
 * PostgREST answers at most 1000 rows per request and does not say that it
 * did: error is null and the Content-Range header reads `0-999/*`, the star
 * meaning the total is unknown. So a read that takes what came back cannot
 * tell a complete answer from a truncated one -- and the candidate-jobs read
 * below was taking what came back, which means a company past a thousand
 * eligible jobs lost an arbitrary remainder of its customers from every run,
 * for ever, with nothing anywhere saying so.
 *
 * Same recipe as website/dashboard.html's pagedRows(), deliberately: order by
 * `id` so pages neither overlap nor skip, a short page means the end, a full
 * page means ask again, and fifty pages is a runaway guard rather than a
 * limit anybody should reach.
 *
 * `build` is called ONCE PER PAGE and must return a fresh query builder:
 * postgrest builders accumulate, so reusing one would stack the ranges.
 */
// deno-lint-ignore no-explicit-any
async function pagedRows<T>(build: () => any): Promise<{ data: T[]; error: any }> {
  const PAGE = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await build().order("id", { ascending: true }).range(from, from + PAGE - 1);
    // Handed back with whatever was already gathered, and with the error, so
    // a caller cannot mistake a failed read for an empty table.
    if (res.error) return { data: all, error: res.error };
    const got = (res.data ?? []) as T[];
    all.push(...got);
    if (got.length < PAGE) break;
    if (all.length >= PAGE * 50) {
      console.error("send-follow-ups: pagedRows stopped at " + all.length + " rows");
      break;
    }
  }
  return { data: all, error: null };
}

type Lang = "en" | "es" | "fr";

/** buildEmail's words, in the customer's language (Ideas 2026-12-25: these five
 *  went out in English to a customer who had said yes in Spanish or French).
 *  `built` is the deposit letter for a fence already up. */
const NUDGE: Record<Lang, {
  subject: Record<string, string>; built: string;
  body: (kind: string, name: string, company: string, built: boolean) => string;
  name: string; company: string; until: string; view: string; review: string; paste: string; stop: string;
}> = {
  en: {
    subject: {
      new_lead_not_contacted: "Following up on your fence quote request",
      quote_sent_no_view: "Your fence quote is ready",
      quote_viewed_not_approved: "Still thinking it over?",
      quote_expiring: "The price on your fence quote ends soon",
      approved_no_deposit: "One more step to get your fence scheduled",
      job_done_review: "How did we do?",
    },
    built: "A payment is still open for your fence",
    body: (kind, name, company, built) => ({
      new_lead_not_contacted:
        `Hi ${name}, thanks for reaching out to ${company} about a fence. ` +
        `We wanted to make sure your request didn't slip through the cracks -- ` +
        `someone will be in touch shortly, or feel free to call us directly.`,
      quote_sent_no_view:
        `Hi ${name}, ${company} sent you a fence quote and wanted to check ` +
        `you received it. You can view the full details and photos any time ` +
        `using the link below.`,
      quote_viewed_not_approved:
        `Hi ${name}, thanks for taking a look at the fence quote from ${company}. ` +
        `Let us know if you have any questions -- we're happy to walk through ` +
        `it with you. You can review and approve it any time below.`,
      quote_expiring:
        `Hi ${name}, a quick reminder: your fence quote from ${company} is still ` +
        `open, and its price will not hold much longer. If you have any questions, ` +
        `just reply. You can review and approve it below.`,
      approved_no_deposit: built
        ? `Hi ${name}, your fence from ${company} is finished, and our records ` +
          `show a payment is still open. You can see what is left and pay it ` +
          `using the link below. If you have already paid, just reply and tell us.`
        : `Hi ${name}, thanks for approving your fence quote with ${company}! ` +
          `To get your job on the schedule, the next step is the deposit -- you ` +
          `can take care of that using the link below.`,
      job_done_review:
        `Hi ${name}, thanks for choosing ${company} -- your fence is finished, ` +
        `and we hope you're happy with how it came out. If you have a minute, ` +
        `a short review genuinely helps a small local business, and it is the ` +
        `main way new neighbors find us.`,
    } as Record<string, string>)[kind],
    name: "there", company: "your fence contractor",
    // The quote page's own words (agreeUntil).
    until: "This price holds until %s.",
    view: "View your quote", review: "Leave a review", paste: "Or paste this into your browser:",
    stop: "If you'd rather not receive these, just reply and let us know.",
  },
  es: {
    subject: {
      new_lead_not_contacted: "Sobre su solicitud de presupuesto de cerca",
      quote_sent_no_view: "Su presupuesto de cerca está listo",
      quote_viewed_not_approved: "¿Todavía lo está pensando?",
      quote_expiring: "El precio de su presupuesto de cerca vence pronto",
      approved_no_deposit: "Un paso más para programar su cerca",
      job_done_review: "¿Qué tal lo hicimos?",
    },
    built: "Queda un pago pendiente por su cerca",
    body: (kind, name, company, built) => {
      const hi = `Hola${name ? ` ${name}` : ""}, `;
      return ({
        new_lead_not_contacted:
          `${hi}gracias por contactar a ${company} por una cerca. Queríamos asegurarnos de que su solicitud ` +
          `no se quedara sin respuesta: alguien se pondrá en contacto con usted en breve, o si lo prefiere, llámenos directamente.`,
        quote_sent_no_view:
          `${hi}${company} le envió un presupuesto de cerca y quería confirmar que lo recibió. ` +
          `Puede ver todos los detalles y las fotos cuando quiera con el enlace de abajo.`,
        quote_viewed_not_approved:
          `${hi}gracias por revisar el presupuesto de cerca de ${company}. Si tiene alguna pregunta, díganos: ` +
          `con gusto lo repasamos con usted. Puede revisarlo y aprobarlo cuando quiera con el enlace de abajo.`,
        quote_expiring:
          `${hi}un recordatorio: su presupuesto de cerca de ${company} sigue abierto, y su precio no se mantendrá ` +
          `mucho más tiempo. Si tiene alguna pregunta, responda a este correo. Puede revisarlo y aprobarlo con el enlace de abajo.`,
        approved_no_deposit: built
          ? `${hi}su cerca de ${company} está terminada y, según nuestros registros, queda un pago pendiente. ` +
            `Puede ver cuánto queda y pagarlo con el enlace de abajo. Si ya pagó, responda a este correo y díganoslo.`
          : `${hi}¡gracias por aprobar su presupuesto de cerca con ${company}! Para poner su trabajo en el calendario, ` +
            `el siguiente paso es el depósito: puede encargarse de eso con el enlace de abajo.`,
        job_done_review:
          `${hi}gracias por elegir a ${company}: su cerca está terminada y esperamos que le guste cómo quedó. ` +
          `Si tiene un minuto, una breve reseña ayuda de verdad a un pequeño negocio local, ` +
          `y es la forma principal en que nuevos vecinos nos encuentran.`,
      } as Record<string, string>)[kind];
    },
    name: "", company: "su contratista de cercas",
    until: "Este precio es válido hasta el %s.",
    view: "Ver su presupuesto", review: "Dejar una reseña", paste: "O pegue esto en su navegador:",
    stop: "Si prefiere no recibir estos mensajes, responda y avísenos.",
  },
  fr: {
    subject: {
      new_lead_not_contacted: "Suite à votre demande de devis de clôture",
      quote_sent_no_view: "Votre devis de clôture est prêt",
      quote_viewed_not_approved: "Vous y réfléchissez encore ?",
      quote_expiring: "Le prix de votre devis de clôture expire bientôt",
      approved_no_deposit: "Plus qu’une étape pour planifier votre clôture",
      job_done_review: "Comment s’est passé votre projet ?",
    },
    built: "Un paiement reste à faire pour votre clôture",
    body: (kind, name, company, built) => {
      const hi = `Bonjour${name ? ` ${name}` : ""}, `;
      return ({
        new_lead_not_contacted:
          `${hi}merci d’avoir contacté ${company} au sujet d’une clôture. Nous voulions nous assurer que votre demande ` +
          `n’avait pas été oubliée : quelqu’un vous contactera sous peu, ou vous pouvez nous appeler directement.`,
        quote_sent_no_view:
          `${hi}${company} vous a envoyé un devis de clôture et voulait s’assurer que vous l’aviez bien reçu. ` +
          `Vous pouvez en voir tous les détails et les photos à tout moment avec le lien ci-dessous.`,
        quote_viewed_not_approved:
          `${hi}merci d’avoir consulté le devis de clôture de ${company}. Si vous avez des questions, dites-le-nous : ` +
          `nous serons ravis de le parcourir avec vous. Vous pouvez le consulter et le valider à tout moment avec le lien ci-dessous.`,
        quote_expiring:
          `${hi}petit rappel : votre devis de clôture de ${company} est toujours ouvert, et son prix ne tiendra plus ` +
          `très longtemps. Si vous avez des questions, répondez simplement. Vous pouvez le consulter et le valider avec le lien ci-dessous.`,
        approved_no_deposit: built
          ? `${hi}votre clôture par ${company} est terminée et, d’après nos comptes, un paiement reste à faire. ` +
            `Vous pouvez voir ce qu’il reste et le régler avec le lien ci-dessous. Si vous avez déjà payé, répondez simplement pour nous le dire.`
          : `${hi}merci d’avoir validé votre devis de clôture avec ${company} ! Pour inscrire vos travaux au calendrier, ` +
            `la prochaine étape est l’acompte : vous pouvez le régler avec le lien ci-dessous.`,
        job_done_review:
          `${hi}merci d’avoir choisi ${company} : votre clôture est terminée et nous espérons que le résultat vous plaît. ` +
          `Si vous avez une minute, un court avis aide vraiment une petite entreprise locale, ` +
          `et c’est surtout ainsi que de nouveaux voisins nous trouvent.`,
      } as Record<string, string>)[kind];
    },
    name: "", company: "votre entrepreneur en clôtures",
    until: "Ce prix est valable jusqu’au %s.",
    view: "Voir votre devis", review: "Laisser un avis", paste: "Ou collez ceci dans votre navigateur :",
    stop: "Si vous préférez ne plus recevoir ces messages, répondez pour nous le dire.",
  },
};

/** quote-view's validUntil (a calendar date, YYYY-MM-DD) as the quote page
 *  prints it: that same date, read in UTC, in the customer's language. */
function calendarDateFor(ymd: string | null | undefined, lang: Lang): string {
  const at = new Date(String(ymd ?? "") + "T12:00:00Z");
  if (isNaN(at.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(lang, { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }).format(at);
  } catch {
    return "";
  }
}

/** The card every letter here is printed on, with the company's logo on top. */
function letterHtml(inner: string, companyName: string, logoUrl: string | null): string {
  return `<!doctype html><html><body style="margin:0;background:#F7F8FA;font-family:-apple-system,` +
    `BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#12151A">` +
    `<div style="max-width:34rem;margin:0 auto;padding:28px 20px">` +
    `<div style="background:#fff;border:1px solid #E3E7ED;border-radius:12px;padding:26px">` +
    (logoUrl
      ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(companyName || "")}" ` +
        `style="display:block;max-height:52px;max-width:200px;width:auto;border:0;margin:0 0 16px">`
      : "") +
    inner + `</div></div></body></html>`;
}

/** The HTML of a letter that was written as plain text, its one link made live. */
function textLetterHtml(text: string, url: string, companyName: string, logoUrl: string | null): string {
  const link = escapeHtml(url);
  // No link (the install reminder has none): replace("") would put an empty
  // <a> at the start of every paragraph.
  const inner = text.split(/\n{2,}/).map((p) => {
    const lines = escapeHtml(p).replace(/\n/g, "<br>");
    return `<p>${link ? lines.replace(link, () => `<a href="${link}">${link}</a>`) : lines}</p>`;
  }).join("");
  return letterHtml(inner, companyName, logoUrl);
}

/**
 * "Your fence is finished and not paid in full." No figure: a check that came
 * this morning may not be written down yet, and the quote page works out what is
 * left when it is opened.
 */
function balanceLetter(
  lang: "en" | "es" | "fr", customerName: string | null | undefined, companyName: string, url: string,
): { subject: string; text: string } {
  const name = (customerName || "").trim().split(" ")[0];
  const company = companyName.trim();
  if (lang === "es") {
    return {
      subject: "Queda un pago pendiente por su cerca",
      text: `Hola${name ? ` ${name}` : ""},\n\n` +
        `Su cerca${company ? ` de ${company}` : ""} está terminada y, según nuestros registros, aún no está pagada por completo. ` +
        `Aquí puede ver cuánto queda por pagar:\n${url}\n\n` +
        `Si ya pagó, o si algo no está bien, responda a este correo y díganoslo.\n\n` +
        `Si prefiere no recibir estos recordatorios, responda y avísenos.`,
    };
  }
  if (lang === "fr") {
    return {
      subject: "Un paiement reste à faire pour votre clôture",
      text: `Bonjour${name ? ` ${name}` : ""},\n\n` +
        `Votre clôture${company ? ` par ${company}` : ""} est terminée et, d'après nos comptes, elle n'est pas encore entièrement payée. ` +
        `Vous pouvez voir ici ce qu'il reste à payer :\n${url}\n\n` +
        `Si vous avez déjà payé, ou si quelque chose ne va pas, répondez à ce courriel et dites-le-nous.\n\n` +
        `Si vous préférez ne plus recevoir ces rappels, répondez pour nous le dire.`,
    };
  }
  return {
    subject: "A payment is still open for your fence",
    text: `Hi ${name || "there"},\n\n` +
      `Your fence${company ? ` from ${company}` : ""} is finished, and our records show it is not paid in full yet. ` +
      `You can see what is left to pay here:\n${url}\n\n` +
      `If you have already paid, or something is not right, just reply and tell us.\n\n` +
      `If you'd rather not receive these, just reply and let us know.`,
  };
}

/** Put before the "on the schedule" letter's subject when it goes as a reminder. */
const REMINDER_SUBJECT: Record<"en" | "es" | "fr", string> = {
  en: "Reminder: ",
  es: "Recordatorio: ",
  fr: "Rappel : ",
};

/** A moment as a date in the customer's language, on the company's calendar. */
function dateFor(iso: string, lang: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone }).format(new Date(iso));
  } catch {
    return ""; // an unreadable zone or date drops the clause, never the letter
  }
}

function buildEmail(
  kind: string,
  job: { customer_name?: string | null; status?: string },
  companyName: string,
  quoteUrl: string | null,
  /**
   * The company's review page, for the one kind that links there instead of
   * to the quote. Null for every other kind, and for a company that has not
   * set one -- though dueFollowUp() will not raise a review in that case, so
   * reaching here with a blank URL means something upstream changed.
   */
  reviewUrl: string | null,
  /**
   * A signed https URL for the company's logo, or null. The HTML part gets it
   * as a letterhead; the plain-text part is untouched, so a text-only reader
   * sees the letter and not a line of URL. The alt text is the company name,
   * because most mail clients block remote images by default and the name is
   * what should appear in its place.
   */
  logoUrl: string | null = null,
  /**
   * `lang`: the customer's (customerLang); English when not known.
   * `validUntil`: quoteExpiryOf's date. Named only in the two letters that ask
   * for a yes, so the customer knows how long the price holds, as the page
   * says; ignored by the others (an agreed quote never runs out).
   */
  { lang = "en", validUntil = null }: { lang?: Lang; validUntil?: string | null } = {},
): { subject: string; html: string; text: string } {
  if (!NUDGE[lang]) lang = "en";
  const w = NUDGE[lang];
  const name = (job.customer_name || "").trim().split(" ")[0] || w.name;
  const company = companyName || w.company;
  // The money is still owed, but this customer is not waiting for a date.
  const built = kind === "approved_no_deposit" && job.status === "COMPLETED";
  const subject = built ? w.built : w.subject[kind] ?? (lang === "en" ? "Following up" : w.subject.quote_sent_no_view);

  const asksForYes = kind === "quote_sent_no_view" || kind === "quote_viewed_not_approved" || kind === "quote_expiring";
  const until = asksForYes ? calendarDateFor(validUntil, lang) : "";
  const body = (w.body(kind, name, company, built) ?? w.body("quote_sent_no_view", name, company, false)) +
    (until ? " " + w.until.replace("%s", until) : "");

  /* WHERE THE BUTTON GOES, and what it says.
     The review request must not carry "View your quote" to a customer whose
     fence is already in the ground -- it points at the review page and says
     so. Every other kind is unchanged. */
  const link = kind === "job_done_review"
    ? (reviewUrl ? { url: reviewUrl, label: w.review } : null)
    : (quoteUrl ? { url: quoteUrl, label: w.view } : null);

  const linkHtml = link
    ? `<p><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#FF5A1F;color:#fff;` +
      `text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px">${escapeHtml(link.label)}</a></p>` +
      `<p style="font-size:12px;color:#8A93A0;word-break:break-all">${escapeHtml(w.paste)} ${escapeHtml(link.url)}</p>`
    : "";
  const linkText = link ? `\n${link.label}: ${link.url}\n` : "";

  const html = letterHtml(
    `<p>${escapeHtml(body)}</p>${linkHtml}` +
    `<p style="font-size:12px;color:#8A93A0;margin-top:20px">${escapeHtml(w.stop)}</p>`,
    companyName, logoUrl);
  const text = `${body}${linkText}\n\n${w.stop}`;

  return { subject, html, text };
}

Deno.serve(async (req) => {
  const startedAt = Date.now();
  try {
    // Its OWN secret first, NOTIFY_TRIGGER_SECRET only as a fallback.
    //
    // The GitHub Action sends secrets.FOLLOWUPS_TRIGGER_SECRET, and this
    // function used to compare it against NOTIFY_TRIGGER_SECRET -- a value
    // four other functions also read (attention-sweep, notify-job-change,
    // quote-approval-email, quote-view). Matching them up meant either
    // knowing that shared value to paste into GitHub, or rotating it for all
    // five. Neither happened, so the scheduler was never switched on and
    // nothing was sent to any customer, ever: the hourly run exited green
    // with "not configured" and said so to nobody.
    //
    // Now the scheduler has a secret of its own, set on both sides on
    // 19 October 2026. The fallback keeps an older deployment working if the
    // new one is ever missing.
    const expected = firstSecret("FOLLOWUPS_TRIGGER_SECRET", "NOTIFY_TRIGGER_SECRET");
    if (!expected) {
      console.error("send-follow-ups: neither FOLLOWUPS_TRIGGER_SECRET nor NOTIFY_TRIGGER_SECRET is set; refusing to run.");
      return json({ error: "not configured" }, 503);
    }
    if (!secretMatches(req.headers.get("x-fenceflow-trigger"), expected)) {
      return json({ error: "unauthorized" }, 401);
    }

    const mailKey = (Deno.env.get("MAIL_API_KEY") ?? "").trim();
    const mailFrom = (Deno.env.get("MAIL_FROM") ?? "").trim();
    const mailUrl = (Deno.env.get("MAIL_API_URL") ?? "").trim() || "https://api.resend.com/emails";
    const siteUrl = (Deno.env.get("SITE_URL") ?? "").trim() || "https://fenceflowapp.com";
    if (!mailKey || !mailFrom) {
      console.error("send-follow-ups: MAIL_API_KEY/MAIL_FROM not set; refusing to run.");
      return json({ error: "mail not configured" }, 503);
    }

    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: settingsRows, error: settingsErr } = await db
      .from("follow_up_settings")
      .select("*")
      .eq("enabled", true);
    if (settingsErr) {
      console.error("send-follow-ups: load settings", settingsErr.message);
      return json({ error: "could not load settings" }, 500);
    }

    const now = new Date();
    const results: Record<string, unknown>[] = [];
    // Scheduler-level failures (see refusalKind). Any entry here turns the
    // response into an error, and stops further sending for this run.
    const mailErrors: string[] = [];
    let lastSendAt = 0;
    // Set once RUN_BUDGET_MS is used up; checked before any new claim.
    let outOfTime = false;
    const timeLeft = () => {
      if (!outOfTime && Date.now() - startedAt >= RUN_BUDGET_MS) outOfTime = true;
      return !outOfTime;
    };

    for (const row of settingsRows ?? []) {
      if (mailErrors.length || !timeLeft()) break;
      const settings: FollowUpSettings = { ...DEFAULT_SETTINGS, ...row };
      const companyId = String((row as any).company_id);

      // NOT `allowed === false`. The header above promises "never a
      // suspended/expired company", and two answers that are not `false` are
      // not a yes either: a FAILED rpc hands back data: null with the reason
      // in `error` (revoked EXECUTE, schema-cache miss, timeout), and
      // company_allowed is `select ... from companies where id = cid`, a
      // scalar subquery that answers NULL for a company id matching no row --
      // which is exactly what a follow_up_settings row outliving its company
      // looks like. Either one used to let the whole run email that company's
      // customers. invite-crew, price-job and mail-send all read the error;
      // mail-send also demands a literal true.
      const { data: allowed, error: allowedError } = await db.rpc("company_allowed", { cid: companyId });
      if (allowedError) {
        console.error("send-follow-ups: company_allowed", companyId, allowedError.message);
        results.push({ company_id: companyId, skipped: "could not check whether the company is allowed" });
        continue;
      }
      if (allowed !== true) {
        results.push({ company_id: companyId, skipped: "company not allowed" });
        continue;
      }

      const offset = approximateUtcOffsetHours(settings.timezone, now);
      if (isQuietHour(now, settings.quiet_hours_start, settings.quiet_hours_end, offset)) {
        results.push({ company_id: companyId, skipped: "quiet hours" });
        continue;
      }

      // The cap's day is the COMPANY's day. This was UTC midnight while quiet
      // hours, three lines above, ran on settings.timezone -- and the two
      // disagree by exactly `offset`. For the one company with follow-ups
      // switched on in the live database today (America/New_York, cap 25,
      // quiet 21-7, read 2026-10-25) the UTC day rolls at 20:00 local, which
      // is INSIDE its sending window: everything sent between 20:00 and 21:00
      // local counted against a fresh cap, so one of the customer's days
      // could carry 25 letters before eight o'clock and 25 more after it.
      const todayStart = localDayStartUtc(now, offset);
      const { count: sentToday, error: sentErr } = await db
        .from("follow_up_log")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .gte("sent_at", todayStart);
      // A failed count is not a count of zero. Dropped, `sentToday` came back
      // null, `?? 0` made it nothing sent, and the cap -- the one thing
      // standing between a bad day and a company's whole customer list --
      // opened all the way up.
      if (sentErr) {
        console.error("send-follow-ups: count today's sends", companyId, sentErr.message);
        results.push({ company_id: companyId, skipped: "could not count today's sends" });
        continue;
      }
      let remaining = settings.daily_cap - (sentToday ?? 0);
      if (remaining <= 0) {
        results.push({ company_id: companyId, skipped: "daily cap reached" });
        // "Your drawing changed" is not a nudge and is not capped.
        if (!settings.drawing_changed_enabled) continue;
      }

      const { data: company, error: companyErr } = await db
        .from("companies").select("name, email, phone, logo_path, is_sandbox").eq("id", companyId).maybeSingle();
      // Not read, so nobody knows whether this is a sandbox, whose name goes
      // on the letter or where a reply lands. Nothing is claimed: next run.
      if (companyErr) {
        console.error("send-follow-ups: read company", companyId, companyErr.message);
        results.push({ company_id: companyId, skipped: "could not read the company" });
        continue;
      }

      // A sandbox company is skipped rather than ending the sweep: this runs
      // for every company on a schedule, and one sandbox must not stop the
      // live companies behind it from being followed up.
      if (isSandbox(company, "the follow-up")) {
        results.push({ company_id: companyId, skipped: "sandbox company" });
        continue;
      }

      // WHERE A CUSTOMER'S REPLY TO THIS NUDGE GOES, settled once per company
      // per run and before anything is claimed or sent.
      //
      // These letters go out from FenceFlowApp's own verified address with the
      // company's name on them, so this header is the whole of whether her
      // answer reaches the company. customerReplyTo() settles it the same way
      // the quote email and FenceFlowApp mail do -- the company's own FenceFlowApp
      // routing address when receiving is proven, else companies.email -- and
      // never throws: a failed read degrades to the company's own email.
      //
      // NEITHER means there is nowhere honest for a reply to land. Sending
      // anyway is what this function used to do, and it put her answer in
      // FenceFlowApp's own MAIL_FROM mailbox with no header at all. mail-send and
      // quote-approval-email refuse in exactly this case ("Add your business
      // email in Settings first"); so does this, with the reason in the run's
      // own results rather than in a log nobody reads. Skipped BEFORE the
      // follow_up_log claim, so the nudge is still due next run once an
      // address is on file -- nothing is consumed.
      const reply = await customerReplyTo(db, { companyId, companyEmail: company?.email });
      if (reply.mode === "unavailable") {
        results.push({ company_id: companyId, skipped: "no reply address for the company" });
        continue;
      }

      // One signature per company per run, not one per job: every follow-up
      // this company sends in this run carries the same letterhead, and
      // signing it four times would be four round trips for one URL. A year,
      // the same as mail-send's letterhead -- an email is read when it is
      // read, and nothing can re-sign a URL after it has gone out.
      let companyLogoUrl: string | null = null;
      {
        const path = String(company?.logo_path ?? "").trim();
        // The company id must be the first path segment, checked here because
        // this is the service role and no policy is doing it for us.
        if (path && path.startsWith(companyId + "/")) {
          try {
            const { data: signed } = await db.storage.from("company-logos")
              .createSignedUrl(path, 60 * 60 * 24 * 365);
            companyLogoUrl = signed?.signedUrl ?? null;
          } catch (e) {
            // A follow-up without a logo is still a follow-up.
            console.error("send-follow-ups logo", String((e as Error)?.message ?? e));
          }
        }
      }

      // Candidate jobs: not deleted, not a test fixture, not opted out, has
      // an email, and touches at least one of the timestamps any kind cares
      // about. The narrower per-kind filtering happens in dueFollowUp().
      //
      // PAGED (see pagedRows above). Unpaged, this stopped at PostgREST's
      // thousandth row with no error and no header anybody read, so a company
      // past a thousand eligible jobs silently lost the remainder -- and the
      // same jobs every run, since the truncation follows the server's own
      // ordering, not a cursor.
      const readJobs = (more: string) => pagedRows<FollowUpJob>(() => db
        .from("jobs")
        .select(
          "sync_id, status, customer_name, email, created_at, first_contact_at, " +
          "quote_sent_at, quote_viewed_at, quote_approved_at, deposit_amount, " +
          "amount_paid, opted_out_at, is_test_fixture, deleted_at, quote_token, " +
          // r47/r49: the review request reads these three.
          "completed_at, review_email_sent_at, cancelled_at, " +
          // A yes that was not given online, and what quoteExpiryOf reads.
          "signed_at, reapproval_required_at, accepted_total, signed_contract_total, updated_at" +
          // What is left to pay on a finished job.
          (settings.balance_unpaid_enabled ? ", contract_total, refunded_amount, dispute_amount" : "") +
          // The install reminder (r128): the day, and where the fence goes.
          (settings.install_reminder_enabled ? ", scheduled_date, address" : "") + more,
        )
        .eq("company_id", companyId)
        .eq("is_test_fixture", false)
        .is("deleted_at", null)
        .is("opted_out_at", null)
        .not("email", "eq", ""));
      let { data: jobs, error: jobsErr } = await readJobs(", quote_last_sent_at");
      // Before supabase_r83_quotes_expire.sql is run no quote runs out.
      if (jobsErr && /quote_last_sent_at/.test(String(jobsErr.message ?? ""))) {
        ({ data: jobs, error: jobsErr } = await readJobs(""));
      }
      // A failed read is not "this company has nothing due". It was dropped,
      // which made an outage indistinguishable from an empty pipeline.
      if (jobsErr) {
        console.error("send-follow-ups: read candidate jobs", companyId, jobsErr.message ?? String(jobsErr));
        results.push({ company_id: companyId, skipped: "could not read this company's jobs" });
        continue;
      }

      // Customers who asked to cancel and have not been answered (r84). "The
      // next step is the deposit" is the wrong letter to send them; once the
      // office answers, the job is cancelled or chased as before. A database
      // without r84 has no such requests. Any other failed read skips the
      // company, like every other read here: nothing is claimed, so whatever is
      // due still goes out next run.
      const { data: asks, error: asksErr } = await pagedRows<{ job_sync_id: string }>(() => db
        .from("job_cancel_requests")
        .select("job_sync_id")
        .eq("company_id", companyId)
        .is("resolved_at", null));
      if (asksErr && !["PGRST205", "42P01"].includes(String(asksErr.code ?? ""))) {
        console.error("send-follow-ups: read cancel requests", companyId, asksErr.message ?? String(asksErr));
        results.push({ company_id: companyId, skipped: "could not read requests to cancel" });
        continue;
      }
      const askedToCancel = new Set(asks.map((a) => a.job_sync_id));

      // Customers whose approval a drawing change withdrew, and whom nobody has
      // told: not the office (told_at) and not an earlier run (tell_tried_at).
      let untold: Set<string> | null = null;
      if (settings.drawing_changed_enabled) {
        const { data: changes, error: changesErr } = await pagedRows<{ job_sync_id: string }>(() => db
          .from("quote_reapprovals")
          .select("job_sync_id")
          .eq("company_id", companyId)
          .is("resolved_at", null)
          .is("told_at", null)
          .is("tell_tried_at", null));
        if (changesErr) {
          console.error("send-follow-ups: read drawing changes", companyId, changesErr.message ?? String(changesErr));
          results.push({ company_id: companyId, skipped: "could not read drawing changes" });
          continue;
        }
        untold = new Set(changes.map((c) => c.job_sync_id));
      }

      // What is left to pay on each finished job, by the rule the quote page and
      // the payment link bill by. A disputed card payment is left out: the bank
      // is already asking the customer about that money.
      let owed: Map<string, number> | null = null;
      if (settings.balance_unpaid_enabled) {
        type OrderRow = { job_sync_id: string } & NonNullable<Parameters<typeof changeOrderInputs>[0]>[number];
        const readOrders = (columns: string) => pagedRows<OrderRow>(() => db
          .from("change_orders")
          .select("job_sync_id, " + columns)
          .eq("company_id", companyId));
        let { data: orders, error: ordersErr } = await readOrders(CHANGE_ORDER_COLUMNS);
        if (ordersErr && missingAcceptanceFlag(ordersErr)) {
          ({ data: orders, error: ordersErr } = await readOrders(CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG));
        }
        if (ordersErr) {
          console.error("send-follow-ups: read change orders", companyId, ordersErr.message ?? String(ordersErr));
          results.push({ company_id: companyId, skipped: "could not read change orders" });
          continue;
        }
        const { data: letters, error: lettersErr } = await pagedRows<{ job_sync_id: string; kind: string; sent_at: string }>(() => db
          .from("follow_up_log")
          .select("job_sync_id, kind, sent_at")
          .eq("company_id", companyId)
          .eq("kind", "balance_unpaid")
          .gte("sent_at", new Date(now.getTime() - BALANCE_EVERY_DAYS * 86_400_000).toISOString()));
        if (lettersErr) {
          console.error("send-follow-ups: read earlier reminders", companyId, lettersErr.message ?? String(lettersErr));
          results.push({ company_id: companyId, skipped: "could not read earlier reminders" });
          continue;
        }
        const lately = balanceWrittenLately(letters, now);
        const ordersOf = new Map<string, OrderRow[]>();
        for (const o of orders) ordersOf.set(o.job_sync_id, [...(ordersOf.get(o.job_sync_id) ?? []), o]);
        owed = new Map();
        for (const j of jobs) {
          // deno-lint-ignore no-explicit-any
          const m = j as any;
          if (j.status !== "COMPLETED" || Number(m.dispute_amount) > 0 || lately.has(j.sync_id)) continue;
          owed.set(j.sync_id, depositFigures({
            depositAmount: j.deposit_amount,
            contractTotal: m.contract_total,
            amountPaid: j.amount_paid,
            refundedAmount: m.refunded_amount,
            acceptedTotal: m.accepted_total,
            signedAt: j.signed_at,
            quoteApprovedAt: j.quote_approved_at,
            reapprovalRequiredAt: j.reapproval_required_at,
            changeOrders: changeOrderInputs(ordersOf.get(j.sync_id)),
          }).balance);
        }
      }

      // The install reminders already sent for a day still ahead, so a job that
      // had its reminder goes on to the next rule (its deposit nudge) instead of
      // standing on the reminder until the day. A reminder is sent at most
      // INSTALL_REMINDER_MAX_DAYS before its day, so a day more is all of them.
      let reminded: Set<string> | null = null;
      if (settings.install_reminder_enabled) {
        const { data: reminders, error: remindersErr } = await pagedRows<{ job_sync_id: string; kind: string; stage_key: string }>(() => db
          .from("follow_up_log")
          .select("job_sync_id, kind, stage_key")
          .eq("company_id", companyId)
          .eq("kind", "install_reminder")
          .gte("sent_at", new Date(now.getTime() - (INSTALL_REMINDER_MAX_DAYS + 1) * 86_400_000).toISOString()));
        if (remindersErr) {
          console.error("send-follow-ups: read install reminders", companyId, remindersErr.message ?? String(remindersErr));
          results.push({ company_id: companyId, skipped: "could not read earlier install reminders" });
          continue;
        }
        reminded = installReminderKeys(reminders);
      }

      // Each open quote's last day, for "the price holds until" (r131). Before
      // r83 nothing runs out, so nobody is in it.
      let lastDays: Map<string, string> | null = null;
      if (settings.quote_expiring_enabled) {
        lastDays = new Map();
        for (const j of jobs) {
          const facts = j as unknown as Record<string, unknown>;
          const e = quoteExpiryOf(facts, facts, now.getTime());
          if (!e.expired && e.validUntil) lastDays.set(j.sync_id, e.validUntil);
        }
      }

      for (const j of jobs) {
        if (mailErrors.length) break;
        if (askedToCancel.has(j.sync_id)) continue;
        // Run out: the page would refuse the approval this letter asks for. A
        // job that was agreed to or paid on never runs out, so no deposit or
        // review letter is lost.
        const facts = j as unknown as Record<string, unknown>;
        if (quoteExpiryOf(facts, facts, now.getTime()).expired) continue;
        const due = dueFollowUp(j, settings, now, untold, owed, reminded, lastDays);
        if (!due) continue;
        const isChange = due.kind === "drawing_changed";
        const isReminder = due.kind === "install_reminder";
        if (!isChange && remaining <= 0) continue;
        if (!timeLeft()) break; // before the claim, so nothing is left claimed-but-unsent

        const quoteUrl = j.quote_token ? `${siteUrl}/quote.html?t=${j.quote_token}` : null;
        // Asked before the claim: the office can still put the address or the
        // company name right, and the letter then goes on the next run.
        if (isChange) {
          const why = jobEmailRefusal("reapproval_needed",
            { recipient: j.email, companyName: company?.name ?? "", quoteUrl });
          if (why) {
            results.push({ company_id: companyId, job_sync_id: j.sync_id, kind: due.kind, skipped: why });
            continue;
          }
        }
        // The reminder is the office's "on the schedule" letter; asked the same
        // way, before the claim. The date is only written after the claim, in the
        // customer's language, so any date stands for "there is one" here.
        if (isReminder) {
          const why = jobEmailRefusal("scheduled",
            { recipient: j.email, companyName: company?.name ?? "", scheduledOn: due.stageKey });
          if (why) {
            results.push({ company_id: companyId, job_sync_id: j.sync_id, kind: due.kind, skipped: why });
            continue;
          }
        }

        // Claim the log row FIRST. If another run (or a retry) already
        // claimed this exact (company, job, kind, stageKey), the insert is
        // refused by the unique constraint and nothing is sent again.
        // The drawing letter's claim is its own (see claimChange).
        let claimed: { id: string } | null = null;
        let claimErr: { code?: string; message: string } | null = null;
        let changes: { id: string; run_label?: string | null }[] = [];
        if (isChange) {
          const taken = await claimChange(db, companyId, j.sync_id);
          claimErr = taken.error;
          changes = taken.data ?? [];
          claimed = changes[0] ?? null;
        } else {
          ({ data: claimed, error: claimErr } = await db
            .from("follow_up_log")
            .insert({
              company_id: companyId,
              job_sync_id: j.sync_id,
              kind: due.kind,
              stage_key: due.stageKey,
              channel: "email",
            })
            .select("id")
            .maybeSingle());
        }
        const changeIds = changes.map((c) => c.id);
        if (claimErr && claimErr.code !== "23505") {
          // Nothing may go out unrecorded. The next job would meet the same
          // database, and a run that skipped every letter used to end green.
          console.error("send-follow-ups: claim log row", claimErr.message);
          mailErrors.push("a letter could not be recorded before sending it, so it was not sent");
          break;
        }
        if (!claimed) continue; // 23505 = already sent for this stage

        let subject: string, html: string, text: string;
        if (isChange) {
          const lang = await customerLang(db, companyId, j.sync_id);
          // One line is named. With several, the page shows what changed.
          const lines = [...new Set(changes.map((c) => String(c.run_label ?? "").trim()))];
          ({ subject, text } = buildJobEmail("reapproval_needed", {
            companyName: company?.name ?? "",
            companyPhone: company?.phone,
            customerName: j.customer_name,
            quoteUrl,
            changedOn: dateFor(due.stageKey, lang, settings.timezone),
            runLabel: lines.length === 1 ? lines[0] : "",
            paymentTaken: (j.amount_paid ?? 0) > 0.005,
          }, lang));
          html = textLetterHtml(text, quoteUrl ?? "", company?.name ?? "", companyLogoUrl);
        } else if (due.kind === "balance_unpaid") {
          const lang = await customerLang(db, companyId, j.sync_id);
          ({ subject, text } = balanceLetter(lang, j.customer_name, company?.name ?? "", quoteUrl ?? ""));
          html = textLetterHtml(text, quoteUrl ?? "", company?.name ?? "", companyLogoUrl);
        } else if (isReminder) {
          // The same words the office sends when it sets the date (T3): the day,
          // where, what to clear and mark first, and "tell us if it does not
          // suit". No link and no money: it is about the visit.
          const lang = await customerLang(db, companyId, j.sync_id);
          ({ subject, text } = buildJobEmail("scheduled", {
            companyName: company?.name ?? "",
            companyPhone: company?.phone,
            customerName: j.customer_name,
            address: (j as unknown as { address?: string | null }).address,
            scheduledOn: dateFor(due.stageKey, lang, settings.timezone) || due.stageKey.slice(0, 10),
          }, lang));
          subject = REMINDER_SUBJECT[lang] + subject;
          html = textLetterHtml(text, "", company?.name ?? "", companyLogoUrl);
        } else {
          // In the language she last answered the quote page in, as the letters
          // above; English when she never has (a lead, a quote not yet answered).
          const lang = await customerLang(db, companyId, j.sync_id);
          ({ subject, html, text } = buildEmail(
            due.kind, j, company?.name ?? "", quoteUrl, settings.review_url || null, companyLogoUrl,
            { lang, validUntil: quoteExpiryOf(facts, facts, now.getTime()).validUntil }));
        }

        const payload = JSON.stringify({
          from: senderWithName(company?.name ?? "", mailFrom),
          to: [j.email],
          subject,
          html,
          text,
          // Non-null here: an unavailable reply address skipped this company above.
          ...(reply.replyTo ? { reply_to: reply.replyTo } : {}),
        });
        const send = async () => {
          const wait = MIN_SEND_GAP_MS - (Date.now() - lastSendAt);
          if (wait > 0) await sleep(wait);
          lastSendAt = Date.now();
          return await fetch(mailUrl, {
            method: "POST",
            headers: { Authorization: `Bearer ${mailKey}`, "Content-Type": "application/json" },
            body: payload,
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          });
        };

        try {
          let res = await send();
          // One patient retry on a rate limit before counting it: a single
          // 429 is usually a burst, not a quota.
          if (res.status === 429) {
            await res.text().catch(() => "");
            const after = Number(res.headers.get("retry-after"));
            await sleep(Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 1100, 5000));
            res = await send();
          }
          if (!res.ok) {
            const detail = await res.text();
            console.error("send-follow-ups: mail provider refused", res.status, detail.slice(0, 300));
            const kind = refusalKind(res.status);
            let released = false;
            if (kind === "keep") {
              results.push({ company_id: companyId, job_sync_id: j.sync_id, kind: due.kind, refused: res.status });
              continue;
            }
            if (kind === "release") {
              // Certainly not sent, so the next run may try it again. A claim
              // that stays behind is a letter that never goes, so a failed
              // delete is tried twice and then said.
              const id = claimed.id;
              released = await twice("release claim " + id, () => isChange
                ? db.from("quote_reapprovals").update({ tell_tried_at: null }).in("id", changeIds)
                : db.from("follow_up_log").delete().eq("id", id));
            }
            mailErrors.push(`mail provider answered ${res.status}` +
              (kind !== "release" ? " (may or may not have sent)"
                : released ? " (nothing was sent; it will be retried next run)"
                : isChange
                ? ` (nothing was sent, and quote_reapprovals row ${claimed.id} could not be put back, so it will NOT be retried; the office still reads "not told")`
                : ` (nothing was sent, and follow_up_log row ${claimed.id} could not be removed, so it will NOT be retried)`));
            break;
          }
          const sent = await res.json().catch(() => ({}));
          if (isChange) {
            // Now the customer HAS been told, and the office's alert says so.
            const noted = await twice("write down that the customer was told, job " + j.sync_id, () => db
              .from("quote_reapprovals")
              .update({ told_at: new Date().toISOString(), told_to: j.email, told_message_id: String(sent?.id ?? "") })
              .in("id", changeIds));
            results.push({ company_id: companyId, job_sync_id: j.sync_id, kind: due.kind, sent: true,
              ...(noted ? {} : { warning: "sent, but the office still reads that the customer was not told" }) });
            continue;
          }
          if (sent?.id) {
            // Only the provider's reference is lost; the claim already stops a second copy.
            const { error: idErr } = await db.from("follow_up_log")
              .update({ message_id: String(sent.id) }).eq("id", claimed.id);
            if (idErr) console.error("send-follow-ups: sent, but its message id was not kept", claimed.id, idErr.message);
          }
          remaining -= 1;
          /* THE MARKER HE ASKED FOR: "still leave something so I know the
             email was sent for the review". The job screen reads this, and
             dueFollowUp() reads it as the never-twice guard.
             r48 added it to touch_updated_at's quiet list, so writing it
             here cannot move jobs.updated_at and beat a phone's offline edit
             of the same job on the next sync.
             A failure here is logged, not escalated: the email HAS gone, and
             the follow_up_log row already prevents a second one, so the only
             casualty is the marker on the screen. Turning a sent email into
             a 502 would make the whole run look unsent. */
          if (due.kind === "job_done_review") {
            const { error: stampErr } = await db
              .from("jobs")
              .update({ review_email_sent_at: new Date().toISOString() })
              .eq("company_id", companyId)
              .eq("sync_id", j.sync_id);
            if (stampErr) {
              console.error("send-follow-ups: review sent but not stamped",
                j.sync_id, stampErr.message ?? String(stampErr));
            }
          }
          results.push({ company_id: companyId, job_sync_id: j.sync_id, kind: due.kind, sent: true });
        } catch (e) {
          // No answer at all, or none within SEND_TIMEOUT_MS: the claim stays
          // (it may have gone out), and the run reports it rather than going green.
          console.error("send-follow-ups: send failed", String(e));
          mailErrors.push("could not reach the mail provider");
          break;
        }
      }
    }

    if (mailErrors.length) {
      return json({ error: `Sending stopped: ${mailErrors.join("; ")}.`, results }, 502);
    }
    // A company whose rows could not be read got nothing, and the run answered ok,
    // so nobody heard. Every other company was still served above, so this stays a
    // 200: follow-ups.yml turns the run red for the word "error" in the body.
    const unread = results.filter((r) => String(r.skipped ?? "").startsWith("could not "));
    if (unread.length) {
      return json({ error: `Follow-ups were skipped for ${unread.length} company(ies) that could not be checked.`, results });
    }
    // Running out of time is not a failure: the run did what fit, and the
    // rest is still due. The workflow turns this field into a notice.
    return json({
      ok: true,
      results,
      ...(outOfTime ? { unfinished: `Stopped after ${Math.round(RUN_BUDGET_MS / 1000)} s to answer inside Supabase's time limit; the remaining follow-ups go out next run.` } : {}),
    });
  } catch (e) {
    console.error("send-follow-ups:", e);
    return json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});

// ---------------------------------------------------------------------------
// SCHEDULING
//
// This project has pg_net but NOT pg_cron (verified 2026-09-17 against the
// live database: `select extname from pg_extension`). That means the usual
// Supabase pattern of `select cron.schedule(...)` calling `net.http_post`
// cannot run here today -- there is no in-database scheduler to register
// with. Documenting, NOT enabling, both paths so the owner can pick one
// when ready. Turning either of these on will start sending real email the
// moment any company also has follow_up_settings.enabled = true.
//
// Option A -- if pg_cron is ever added to this project (Database ->
// Extensions -> pg_cron in the dashboard), the standard pattern is:
//
//   select cron.schedule(
//     'send-follow-ups-hourly',
//     '0 * * * *',
//     $$
//     select net.http_post(
//       url := 'https://newcrgafcptspmapacrx.supabase.co/functions/v1/send-follow-ups',
//       headers := jsonb_build_object(
//         'Content-Type', 'application/json',
//         'x-fenceflow-trigger', '<the NOTIFY_TRIGGER_SECRET value>'
//       ),
//       body := '{}'::jsonb
//     );
//     $$
//   );
//
// Option B -- no new extension, matches the "20 min a month" cost this repo
// already avoids paying for a third Supabase project: an external cron
// caller (a GitHub Actions workflow on a schedule trigger, or any existing
// always-on scheduler already in use elsewhere) does a single
//
//   curl -X POST https://newcrgafcptspmapacrx.supabase.co/functions/v1/send-follow-ups \
//     -H "x-fenceflow-trigger: $NOTIFY_TRIGGER_SECRET"
//
// once an hour. The secret lives in that scheduler's own secret store, same
// as it lives in Supabase's function secrets -- never in a committed file.
//
// Either way: NOTIFY_TRIGGER_SECRET must be set as a function secret before
// deploying (reuse notify-job-change's existing secret, or mint a new one
// with the same properties -- long, random, compared in constant time,
// checked before the body is even read). Nothing above enables a schedule;
// that step is explicitly left to the owner.
