// a319 -- Settings' other code-written panels follow a language change.
//
// WHY. Tiers, build templates, the alert switches, the dismissed-reminders
// count and the payment methods' summary line and custom rows are all written
// by code, with no data-t. Opening Settings reloads only the business form and
// the payment boxes; tiers, templates and alerts are drawn by loadAll alone. So
// a language change (from Settings' own picker, or from the top bar on another
// tab followed by opening Settings) left them in the old language until the
// next data reload.
//
// Found on the way: the payment summary read the custom rows out of the boxes
// BEFORE renderOtherMethods had drawn them, so on a first load the office's own
// methods ("Venmo") were missing from "Your customers now see: ...". a38 holds
// that; this file holds the repaint.
//
// WHAT IT CHECKS, with the page's own functions run in a vm:
//   1. repaintSettingsForLang redraws a table only once it has been drawn,
//      fetches nothing, and one failing part stops none of the others;
//   2. the alert grid keeps its scroll position and its "not saved" note
//      (now in the new language), and a note that was empty stays empty;
//   3. the payment summary repaints from the last read, blank when there is
//      none; the custom rows are relabelled in place, every typed value kept;
//   4. it is wired through LANG_REPAINT_TABS, and never redraws an editor.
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
const line = prefix => region(`\n${prefix}`, "\n") + "\n";
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** An element with just what these functions touch. `kids` stands in for
    childElementCount; `q` maps a selector to what querySelector(All) finds. */
function el(init = {}) {
  return {
    textContent: "", innerHTML: "", placeholder: "", value: "", scrollTop: 0, kids: 0, q: {},
    get childElementCount() { return this.kids; },
    querySelectorAll(sel) { return this.q[sel] || []; },
    querySelector(sel) { return (this.q[sel] || [])[0] || null; },
    ...init,
  };
}

function makeCtx() {
  const els = {};
  const calls = [];
  const ctx = {
    LANG: "en", els, calls, errors: [],
    $: id => els[id] || null,
    console: { error: (...a) => ctx.errors.push(a.join(" ")) },
    // A language repaint must not read anything.
    db: new Proxy({}, { get() { throw new Error("a language repaint must not ask the server"); } }),
    renderDismissedReminders: () => calls.push("renderDismissedReminders"),
    renderTiers: () => calls.push("renderTiers"),
    renderTemplates: () => calls.push("renderTemplates"),
    // Like the real one: rebuilds the grid (scrolled to the top) and an empty note.
    renderAlertPrefs: () => {
      calls.push("renderAlertPrefs");
      els.alertPrefsRows.q[".alertgrid"] = [el()];
      els.alertPrefSaveNote = el();
    },
    // Billing's parts and #setNote are a320's; quiet here.
    paintJobPayments() {}, renderProcessor() {}, paymentConnUnread: false, settingsLoadFailShown: null,
  };
  ctx.tr = (k, ...a) => {
    let i = 0;
    return String(DICT[ctx.LANG][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
  };
  vm.createContext(ctx);
  vm.runInContext(
    line("const PAY_INVISIBLE = ") + line("const PAY_OTHER_MAX = ") + line("const PAY_OTHER_NAME_MAX = ") +
    line("const PAY_OTHER_DETAIL_MAX = ") + fn("canonOtherMethods") + fn("canonPaymentMethods") +
    fn("livePaymentMethodNames") + line("let payMethShown = ") + fn("paintPayMethSummary") +
    fn("relabelOtherMethodRows") + fn("repaintSettingsForLang") +
    "this.setShown = v => { payMethShown = v; };",
    ctx);
  return ctx;
}

test("a table is redrawn only once it has been drawn, and nothing is fetched", () => {
  const ctx = makeCtx();
  for (const id of ["tierRows", "sw_tierRows", "tplMineRows", "tplShippedRows", "alertPrefsRows"]) ctx.els[id] = el();
  ctx.repaintSettingsForLang();
  assert.deepEqual(ctx.calls, ["renderDismissedReminders"],
    "nothing drawn yet: an empty table must not be painted over a read still in flight");

  ctx.calls.length = 0;
  ctx.els.tierRows.kids = 2;
  ctx.els.tplShippedRows.kids = 5;
  ctx.els.alertPrefsRows.kids = 2;
  ctx.repaintSettingsForLang();
  assert.deepEqual(ctx.calls, ["renderDismissedReminders", "renderTiers", "renderTemplates", "renderAlertPrefs"]);

  // The setup wizard's copy of the tiers table counts too.
  ctx.calls.length = 0;
  ctx.els.tierRows.kids = 0;
  ctx.els.sw_tierRows.kids = 1;
  ctx.repaintSettingsForLang();
  assert.ok(ctx.calls.includes("renderTiers"));
  assert.deepEqual(ctx.errors, []);
});

test("the alert grid keeps its scroll and its 'not saved' note, in the new language", () => {
  const ctx = makeCtx();
  ctx.els.alertPrefsRows = el({ kids: 2 });
  ctx.els.alertPrefsRows.q[".alertgrid"] = [el({ scrollTop: 340 })];
  ctx.els.alertPrefSaveNote = el({ textContent: DICT.en.alertPrefSaveFailed });
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.alertPrefsRows.querySelector(".alertgrid").scrollTop, 340);
  assert.equal(ctx.els.alertPrefSaveNote.textContent, DICT.es.alertPrefSaveFailed);

  // No failure on screen: none is invented.
  ctx.els.alertPrefSaveNote = el();
  ctx.LANG = "fr";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.alertPrefSaveNote.textContent, "");
});

test("the payment summary repaints from the last read; blank when there is none", () => {
  const ctx = makeCtx();
  ctx.els.payMethSummary = el({ textContent: "SENTINEL" });
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payMethSummary.textContent, "", "no read on record: no claim about what customers see");

  ctx.setShown({ value: { cash: { on: true }, zelle: { on: true, to: "" } }, other: [{ name: "Venmo", detail: "@x" }, { name: "", detail: "" }] });
  ctx.paintPayMethSummary();
  assert.equal(ctx.els.payMethSummary.textContent, ctx.tr("payMethSummaryOn", DICT.en.payMethNameCash + ", Venmo"),
    "a Zelle with no address is not shown to customers, and a nameless row is not a method");
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payMethSummary.textContent, "Sus clientes ven ahora: Efectivo, Venmo.",
    "the office's own method keeps the name it was given");

  ctx.setShown({ value: null, other: null });
  ctx.LANG = "fr";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payMethSummary.textContent, DICT.fr.payMethSummaryNone);
});

test("the custom payment rows are relabelled in place, every typed value kept", () => {
  const ctx = makeCtx();
  const name = el({ value: "  Venmo ", placeholder: DICT.en.payMethOtherNamePh });
  const detail = el({ value: "@half-typ", placeholder: DICT.en.payMethOtherDetailPh });
  const blank = el({ value: "", placeholder: DICT.en.payMethOtherNamePh });
  const del = el({ textContent: DICT.en.payMethOtherRemove });
  ctx.els.pm_other_rows = el({ innerHTML: "ROWS", q: {
    ".pm_other_name": [name, blank], ".pm_other_detail": [detail], "[data-pm-other-del]": [del],
  } });
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.equal(del.textContent, "Quitar");
  assert.equal(detail.placeholder, DICT.es.payMethOtherDetailPh);
  assert.equal(blank.placeholder, DICT.es.payMethOtherNamePh);
  assert.equal(name.value, "  Venmo ", "not trimmed: the box keeps exactly what was typed");
  assert.equal(detail.value, "@half-typ");
  assert.equal(ctx.els.pm_other_rows.innerHTML, "ROWS", "the rows themselves are not rebuilt");
});

test("one part failing stops none of the others, and is reported", () => {
  const ctx = makeCtx();
  ctx.els.tierRows = el({ kids: 1 });
  ctx.els.payMethSummary = el();
  ctx.setShown({ value: { cash: { on: true } }, other: [] });
  vm.runInContext("renderDismissedReminders = () => { throw new Error('planted'); };", ctx);
  ctx.LANG = "es";
  assert.doesNotThrow(() => ctx.repaintSettingsForLang());
  assert.ok(ctx.calls.includes("renderTiers"));
  assert.equal(ctx.els.payMethSummary.textContent, "Sus clientes ven ahora: Efectivo.");
  assert.equal(ctx.errors.filter(e => /repaintSettingsForLang: could not redraw/.test(e)).length, 1);
});

test("wired through LANG_REPAINT_TABS, drawing from memory, never an editor", () => {
  assert.match(html, /const LANG_REPAINT_TABS = \[[^\]]*'settings'[^\]]*\];/);
  assert.match(html, /case 'settings':\s*return \[repaintSettingsForLang\];/);
  const body = strip(fn("repaintSettingsForLang"));
  assert.doesNotMatch(body, /\bdb\.|await |\bload[A-Z]\w*\(|refresh\w*\(/, "a language repaint fetches nothing");
  // The editors: the business form, the payment boxes and the custom rows'
  // values. Redrawing any of them would lose what somebody is typing.
  assert.doesNotMatch(body, /loadSettings|fillPayMethodsForm|renderOtherMethods|renderMailSettings|\.value\s*=/);
  for (const p of ["paintPayMethSummary", "relabelOtherMethodRows"]) {
    assert.doesNotMatch(strip(fn(p)), /\bdb\.|await |\.value\s*=|readOtherMethodsForm/, `${p} must draw from memory`);
  }
  // The summary reads what is STORED, not the boxes (the first-load bug).
  assert.match(strip(fn("fillPayMethodsForm")), /payMethShown = \{ value: pm \?\? null, other: other \?\? null \};/);
  assert.match(strip(region("async function loadPaymentMethods(){", "\n}\n")), /fillPayMethodsForm\(got\.value, got\.other\)/);
  assert.match(strip(region("async function savePaymentMethods(){", "\n}\n")), /fillPayMethodsForm\(back\.value, back\.other\)/);
});
