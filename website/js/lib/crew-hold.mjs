// Why the crew stopped a job, seen from the office (asked in August: the
// reason visible to the office, and the office able to tell the customer).
//
// The phone has long written it on the job (JobBlockedSection.kt): what
// stopped the work (blocked_reason, stamped blocked_at), what the customer
// must move or clear (customer_must_clear), and when the customer was told
// (customer_notified_at). The columns are live and synced, but nothing in the
// office read them, so a crew could walk off a job and the office only heard
// about it by phone.
//
// The office may stamp "customer told" (after a confirmed email, or by hand
// after a call or a text). The phone takes a cloud stamp over its own empty
// one at the next pull (JobSync: parseMillis(customerNotifiedAt) ?: local).
// The office never writes the reason itself: that is the crew's, and the
// phone sends those three columns as one group.

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** A crew's free text: newlines kept (a list of things to clear), every other
 *  control character a space, at most `max` characters. */
export function crewText(raw, max = 1000) {
  const lines = String(raw ?? '').replace(/\r\n?/g, '\n').split('\n')
    .map((l) => l.replace(INVISIBLE, ' ').replace(/[ \t]+/g, ' ').trim());
  const s = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

const when = (raw) => {
  const t = Date.parse(String(raw ?? ''));
  return Number.isFinite(t) ? new Date(t) : null;
};

/**
 * What the office is shown: null when no reason is written (or the job is
 * cancelled), else { reason, mustClear, since: Date|null, toldAt: Date|null }.
 * A "told" stamp from BEFORE the hold was written is about an earlier hold
 * (the phone keeps the stamp when a reason is edited rather than emptied), so
 * it does not count as told about this one.
 */
export function crewHoldShown(row) {
  if (!row || row.cancelled_at) return null;
  const reason = crewText(row.blocked_reason);
  if (!reason) return null;
  const since = when(row.blocked_at);
  let toldAt = when(row.customer_notified_at);
  if (toldAt && since && toldAt.getTime() < since.getTime()) toldAt = null;
  return { reason, mustClear: crewText(row.customer_must_clear), since, toldAt };
}

/** Who may write "customer told" on the job: whoever may edit jobs. */
export function mayMarkCrewHoldTold(hasPerm) {
  return typeof hasPerm === 'function' && hasPerm('EDIT_JOBS') === true;
}

export const CREW_HOLD_COLUMNS = 'blocked_reason, blocked_at, customer_must_clear, customer_notified_at, cancelled_at';

/** The columns of one job. Throws when the read fails. */
export async function readCrewHold(db, jobId) {
  const { data, error } = await db.from('jobs').select(CREW_HOLD_COLUMNS).eq('id', jobId).maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/**
 * Stamps customer_notified_at, only while a reason is still written (a crew
 * that cleared the hold meanwhile has nothing to be told about). true when a
 * row took it, false when none did (refused, or the hold was gone), or
 * { error } with the reason.
 */
export async function markCrewHoldTold(db, jobId, atIso) {
  try {
    const { data, error } = await db.from('jobs').update({ customer_notified_at: atIso })
      .eq('id', jobId).neq('blocked_reason', '').select('id');
    if (error) return { error: error.message || 'error' };
    return Array.isArray(data) && data.length > 0;
  } catch (e) {
    return { error: String(e?.message || e) };
  }
}

// The letter. The phone's own words (jsec_blocked_msg_*), with one change: the
// phone sends it the same day and says "today"; the office may write days
// later, so it names the day the hold was written, or no day at all.
const WORDS = {
  en: {
    subject: 'Update on your fence installation',
    hi: (n) => (n ? `Hi ${n},` : 'Hello,'),
    property: 'your property',
    unable: (a, d) => (d ? `We weren't able to finish the fence at ${a} on ${d}.` : `We weren't able to finish the fence at ${a}.`),
    what: (r) => `What happened: ${r}`,
    needCleared: 'Before we come back, we need this cleared:',
    debris: 'We take care of leaves and loose debris ourselves. Anything needing tools to move -- bushes, planters, sheds, limbs, old posts -- has to be cleared by you, or we can quote it as extra work.',
    callUs: "As soon as that's sorted, give us a call and we'll get straight back out.",
    thanks: 'Thank you',
  },
  es: {
    subject: 'Novedades sobre la instalación de tu cerca',
    hi: (n) => (n ? `Hola ${n},` : 'Hola,'),
    property: 'tu propiedad',
    unable: (a, d) => (d ? `No pudimos terminar la cerca en ${a} el ${d}.` : `No pudimos terminar la cerca en ${a}.`),
    what: (r) => `Qué pasó: ${r}`,
    needCleared: 'Antes de volver, necesitamos que se despeje esto:',
    debris: 'Nosotros nos encargamos de las hojas y escombros sueltos. Todo lo que requiera herramientas para moverse -- arbustos, macetas, cobertizos, ramas, postes viejos -- debes despejarlo tú, o podemos cotizarlo como trabajo adicional.',
    callUs: 'En cuanto esté listo, llámanos y volvemos enseguida.',
    thanks: 'Gracias',
  },
  fr: {
    subject: 'Mise à jour sur la pose de votre clôture',
    hi: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    property: 'votre propriété',
    unable: (a, d) => (d ? `Nous n'avons pas pu terminer la clôture à ${a} le ${d}.` : `Nous n'avons pas pu terminer la clôture à ${a}.`),
    what: (r) => `Ce qui s'est passé : ${r}`,
    needCleared: 'Avant notre retour, il faut dégager ceci :',
    debris: 'Nous nous occupons des feuilles et des débris légers. Tout ce qui demande des outils pour être déplacé -- buissons, jardinières, abris, branches, anciens poteaux -- doit être dégagé par vous, ou nous pouvons vous le chiffrer en supplément.',
    callUs: "Dès que c'est réglé, appelez-nous et nous revenons aussitôt.",
    thanks: 'Merci',
  },
};

const line = (raw, max) => String(raw ?? '').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * { subject, text } in `lang` (en / es / fr, else en). facts: customerName,
 * address, heldOn (the day, already written in the reader's words, or ''),
 * reason, mustClear, companyName, companyPhone. Nothing empty is printed.
 */
export function crewHoldLetter(facts, lang) {
  const w = WORDS[lang] ?? WORDS.en;
  const f = facts || {};
  const reason = crewText(f.reason);
  const mustClear = crewText(f.mustClear);
  const company = line(f.companyName, 120);
  const phone = line(f.companyPhone, 40);
  const out = [w.hi(line(f.customerName, 120)), '',
    w.unable(line(f.address, 200) || w.property, line(f.heldOn, 60)), '',
    w.what(reason)];
  if (mustClear) out.push('', w.needCleared, mustClear, '', w.debris);
  out.push('', w.callUs, '', company || w.thanks);
  if (phone) out.push(phone);
  return { subject: w.subject, text: out.join('\n') };
}
