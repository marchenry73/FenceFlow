// a338 -- the office's orange words read (AA).
//
// WHY. dashboard.html already had a text-safe orange, --orange-dk (light
// #B23800, dark #FFA077), and the chase links used it. Five other orange
// words did not: the explain panel's Call / Text links, the jobs list's
// "Clear" button, today's date on the calendar and the "needs rates" pill
// on a labour tier. They used brand --orange #FF5A1F: 3.1:1 on white, under
// AA for 11-13px text. On 11 Dec 2026 (night shift cycle 18, audit) they
// took --orange-dk, and the print theme pins --orange-dk and --teal-ink to
// their light values so a dark-mode owner's printout does not carry pale
// text on white paper. Brand --orange stays for borders, bars and icons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.replace("#", "").slice(i, i + 2), 16));
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const first = (name, from = 0) => (html.slice(from).match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];

test("--orange-dk clears AA on the surface and the paper, light and dark", () => {
  const darkAt = html.indexOf(':root:not([data-theme="light"])');
  assert.ok(darkAt > 0, "the dark theme block exists");
  const light = { ink: first("orange-dk"), surface: "#FFFFFF", paper: first("paper") };
  const dark = { ink: first("orange-dk", darkAt), surface: first("surface", darkAt), paper: first("paper", darkAt) };
  for (const [name, t] of [["light", light], ["dark", dark]]) {
    for (const where of ["surface", "paper"]) {
      const r = ratio(t.ink, t[where]);
      assert.ok(r >= 4.5, `${name}: --orange-dk ${t.ink} on the ${where} ${t[where]} is ${r.toFixed(2)}`);
    }
  }
  // The reason for the change: brand orange as small text on white fails.
  assert.ok(ratio(first("orange"), "#FFFFFF") < 4.5);
});

test("the five orange words use --orange-dk", () => {
  assert.match(css, /\.cal \.day\.today \.dnum\{color:var\(--orange-dk\)\}/);
  assert.match(css, /\.jt-clear\{[^}]*(?:^|[;{\s])color:var\(--orange-dk\)/);
  assert.match(html, /<a href="tel:\$\{tel\}" style="color:var\(--orange-dk\)/, "Call link");
  assert.match(html, /encodeURIComponent\(r\.smsBody\)[^`]*?style="color:var\(--orange-dk\)/, "Text link");
  // (2026-12-11 cycle 61: the pill's inline 11px went; it takes the 12px base, a381.)
  assert.match(html, /<span class="pill" style="color:var\(--orange-dk\)"/, "needs-rates pill");
  // No text anywhere in the office takes brand orange as its colour any more
  // except the logo mark, the active tab underline helpers and icons, which
  // are graphics (3:1). Inline styles in built markup are the easy ones to miss.
  assert.doesNotMatch(html, /style="[^"]*(?<![-\w])color:var\(--orange\)/);
});

test("printing pins the text-safe inks to their light values", () => {
  const print = html.match(/@media print\{\s*:root,:root\[data-theme="dark"\],:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/);
  assert.ok(print, "the print theme block exists");
  assert.match(print[1], /--orange-dk:#B23800/);
  assert.match(print[1], /--teal-ink:#0B6E60/);
});
