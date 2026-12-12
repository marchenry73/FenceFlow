/**
 * The letter that carries the job's photos to the customer, in en/es/fr.
 *
 * The greeting and the "questions?" line are the quote email's own, so his
 * letters sound the same. The customer's name and address can come from the
 * public website form, so links are taken out of both (typedByStranger).
 */
import { ADDRESS_MAX, NAME_MAX, PHONE_MAX, QUOTE_SEND_WORDS, oneLine, typedByStranger } from './quote-email.mjs';

const WORDS = {
  en: {
    subject: (c) => `Photos of your fence from ${c}`,
    intro: (a) => (a ? `Here are the photos of your fence at ${a}. They are attached to this email, so you can keep them.`
      : 'Here are the photos of your fence. They are attached to this email, so you can keep them.'),
    thanks: (c) => `Thank you for choosing ${c}.`,
  },
  es: {
    subject: (c) => `Fotos de su cerca, de ${c}`,
    intro: (a) => (a ? `Aquí tiene las fotos de su cerca en ${a}. Van adjuntas a este correo para que pueda guardarlas.`
      : 'Aquí tiene las fotos de su cerca. Van adjuntas a este correo para que pueda guardarlas.'),
    thanks: (c) => `Gracias por elegir ${c}.`,
  },
  fr: {
    subject: (c) => `Photos de votre clôture, par ${c}`,
    intro: (a) => (a ? `Voici les photos de votre clôture au ${a}. Elles sont jointes à ce courriel, vous pouvez donc les garder.`
      : 'Voici les photos de votre clôture. Elles sont jointes à ce courriel, vous pouvez donc les garder.'),
    thanks: (c) => `Merci d’avoir choisi ${c}.`,
  },
};

export function buildPhotosEmail(facts, lang) {
  const w = WORDS[lang] ?? WORDS.en;
  const shared = QUOTE_SEND_WORDS[lang] ?? QUOTE_SEND_WORDS.en;
  const f = facts || {};
  const company = oneLine(f.companyName, NAME_MAX);
  return {
    subject: w.subject(company).slice(0, 200),
    text: [
      shared.hello(typedByStranger(f.customerName, NAME_MAX)), '',
      w.intro(typedByStranger(f.address, ADDRESS_MAX)), '',
      w.thanks(company), '',
      shared.questions(company, oneLine(f.companyPhone, PHONE_MAX)),
    ].join('\n'),
  };
}
