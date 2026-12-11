// FRENCH COPY: ELIDED WORDS KEEP THEIR APOSTROPHE.
//
// Three French strings had lost the apostrophe of an elision, so the office
// showed "Ce brouillon nexiste plus.", "avant denvoyer" and "ce qu il sait".
// They now read "n’existe", "d’envoyer" and "qu’il". This test pins those
// three and sweeps every French string for the same kind of slip: an elidable
// word (n, d, l, j, s, c, qu…) glued to, or split by a space from, a common
// vowel-start word. The word list is deliberately narrow so real French words
// ("donc", "lequel", "quelle", "question") can never trip it; that is why a
// glued "quelle" (for "qu’elle") is left to the split check and to review.
//
// Run:  node --test tests/a364-french-elisions-keep-their-apostrophe.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fr from "../website/js/i18n/fr.mjs";

const strings = (o, out = []) => {
  for (const v of Object.values(o)) {
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object") strings(v, out);
  }
  return out;
};

// Glued: "nexiste", "denvoyer", "lentreprise", "quil"…  Split: "qu il", "n est".
const GLUED = /(?<![\p{L}’'])(?:n(?:est|existe|ont|avez|a pas|y a|importe)|d(?:envoy|ajout|ouvr|annul|enregistr|accord|abord|autres?\b|une?\b|activ|imprim|utilis)|l(?:entreprise|équipe|adresse|application|acompte|écran|étape|heure|historique|email|e-mail|onglet|offre)|qu(?:il|ils|on)\b|c(?:est)\b|s(?:il|ils)\b|j(?:ai)\b)/iu;
const SPLIT = /(?<![\p{L}’'])(?:qu|jusqu|lorsqu|puisqu) (?:il|ils|elle|elles|on|un|une)\b/iu;
const slip = (s) => GLUED.test(s) || SPLIT.test(s);

test("the three repaired strings read correctly", () => {
  assert.equal(fr.mailDraftGone, "Ce brouillon n’existe plus.");
  assert.match(fr.mailDraftNoFiles, /avant d’envoyer\.$/);
  assert.match(fr.setTplBody, /ce qu’il sait du chantier\.$/);
});

test("no French string has a glued or space-split elision", () => {
  const bad = strings(fr).filter(slip);
  assert.deepEqual(bad, []);
});

test("PLANTED: the old strings are caught, and real words are not", () => {
  for (const s of ["Ce brouillon nexiste plus.", "avant denvoyer.", "ce qu il sait"]) {
    assert.ok(slip(s), s);
  }
  for (const s of ["donc", "lequel", "quelle", "une question", "dans un sens ou l'autre", "qu’il", "n’existe", "Instagram, Nextdoor"]) {
    assert.ok(!slip(s), s);
  }
});
