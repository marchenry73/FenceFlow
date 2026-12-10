/* The office's translation table and the one function that reads it.
   Split out of website/dashboard.html, where `const TL` was 574 KB -- 24.6% of
   the page -- and every visitor downloaded all three languages to read one.

   English is imported eagerly: tr() falls back to it for any key a
   translation is missing, so it has to be here before the first label is
   drawn.  Spanish and French are fetched by i18nUse() the first time somebody
   picks them, which is roughly 196 KB a visitor no longer pays for.

   Adding a language: write js/i18n/<code>.mjs, add <code> to I18N_LANGS here
   AND to I18N_LANGS in tests/a27-pricelist-lib.mjs, and add an <option> to
   #langPicker and #s_lang on the page. */

import en from './i18n/en.mjs';

/* Which languages EXIST.  Ask this, never `TL[code]`: TL.es is absent until
   somebody picks Spanish, so a check against TL would answer "there is no such
   language" for a language that is merely not downloaded yet. */
export const I18N_LANGS = ['en', 'es', 'fr'];

/* Which languages are HERE.  Read it to ask what a key says. */
export const TL = { en };

/* The language the office is in.  A live binding: `import { LANG }` reads the
   current value wherever it is read from, so there is one store for this and
   no second copy on the page to drift out of step with it. */
export let LANG = 'en';

/* The language this browser should start in -- the saved choice, else the
   browser's own, else whatever we are already in.  Fetches nothing. */
export function i18nPreferred() {
  let saved = '';
  try { saved = localStorage.getItem('ff_lang') || ''; } catch (e) { /* private window */ }
  const browser = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return [saved, browser].find(c => c && I18N_LANGS.includes(c)) || LANG;
}

/* Switches to `code`, fetching its file the first time.  Returns the language
   actually in force afterwards -- which is the OLD one when the file could not
   be fetched, so the caller can tell the difference and leave the screen in
   the language it is already readable in rather than repainting it blank.
   Never throws: a language file that will not load must not take the office
   down with it. */
export async function i18nUse(code) {
  if (!I18N_LANGS.includes(code)) return LANG;
  if (!TL[code]) {
    try {
      TL[code] = (await import('./i18n/' + code + '.mjs')).default;
    } catch (e) {
      console.error('i18n: could not load the ' + code + ' translations', e);
      return LANG;
    }
  }
  LANG = code;
  return LANG;
}

/* %s in order, same as quote.html -- deliberately not a template engine. */
export function tr(key) {
  const args = [].slice.call(arguments, 1);
  let out = (TL[LANG] && TL[LANG][key]) || TL.en[key] || '';
  /* One pass, with a replacer function, so a typed name is shown as typed:
     a string replacement would expand "$&" or "$'" in it, and a name holding
     "%s" would eat the next argument. A %s with no argument stays as it was. */
  let i = 0;
  return out.replace(/%s/g, m => (i < args.length ? String(args[i++]) : m));
}
