// a321 -- the read-only login's note survives opening Settings and follows a language change.
//
// WHY. A login that can't edit (SALES, ACCOUNTANT, CREW) got a note in the job
// sheet and in Settings explaining that financials and settings are read-only.
// Three faults (found pass 77):
//   - it was hard-coded English ("Crew-level access: ...");
//   - in Settings it lived in #setNote, which loadSettings clears on every good
//     load, so opening Settings wiped the very note explaining why nothing
//     there can be saved;
//   - it said "Crew-level" to sales and accountant logins too.
//
// WHAT IT CHECKS:
//   1. the markup gives the note its own Settings element (#setReadonly);
//   2. the page's own fill code, run in a vm, writes a data-t note into both
//      boxes and never touches #setNote; applyStaticText's data-t loop then
//      repaints it in es and fr;
//   3. loadSettings and repaintSettingsForLang never write #setReadonly;
//   4. the key exists in en/es/fr and the old English sentence is gone.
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
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j + to.length);
}

test("Settings gives the read-only note its own element, apart from #setNote", () => {
  assert.match(html, /<div id="setReadonly"><\/div><div id="setNote"><\/div>/);
  assert.match(html, /<div id="jobReadonly"><\/div>/);
});

test("the fill code writes a data-t note into both boxes, and a language change repaints it", () => {
  const fill = region("['jobReadonly','setReadonly'].forEach(", "\n    });");
  const made = [];
  const box = () => ({ kids: [], replaceChildren(...k) { this.kids = k; } });
  const els = { jobReadonly: box(), setReadonly: box(), setNote: { textContent: "", innerHTML: "" } };
  const ctx = {
    LANG: "en",
    $: id => els[id] || null,
    document: {
      createElement(tag) {
        const attrs = {};
        const n = { tag, className: "", textContent: "", attrs,
          setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return attrs[k] ?? null; } };
        made.push(n);
        return n;
      },
    },
  };
  ctx.tr = k => DICT[ctx.LANG][k] ?? k;
  vm.createContext(ctx);
  vm.runInContext(fill, ctx);

  for (const id of ["jobReadonly", "setReadonly"]) {
    assert.equal(els[id].kids.length, 1, `${id} holds one note`);
    const n = els[id].kids[0];
    assert.equal(n.className, "note");
    assert.equal(n.getAttribute("data-t"), "readOnlyPanelNote");
    assert.equal(n.textContent, DICT.en.readOnlyPanelNote);
  }
  assert.equal(els.setNote.textContent, "", "#setNote is left to loadSettings");
  assert.equal(els.setNote.innerHTML, "");

  // applyStaticText's own loop over [data-t] (no tArgs on this note).
  const loop = region("document.querySelectorAll('[data-t]').forEach(", "\n  });");
  for (const lang of ["es", "fr"]) {
    ctx.LANG = lang;
    ctx.tArgsOf = () => [];
    ctx.document.querySelectorAll = sel => (sel === "[data-t]" ? made : []);
    vm.runInContext(loop, ctx);
    for (const n of made) assert.equal(n.textContent, DICT[lang].readOnlyPanelNote, `${lang} repaint`);
  }
});

test("loadSettings and the Settings language repaint leave #setReadonly alone", () => {
  const load = region("\nasync function loadSettings(", "\n}\n");
  const repaint = region("\nfunction repaintSettingsForLang(", "\n}\n");
  for (const [name, body] of [["loadSettings", load], ["repaintSettingsForLang", repaint]]) {
    assert.doesNotMatch(strip(body), /setReadonly|jobReadonly/, `${name} must not write the read-only note`);
  }
  // And nothing else writes #setNote with the note any more.
  assert.doesNotMatch(strip(html), /\$\('setNote'\)\.innerHTML\s*=/);
});

test("the note is translated, role-neutral, and the old English sentence is gone", () => {
  for (const lang of ["en", "es", "fr"]) {
    assert.equal(typeof DICT[lang].readOnlyPanelNote, "string", `${lang} has readOnlyPanelNote`);
    assert.ok(DICT[lang].readOnlyPanelNote.length > 20);
  }
  assert.notEqual(DICT.es.readOnlyPanelNote, DICT.en.readOnlyPanelNote);
  assert.notEqual(DICT.fr.readOnlyPanelNote, DICT.en.readOnlyPanelNote);
  assert.doesNotMatch(DICT.en.readOnlyPanelNote, /crew/i, "sales and accountant logins see it too");
  assert.doesNotMatch(DICT.en.readOnlyPanelNote, /financ/i, "a crew login can't see money, so don't promise it");
  assert.doesNotMatch(html, /Crew-level access/);
});
