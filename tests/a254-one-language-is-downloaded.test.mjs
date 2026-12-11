// A254 -- the office downloads ONE language, not three.
//
// Run with:  node tests/a254-one-language-is-downloaded.test.mjs
//
// WHY THIS FILE EXISTS
//
// `const TL` was a 574 KB literal inside website/dashboard.html: all three
// languages, 24.6% of the page, downloaded in full by every visitor to read
// one of them. The i18n split moved it to website/js/i18n/{en,es,fr}.mjs and
// made js/i18n.mjs fetch Spanish or French only when somebody picks them.
//
// Every OTHER test in this repo reads the table as data -- it asks
// tests/a27-pricelist-lib.mjs for all three languages at once and checks what
// the words say. None of them can tell whether the page downloads one language
// or three, because none of them RUNS the loader. So the whole point of the
// split had no test at all, and "English users no longer download 396 KB of
// Spanish and French" was a claim rather than a measurement.
//
// This file runs the real module. Nothing is transcribed and nothing is
// stubbed except the two browser globals the module reads (localStorage,
// navigator), because a copy of the loader would keep passing after the
// loader stopped loading (MEMORY.md, "Tested the copy, not the caller").
//
// It is deliberately the ONLY test that imports the module rather than
// slicing its source, so a syntax-level pass is not mistaken for a working
// one: tests/dashboard-syntax.test.mjs node --checks it, this file executes it.

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

/* The two browser globals js/i18n.mjs reads. A private window throws on
   localStorage, which the module is written to survive, so the throwing case
   gets its own run below rather than being smoothed over here. */
let storage = {};
globalThis.localStorage = {
  getItem: (k) => (k in storage ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); },
};
/* Node 22 ships a real `navigator` whose property is getter-only, so a plain
   assignment throws. defineProperty replaces it for the length of this run. */
const setNavigatorLanguage = (language) =>
  Object.defineProperty(globalThis, "navigator", { value: { language }, configurable: true, writable: true });
setNavigatorLanguage("en-US");

/* A254_MODULE points this at a scratch copy of the module, which is how the
   red runs are done -- the same checks against a copy with one piece broken,
   to prove each of them can actually fail. */
const MOD = process.env.A254_MODULE || "../website/js/i18n.mjs";
const i18n = await import(MOD);
const { TL, I18N_LANGS, tr, i18nUse, i18nPreferred } = i18n;

console.log("\n1. ONLY ENGLISH IS HERE BEFORE ANYBODY ASKS FOR MORE");
{
  /* THE WHOLE POINT. If this ever reads en,es,fr the split has been undone and
     every visitor is downloading 396 KB they cannot read. */
  ok("1a only English is loaded at import time",
    JSON.stringify(Object.keys(TL)) === JSON.stringify(["en"]),
    "loaded: " + Object.keys(TL).join(","));
  ok("1b and it is a real dictionary, not an empty object",
    Object.keys(TL.en).length > 2000, Object.keys(TL.en).length + " keys");
  ok("1c the other two are known to EXIST even though they are not here",
    I18N_LANGS.length === 3 && I18N_LANGS.includes("es") && I18N_LANGS.includes("fr")
    && !TL.es && !TL.fr,
    I18N_LANGS.join(",") + " / loaded " + Object.keys(TL).join(","));
  ok("1d the page starts in English", i18n.LANG === "en", i18n.LANG);
}

console.log("\n2. tr() READS THE TABLE, AND SUBSTITUTES %s POSITIONALLY");
{
  ok("2a a plain key comes back in English",
    tr("tabDash") === TL.en.tabDash && tr("tabDash").length > 0, tr("tabDash"));
  /* %s is the only placeholder tr() understands, and it understands it
     positionally. A key with two of them must take two arguments in order --
     this is what a253 section 4 guards from the other side, by counting. */
  const two = Object.keys(TL.en).find((k) => (String(TL.en[k]).match(/%s/g) || []).length === 2);
  ok("2b a two-placeholder key substitutes both, in order",
    two && tr(two, "AAA", "BBB").includes("AAA") && tr(two, "AAA", "BBB").includes("BBB")
    && !tr(two, "AAA", "BBB").includes("%s")
    && tr(two, "AAA", "BBB").indexOf("AAA") < tr(two, "AAA", "BBB").indexOf("BBB"),
    two + " -> " + tr(two, "AAA", "BBB"));
  ok("2c a key that does not exist is empty, never the key name on screen",
    tr("thisKeyDoesNotExistAnywhere") === "", JSON.stringify(tr("thisKeyDoesNotExistAnywhere")));
}

console.log("\n3. PICKING SPANISH FETCHES SPANISH -- AND NOTHING ELSE");
{
  const got = await i18nUse("es");
  ok("3a i18nUse('es') reports Spanish is in force", got === "es", got);
  ok("3b LANG moved with it, through the live binding",
    i18n.LANG === "es", i18n.LANG);
  ok("3c Spanish is now loaded", !!TL.es && Object.keys(TL.es).length > 2000,
    TL.es ? Object.keys(TL.es).length + " keys" : "absent");
  /* The saving, stated as a test. French was never asked for, so it was never
     fetched -- which is the 200 KB a Spanish-reading office does not pay. */
  ok("3d French was NOT fetched along the way", !TL.fr,
    "loaded: " + Object.keys(TL).join(","));
  ok("3e and tr() now answers in Spanish",
    tr("tabDash") === TL.es.tabDash && TL.es.tabDash !== TL.en.tabDash,
    tr("tabDash"));
}

console.log("\n4. A KEY SPANISH IS MISSING FALLS BACK TO ENGLISH, NOT TO BLANK");
{
  /* tr() is `TL[LANG][key] || TL.en[key] || ''`. Deleting a key from the
     loaded Spanish table is the same situation as a translation that has not
     been written yet: the office must read the English word rather than a gap
     where a label should be. tests/office-language-parity.test.mjs is what
     stops that gap existing in the shipped files; this is what stops it
     turning into a blank screen if one ever does. */
  const key = "tabDash";
  const keep = TL.es[key];
  delete TL.es[key];
  ok("4a a key missing from Spanish reads in English", tr(key) === TL.en[key], tr(key));
  TL.es[key] = keep;
  ok("4b CANARY: and with the key back, Spanish is Spanish again",
    tr(key) === TL.es[key] && tr(key) !== TL.en[key], tr(key));
}

console.log("\n5. A LANGUAGE WE DO NOT HAVE CHANGES NOTHING");
{
  /* No German file exists. The old code asked `if (!TL[code]) return`, which
     worked only because all three languages were always in TL. Post-split TL
     holds what has been DOWNLOADED, so that same question would now refuse
     Spanish on a page that has not fetched it yet -- which is why i18nUse asks
     I18N_LANGS instead. Both halves of that are checked here. */
  const before = i18n.LANG, loadedBefore = Object.keys(TL).join(",");
  const got = await i18nUse("de");
  ok("5a an unknown language is refused and leaves the office where it was",
    got === before && i18n.LANG === before, got + " / " + i18n.LANG);
  ok("5b and nothing was fetched trying",
    Object.keys(TL).join(",") === loadedBefore, Object.keys(TL).join(","));
  /* The regression the question-swap would have caused: French has not been
     downloaded, and must still be accepted. */
  const fr = await i18nUse("fr");
  ok("5c a real language that is not downloaded yet is still accepted",
    fr === "fr" && !!TL.fr && Object.keys(TL.fr).length > 2000, fr);
  await i18nUse("en");
}

console.log("\n6. WHICH LANGUAGE THE OFFICE STARTS IN");
{
  storage = { ff_lang: "fr" };
  ok("6a the saved choice wins", i18nPreferred() === "fr", i18nPreferred());
  storage = {};
  setNavigatorLanguage("es-MX");
  ok("6b with nothing saved, the browser's own language is used",
    i18nPreferred() === "es", i18nPreferred());
  setNavigatorLanguage("de-DE");
  ok("6c a language we do not have falls back rather than picking nothing",
    I18N_LANGS.includes(i18nPreferred()), i18nPreferred());
  storage = { ff_lang: "klingon" };
  setNavigatorLanguage("en-GB");
  ok("6d a junk saved value does not win over the browser",
    i18nPreferred() === "en", i18nPreferred());
  /* A private window throws on localStorage. The office has to open anyway:
     this is the one line of the module that is wrapped in try/catch, and it
     has never had a test. */
  const good = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error("private window"); } };
  let threw = false, picked = null;
  try { picked = i18nPreferred(); } catch (e) { threw = true; }
  ok("6e a private window does not stop the office opening",
    !threw && I18N_LANGS.includes(picked), threw ? "it threw" : String(picked));
  globalThis.localStorage = good;
}

/* -------------------------------------------------------------------------
   7. A PAGE MUTATION STILL REACHES THE TABLE.

   The mutation harnesses break a copy of dashboard.html and require the
   named check to go red. While the table was inline, renaming a TL key
   erased it from the page outright. After the split, pageWithTable() appends
   the real table back, so a mutation applied only to the page is masked --
   the key is still in the appended English, the grep still finds it, and the
   check passes on a page that no longer uses it. a86's 4a survived exactly
   that way and blocked a deploy on 8 Dec 2026.

   writeMutatedI18n() is the fix: it writes a mutated i18n tree beside the
   mutant. This proves it actually cuts, in both directions -- a harness that
   silently wrote unmutated copies would look identical from outside.
   ------------------------------------------------------------------------- */
{
  const { writeMutatedI18n, I18N_LANGS: LIB_LANGS, pageWithTable } =
    await import("./a27-pricelist-lib.mjs");
  const { mkdtempSync, readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");

  const base = mkdtempSync(join(tmpdir(), "a254-i18n-"));
  const KEY = "attnOffMeansBlind"; // the key a86's 4a renames
  const cut = writeMutatedI18n(join(base, "cut"), (t) => t.split(KEY).join("attnNoneOpen"));
  const kept = writeMutatedI18n(join(base, "kept"), (t) => t);

  ok("7a the loader is written at <dir>.mjs, where I18N_DIR looks for it",
    existsSync(cut + ".mjs"));
  ok("7b every language we have is written, not just English",
    LIB_LANGS.every((c) => existsSync(join(cut, c + ".mjs"))), LIB_LANGS.join(","));

  /* The question the harness actually asks: is the key still findable in what
     pageWithTable() hands the check? A bare page with no inline table, so the
     only place the key could come from is the appended translations. */
  const bare = "/* a page with no TL literal */\n";
  const withCut = pageWithTable(bare, cut);
  const withKept = pageWithTable(bare, kept);
  ok("7c a renamed key is gone from the appended table, so the check can go red",
    !withCut.includes(KEY));
  ok("7d CANARY: the identity transform leaves it there -- so 7c is measuring the cut and not an empty read",
    withKept.includes(KEY));
  ok("7e and the cut really replaced it rather than deleting the table",
    withCut.includes("attnNoneOpen") && withCut.length > bare.length + 1000,
    String(withCut.length));

  /* Reading the repository's own copies is what the bug looked like. */
  ok("7f the mutated tree is not the repository's own directory",
    !cut.split("\\").join("/").endsWith("website/js/i18n"), cut);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
