// a405: the homeowner's quote says "License #" once, however the contractor
// typed their licence in Settings.
//
// Run with:  node --test tests/a405-quote-licence-label-once.test.mjs
//
// a403 put company.license into quote.html's contact line as
// tr('licenseNo', value) = "License #%s". The Settings field is free text
// ("License number"), and contractors type the label or the number sign
// themselves -- so the quote read "License #Lic# 12345", "License ##12345"
// and "License #License 12345". contactLine() now shows a value that already
// says Lic... as typed, and drops a leading # or No./N°/nº before a digit
// before adding the label once.
//
// The page's real contactLine() is lifted and run with the page's real
// en/es/fr strings. Nothing touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");

function grab(name) {
  const start = PAGE.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found in quote.html`);
  let i = PAGE.indexOf("{", start), depth = 0;
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === "{") depth++;
    else if (PAGE[i] === "}" && --depth === 0) break;
  }
  return PAGE.slice(start, i + 1);
}

const WORDS = Object.fromEntries(
  ["en", "es", "fr"].map((lang, i) => [lang, [...PAGE.matchAll(/licenseNo: '([^']*)'/g)][i][1]]),
);
function lineIn(lang) {
  // The page's own tr(): one pass, so "$&" or "%s" in a typed value stays.
  const tr = (key, ...args) => {
    assert.equal(key, "licenseNo");
    let i = 0;
    return WORDS[lang].replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
  };
  return new Function("tr", `${grab("contactLine")}; return contactLine;`)(tr);
}
const en = lineIn("en");
const lic = (v, f = en) => f({ license: v });

test("the page's three licence wordings are the ones this test runs", () => {
  assert.deepEqual(WORDS, { en: "License #%s", es: "Licencia n.º %s", fr: "Licence n° %s" });
});

test("a bare number gets the label once (a403's behaviour, unchanged)", () => {
  assert.equal(lic("12345"), "License #12345");
  assert.equal(lic("C-TESTONLY-123"), "License #C-TESTONLY-123");
  assert.equal(lic("CSLB 1012345"), "License #CSLB 1012345");
});

test("a value that already says Lic... is shown as typed, never doubled", () => {
  for (const v of ["Lic# 12345", "LIC 12345", "Lic. #12345", "License #12345", "License: 12345",
                   "Licence 12345", "Licencia 12345", "license no. 12345"]) {
    assert.equal(lic(v), v, v);
    for (const f of [lineIn("es"), lineIn("fr")]) assert.equal(lic(v, f), v, `${v} (es/fr)`);
  }
});

test("a leading # or No./N°/nº before the number is dropped, then the label added once", () => {
  for (const v of ["#12345", "# 12345", "##12345", "No. 12345", "No 12345", "no.12345",
                   "N° 12345", "Nº12345", "n.º 12345", "No. #12345"]) {
    assert.equal(lic(v), "License #12345", v);
    assert.equal(lic(v, lineIn("es")), "Licencia n.º 12345", v);
    assert.equal(lic(v, lineIn("fr")), "Licence n° 12345", v);
  }
  assert.equal(lic("#C-123"), "License #C-123");
});

test("a word that merely starts with N/No keeps every letter", () => {
  assert.equal(lic("NORTH-123"), "License #NORTH-123");
  assert.equal(lic("NV 0071234"), "License #NV 0071234");
  assert.equal(lic("Nevada 12"), "License #Nevada 12");
});

test("a licence of only #s, blanks or nothing shows no licence at all", () => {
  for (const v of ["#", "  ##  ", "", "   ", null, undefined]) {
    assert.equal(en({ phone: "555-0100", license: v }), "555-0100", JSON.stringify(v));
  }
});

test("typed $& and %s stay as typed", () => {
  assert.equal(lic("$&-1"), "License #$&-1");
  assert.equal(lic("%s-1"), "License #%s-1");
});

test("phone and email still lead the line", () => {
  assert.equal(en({ phone: "555-0100", email: "a@example.invalid", license: "Lic# 9" }),
    "555-0100 · a@example.invalid · Lic# 9");
});
