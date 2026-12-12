// a381 -- no office badge shrinks itself under the 12px floor.
//
// WHY. a380 (cycle 60) made the `.pill` base 12px, but seven badges built in
// script still carried `style="font-size:11px"` (one 10px), and two badge
// helper classes (`.mf-warn`, the mail account "!" and `.jm-tag`, the job
// mail "HOA" tag) set 11px / 10.5px. They were the Team per-foot, off-crew and
// no-login badges, the seat "asked to be" badge, the hours per-foot badge, the
// labour tier "needs your rates" badge and the job sheet's crew-chip no-login
// badge. On 11 Dec 2026 (night shift cycle 61) the inline sizes went, so they
// all take the 12px base. The crew chip's badge sits in an inline-flex chip
// beside a name and a Remove button; at 12px "Sin acceso vinculado" could push
// the chip past a 360px sheet, so that one badge may wrap instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

// Every built or static badge: an element whose class list starts with pill.
const PILL_TAG = /<span class="pill(?: [^"]*)?"[^>]*>/g;

function smallInlinePills(src) {
  return [...src.matchAll(PILL_TAG)]
    .map((m) => m[0])
    .filter((tag) => { const f = tag.match(/font-size:\s*([\d.]+)px/); return f && Number(f[1]) < 12; });
}

test("no badge in the markup or the scripts sets an inline font under 12px", () => {
  const tags = [...html.matchAll(PILL_TAG)];
  assert.ok(tags.length >= 8, `found ${tags.length} pill tags`);
  assert.deepEqual(smallInlinePills(html), []);
});

test("the badge helper classes don't set their own small font", () => {
  for (const name of ["mf-warn", "jm-tag"]) {
    const rule = css.match(new RegExp(`\\.${name}\\{([^}]*)\\}`));
    assert.ok(rule, `.${name} rule exists`);
    const f = rule[1].match(/font-size:([\d.]+)px/);
    assert.ok(!f || Number(f[1]) >= 12, `.${name} font ${f && f[1]}px`);
  }
  // Both are still used on a pill, so they inherit the base's 12px.
  assert.match(html, /<span class="pill no mf-warn"/);
  assert.match(html, /<span class="pill na jm-tag">/);
});

test("the seven badges that were shrunk now carry no size of their own", () => {
  assert.equal(html.split("<span class=\"pill\">${esc(tr('empPayPerFoot'))}</span>").length - 1, 2, "per-foot x2");
  assert.ok(html.includes("<span class=\"pill\">${esc(tr('crewOffCrew'))}</span>"), "off the crew");
  assert.ok(html.includes("<span class=\"pill warn\" title=\"${esc(tr('crewNoLoginTitle'))}\">"), "Team no login");
  assert.ok(html.includes("<span class=\"pill warn\">${\n              esc(tr('seatAskedToBe'"), "seat asked to be");
  assert.ok(html.includes("<span class=\"pill\" style=\"color:var(--orange-dk)\""), "needs rates (a338)");
});

test("the job sheet's crew-chip no-login badge may wrap inside its chip", () => {
  const at = html.indexOf("title=\"${esc(tr('jobCrewNoLogin'))}\"");
  assert.ok(at > 0);
  const tag = html.slice(html.lastIndexOf("<span", at), html.indexOf(">", at) + 1);
  assert.match(tag, /class="pill warn"/);
  assert.match(tag, /white-space:normal/);
  assert.doesNotMatch(tag, /font-size/);
});

test("CANARY: a planted 11px badge would be caught", () => {
  const planted = html + "\n<span class=\"pill warn\" style=\"font-size:11px\">x</span>";
  assert.equal(smallInlinePills(planted).length, 1);
});
