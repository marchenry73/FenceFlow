// a320 -- Settings' Billing panels and a failed load's note follow a language change.
//
// WHY. Pass 76 (a319) made tiers, templates, alerts and the payment summary
// repaint when the language changes with Settings open. Billing was left out:
//   - the payment requests list (loadJobPayments wrote #payRows and
//     #payReadNote straight from its read), so kind words ("Deposit"),
//     Paid / Waiting chips, dates and the "could not read" note stayed in the
//     old language while Settings stayed on screen;
//   - the card processor choices (renderProcessor), same;
//   - a failed load's #setNote sentence (stored translated).
//
// WHAT IT CHECKS, with the page's own functions run in a vm:
//   1. paintJobPayments draws from the last read, nothing before one, and the
//      unread note follows the language without a second read;
//   2. the processor panel repaints once drawn, keeps a click's error line,
//      and is left alone while a choose/connect is in flight;
//   3. #setNote's failure sentence repaints only while it is still the one on
//      screen (the read-only note has its own element since pass 78, a321);
//   4. the wiring: loadJobPayments stores then paints, loadSettings records
//      and clears the failure, nothing in the repaint fetches.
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
const asyncFn = name => region(`\nasync function ${name}(`, "\n}\n") + "\n}\n";
const line = prefix => region(`\n${prefix}`, "\n") + "\n";
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

function el(init = {}) {
  return {
    textContent: "", innerHTML: "", className: "", kids: 0, q: {}, style: {},
    get childElementCount() { return this.kids; },
    querySelectorAll(sel) { return this.q[sel] || []; },
    querySelector(sel) { return (this.q[sel] || [])[0] || null; },
    ...init,
  };
}

function makeCtx() {
  const els = {};
  const ctx = {
    LANG: "en", els, errors: [],
    profile: { role: "OWNER" },
    $: id => els[id] || null,
    console: { error: (...a) => ctx.errors.push(a.join(" ")) },
    db: new Proxy({}, { get() { throw new Error("a language repaint must not ask the server"); } }),
    esc: s => (s == null ? "" : String(s)),
    money: n => "$" + Number(n).toFixed(2),
    stateChip: (kind, text) => `[${kind}:${text}]`,
    d: s => new Date(s),
    dateLocale: () => ({ en: "en-US", es: "es-US", fr: "fr-CA" })[ctx.LANG],
    jobBySync: id => ({ j1: { customer_name: "Halloran" } })[id] || null,
    msg: (id, text, kind) => { const e = els[id]; if (e) { e.textContent = text; e.className = "msg " + (kind || "info"); } },
    // The rest of the Settings repaint is a319's; quiet here.
    renderDismissedReminders() {}, paintPayMethSummary() {}, relabelOtherMethodRows() {},
    renderTiers() {}, renderTemplates() {}, renderAlertPrefs() {},
  };
  ctx.tr = (k, ...a) => {
    let i = 0;
    return String(DICT[ctx.LANG][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
  };
  vm.createContext(ctx);
  vm.runInContext(
    line("let paymentConn=") + line("let paymentConnUnread") + region("\nconst PROCESSORS = [", "];") + "];\n" + fn("renderProcessor") +
    line("let jobPaymentsShown = ") + fn("paintJobPayments") +
    line("let settingsLoadFailShown = ") + fn("repaintSettingsForLang") +
    "this.set = (k, v) => { if (k === 'pay') jobPaymentsShown = v; else if (k === 'conn') paymentConn = v; else settingsLoadFailShown = v; };" +
    "this.get = () => settingsLoadFailShown;",
    ctx);
  return ctx;
}

function payEls(ctx) {
  ctx.els.payRows = el();
  ctx.els.payEmpty = el();
  ctx.els.payReadNote = el();
}

test("the payment list repaints from its last read, and nothing before one", () => {
  const ctx = makeCtx();
  payEls(ctx);
  ctx.els.payRows.innerHTML = "SENTINEL";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payRows.innerHTML, "SENTINEL", "never read: an empty list must not be painted over a read in flight");

  ctx.set("pay", { rows: [
    { job_sync_id: "j1", kind: "deposit", amount_cents: 25000, status: "paid", created_at: "2026-12-01T15:00:00Z" },
    { job_sync_id: "gone", kind: "mystery", amount_cents: 1000, status: "open", created_at: "2026-12-02T15:00:00Z" },
  ], error: false });
  ctx.paintJobPayments();
  const en = ctx.els.payRows.innerHTML;
  assert.match(en, new RegExp(`<td>${DICT.en.jobHdrStepDeposit}</td>`));
  assert.match(en, new RegExp(`\\[ready:${DICT.en.billPaidWord}\\]`));
  assert.match(en, /Halloran/);
  assert.equal(ctx.els.payEmpty.style.display, "none");

  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  const es = ctx.els.payRows.innerHTML;
  assert.match(es, new RegExp(`<td>${DICT.es.jobHdrStepDeposit}</td>`));
  assert.match(es, new RegExp(`\\[ready:${DICT.es.billPaidWord}\\]`));
  assert.match(es, new RegExp(`\\[waiting:${DICT.es.billWaitingWord}\\]`));
  assert.match(es, new RegExp(`<td>${DICT.es.payKindOther}</td>`), "an unknown kind reads 'other' in the new language");
  assert.match(es, /\$250\.00/, "the amounts are the same read's");
  assert.notEqual(es, en);
  assert.deepEqual(ctx.errors, []);
});

test("a refused read keeps saying so, in the new language, with no cheerful empty state", () => {
  const ctx = makeCtx();
  payEls(ctx);
  ctx.set("pay", { rows: [], error: true });
  ctx.paintJobPayments();
  assert.equal(ctx.els.payReadNote.textContent, DICT.en.billPayUnreadMsg);
  ctx.LANG = "fr";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payReadNote.textContent, DICT.fr.billPayUnreadMsg);
  assert.equal(ctx.els.payReadNote.className, "msg err");
  assert.equal(ctx.els.payEmpty.style.display, "none", "'No payment requests yet' is not claimed from a failed read");

  // An empty list that WAS read says so (via #payEmpty's own data-t).
  ctx.set("pay", { rows: [], error: false });
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.payEmpty.style.display, "block");
  assert.equal(ctx.els.payReadNote.textContent, "");
});

test("the processor panel repaints once drawn, keeps a click's error, and waits out a click in flight", () => {
  const ctx = makeCtx();
  ctx.els.processorBox = el();
  ctx.els.processorChoices = el();
  ctx.els.processorMsg = el({ className: "msg" });
  ctx.set("conn", { processor: "stripe", connected: true, display_name: "Acme" });

  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.processorChoices.innerHTML, "", "never drawn: left alone");

  ctx.els.processorChoices.kids = 2;
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.ok(ctx.els.processorChoices.innerHTML.includes(DICT.es.billProcStripeBlurb));
  assert.ok(ctx.els.processorChoices.innerHTML.includes(DICT.es.billProcConnectedWord));
  assert.equal(ctx.els.processorMsg.textContent, ctx.tr("billConnectedMsg", "Acme"));

  // A failed choose_payment_processor: the server's own words stay.
  ctx.els.processorMsg.textContent = "permission denied";
  ctx.els.processorMsg.className = "msg err";
  ctx.LANG = "fr";
  ctx.repaintSettingsForLang();
  assert.ok(ctx.els.processorChoices.innerHTML.includes(DICT.fr.billProcStripeBlurb), "the choices still repaint");
  assert.equal(ctx.els.processorMsg.textContent, "permission denied");
  assert.equal(ctx.els.processorMsg.className, "msg err");

  // "Opening Square…" in flight: nothing is rebuilt under the click.
  ctx.els.processorChoices.innerHTML = "IN FLIGHT";
  ctx.els.processorMsg.className = "msg working";
  ctx.LANG = "en";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.processorChoices.innerHTML, "IN FLIGHT");

  // Not the owner: the one-line explanation follows the language too.
  ctx.profile.role = "MANAGER";
  ctx.els.processorMsg.className = "msg";
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.ok(ctx.els.processorChoices.innerHTML.includes(ctx.tr("billProcThroughMsg", "Stripe")));
  assert.deepEqual(ctx.errors, []);
});

test("a failed load's sentence repaints only while it is still the one on screen", () => {
  const ctx = makeCtx();
  ctx.els.setNote = el({ textContent: DICT.en.settingsLoadFailed, className: "msg err" });
  ctx.set("fail", DICT.en.settingsLoadFailed);
  ctx.LANG = "es";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.setNote.textContent, DICT.es.settingsLoadFailed);
  ctx.LANG = "fr";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.setNote.textContent, DICT.fr.settingsLoadFailed, "and again: the stored copy follows");
  assert.equal(ctx.get(), DICT.fr.settingsLoadFailed);

  // Something else has since been written there: it is not overwritten.
  ctx.els.setNote.textContent = "Something else";
  ctx.LANG = "en";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.setNote.textContent, "Something else");

  // No failure recorded: an empty note stays empty.
  ctx.set("fail", null);
  ctx.els.setNote.textContent = "";
  ctx.repaintSettingsForLang();
  assert.equal(ctx.els.setNote.textContent, "");
});

test("wiring: the loader stores then paints, loadSettings records and clears, nothing fetches", () => {
  assert.match(strip(asyncFn("loadJobPayments")),
    /jobPaymentsShown = \{ rows: error \? \[\] : \(data\|\|\[\]\), error: !!error \};\s*paintJobPayments\(\);\s*\}/);
  const load = strip(asyncFn("loadSettings"));
  assert.match(load, /if\(note\) note\.textContent='';\s*settingsLoadFailShown = null;/, "a good load forgets the failure");
  assert.match(load, /note\.textContent = tr\('settingsLoadFailed'\);[\s\S]{0,80}settingsLoadFailShown = note\.textContent;/);
  const body = strip(fn("repaintSettingsForLang"));
  assert.doesNotMatch(body, /\bdb\.|await |\bload[A-Z]\w*\(/, "a language repaint fetches nothing");
  assert.match(body, /paintJobPayments,/);
  assert.match(body, /renderProcessor\(\)/);
  assert.doesNotMatch(strip(fn("paintJobPayments")), /\bdb\.|await /, "the painter draws from memory");
});
