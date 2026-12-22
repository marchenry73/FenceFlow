// a273 -- THE NEW-JOB WIZARD'S FRAME, "WHO" STEP AND "SEND" STEP SPEAK THE OFFICE'S LANGUAGE.
//
//   node --test tests/a273-office-wizard-frame-who-send-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. a269 translated the wizard's "Fence line & gates" step, but
// everything around it stayed English on a Spanish or French page: the title
// ("New client"), "Step 3 of 7 -- Fence line & gates", Close / Back / Next /
// Finish / "Save and return", the Who step's form and its address check, and
// the Send step's quote panel, status sentence and "Change Who" buttons.
//
// The Who and Send steps now reuse the job sheet's own keys (job*, addr*,
// qStatus*), so both screens describe the same job in the same words. The
// frame is painted by wizPaintFrame, which setLang also calls: re-rendering the
// step body on a language change would throw away whatever had been typed.
//
// WHAT IT CHECKS.
//   1. The frame's static buttons carry a data-t; wizPaintFrame reads per language.
//   2. The Who / Send / frame code has none of the old English literals.
//   3. wizStepSendHtml, run for real in Spanish, has no English left.
//   4. Every key used exists in en/es/fr with the same %s count; new ones are translated.
//   5. setLang repaints the frame; the address "Found" line keeps a typed "$&".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}

const lang = {};
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

// Comments may quote the old English to explain the change; only code counts.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const stripHtmlComments = (src) => src.replace(/<!--[\s\S]*?-->/g, "");
const fn = (head) => region(head, "\n}\n") + "\n}";

const frameMarkup = stripHtmlComments(region('<div class="overlay" id="wizOverlay">', "\n</div></div>\n"));
// The names, the stored step each opens on, and the shown-step count (a722).
const namesSrc = region("const WIZ_STEP_NAMES = ", "\nfunction wizShownStep") + "\n" + fn("function wizShownStep(step){");
const stepConsts = vm.runInNewContext(namesSrc + "\n;({ WIZ_STEP_NAMES, WIZ_STEP_STARTS })");
const paintSrc = code(fn("function wizPaintFrame(){"));
const renderSrc = code(fn("async function wizRenderStep(){"));
const whoSrc = code(fn("function wizStepWhoHtml(){"));
const wireWhoSrc = code(fn("function wizWireWho(){"));
const sendSrc = code(fn("function wizStepSendHtml(){"));
const setLangSrc = code(region("async function setLang(code) {", "function ask({"));

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

test("the frame's buttons carry a data-t, and wizPaintFrame reads in each language", () => {
  assert.match(frameMarkup, /id="wizClose" type="button" data-t="jobCloseBtn">/);
  assert.match(frameMarkup, /id="wizBack" type="button" data-t="wizBackBtn">/);
  // Title and Next change with the job and the step: code writes them, so a
  // data-t there would be repainted over the real label on a language change.
  assert.doesNotMatch(frameMarkup, /id="wizStepTitle"[^>]*data-t=/);
  assert.doesNotMatch(frameMarkup, /id="wizNext"[^>]*data-t=/);
  assert.match(renderSrc, /\bwizPaintFrame\(\);/, "wizRenderStep no longer paints the frame");

  const run = (c, wiz) => {
    const els = { wizStepTitle: { textContent: "" }, wizStepLabel: { textContent: "" }, wizNext: { textContent: "" } };
    const ctx = { tr: trFor(c), $: (id) => els[id], wiz };
    vm.createContext(ctx);
    vm.runInContext(namesSrc + "\n" + paintSrc + "\nwizPaintFrame();", ctx);
    return [els.wizStepTitle.textContent, els.wizStepLabel.textContent, els.wizNext.textContent];
  };
  // Four steps shown since Pricing and Estimate became one Price screen (a711),
  // Who and Build one screen (a722) and Schedule and Send one screen (a728);
  // wiz.step still counts seven, so step 7 is shown as 4.
  assert.deepEqual(run("en", { step: 3, job: {} }), ["New client", "Step 2 of 4 — Fence line & gates", "Next"]);
  assert.deepEqual(run("es", { step: 3, job: {} }), ["Cliente nuevo", "Paso 2 de 4 — Cerca y portones", "Siguiente"]);
  assert.deepEqual(run("fr", { step: 7, job: { customer_name: "Dupont" } }), ["Dupont", "Étape 4 sur 4 — Calendrier et envoi", "Terminer"]);
  assert.equal(run("es", { step: 2, revisit: true, job: {} })[2], "Guardar y volver");
  // Closed wizard: nothing to paint, and no throw (setLang calls it regardless).
  assert.deepEqual(run("en", null), ["", "", ""]);
});

test("the frame, Who and Send code has none of the old English", () => {
  const src = [namesSrc, paintSrc, renderSrc, whoSrc, wireWhoSrc, sendSrc].join("\n");
  const OLD = ["'New client'", "'Step '", "' of 7", "'Save and return'", "'Finish'", "'Next'",
    "'Who'", "'Build'", "'Pricing'", ">Customer name", ">Phone<", ">Email<", ">Property address", "Street, City",
    ">Verify address", ">How they found us", ">Notes<", "Type the address first", "'Checking…'", "'Found: ",
    "Use this exact form", "Address updated", "Could not place it", "Could not check just now",
    "'Approved by '", "the customer'", "'Viewed '", "'Sent '", "'Not sent yet.'", ">Customer quote page",
    "A link for the homeowner", ">Preview it<", ">Mark as sent<", "Everything's set", "Change anything", ">Change "];
  // POSITIVE CONTROL: the old Send step's lines are caught.
  const oldSend = `bits.push('Not sent yet.'); <h2>Customer quote page</h2> type="button">Preview it</button> data-wiz-goto="1">Change \${esc(name)}`;
  assert.deepEqual(OLD.filter((s) => oldSend.includes(s)), ["'Not sent yet.'", ">Customer quote page", ">Preview it<", ">Change "]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("the Send step, rendered for real in Spanish, has no English left", () => {
  const render = (c, job) => new Function("wiz", "zeroQuoteBlockedOn", "runs", "esc", "tr", "quoteLinkFor", "d",
    "WIZ_STEP_NAMES", "WIZ_STEP_STARTS", "dateLocale", fn("function wizStepSendHtml(){") + "\nreturn wizStepSendHtml;")(
    { job }, () => false, [], esc, trFor(c), () => "https://example.invalid/q", (v) => new Date(v),
    stepConsts.WIZ_STEP_NAMES, stepConsts.WIZ_STEP_STARTS,
    () => ({ es: "es-US", fr: "fr-CA" })[c] || "en-US")();
  const es = render("es", { quote_approved_at: "2026-12-01T12:00:00Z", quote_approved_name: "Ana" });
  for (const s of [lang.es.jobSecQuotePage, lang.es.jobPreviewBtn, lang.es.wizMarkSentBtn, lang.es.wizAllSetHead,
    "Cambiar: Cliente", "Cambiar: Precio", "Aprobado por Ana el "]) {
    assert.ok(es.includes(esc(s)), `missing in es: ${s}`);
  }
  for (const s of ["Change ", "Preview it", "Mark as sent", "Approved by", "Everything"]) assert.ok(!es.includes(s), `English in es: ${s}`);
  // Three "Change" buttons: every shown step but Schedule & send itself (a711:
  // one Price step; a722: one Who & build step; a728: the schedule is on this screen).
  assert.equal((es.match(/data-wiz-goto="/g) || []).length, 3);
  assert.ok(es.includes(esc("Cambiar: " + lang.es.wizStepWhoBuild)));
  assert.ok(!es.includes("Cambiar: Envío") && !es.includes("Cambiar: " + lang.es.wizStepScheduleSend));
  assert.ok(render("fr", {}).includes(esc(lang.fr.qStatusNotSent)));
  assert.ok(render("en", { quote_approved_at: "2026-12-01T12:00:00Z" }).includes("Approved by the customer on "));
});

test("every key the wizard frame, Who and Send use exists in en/es/fr with the same %s count", () => {
  const used = new Set([...frameMarkup.matchAll(/\bdata-t="([A-Za-z0-9_]+)"/g)].map((m) => m[1]));
  for (const m of namesSrc.matchAll(/'(wizStep\w+)'/g)) used.add(m[1]);
  for (const src of [paintSrc, whoSrc, wireWhoSrc, sendSrc]) {
    for (const m of src.matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'(wiz\w+Btn)'/g)) used.add(m[1]);
  }
  // Four shown steps since Pricing and Estimate became one Price step (a711),
  // Who and Build one step (a722) and Schedule and Send one step (a728).
  assert.equal([...used].filter((k) => k.startsWith("wizStep") && k !== "wizStepOf").length, 4);
  assert.ok(used.size >= 40, `expected 40+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["wizNewClient", "wizStepOf", "wizStepWhoBuild", "wizStepRuns", "wizStepPrice",
    "wizStepScheduleSend", "wizBackBtn", "wizNextBtn", "wizFinishBtn",
    "wizSaveReturnBtn", "wizAddrFound", "wizAddrUpdated", "wizMarkSentBtn", "wizAllSetHead", "wizAllSetBody",
    "wizChangeStepBtn"];
  for (const key of NEW) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});

test("setLang repaints the frame, and the address check keeps a typed \"$&\"", () => {
  assert.match(setLangSrc, /try \{ wizPaintFrame\(\); \}/, "setLang leaves the wizard frame in the old language");
  // Both address checks put the bold address in with a replacer function.
  const wizLine = wireWhoSrc.match(/el\.innerHTML=(esc\(tr\('wizAddrFound','@@ADDR@@'\)\)\.replace\('@@ADDR@@',[^\n]*?'<\/b>'\))/);
  assert.ok(wizLine, "the wizard's Found line changed shape");
  assert.match(html, /esc\(tr\('addrFound','@@ADDR@@'\)\)\.replace\('@@ADDR@@',\(\)=>/, "the job sheet's Found line lost its replacer");
  const ctx = { esc, tr: trFor("fr"), g: { matched: "12 rue $& Co" }, addr: "x" };
  vm.createContext(ctx);
  const out = vm.runInContext(wizLine[1], ctx);
  assert.equal(out, "Trouvée : <b>12 rue $&amp; Co</b>.");
  // CONTROL: a plain string replacement would have expanded "$&".
  assert.equal(vm.runInContext(wizLine[1].replace("()=>", ""), ctx), "Trouvée : <b>12 rue @@ADDR@@amp; Co</b>.");
});
