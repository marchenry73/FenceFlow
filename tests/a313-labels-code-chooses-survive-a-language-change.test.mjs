// a313 -- A LABEL THAT CODE CHOOSES SURVIVES A LANGUAGE CHANGE.
//
//   node --test tests/a313-labels-code-chooses-survive-a-language-change.test.mjs
//
// WHY THIS EXISTS. applyStaticText rewrites every [data-t] element from its
// key. a312 stopped code from FILLING such an element with innerHTML. This is
// the milder half it left: an element whose label code SWAPS with
// textContent kept the markup's key, so a language change put the markup's
// label back over the one code had chosen. The visible cases:
//
//   * "One last step" (signed in, no company yet). The account menu, and so
//     the language picker, is reachable there. A language change turned the
//     title, sentence and button into "Sign in" over the company form.
//   * The crew member sheet. A language change put "Crew Member" over the
//     name of the person being edited.
//   * Settings > Payment methods. At the cap, "Add another" came back on a
//     disabled button that had been saying why it was disabled.
//   * Settings > Logo. "The logo file is missing" reverted to "No logo";
//     and after that message, removing the logo left "missing" on screen.
//   * "Saving…" on Mark contacted, and the dialog titles ("Edit item").
//
// The fix is setT(el, key, ...args): the key (and its %s values, as
// data-t-args) moves with the text, and applyStaticText rewrites the CURRENT
// label. setUntranslated(el, text) drops the key for text that isn't one.
//
// WHAT IT CHECKS.
//   1. Page-wide: no element with a data-t gets its label from
//      `.textContent =` (directly or through a local) or msg(). Two copy-link
//      buttons that flash "Copied" for 1.4 s are allowed: their restore reads
//      tr() at that moment, so the worst case is the idle label a moment early.
//   2. setT / setUntranslated / applyStaticText, run for real: values carried
//      through es and fr, a name left alone, a bad data-t-args ignored.
//   3. setAuthMode('company'), run for real, then a language change: the
//      panel still says "One last step" in the new language, email included.
//   4. The converted call sites read the way the fix needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const DICT = {};
for (const lang of ["en", "es", "fr"]) {
  DICT[lang] = (await import(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url))).default;
}

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = name => region(`\nfunction ${name}(`, "\n}\n") + "\n}\n";
const trFor = lang => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};
const fill = (s, ...a) => { let i = 0; return s.replace(/%s/g, () => String(a[i++])); };

/* ---------- 1. the page-wide rule ---------- */
const FLASH_ONLY = new Set(["q_copy", "q_reapproval_resend"]);

test("no element with a data-t gets its label from textContent or msg()", () => {
  const tagged = new Map();
  for (const m of html.matchAll(/<([a-z][\w-]*)\b[^>]*>/gi)) {
    if (/^(input|textarea)$/i.test(m[1])) continue;   // data-t there is a placeholder
    const id = m[0].match(/\sid="([\w-]+)"/), t = m[0].match(/\sdata-t="([\w-]+)"/);
    if (id && t) tagged.set(id[1], t[1]);
  }
  assert.ok(tagged.size > 50, "the markup scan found the page's tagged elements");
  const bad = [];
  for (const id of tagged.keys()) {
    if (FLASH_ONLY.has(id)) continue;
    const q = `\\$\\(\\s*['"]${id}['"]\\s*\\)`;
    const direct = new RegExp(`${q}\\.(?:textContent|innerText)\\s*=(?!=)`).test(html)
      || new RegExp(`\\bmsg\\(\\s*['"]${id}['"]`).test(html);
    // A local holding the element, written within the same stretch of code.
    const viaLocal = [...html.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*${q}\\s*[;,)]`, "g"))]
      .some(m => new RegExp(`\\b${m[1]}\\.(?:textContent|innerText)\\s*=(?!=)`).test(html.slice(m.index, m.index + 3000)));
    if (direct || viaLocal) bad.push(`#${id} (data-t="${tagged.get(id)}")`);
  }
  assert.deepEqual(bad, [],
    "a language change rewrites every [data-t] from its key; write these with setT (or setUntranslated): "
    + bad.join(", "));
});

test("the flash-only exceptions still restore from tr() at that moment", () => {
  for (const id of FLASH_ONLY) {
    assert.match(html, new RegExp(`setTimeout\\(\\(\\)=>\\{ \\$\\('${id}'\\)\\.textContent = tr\\('\\w+'\\); \\}, 1400\\)`),
      `#${id} is allowed only as a short flash restored through tr()`);
  }
});

/* ---------- 2. the helpers, run for real ---------- */
function mkEl(tag = "SPAN") {
  const attrs = new Map();
  return {
    tagName: tag, textContent: "", placeholder: "", style: {}, parentElement: { style: {} },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: k => attrs.delete(k),
    hasAttribute: k => attrs.has(k),
    attrs,
  };
}
function harness(extraSrc = "") {
  const els = {};
  const ctx = {
    console, JSON, Array, String,
    LANG: "en", tr: trFor("en"),
    $: id => (els[id] ||= mkEl()),
    fillWhenPresets: () => {}, fillReferralOptions: () => {}, paintGoogleRow: () => {},
    document: {
      documentElement: {},
      querySelectorAll: sel => (sel === "[data-t]"
        ? Object.values(els).filter(e => e.hasAttribute("data-t")) : []),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(fn("setT") + fn("setUntranslated") + fn("tArgsOf") + fn("applyStaticText") + extraSrc, ctx);
  // Only the elements the test touched are on the page: everything else
  // applyStaticText looks up by id is absent, like a page without it.
  const realDollar = ctx.$;
  ctx.page = new Set();
  ctx.$ = id => (ctx.page.has(id) ? realDollar(id) : null);
  const setLang = l => { ctx.LANG = l; ctx.tr = trFor(l); vm.runInContext("applyStaticText()", ctx); };
  const el = id => { ctx.page.add(id); return realDollar(id); };
  return { ctx, els, el, setLang };
}

test("setT carries the key and its values through a language change", () => {
  const h = harness();
  const add = h.el("pm_other_add");
  add.setAttribute("data-t", "payMethOtherAdd");
  h.ctx.setT(add, "payMethOtherFull", 5);
  assert.equal(add.textContent, fill(DICT.en.payMethOtherFull, 5));
  h.setLang("es");
  assert.equal(add.textContent, fill(DICT.es.payMethOtherFull, 5), "es keeps the full-up label, count included");
  h.setLang("fr");
  assert.equal(add.textContent, fill(DICT.fr.payMethOtherFull, 5));
  // Back to a value-less key: the old values must not leak into it.
  h.ctx.setT(add, "payMethOtherAdd");
  assert.equal(add.getAttribute("data-t-args"), null);
  h.setLang("en");
  assert.equal(add.textContent, DICT.en.payMethOtherAdd);
});

test("setUntranslated leaves a name alone; setT puts the key back", () => {
  const h = harness();
  const title = h.el("empTitle");
  title.setAttribute("data-t", "empTitleFallback");
  h.ctx.setUntranslated(title, "Juan García");
  h.setLang("fr");
  assert.equal(title.textContent, "Juan García", "a language change wrote a label over the person's name");
  h.ctx.setT(title, "empNewTitle");
  h.setLang("es");
  assert.equal(title.textContent, DICT.es.empNewTitle);
});

test("a hand-edited or broken data-t-args is ignored, not thrown", () => {
  const h = harness();
  const e = h.el("x");
  e.setAttribute("data-t", "empNewTitle");
  e.setAttribute("data-t-args", "{not json");
  assert.doesNotThrow(() => h.setLang("es"));
  assert.equal(e.textContent, DICT.es.empNewTitle);
  e.setAttribute("data-t-args", '{"a":1}');
  assert.doesNotThrow(() => h.setLang("fr"));
  assert.equal(e.textContent, DICT.fr.empNewTitle);
});

test("setT on a missing element does nothing", () => {
  const h = harness();
  assert.doesNotThrow(() => { h.ctx.setT(null, "empNewTitle"); h.ctx.setUntranslated(null, "x"); });
});

/* ---------- 3. "One last step" through a language change ---------- */
test("the company step keeps its title, sentence and button through es and fr", () => {
  const ids = ["booting", "auth", "app", "signupFields", "loginFields", "authTitle", "authSub",
    "signIn", "authToggle", "forgotLink", "password", "authSignOut", "setupCodeField"];
  const h = harness("\nlet authMode='signin';\nlet signedInEmail='owner@example.com';\n" + fn("setAuthMode"));
  ids.forEach(id => h.el(id));
  // The markup's keys, as the page starts.
  h.els.authTitle.setAttribute("data-t", "authTitleSignin");
  h.els.authSub.setAttribute("data-t", "authSubSignin");
  h.els.signIn.setAttribute("data-t", "authSignInBtn");
  h.els.authToggle.setAttribute("data-t", "authToggleSignup");
  vm.runInContext("setAuthMode('company')", h.ctx);
  assert.equal(h.els.authTitle.textContent, DICT.en.authTitleCompany);
  assert.equal(h.els.authToggle.style.display, "none", "nothing to toggle to from the company step");
  for (const lang of ["es", "fr"]) {
    h.setLang(lang);
    assert.equal(h.els.authTitle.textContent, DICT[lang].authTitleCompany, `${lang} title`);
    assert.equal(h.els.authSub.textContent, fill(DICT[lang].authSubCompany, "owner@example.com"), `${lang} sentence`);
    assert.equal(h.els.signIn.textContent, DICT[lang].authBtnCompany, `${lang} button`);
  }
  // And sign-up mode the same way.
  vm.runInContext("setAuthMode('signup')", h.ctx);
  h.setLang("en");
  assert.equal(h.els.authTitle.textContent, DICT.en.authTitleSignup);
  assert.equal(h.els.authToggle.textContent, DICT.en.authToggleSignin);
});

/* ---------- 4. the call sites ---------- */
test("the converted call sites write through setT / setUntranslated", () => {
  const showEmp = region("\nasync function showEmp(", "\n}\n");
  assert.match(showEmp, /if \(openEmp\?\.name\) setUntranslated\(\$\('empTitle'\), openEmp\.name\);/);
  assert.match(showEmp, /else setT\(\$\('empTitle'\), openEmp \? 'empTitleFallback' : 'empNewTitle'\);/);
  const readouts = fn("paintJobReadouts");
  assert.match(readouts, /setUntranslated\(\$\('jobTitle'\), openJob\.customer_name\)/);
  const others = fn("renderOtherMethods");
  assert.match(others, /setT\(add, 'payMethOtherFull', PAY_OTHER_MAX\)/);
  const logo = region("\nasync function renderCompanyLogo(", "\n}\n");
  assert.match(logo, /setT\(none, 'settingsLogoNone'\)/, "removing the logo puts \"No logo\" back");
  assert.match(logo, /setT\(none, 'settingsLogoMissing'\)/);
  // The non-owner note is two sentences: the rule (a static data-t span) and
  // who you are signed in as (code-written, with its values carried).
  assert.match(html, /<p id="s_logoOwnerNote"[^>]*><span data-t="settingsLogoOwnerOnly">[^<]*<\/span> <span id="s_logoWhoYouAre"><\/span><\/p>/);
  assert.match(logo, /setT\(\$\('s_logoWhoYouAre'\), 'settingsLogoWhoYouAre', user\?\.email \|\| '\?', profile\.role \|\| '\?'\)/);
  const contacted = region("\nasync function markContactedNow(", "\n}\n");
  assert.match(contacted, /setT\(btn, 'contactSavingBtn'\)/);
  assert.match(contacted, /setT\(btn, 'jobMarkContactedBtn'\)/);
  for (const [id, a, b] of [
    ["catItemDialogTitle", "ciEditTitle", "ciNewTitle"],
    ["supDialogTitle", "supEditTitle", "supNewTitle"],
    ["tierDialogTitle", "tierDialogTitleEdit", "tierDialogTitleNew"],
  ]) {
    assert.match(html, new RegExp(`setT\\(\\$\\('${id}'\\), existing \\? '${a}' : '${b}'\\)`), id);
  }
});

test("every key the call sites name exists in all three languages", () => {
  const keys = new Set();
  for (const m of html.matchAll(/\bsetT\((.*)$/gm)) {
    // Drop the element lookup; every other quoted word on the line is a key.
    const rest = m[1].replace(/\$\('[\w-]+'\)/g, "");
    for (const k of rest.matchAll(/'([A-Za-z0-9_]+)'/g)) keys.add(k[1]);
  }
  assert.ok(keys.size > 15, "found the setT call sites");
  for (const lang of ["en", "es", "fr"]) {
    const missing = [...keys].filter(k => DICT[lang][k] == null);
    assert.deepEqual(missing, [], `${lang} is missing ${missing.join(", ")}`);
  }
});
