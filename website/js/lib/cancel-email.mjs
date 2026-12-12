/**
 * The letter that tells a customer their job is cancelled, in en/es/fr.
 *
 * The figures are handed in as the office's own screen shows them; nothing is
 * worked out here, and a line with nothing in it is left out. The customer's
 * name and address can come from the public website form, so links are taken
 * out of both (typedByStranger).
 */
import { ADDRESS_MAX, NAME_MAX, PHONE_MAX, QUOTE_SEND_WORDS, oneLine, typedByStranger } from './quote-email.mjs';

const WORDS = {
  en: {
    subject: (c) => `Your fence job is cancelled - ${c}`,
    intro: (a, d) => `Your fence job${a ? ` at ${a}` : ''} was cancelled on ${d}. No work will be done, and the quote can no longer be approved or paid.`,
    paid: 'You paid', kept: 'Cancellation charge', refund: 'Refund due to you', owed: 'Still to pay', sep: ': ',
    back: 'If you change your mind, let us know and we can open it again.',
  },
  es: {
    subject: (c) => `Su trabajo de cerca está cancelado - ${c}`,
    intro: (a, d) => `Su trabajo de cerca${a ? ` en ${a}` : ''} se canceló el ${d}. No se hará ningún trabajo, y el presupuesto ya no se puede aprobar ni pagar.`,
    paid: 'Usted pagó', kept: 'Cargo por cancelación', refund: 'A devolverle', owed: 'Queda por pagar', sep: ': ',
    back: 'Si cambia de opinión, avísenos y podemos abrirlo de nuevo.',
  },
  fr: {
    subject: (c) => `Votre chantier de clôture est annulé - ${c}`,
    intro: (a, d) => `Votre chantier de clôture${a ? ` au ${a}` : ''} a été annulé le ${d}. Aucun travail ne sera fait, et le devis ne peut plus être approuvé ni payé.`,
    paid: 'Vous avez payé', kept: 'Frais d’annulation', refund: 'À vous rembourser', owed: 'Reste à payer', sep: ' : ',
    back: 'Si vous changez d’avis, dites-le nous et nous pourrons le rouvrir.',
  },
};

const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

export function buildCancelEmail(facts, lang) {
  const w = WORDS[lang] ?? WORDS.en;
  const shared = QUOTE_SEND_WORDS[lang] ?? QUOTE_SEND_WORDS.en;
  const f = facts || {};
  const company = oneLine(f.companyName, NAME_MAX);
  const figures = ['paid', 'kept', 'refund', 'owed']
    .filter((k) => Number(f[k]) > 0.005).map((k) => w[k] + w.sep + money(Number(f[k])));
  return {
    subject: w.subject(company).slice(0, 200),
    text: [
      shared.hello(typedByStranger(f.customerName, NAME_MAX)), '',
      w.intro(typedByStranger(f.address, ADDRESS_MAX), oneLine(f.cancelledOn, 60)), '',
      ...(figures.length ? [...figures, ''] : []),
      w.back, '',
      shared.questions(company, oneLine(f.companyPhone, PHONE_MAX)), '', company,
    ].join('\n'),
  };
}
