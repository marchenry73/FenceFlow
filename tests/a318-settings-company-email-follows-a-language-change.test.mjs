// a318 -- Settings > Company email follows a language change, from memory.
//
// WHY. Settings has its own language picker, so a language change made with
// Settings on screen is the ordinary case. But every line of the Company
// email panel is written by code with no data-t: the mailboxes and their
// buttons, "Up to N mailboxes", FenceFlowApp mail's line, the "N of M emails
// left today" allowance, the labels list and the templates list. A language
// change rewrote the headings around them and left all of these in the old
// language until Settings was opened again.
//
// WHAT IT CHECKS, with the page's own functions run in a vm:
//   1. the allowance keeps its last figures and paintMailAllowance rewrites
//      the sentence in the new language; a failed read leaves it blank;
//   2. the labels and templates lists keep their last read (or its raw
//      error, translated at paint time) and repaint from it; before any
//      read, a paint draws nothing (no false "No labels yet");
//   3. repaintMailSettingsForLang runs only with Settings shown and mail on,
//      fetches nothing, skips the accounts before their first paint, never
//      rebuilds the accounts while a Replace/Display form is open, and one
//      failing part stops none of the others;
//   4. setLang calls it, guarded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { mailErrorParts } from "../website/js/lib/mail-render.mjs";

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
const fn = (name, prefix = "function") => region(`\n${prefix} ${name}(`, "\n}\n") + "\n}\n";
const letLine = name => region(`\nlet ${name} =`, ";\n") + ";\n";
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

function el() {
  return {
    textContent: "", innerHTML: "", value: "", style: { display: "" }, options: [],
    inline: [],
    querySelectorAll(sel) { return sel === ".ms-inline" ? this.inline : []; },
    querySelector() { return null; },
  };
}

function makeCtx() {
  const els = {};
  const ctx = {
    LANG: "en",
    els,
    $: id => (els[id] ||= el()),
    esc,
    cleanLine: s => String(s ?? "").trim(),
    console: { error: (...a) => ctx.errors.push(a.join(" ")) },
    errors: [],
    TEMPLATE_VARS: ["customer_name", "job_address"],
    canUseMail: true,
    shownTab: "settings",
    reads: 0,
    mailStatus: null, mailStatusAt: 0, mailStatusFail: null,
    mailErrorParts,
    mailBarDismissed: () => false,
    ZOHO_REGION_LABELS: { us: "zoho.com" },
    stateChip: (k, t) => `<chip>${t}</chip>`,
    addressLabel: a => a.address,
    dateLocale: () => "en-US",
    MAIL_ERROR_KEYS: {}, TL: { en: {} },
  };
  ctx.tr = (k, ...a) => {
    let i = 0;
    return String(DICT[ctx.LANG][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
  };
  // The real plainError translates; this stand-in does too, so a test can
  // tell a message translated at read time from one translated at paint time.
  ctx.plainError = m => `[${ctx.LANG}] ${m}`;
  vm.createContext(ctx);
  vm.runInContext(
    letLine("mailAllowanceLast") + fn("refreshMailAllowance", "async function") + fn("paintMailAllowance") +
    "let mailLabels = [];\n" + letLine("mailLabelsLoaded") + letLine("mailLabelsErr") +
    fn("loadMailLabels", "async function") + fn("paintMailLabels") +
    letLine("mailTplRows") + letLine("mailTplErr") +
    fn("loadTemplateSettings", "async function") + fn("paintTemplateList") +
    letLine("mailSettingsPainted") + fn("renderMailSettings") + fn("updateMsProvider") +
    fn("msAccountHtml") + fn("mailFenceflowHtml") + fn("repaintMailSettingsForLang") +
    fn("mailErrorText") + fn("loadMailStatus", "async function") + fn("mailStatusErrText") +
    fn("renderMailNoAccount"),
    ctx);
  return ctx;
}

function dbAnswering(answer) {
  const q = {
    select() { return q; },
    order() { return Promise.resolve(answer); },
  };
  return {
    rpc: async () => answer,
    from: () => q,
  };
}

test("the allowance sentence repaints from its last figures", async () => {
  const ctx = makeCtx();
  ctx.db = dbAnswering({ data: { day_cap: 100, hour_cap: 20, resend_day: 10, resend_hour: 19 }, error: null });
  await ctx.refreshMailAllowance();
  assert.equal(ctx.els.mailAllowance.textContent, ctx.tr("mailAllowanceHour", 90, 100, 1));
  ctx.LANG = "es";
  ctx.db = { rpc: () => { throw new Error("a repaint must not ask the server"); } };
  ctx.paintMailAllowance();
  assert.equal(ctx.els.mailAllowance.textContent, "Quedan 90 de 100 correos hoy — pero solo 1 más esta hora.");

  // A failed read leaves the line blank, and a repaint doesn't bring the old figures back.
  ctx.db = dbAnswering({ data: null, error: { message: "boom" } });
  await ctx.refreshMailAllowance();
  assert.equal(ctx.els.mailAllowance.textContent, "");
  ctx.paintMailAllowance();
  assert.equal(ctx.els.mailAllowance.textContent, "");
});

test("the labels list repaints from memory, and draws nothing before its first read", async () => {
  const ctx = makeCtx();
  ctx.els.mlb_list = el();
  ctx.els.mlb_list.innerHTML = "SENTINEL";
  ctx.paintMailLabels();
  assert.equal(ctx.els.mlb_list.innerHTML, "SENTINEL", "no read yet: must not claim there are no labels");

  ctx.db = dbAnswering({ data: [{ id: "l1", name: "Permits" }], error: null });
  await ctx.loadMailLabels();
  assert.match(ctx.els.mlb_list.innerHTML, /Permits/);
  assert.match(ctx.els.mlb_list.innerHTML, /title="Delete"/);
  ctx.LANG = "fr";
  ctx.paintMailLabels();
  assert.match(ctx.els.mlb_list.innerHTML, new RegExp(`title="${esc(DICT.fr.setLblDelete)}"`));

  ctx.LANG = "en";
  ctx.db = dbAnswering({ data: [], error: null });
  await ctx.loadMailLabels();
  ctx.LANG = "es";
  ctx.paintMailLabels();
  assert.match(ctx.els.mlb_list.innerHTML, /Todavía no hay etiquetas\./);

  // An error is kept raw and translated when it is drawn, so it follows too.
  ctx.LANG = "en";
  ctx.db = dbAnswering({ data: null, error: { message: "Failed to fetch" } });
  await ctx.loadMailLabels();
  assert.match(ctx.els.mlb_list.innerHTML, /\[en\] Failed to fetch/);
  ctx.LANG = "es";
  ctx.paintMailLabels();
  assert.match(ctx.els.mlb_list.innerHTML, /\[es\] Failed to fetch/);
});

test("the templates list and its {{variables}} line repaint from memory", async () => {
  const ctx = makeCtx();
  ctx.els.mtp_list = el();
  ctx.els.mtp_list.innerHTML = "SENTINEL";
  ctx.paintTemplateList();
  assert.equal(ctx.els.mtp_list.innerHTML, "SENTINEL");

  ctx.db = dbAnswering({ data: [], error: null });
  await ctx.loadTemplateSettings();
  assert.match(ctx.els.mtp_list.innerHTML, new RegExp(DICT.en.setTplNone.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  ctx.LANG = "es";
  ctx.paintTemplateList();
  assert.ok(ctx.els.mtp_list.innerHTML.includes(esc(DICT.es.setTplNone)));
  assert.equal(ctx.els.mtp_vars.textContent, ctx.tr("setTplVars", "{{customer_name}}  {{job_address}}"));

  ctx.db = dbAnswering({ data: null, error: { message: "" } });
  await ctx.loadTemplateSettings();
  assert.match(ctx.els.mtp_list.innerHTML, /ms-err/, "an error with no message is still an error, not an empty list");
});

test("repaintMailSettingsForLang: only on Settings, no fetch, never under an open form", async () => {
  const ctx = makeCtx();
  ctx.db = dbAnswering({ data: [{ id: "l1", name: "Permits" }], error: null });
  await ctx.loadMailLabels();
  ctx.mailStatus = { can_manage: true, max_accounts: 3, accounts: [], providers: {}, fenceflow: null };
  ctx.db = new Proxy({}, { get() { throw new Error("a language repaint must not read anything"); } });

  // Before the accounts were ever drawn: left alone (a status read may be in flight).
  ctx.els.ms_accounts = el();
  ctx.els.ms_accounts.innerHTML = "LOADING";
  ctx.LANG = "es";
  ctx.repaintMailSettingsForLang();
  assert.equal(ctx.els.ms_accounts.innerHTML, "LOADING");
  assert.match(ctx.els.mlb_list.innerHTML, /title="Eliminar"/, "the labels still repaint");

  ctx.LANG = "en";
  ctx.renderMailSettings();
  assert.match(ctx.els.ms_accounts.innerHTML, new RegExp(DICT.en.setMailNoneOwner));
  ctx.LANG = "es";
  ctx.repaintMailSettingsForLang();
  assert.ok(ctx.els.ms_accounts.innerHTML.includes(esc(DICT.es.setMailNoneOwner)));
  assert.equal(ctx.els.ms_full.textContent, ctx.tr("setMailFull", 3));

  // An account's inline form is open: the list (and what's typed in it) stays.
  ctx.els.ms_accounts.innerHTML = "TYPING";
  ctx.els.ms_accounts.inline = [{ style: { display: "none" } }, { style: { display: "" } }];
  ctx.LANG = "fr";
  ctx.repaintMailSettingsForLang();
  assert.equal(ctx.els.ms_accounts.innerHTML, "TYPING");
  assert.equal(ctx.els.ms_full.textContent, ctx.tr("setMailFull", 3), "the rest of the panel still repaints");

  // Off Settings, or without mail: nothing at all.
  for (const [tab, mail] of [["jobs", true], ["settings", false]]) {
    ctx.shownTab = tab; ctx.canUseMail = mail;
    ctx.els.mlb_list.innerHTML = "UNTOUCHED";
    ctx.repaintMailSettingsForLang();
    assert.equal(ctx.els.mlb_list.innerHTML, "UNTOUCHED", `${tab}/${mail}`);
  }

  // One part failing stops none of the others.
  ctx.shownTab = "settings"; ctx.canUseMail = true;
  ctx.els.ms_accounts.inline = [];
  vm.runInContext("renderMailSettings = () => { throw new Error('planted'); };", ctx);
  ctx.LANG = "es";
  ctx.repaintMailSettingsForLang();
  assert.match(ctx.els.mlb_list.innerHTML, /title="Eliminar"/);
  // The mail section logs nothing (it handles the app password), so the
  // failure is swallowed silently rather than reported.
  assert.deepEqual(ctx.errors, []);
});

test("a failed status read is kept raw: Settings and the Email tab's bar repaint it in the new language", async () => {
  const ctx = makeCtx();
  let answer = { status: 0, body: {} };
  ctx.mailFn = async () => answer;

  // Before any read: the generic sentence, as before.
  assert.equal(ctx.mailStatusErrText(), DICT.en.mailErrServer);

  // The network failed while the office was in English.
  assert.equal(await ctx.loadMailStatus(true), null);
  ctx.renderMailSettings();
  ctx.renderMailNoAccount();
  assert.ok(ctx.els.ms_accounts.innerHTML.includes(esc(DICT.en.mailErrNetwork)));
  assert.equal(ctx.els.mailNoAccountText.textContent, DICT.en.mailErrNetwork);

  // A language change, with no new read: both say it in Spanish.
  ctx.mailFn = async () => { throw new Error("a language repaint must not ask the server"); };
  ctx.LANG = "es";
  ctx.repaintMailSettingsForLang();
  ctx.renderMailNoAccount();
  assert.ok(ctx.els.ms_accounts.innerHTML.includes(esc(DICT.es.mailErrNetwork)));
  assert.equal(ctx.els.mailNoAccountText.textContent, DICT.es.mailErrNetwork);
  assert.equal(ctx.els.mailNoAccount.style.display, "", "the error bar is never dismissible");

  // A server code with its own detail: the code's words follow the language,
  // the server's detail rides along unchanged.
  ctx.LANG = "en";
  answer = { status: 500, body: { error_code: "nope_unknown", detail: "imap down" } };
  ctx.mailFn = async () => answer;
  await ctx.loadMailStatus(true);
  ctx.LANG = "fr";
  assert.equal(ctx.mailStatusErrText(), DICT.fr.mailErrServer + " " + ctx.tr("mailServerSaid", "imap down"));

  // A good read clears the failure.
  answer = { status: 200, body: { accounts: [], can_manage: false } };
  await ctx.loadMailStatus(true);
  assert.equal(ctx.mailStatusFail, null);
  assert.equal(ctx.mailStatusErrText(), DICT.fr.mailErrServer);
});

test("no painter reads a stored, already-translated status error", () => {
  assert.doesNotMatch(html, /\bmailStatusErr\b(?!Text)/, "the old pre-translated mailStatusErr is gone");
  assert.doesNotMatch(strip(fn("loadMailStatus", "async function")), /mailErrorText\(|tr\(/,
    "the loader stores the raw answer and translates nothing");
  for (const p of ["renderMailNoAccount", "renderMailSettings"]) {
    assert.match(strip(fn(p)), /mailStatusErrText\(\)/, `${p} translates the failure when it draws`);
  }
});

test("setLang calls it, guarded, and the repaint itself fetches nothing", () => {
  const setLang = fn("setLang", "async function");
  assert.match(setLang, /try \{ repaintMailSettingsForLang\(\); \}\s*catch \(e\)/);
  const body = strip(fn("repaintMailSettingsForLang"));
  assert.doesNotMatch(body, /\bdb\.|mailFn\(|loadMail|loadTemplate|refreshMail/);
  for (const p of ["paintMailAllowance", "paintMailLabels", "paintTemplateList"]) {
    assert.doesNotMatch(strip(fn(p)), /\bdb\.|await /, `${p} must draw from memory`);
  }
  // The loaders draw through the painters, so there is one drawing path.
  assert.match(strip(fn("loadMailLabels", "async function")), /paintMailLabels\(\)/);
  assert.match(strip(fn("loadTemplateSettings", "async function")), /paintTemplateList\(\)/);
  assert.match(strip(fn("refreshMailAllowance", "async function")), /paintMailAllowance\(\)/);
});
