// a315 -- AN OPEN EMAIL COMPOSER FOLLOWS A LANGUAGE CHANGE.
//
//   node --test tests/a315-composer-follows-a-language-change.test.mjs
//
// WHY THIS EXISTS. setLang repaints the job sheet (a310-a312) and the run
// editor, but the composer (#mailOverlay) was left in the old language until
// it was closed and opened again:
//
//   * the title ("Reply" / "Forward") was written with textContent and had no
//     key, so it stayed English;
//   * the From picker's labels ("FenceFlowApp, as …", "· sign-in failed") and
//     the "Replies go to …" line under it stayed English;
//   * the attached-file list's Remove buttons, the "Forwarded files" heading
//     and the job chip stayed English;
//   * the template note ("Template filled in.", "Still to fill in: …") and the
//     template picker's "No template" stayed English;
//   * the send-later picker and time box were named "Quick times" / "When to
//     send" to a screen reader in every language.
//
// The repaint must never touch what was typed, the chosen sender, the chosen
// template or Send's disabled state (a send in flight keeps Send disabled).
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

/* ---------- a small fake page ---------- */
function mkEl(tag = "DIV") {
  const attrs = new Map();
  const classes = new Set();
  return {
    tagName: tag, textContent: "", innerHTML: "", value: "", disabled: false, className: "",
    style: {}, options: [],
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: k => attrs.delete(k),
    hasAttribute: k => attrs.has(k),
    querySelector: () => null,
  };
}

function harness() {
  const els = {};
  const $ = id => (els[id] ||= mkEl());
  const ctx = {
    console, JSON, Array, String, Map, Number,
    LANG: "en", tr: trFor("en"), $,
    esc: s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    cleanLine: s => String(s ?? "").trim(),
    formatBytes: n => `${n} B`,
    addressLabel: ({ name, address }) => (name ? `${name} <${address}>` : address),
    mailJobNames: () => new Map([["job-1", "Halloran"]]),
    // applyStaticText's extras, absent from this page.
    fillWhenPresets: () => {}, fillReferralOptions: () => {},
    document: {
      documentElement: {},
      querySelectorAll: sel => {
        if (sel === "[data-t]") return Object.values(els).filter(e => e.hasAttribute("data-t"));
        if (sel === "[data-t-title]") return Object.values(els).filter(e => e.hasAttribute("data-t-title"));
        return [];
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(
    "let mailCompose = null; let mailStatus = null;\n"
    + ["setT", "setUntranslated", "tArgsOf", "applyStaticText", "composeFromOptions",
      "paintComposeFromLabels", "updateComposeReplies", "renderComposeFiles",
      "renderComposeJob", "repaintComposeForLang"].map(fn).join(""), ctx);
  const setLang = l => {
    ctx.LANG = l; ctx.tr = trFor(l);
    vm.runInContext("applyStaticText(); repaintComposeForLang();", ctx);
  };
  return { ctx, els, $, setLang };
}

/* An open reply, sending from FenceFlowApp, with a file, a forwarded file,
   a job and a chosen template -- mid-send, so Send is disabled. */
function openReply(h) {
  vm.runInContext(`mailStatus = {
    accounts: [{ id: 'acc-1', display_name: 'Office', email_address: 'office@example.com', status: 'auth_failed' }],
    fenceflow: { send_available: true, from_name: 'Acme Fence', reply_mode: 'inbound' },
  };
  mailCompose = {
    files: [{ name: 'plan.pdf', file: { size: 10 } }],
    fwd: [{ idx: 0, name: 'photo.jpg', size: 20, include: false }],
    jobSyncId: 'job-1',
  };`, h.ctx);
  h.$("mailOverlay").classList.add("on");
  const sel = h.$("mc_from");
  sel.options = [
    { value: "acc-1", textContent: "", disabled: true },
    { value: "fenceflow", textContent: "", disabled: false },
  ];
  sel.value = "fenceflow";
  h.$("mc_send").disabled = true;           // a send in flight
  h.$("mc_to").value = "jane@example.com";
  h.$("mc_body").value = "Hola Jane";
  const none = { value: "", textContent: DICT.en.mailTplNone };
  const tpl = h.$("mc_tpl");
  tpl.value = "tpl-9";
  tpl.querySelector = q => (q === 'option[value=""]' ? none : null);
  h.ctx.setT(h.$("mc_title"), "mailReplyTitle");
  h.ctx.setT(h.$("mc_tplNote"), "mailTplMissing", "{{job_date}}");
  vm.runInContext("paintComposeFromLabels(); renderComposeFiles(); renderComposeJob();", h.ctx);
  return { sel, none };
}

test("an open reply repaints in es and fr, and keeps everything typed or chosen", () => {
  const h = harness();
  const { sel, none } = openReply(h);
  assert.equal(h.els.mc_title.textContent, DICT.en.mailReplyTitle);
  for (const lang of ["es", "fr"]) {
    h.setLang(lang);
    const t = trFor(lang);
    assert.equal(h.els.mc_title.textContent, DICT[lang].mailReplyTitle, `${lang}: title stays "Reply", in ${lang}`);
    assert.equal(sel.options[1].textContent, t("mailFenceflowFrom", "Acme Fence"), `${lang}: FenceFlowApp sender label`);
    assert.equal(sel.options[0].textContent, `Office <office@example.com> · ${t("setMailStatusAuthFailed")}`, `${lang}: broken inbox label`);
    assert.equal(h.els.mc_replies.textContent, t("mailRepliesHere"), `${lang}: replies line`);
    assert.ok(h.els.mc_fileList.innerHTML.includes(h.ctx.esc(t("mailRemoveBtn"))), `${lang}: Remove button`);
    assert.ok(h.els.mc_fileList.innerHTML.includes(h.ctx.esc(t("mailForwardedFiles"))), `${lang}: forwarded files heading`);
    assert.ok(h.els.mc_job.innerHTML.includes(h.ctx.esc(t("mailJobChip", "Halloran"))), `${lang}: job chip`);
    assert.equal(h.els.mc_tplNote.textContent, fill(DICT[lang].mailTplMissing, "{{job_date}}"), `${lang}: template note, names kept`);
    assert.equal(none.textContent, DICT[lang].mailTplNone, `${lang}: "No template"`);
    // Untouched.
    assert.equal(sel.value, "fenceflow", "the chosen sender");
    assert.equal(sel.options[0].disabled, true, "a broken inbox stays unpickable");
    assert.equal(h.els.mc_send.disabled, true, "Send stays disabled while a send is in flight");
    assert.equal(h.els.mc_to.value, "jane@example.com");
    assert.equal(h.els.mc_body.value, "Hola Jane");
    assert.equal(h.els.mc_tpl.value, "tpl-9", "the chosen template");
    assert.ok(!/checked/.test(h.els.mc_fileList.innerHTML), "an unticked forwarded file stays unticked");
  }
});

test("a cleared template note stays empty through a language change", () => {
  const h = harness();
  openReply(h);
  h.ctx.setUntranslated(h.$("mc_tplNote"), "");
  h.setLang("fr");
  assert.equal(h.els.mc_tplNote.textContent, "", "a stale data-t brought \"Template filled in.\" back");
});

test("a closed composer is left alone", () => {
  const h = harness();
  h.$("mc_fileList").innerHTML = "stale";
  assert.doesNotThrow(() => h.setLang("es"));
  assert.equal(h.els.mc_fileList.innerHTML, "stale", "nothing is drawn with no composer open");
  openReply(h);
  h.$("mailOverlay").classList.remove("on");
  h.$("mc_fileList").innerHTML = "closed";
  h.setLang("fr");
  assert.equal(h.els.mc_fileList.innerHTML, "closed", "nothing is drawn once the overlay is closed");
});

test("the send-later controls are named in the office's language", () => {
  const h = harness();
  for (const [id, key] of [["mc_when_preset", "mailWhenPresetAria"], ["mc_when", "mailWhenAria"]]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-label="[^"]+"[^>]*data-t-title="${key}"`), `${id} carries its key`);
    const e = h.$(id);
    e.setAttribute("aria-label", "x");
    e.setAttribute("data-t-title", key);
  }
  for (const lang of ["es", "fr"]) {
    h.setLang(lang);
    assert.equal(h.els.mc_when_preset.getAttribute("aria-label"), DICT[lang].mailWhenPresetAria);
    assert.equal(h.els.mc_when.getAttribute("aria-label"), DICT[lang].mailWhenAria);
  }
});

test("the wiring: setLang calls the repaint, the title and note go through setT", () => {
  const setLang = region("\nasync function setLang(", "\n}\n");
  assert.match(setLang, /try \{ repaintComposeForLang\(\); \}\s*catch \(e\) \{ console\.error\(/, "setLang repaints the composer, guarded");
  assert.match(html, /<b id="mc_title" data-t="mailComposeTitle">/);
  const open = region("\nasync function openCompose(", "\n}\n");
  assert.match(open, /setT\(\$\('mc_title'\), o\.forwardOf \? 'mailForwardTitle' : o\.replyToMessageId \? 'mailReplyTitle' : 'mailComposeTitle'\)/);
  assert.doesNotMatch(open, /\$\('mc_title'\)\.textContent\s*=/);
  const apply = region("\nasync function applyMailTemplate(", "\n}\n");
  assert.doesNotMatch(apply, /note\.textContent\s*=/, "the note is written with setT / setUntranslated");
  const load = region("\nasync function loadMailTemplates(", "\n}\n");
  assert.doesNotMatch(load, /mc_tplNote'\)\.textContent\s*=/);
  // renderComposeFrom must not be the repaint: it re-enables Send.
  assert.doesNotMatch(fn("repaintComposeForLang"), /renderComposeFrom\(/);
});

test("the new keys exist in all three languages", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["mailWhenPresetAria", "mailWhenAria", "mailComposeTitle", "mailReplyTitle", "mailForwardTitle", "mailTplNone"]) {
      assert.equal(typeof DICT[lang][k], "string", `${lang}.${k}`);
    }
  }
});
