// A198 -- "Send the quote again" did not send anything. It copied a link.
//
// Run with:  node --test tests/a198-resend-button-says-what-it-does.test.mjs
//
// CHECK_LIST_2026-10-05: rename it or make it send. The handler is six lines of
// navigator.clipboard.writeText() and a 1.4s "Copied" flash -- no mail, no
// quote_sent_at restamp, nothing leaves the office. A label that promises a
// send is a fake feature by the owner's own rule, and worse than a missing
// one: he clicks it, sees "Copied", and believes the customer was emailed.
//
// RENAMED, not rewired. Making it send is a behaviour change only the owner
// can choose -- who it goes to, from which address, and whether it restamps
// the send. So this file also pins the handler to COPYING: if a later change
// makes the button send mail, the rename is no longer the right fix and this
// goes red rather than quietly blessing it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tlLangText } from "./a27-pricelist-lib.mjs";

const src = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");

function region(from, to) {
  const i = src.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return src.slice(i, j);
}

const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ")
   .replace(/<!--[\s\S]*?-->/g, " ");

/* The translation table comes from the shared lib, which knows where it lives:
   it moved out of this page into website/js/i18n/<lang>.mjs so a browser
   downloads only the language in use.  A slice that looked for `const TL = {`
   HERE would find nothing, and a check that reads nothing passes. */
const TABLES = {
  en: tlLangText("en"),
  es: tlLangText("es"),
  fr: tlLangText("fr"),
};
const valueOf = (table, key) => {
  const m = table.match(new RegExp(`\\b${key}:'((?:[^'\\\\]|\\\\.)*)'`));
  return m ? m[1] : null;
};

const KEY = "reapprovalCopyLinkBtn";

// ================================================================ the label ===

test("the button's key is named for copying, and the send-named key is gone", () => {
  assert.doesNotMatch(stripComments(src), /reapprovalResendBtn/,
    "reapprovalResendBtn is still in the page -- a key named 'resend' is the next person's reason to believe it sends");
  assert.match(src, new RegExp(`data-t="${KEY}"`),
    `the banner's button does not carry data-t="${KEY}"`);
});

test("every language's label says it copies a link, and none of them says it sends", () => {
  const says = {
    en: [/cop(y|ies)/i, /link/i],
    es: [/copiar/i, /enlace/i],
    fr: [/copier/i, /lien/i],
  };
  const sends = {
    en: /\bsend\b|\bresend\b|\bemail\b/i,
    es: /\benviar\b|\breenviar\b|\bcorreo\b/i,
    fr: /\benvoyer\b|\brenvoyer\b|\bcourriel\b/i,
  };
  for (const lang of ["en", "es", "fr"]) {
    const v = valueOf(TABLES[lang], KEY);
    assert.ok(v, `${lang}.${KEY} is missing, so ${lang} falls back to English on a button the owner reads`);
    for (const re of says[lang]) {
      assert.match(v, re, `${lang} label ${JSON.stringify(v)} does not say what the button does`);
    }
    assert.doesNotMatch(v, sends[lang],
      `${lang} label ${JSON.stringify(v)} still promises a send the button does not perform`);
  }
});

test("the HTML fallback inside the button matches the English label", () => {
  // The text in the markup is what shows before applyStaticText() runs, and
  // on any load where it does not. Leaving the old sentence there means the
  // button still promises a send for the first paint.
  const m = src.match(new RegExp(`data-t="${KEY}">([^<]*)<`));
  assert.ok(m, "the button markup no longer carries its own fallback text");
  assert.equal(m[1].trim(), valueOf(TABLES.en, KEY),
    "the markup fallback and the English label disagree");
});

test("the flash shown after the click is about copying, in all three languages", () => {
  const h = region("$('q_reapproval_resend').addEventListener", "\n});");
  const flashKey = (h.match(/textContent = tr\('(\w+)'\)/) || [])[1];
  assert.ok(flashKey, "the click no longer flashes anything through tr()");
  for (const [lang, re, sendRe] of [
    ["en", /copied/i, /\bsent\b/i],
    ["es", /copiado/i, /\benviado\b/i],
    ["fr", /copi/i, /\benvoy/i],
  ]) {
    const v = valueOf(TABLES[lang], flashKey);
    assert.ok(v, `${lang}.${flashKey} is missing`);
    assert.match(v, re, `${lang} flash ${JSON.stringify(v)} does not confirm a copy`);
    assert.doesNotMatch(v, sendRe, `${lang} flash ${JSON.stringify(v)} claims the quote was sent`);
  }
  // ...and it restores the SAME key the markup names, not some third wording.
  assert.match(h, new RegExp(`tr\\('${KEY}'\\)`),
    "after the flash the button is relabelled from a different key than the one the markup uses");
});

// ========================================= it must still only copy, not send ===

const SENDS = [/send-quote/i, /sendQuote/, /offerReapprovalEmail/, /\bfetch\(/, /functions\/v1/, /quote_sent_at\s*:/];

/* COPYING IS NOW A SHARED HELPER. The three quote-link buttons each used to
   call navigator.clipboard.writeText and each swallowed its refusal, so all
   three said "Copied" when nothing had been copied; copyLinkOrSay does the
   write once and reports which way it went. This check is about what the
   button DOES -- copy the link, send nothing -- so it takes either route,
   and the helper is held to the clipboard separately below. */
const COPIES = /(?:navigator\.clipboard\.writeText|copyLinkOrSay)\(quoteLinkFor\(openJob\)/;

const handlerOnlyCopies = (h) => {
  assert.match(h, COPIES, "the handler no longer copies the quote link");
  for (const re of SENDS) {
    assert.doesNotMatch(h, re,
      `the button now does ${re} -- if it sends, the label must say send, and that is the owner's decision, not this rename`);
  }
};

test("the handler copies and does nothing else -- the rename is still the honest fix", () => {
  handlerOnlyCopies(stripComments(region("$('q_reapproval_resend').addEventListener", "\n});")));
});

/* The route the handler takes must end at the clipboard. Without this,
   COPIES above would be satisfied by a copyLinkOrSay that had quietly
   stopped copying -- the guard would pass while the button did nothing. */
test("and the helper it copies through really writes to the clipboard", () => {
  const helper = stripComments(region("async function copyLinkOrSay(", "\n}"));
  assert.match(helper, /await navigator\.clipboard\.writeText\(link\)/,
    "copyLinkOrSay no longer writes the link to the clipboard");
});

test("...and that check has teeth: it rejects a handler that sends", () => {
  // This assertion and the next one pass on the unfixed file too -- they are
  // guards, not canaries -- so each is proved against a mutation here. An
  // untested guard that cannot fail is how four proofs got voided in this
  // repo before.
  const live = stripComments(region("$('q_reapproval_resend').addEventListener", "\n});"));
  for (const bad of [
    live + "\n  await fetch(`${SUPA_URL}/functions/v1/send-quote`, {});",
    live.replace(COPIES, "offerReapprovalEmail("),
  ]) {
    assert.throws(() => handlerOnlyCopies(bad), /AssertionError/,
      `a handler that sends slipped past the guard:\n${bad.slice(-120)}`);
  }
});

const letterButtonIntact = (s) => {
  assert.match(s, /data-t="reapprovalTellBtn"/, "the explanatory-letter button is gone");
  assert.match(s, /\$\('q_reapproval_tell'\)\.addEventListener\('click', offerReapprovalEmail\)/,
    "the letter button lost its handler, which would leave the banner with no way to send anything at all");
};

test("the 'tell the customer why' button beside it is untouched -- that one really does send", () => {
  letterButtonIntact(src);
});

test("...and that check has teeth too", () => {
  assert.throws(() => letterButtonIntact(src.replace(/data-t="reapprovalTellBtn"/, 'data-t="x"')),
    /AssertionError/, "the letter-button guard passes with the button renamed away");
  assert.throws(
    () => letterButtonIntact(src.replace(/\$\('q_reapproval_tell'\)\.addEventListener\('click', offerReapprovalEmail\)/, "0")),
    /AssertionError/, "the letter-button guard passes with its handler unwired");
});
