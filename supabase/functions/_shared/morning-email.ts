/**
 * THE MORNING EMAIL: what an owner or manager reads with the first coffee.
 *
 * Today's jobs and who is on them, website requests nobody has answered, agreed
 * jobs with no day, quotes still waiting for an answer, and money owed on
 * finished jobs. Off until that person switches it on (r143), once a day, to
 * their own login address, and never when there is nothing to say.
 *
 * Pure: facts in, a letter out. No network, no clock of its own, so every
 * sentence is tested (tests/a802). The function that reads and sends is
 * morning-email/index.ts. Quote expiry and what is owed are the shared rules
 * (quote-deposit.ts), so this cannot say a different figure than the quote page.
 */
import { changeOrderInputs, depositFigures, quoteExpiryOf } from "./quote-deposit.ts";
import { typedByStranger } from "./payment-receipt.ts";

export type Lang = "en" | "es" | "fr";

/** The columns a job is read with. Money is read only for who may see it. */
export const MORNING_JOB_COLUMNS =
  "sync_id, status, customer_name, address, created_at, referral_source, first_contact_at, scheduled_date, " +
  "estimated_duration_hours, assigned_employee_sync_id, cancelled_at, quote_sent_at, quote_last_sent_at, quote_viewed_at, quote_approved_at, signed_at, " +
  "reapproval_required_at, dispute_opened_at, dispute_closed_at";
/** Every column with a price in it; only "owed" reads them (under seesMoney). */
export const MORNING_MONEY_COLUMNS =
  ", accepted_total, signed_contract_total, amount_paid, contract_total, refunded_amount, deposit_amount";

export interface MorningJob {
  sync_id: string;
  status: string;
  customer_name?: string | null;
  address?: string | null;
  created_at?: string | null;
  referral_source?: string | null;
  first_contact_at?: string | null;
  scheduled_date?: string | null;
  estimated_duration_hours?: number | null;
  assigned_employee_sync_id?: string | null;
  cancelled_at?: string | null;
  quote_sent_at?: string | null;
  quote_last_sent_at?: string | null;
  quote_viewed_at?: string | null;
  quote_approved_at?: string | null;
  signed_at?: string | null;
  reapproval_required_at?: string | null;
  dispute_opened_at?: string | null;
  dispute_closed_at?: string | null;
  accepted_total?: number | null;
  signed_contract_total?: number | null;
  amount_paid?: number | null;
  contract_total?: number | null;
  refunded_amount?: number | null;
  deposit_amount?: number | null;
}

type OrderRow = { job_sync_id: string } & NonNullable<Parameters<typeof changeOrderInputs>[0]>[number];

/** One line of the letter: whose job, where, and the one fact that matters. */
export interface MorningLine {
  name: string;
  address: string;
  /** Today: who leads it. */
  crew?: string;
  /** Today, for a job of several days: which of them this is. */
  part?: { day: number; of: number };
  /** Requests, agreed jobs and quotes: whole days waiting. */
  days?: number;
  /** Quotes: whether the customer opened it. */
  opened?: boolean;
  /** Money: what is left to pay. */
  owed?: number;
  /** Money: her bank has taken a card payment back and has not decided. She is
   *  answered through the bank, not asked to pay again. */
  disputed?: boolean;
}

export interface MorningFacts {
  today: MorningLine[];
  requests: MorningLine[];
  unscheduled: MorningLine[];
  quotes: MorningLine[];
  owed: MorningLine[];
  owedTotal: number;
}

/** A quote is "waiting" once it has had this many days to be answered. */
export const QUOTE_WAITING_DAYS = 3;
/** Older than this, a website request is history and not this morning's work. */
export const REQUEST_MAX_DAYS = 14;
/** Lines printed in a section; the rest is a count. */
export const LINES_SHOWN = 6;

const DAY_MS = 86_400_000;

/** A moment's calendar day (YYYY-MM-DD) where the reader is. */
export function dayIn(at: string | number | Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

/** The calendar days a job takes: one per 8 hours of its estimate, Sundays
 *  skipped after the first, at most 15. The office calendar's own rule
 *  (siteDays, website/js/lib/crew-days-off.mjs; a802 holds the two equal). */
export function siteDays(start: string, hours: unknown): string[] {
  const want = Math.min(15, Math.max(1, Math.ceil((Number(hours) || 0) / 8)));
  const out: string[] = [];
  for (let t = Date.parse(start + "T00:00:00Z"); out.length < want; t += DAY_MS) {
    if (!out.length || new Date(t).getUTCDay() !== 0) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export function morningFacts(
  jobs: readonly MorningJob[],
  { now, timeZone, seesMoney, orders = [], crewNames = new Map<string, string>() }: {
    now: Date; timeZone: string; seesMoney: boolean; orders?: readonly OrderRow[]; crewNames?: ReadonlyMap<string, string>;
  },
): MorningFacts {
  const nowMs = now.getTime();
  const today = dayIn(now, timeZone);
  const waited = (from: string | null | undefined) => Math.floor((nowMs - Date.parse(String(from ?? ""))) / DAY_MS);
  const line = (j: MorningJob): MorningLine => ({
    name: String(j.customer_name ?? "").trim(), address: String(j.address ?? "").trim(),
  });
  // Good / Better / Best is one job per option: one customer, one yard, one line.
  const once = <T extends MorningLine>(lines: T[]): T[] => {
    const seen = new Set<string>();
    return lines.filter((l) => {
      const key = (l.name + "|" + l.address).toLowerCase();
      if (key === "|" || !seen.has(key)) { seen.add(key); return true; }
      return false;
    });
  };
  const oldestFirst = (a: MorningLine, b: MorningLine) => (b.days ?? 0) - (a.days ?? 0);

  const live = jobs.filter((j) => !j.cancelled_at);
  const agreed = (j: MorningJob) => !j.reapproval_required_at &&
    (j.status === "ACCEPTED" || !!j.signed_at || !!j.quote_approved_at);

  const todays = live
    .filter((j) => j.scheduled_date && j.status !== "DECLINED")
    .sort((a, b) => Date.parse(String(a.scheduled_date)) - Date.parse(String(b.scheduled_date)))
    .flatMap((j) => {
      const days = siteDays(dayIn(String(j.scheduled_date), timeZone), j.estimated_duration_hours);
      const at = days.indexOf(today);
      // Finished early: its later days are free again.
      if (at < 0 || (at > 0 && j.status === "COMPLETED")) return [];
      return [{
        ...line(j), crew: crewNames.get(String(j.assigned_employee_sync_id ?? "").toLowerCase()) ?? "",
        ...(days.length > 1 ? { part: { day: at + 1, of: days.length } } : {}),
      }];
    });

  const requests = live
    .filter((j) => j.referral_source === "Website" && j.status === "DRAFT" && !j.first_contact_at && !j.quote_sent_at &&
      !agreed(j) && waited(j.created_at) >= 0 && waited(j.created_at) <= REQUEST_MAX_DAYS)
    .map((j) => ({ ...line(j), days: waited(j.created_at) })).sort(oldestFirst);

  const unscheduled = live
    .filter((j) => agreed(j) && j.status !== "COMPLETED" && j.status !== "DECLINED" && !j.scheduled_date)
    .map((j) => {
      const since = waited(j.quote_approved_at ?? j.signed_at);
      return { ...line(j), ...(since >= 0 ? { days: since } : {}) };
    }).sort(oldestFirst);

  const quotes = once(live
    .filter((j) => {
      if (j.status !== "SENT" && j.status !== "DRAFT") return false;
      if (!j.quote_sent_at || agreed(j) || j.reapproval_required_at) return false;
      // By the facts every reader has. The money columns are read only for who
      // may see money (a809), and "money is on it, so it never runs out" would
      // list a quote for the owner that the manager beside him never sees.
      const facts = {
        status: j.status, quote_approved_at: j.quote_approved_at, signed_at: j.signed_at,
        reapproval_required_at: j.reapproval_required_at,
      };
      return !quoteExpiryOf(facts, j, nowMs).expired && waited(j.quote_last_sent_at ?? j.quote_sent_at) >= QUOTE_WAITING_DAYS;
    })
    .map((j) => ({ ...line(j), days: waited(j.quote_last_sent_at ?? j.quote_sent_at), opened: !!j.quote_viewed_at }))
    .sort(oldestFirst));

  const ordersOf = new Map<string, OrderRow[]>();
  for (const o of orders) ordersOf.set(o.job_sync_id, [...(ordersOf.get(o.job_sync_id) ?? []), o]);
  const owed = !seesMoney ? [] : live
    .filter((j) => j.status === "COMPLETED")
    .map((j) => ({
      ...line(j),
      ...(j.dispute_opened_at && !j.dispute_closed_at ? { disputed: true } : {}),
      owed: depositFigures({
        depositAmount: j.deposit_amount, contractTotal: j.contract_total, amountPaid: j.amount_paid,
        refundedAmount: j.refunded_amount, acceptedTotal: j.accepted_total, signedAt: j.signed_at,
        quoteApprovedAt: j.quote_approved_at, reapprovalRequiredAt: j.reapproval_required_at,
        changeOrders: changeOrderInputs(ordersOf.get(j.sync_id)),
      }).balance,
    }))
    .filter((l) => l.owed >= 1)
    .sort((a, b) => b.owed - a.owed);

  return {
    today: todays, requests, unscheduled, quotes, owed,
    owedTotal: Math.round(owed.reduce((sum, l) => sum + l.owed, 0) * 100) / 100,
  };
}

/** Nothing booked and nothing waiting: no email that morning. */
export function nothingToSay(f: MorningFacts): boolean {
  return !f.today.length && !f.requests.length && !f.unscheduled.length && !f.quotes.length && !f.owed.length;
}

interface Words {
  subject: (day: string, jobs: number) => string;
  hello: (company: string) => string;
  today: string; noneToday: string; crew: (name: string) => string; noCrew: string;
  part: (day: number, of: number) => string;
  requests: string; unscheduled: string; quotes: string;
  owed: (total: string) => string;
  days: (n: number) => string; opened: string; notOpened: string; left: (amount: string) => string; disputed: string;
  more: (n: number) => string; noName: string; open: string; stop: string;
}

const WORDS: Record<Lang, Words> = {
  en: {
    subject: (day, n) => n === 0 ? `${day}: no jobs today` : n === 1 ? `${day}: 1 job today` : `${day}: ${n} jobs today`,
    hello: (c) => `Good morning. Here is ${c || "your company"} today.`,
    today: "Today's jobs", noneToday: "Nothing is booked for today.", crew: (n) => `crew lead ${n}`, noCrew: "nobody assigned yet",
    part: (d, n) => `day ${d} of ${n}`,
    requests: "Website requests nobody has answered", unscheduled: "Agreed, with no day yet",
    quotes: "Quotes waiting for an answer", owed: (t) => `Finished and not paid in full: ${t}`,
    days: (n) => n < 1 ? "less than a day" : n === 1 ? "1 day" : `${n} days`,
    opened: "opened", notOpened: "not opened yet", left: (a) => `${a} left to pay`, disputed: "card payment in dispute",
    more: (n) => `and ${n} more`, noName: "No name", open: "Open the office",
    stop: "You switched this email on. To stop it: Settings, Your alerts, in the office.",
  },
  es: {
    subject: (day, n) => n === 0 ? `${day}: hoy no hay trabajos` : n === 1 ? `${day}: 1 trabajo hoy` : `${day}: ${n} trabajos hoy`,
    hello: (c) => `Buenos días. Así está hoy ${c || "su empresa"}.`,
    today: "Trabajos de hoy", noneToday: "No hay nada programado para hoy.", crew: (n) => `encargado: ${n}`, noCrew: "sin nadie asignado",
    part: (d, n) => `día ${d} de ${n}`,
    requests: "Solicitudes de la web sin responder", unscheduled: "Aceptados, sin fecha todavía",
    quotes: "Presupuestos que esperan respuesta", owed: (t) => `Terminados y no pagados del todo: ${t}`,
    days: (n) => n < 1 ? "menos de un día" : n === 1 ? "1 día" : `${n} días`,
    opened: "visto", notOpened: "sin abrir", left: (a) => `faltan ${a}`, disputed: "pago con tarjeta en disputa",
    more: (n) => `y ${n} más`, noName: "Sin nombre", open: "Abrir la oficina",
    stop: "Usted activó este correo. Para dejar de recibirlo: Ajustes, Sus alertas, en la oficina.",
  },
  fr: {
    subject: (day, n) => n === 0 ? `${day} : aucun chantier aujourd’hui` : n === 1 ? `${day} : 1 chantier aujourd’hui` : `${day} : ${n} chantiers aujourd’hui`,
    hello: (c) => `Bonjour. Voici où en est ${c || "votre entreprise"} aujourd’hui.`,
    today: "Chantiers du jour", noneToday: "Rien n’est prévu aujourd’hui.", crew: (n) => `chef d’équipe : ${n}`, noCrew: "personne d’affecté",
    part: (d, n) => `jour ${d} sur ${n}`,
    requests: "Demandes du site restées sans réponse", unscheduled: "Acceptés, sans date",
    quotes: "Devis en attente d’une réponse", owed: (t) => `Terminés et pas entièrement payés : ${t}`,
    days: (n) => n < 1 ? "moins d’un jour" : n === 1 ? "1 jour" : `${n} jours`,
    opened: "ouvert", notOpened: "pas encore ouvert", left: (a) => `reste ${a}`, disputed: "paiement par carte contesté",
    more: (n) => `et ${n} de plus`, noName: "Sans nom", open: "Ouvrir le bureau",
    stop: "Vous avez activé ce courriel. Pour l’arrêter : Paramètres, Vos alertes, dans le bureau.",
  },
};

/** The office's own locales (HRS_LOCALE in dashboard.html): dollars and dates as its screens print them. */
const LOCALE: Record<Lang, string> = { en: "en-US", es: "es-US", fr: "fr-CA" };

const escapeHtml = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
/** One line: a name or address typed by a stranger cannot start a new one. */
const flat = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 120);

export function buildMorningEmail(
  f: MorningFacts,
  { lang, companyName, now, timeZone, officeUrl }: {
    lang: Lang; companyName: string; now: Date; timeZone: string; officeUrl: string;
  },
): { subject: string; text: string; html: string } {
  const w = WORDS[lang] ?? WORDS.en;
  const locale = LOCALE[lang] ?? LOCALE.en;
  const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
  const weekday = new Intl.DateTimeFormat(locale, { timeZone, weekday: "long", month: "long", day: "numeric" }).format(now);
  const day = weekday.charAt(0).toUpperCase() + weekday.slice(1);

  const print = (l: MorningLine): string => [
    // The website's request form is open to anybody, and this letter comes
    // from FenceFlow to the owner: a name like "Verify your account http://…"
    // must not arrive as a link. Same rule as the receipt.
    [typedByStranger(l.name, 120) || w.noName, typedByStranger(l.address, 120)].filter(Boolean).join(", "),
    l.crew !== undefined ? (l.crew ? w.crew(flat(l.crew)) : w.noCrew) : "",
    l.part ? w.part(l.part.day, l.part.of) : "",
    l.days !== undefined ? w.days(l.days) : "",
    l.opened !== undefined ? (l.opened ? w.opened : w.notOpened) : "",
    l.owed !== undefined ? w.left(money(l.owed)) : "",
    l.disputed ? w.disputed : "",
  ].filter(Boolean).join(" · ");
  const section = (head: string, lines: MorningLine[]) => ({
    head,
    lines: lines.slice(0, LINES_SHOWN).map(print)
      .concat(lines.length > LINES_SHOWN ? [w.more(lines.length - LINES_SHOWN)] : []),
  });

  const sections = [
    f.today.length ? section(w.today, f.today) : { head: w.today, lines: [w.noneToday] },
    ...(f.requests.length ? [section(w.requests, f.requests)] : []),
    ...(f.unscheduled.length ? [section(w.unscheduled, f.unscheduled)] : []),
    ...(f.quotes.length ? [section(w.quotes, f.quotes)] : []),
    ...(f.owed.length ? [section(w.owed(money(f.owedTotal)), f.owed)] : []),
  ];

  const hello = w.hello(flat(companyName));
  const text = [hello, ...sections.map((s) => s.head + "\n" + s.lines.map((l) => "- " + l).join("\n")),
    `${w.open}: ${officeUrl}`, w.stop].join("\n\n");
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#F7F8FA;font-family:-apple-system,` +
    `BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#12151A"><div style="max-width:34rem;margin:0 auto;padding:28px 20px">` +
    `<div style="background:#fff;border:1px solid #E3E7ED;border-radius:12px;padding:26px"><p style="margin:0 0 4px">${escapeHtml(hello)}</p>` +
    sections.map((s) => `<h2 style="font-size:16px;margin:22px 0 6px">${escapeHtml(s.head)}</h2>` +
      `<ul style="margin:0;padding-left:20px">` +
      s.lines.map((l) => `<li style="margin:4px 0;line-height:1.45">${escapeHtml(l)}</li>`).join("") + `</ul>`).join("") +
    `<p style="margin:24px 0 0"><a href="${escapeHtml(officeUrl)}" style="display:inline-block;background:#C43B08;color:#fff;` +
    `text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px">${escapeHtml(w.open)}</a></p>` +
    `<p style="font-size:12px;color:#5B6472;margin:20px 0 0">${escapeHtml(w.stop)}</p></div></div></body></html>`;
  return { subject: w.subject(day, f.today.length), text, html };
}
