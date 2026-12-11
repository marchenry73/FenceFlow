// a360 -- every office sheet's Close button is translated, and is a plain button.
//
// WHY. The Reports "Where this comes from" sheet (#xpOverlay) was the one
// sheet whose Close had no data-t, so a Spanish or French office read
// "Close" in English beside a translated title (showExplain sets the title
// from repXpDefaultTitle). It now uses ciCloseBtn like the other sheets.
// Four other closes (#closeJob, #impClose, #satClose, #closeEmp) had no
// type="button". No <form> wraps them today, so this changes nothing yet,
// but one added later would turn them into submit buttons. All 14 sheet
// closes now share one shape: .btn.btn-sm.btn-ghost, type="button", data-t.
// 11 Dec 2026, night shift cycle 40.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const { default: en } = await import("../website/js/i18n/en.mjs");
const { default: es } = await import("../website/js/i18n/es.mjs");
const { default: fr } = await import("../website/js/i18n/fr.mjs");

// Each overlay's first sheet-head, and the button inside it.
function sheetCloses(src) {
  const out = [];
  const re = /<div class="overlay" id="(\w+)"><div class="sheet"[^>]*>\s*<div class="sheet-head">([\s\S]*?)<div class="sheet-body/g;
  let m;
  while ((m = re.exec(src))) {
    const b = m[2].match(/<button\b([^>]*)>([^<]*)<\/button>/);
    out.push({ overlay: m[1], attrs: b ? b[1] : "", text: b ? b[2].trim() : "" });
  }
  return out;
}

const closes = sheetCloses(html);
const attr = (a, k) => (a.match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1];

test("every overlay sheet has a Close button in its head (14 today)", () => {
  assert.ok(closes.length >= 14, `found ${closes.length} sheets`);
  for (const c of closes) assert.equal(c.text, "Close", `${c.overlay}: ${c.text}`);
});

test("every sheet Close carries a data-t key translated in es and fr", () => {
  for (const c of closes) {
    const k = attr(c.attrs, "data-t");
    assert.ok(k, `${c.overlay}'s Close has no data-t, so it stays English in es/fr`);
    assert.equal(en[k], "Close", `${c.overlay}: en.${k}`);
    for (const [name, dict] of [["es", es], ["fr", fr]]) {
      assert.ok(dict[k] && dict[k] !== "Close", `${c.overlay}: ${name}.${k} = ${dict[k]}`);
    }
  }
});

test("the Reports explain sheet's Close is one of them", () => {
  const xp = closes.find((c) => c.overlay === "xpOverlay");
  assert.ok(xp, "xpOverlay found");
  assert.match(xp.attrs, /id="xpClose"/);
  assert.equal(attr(xp.attrs, "data-t"), "ciCloseBtn");
  // Still wired to hideExplain, and the title is still set per spec.
  assert.match(html, /\$\('xpClose'\)\.addEventListener\('click', hideExplain\)/);
  assert.match(html, /\$\('xpTitle'\)\.textContent = spec\.title \|\| tr\('repXpDefaultTitle'\)/);
});

test("every sheet Close is type=button and the same quiet button", () => {
  for (const c of closes) {
    assert.equal(attr(c.attrs, "type"), "button", `${c.overlay}`);
    assert.equal(attr(c.attrs, "class"), "btn btn-sm btn-ghost", `${c.overlay}`);
    assert.ok(attr(c.attrs, "id"), `${c.overlay}'s Close keeps its id`);
  }
});

test("PLANTED: stripping xpClose's data-t is caught", () => {
  const bad = html.replace('id="xpClose" type="button" data-t="ciCloseBtn"', 'id="xpClose" type="button"');
  assert.notEqual(bad, html, "the plant applied");
  const xp = sheetCloses(bad).find((c) => c.overlay === "xpOverlay");
  assert.equal(attr(xp.attrs, "data-t"), undefined);
});
