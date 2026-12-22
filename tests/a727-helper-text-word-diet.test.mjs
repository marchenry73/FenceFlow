// a727: helper text on the Settings cards and the job screen is one short
// sentence (plan item S5, "word diet"; owner's list of 21 Dec, item 3).
//
// These lines sit under a heading or a box all the time, not in a dialog the
// owner opened to decide something. They had grown to three or four sentences
// (the backup card named three storage services, the gate note argued why
// gates cost more), so a phone screen of Settings was mostly grey prose.
// Each is now one sentence, in en, es and fr, and keeps the one fact a reader
// would be hurt without (not legal advice, Restore replaces everything, the
// refund is sent from Stripe, the logo's size limit, the $1 a foot).
//
// Left long on purpose: dialog bodies such as jd_no_phone_body (a185 wants the
// warning to say what is lost) and the contract terms' review/offer panels
// (a83), which explain a legal step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const LANGS = {
  en: "app/src/main/res/values/strings.xml",
  es: "app/src/main/res/values-es/strings.xml",
  fr: "app/src/main/res/values-fr/strings.xml",
};
const XML = Object.fromEntries(Object.entries(LANGS).map(([l, p]) => [l, readFileSync(p, "utf8")]));
const str = (lang, name) => {
  const m = XML[lang].match(new RegExp(`<string name="${name}"[^>]*>([\\s\\S]*?)</string>`));
  assert.ok(m, `${lang} is missing ${name}`);
  return m[1].replace(/\\'/g, "'");
};

const KEYS = [
  // Settings cards
  "set_clock_loc_note", "set_account_explain", "set_logo_note", "set_contract_terms_explain",
  "set_contract_terms_cancellation_note", "set_language_note", "set_crew_speed_explain",
  "set_trees_note", "set_export_explain", "set_backup_explain", "set_owner_clock_in_explain",
  // job screen
  "jd_teardown_override_note", "jd_teardown_off_note", "jd_teardown_no_feet_note",
  "jd_gate_note", "jd_materials_note", "jd_refund_note",
  // Home's prices card, Payroll
  "jobs_make_prices_yours_body", "payroll_note",
];
// English is the shortest of the three; Spanish and French run about a fifth
// longer for the same sentence.
const CAP = { en: 110, es: 135, fr: 135 };
const sentences = (s) => s.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length;

test("each helper line is one short sentence in every language", () => {
  for (const lang of Object.keys(LANGS)) {
    for (const key of KEYS) {
      const s = str(lang, key);
      assert.ok(s.length <= CAP[lang], `${lang} ${key} is ${s.length} characters (cap ${CAP[lang]}): ${s}`);
      // The logo line carries its file types as a second short clause.
      assert.ok(sentences(s) <= (key === "set_logo_note" ? 2 : 1), `${lang} ${key} is more than one sentence: ${s}`);
    }
  }
});

test("the cap would have caught the old wording (canary)", () => {
  const was = "Local only -- no account, no cloud service. Back up to save all your jobs, customers, and catalog to a file you choose (Google Drive, Dropbox, local storage -- wherever you pick). Restore replaces everything currently on this phone.";
  assert.ok(was.length > CAP.en);
  assert.ok(sentences(was) > 1);
});

test("the shortened lines keep the fact a reader needs", () => {
  const facts = {
    set_contract_terms_explain: /legal|juridique/i,
    set_backup_explain: /Restore|Restaurar|Restaurer/,
    jd_refund_note: /Stripe/,
    set_logo_note: /2 M[Bo]/,
    set_contract_terms_cancellation_note: /\$1|1 \$/,
    set_account_explain: /offline|sin conexión|hors ligne/i,
    payroll_note: /nobody is paid|a nadie se le paga|personne n'est payé/i,
  };
  for (const lang of Object.keys(LANGS)) {
    for (const [key, re] of Object.entries(facts)) {
      assert.match(str(lang, key), re, `${lang} ${key} lost its point`);
    }
  }
  // a25: Home's prices card must still tell an empty catalog to ADD, and never
  // claim it arrived filled.
  assert.match(str("en", "jobs_make_prices_yours_body"), /add\b/i);
  assert.doesNotMatch(str("en", "jobs_make_prices_yours_body"), /pre-filled|starting list|copy|empty/i);
});

test("placeholders are the same in every language (the callers fill them)", () => {
  const ph = (s) => [...s.matchAll(/%\d\$[sd]/g)].map((m) => m[0]).sort().join(",");
  for (const key of KEYS) {
    const en = ph(str("en", key));
    for (const lang of ["es", "fr"]) assert.equal(ph(str(lang, key)), en, `${lang} ${key}`);
  }
  // The two notes whose callers pass figures still show them.
  assert.equal(ph(str("en", "jd_gate_note")), "%1$s,%2$s");
  assert.equal(ph(str("en", "jd_teardown_off_note")), "%1$s");
});
