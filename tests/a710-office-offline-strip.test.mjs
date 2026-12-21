// The office says "You're offline" before a save fails, not after
// (product plan item 9, P4).
//
// WHY. The office writes straight to the database. With no connection every
// save failed on its own, each with its own error, and nothing on the page
// said why. A strip across the top now says it while the browser reports no
// network, and goes away when the network is back. Only onLine === false
// counts: "true" means a network exists, not that the database answers.
//
//   node --test tests/a710-office-offline-strip.test.mjs   (no network, no writes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const src = read("website/dashboard.html");

function fnSource(name) {
  const at = src.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} is gone`);
  return src.slice(at, src.indexOf("\n}", at) + 2);
}

function load({ onLine, withStrip = true, words = "OFFLINE WORDS" }) {
  const strip = { style: { display: "none" }, textContent: "" };
  const $ = (id) => (withStrip && id === "offlineStrip" ? strip : null);
  const tr = (k) => (k === "offlineStripNote" ? words : k);
  const navigator = onLine === undefined ? {} : { onLine };
  const sync = new Function("$", "tr", "navigator",
    fnSource("offlineStripShown") + "\n" + fnSource("syncOfflineStrip") + "\nreturn syncOfflineStrip;")($, tr, navigator);
  return { strip, sync };
}

test("the strip shows only when the browser says it has no network", () => {
  const off = load({ onLine: false });
  off.sync();
  assert.equal(off.strip.style.display, "");
  assert.equal(off.strip.textContent, "OFFLINE WORDS");

  const on = load({ onLine: true });
  on.sync();
  assert.equal(on.strip.style.display, "none");
  assert.equal(on.strip.textContent, "");

  // A browser without the flag is not told it is offline.
  const unknown = load({ onLine: undefined });
  unknown.sync();
  assert.equal(unknown.strip.style.display, "none");
});

test("it goes away when the connection comes back", () => {
  const strip = { style: { display: "none" }, textContent: "" };
  const nav = { onLine: false };
  const sync = new Function("$", "tr", "navigator",
    fnSource("offlineStripShown") + "\n" + fnSource("syncOfflineStrip") + "\nreturn syncOfflineStrip;")(
    () => strip, () => "OFF", nav);
  sync();
  assert.equal(strip.style.display, "");
  nav.onLine = true;
  sync();
  assert.equal(strip.style.display, "none");
});

test("a page without the strip does not throw", () => {
  const { sync } = load({ onLine: false, withStrip: false });
  assert.doesNotThrow(() => sync());
});

test("the strip is announced, wired to both browser events, and checked at load", () => {
  const tag = src.match(/<div id="offlineStrip"[^>]*>/);
  assert.ok(tag, "no #offlineStrip element");
  assert.match(tag[0], /role="status"/);
  assert.match(tag[0], /aria-live="polite"/);
  assert.match(tag[0], /style="display:none/, "hidden until there is something to say");
  assert.match(tag[0], /var\(--warn-bg\)/, "theme tokens, so dark mode follows");
  const after = src.slice(src.indexOf("function syncOfflineStrip("));
  const wiring = after.slice(0, 900);
  assert.match(wiring, /window\.addEventListener\('offline', syncOfflineStrip\)/);
  assert.match(wiring, /window\.addEventListener\('online', syncOfflineStrip\)/);
  assert.match(wiring, /\nsyncOfflineStrip\(\);/, "checked once at load, for a page opened offline from cache");
  // A language change rewrites the strip's words (it has no data-t).
  const setLang = src.slice(src.indexOf("applyStaticText();\n  // applyStaticText only rewrites"));
  assert.match(setLang.slice(0, 3000), /try \{ syncOfflineStrip\(\); \}/, "setLang must repaint the strip");
  // $ must exist before the call runs at module load.
  assert.ok(src.indexOf("const $ = id =>") < src.indexOf("\nsyncOfflineStrip();"), "$ is declared after the load-time call");
});

test("the strip is left off paper", () => {
  const prints = [...src.matchAll(/@media print\s*\{[\s\S]*?\{display:none\s*!important\}/g)].map((m) => m[0]);
  assert.ok(prints.some((p) => p.includes("#offlineStrip")), "the office's print sheet must hide the strip");
  const report = src.slice(src.indexOf("#loadWarnings,#serviceBanner"), src.indexOf("#loadWarnings,#serviceBanner") + 200);
  assert.ok(report.includes("#offlineStrip"), "the report's print sheet must hide the strip");
});

test("the words are in English, Spanish and French", () => {
  const words = ["en", "es", "fr"].map((l) => {
    const m = read(`website/js/i18n/${l}.mjs`).match(/\bofflineStripNote:'([^']+)'/);
    assert.ok(m, `offlineStripNote missing in ${l}`);
    return m[1];
  });
  assert.equal(new Set(words).size, 3, "each language has its own words");
});
