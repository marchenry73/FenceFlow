// a297 -- FRENCH WRITES A LENGTH AS "N pi", NEVER "N pieds".
//
//   node --test tests/a297-french-writes-a-figure-in-pi.test.mjs
//
// WHY THIS EXISTS. French wrote a measured length two ways. Almost every
// office and phone string said "1 234 pi" (satFt, the run canvas, the pay
// table, Settings' "$/pi" labels, the phone's run sheets), but a few said
// "pieds": the run editor's "120,5 pieds en tout", the cancellation panel's
// "Travail non fait, 1 234 pieds à 1 $" (office and phone), the phone's
// split-a-side dialog ("Deux côtés : 40 pieds et 60 pieds"), the satellite
// extent note, the posts guide, and the phone's `word_ft` (used in "6 et 4
// pieds" build phrases). Both are correct French, but one screen reading
// "1 234 pi" beside another reading "1 234 pieds" looks like two units.
// "pi" won because it was already the majority and matches the "$/pi" labels.
//
// THE RULE. A figure (or a %s / %1$s placeholder) followed by the unit is
// written "pi". The noun in running prose ("Les pieds sont la longueur…",
// "Côtés, en pieds", "saisissez ses pieds") stays "pieds"; nothing here
// touches it. The public marketing pages (index.html's "248 pieds chiffrés",
// lead.html's "Environ 120 pieds de clôture" placeholder) are written for
// homeowners in full words and are deliberately left out.
//
// WHAT IT CHECKS.
//   1. No office (fr.mjs) or phone (values-fr) string puts "pieds" right
//      after a figure or placeholder.
//   2. The strings this pass changed now say "pi", so a later rewording
//      can't quietly bring "pieds" back.
//   3. The phone files touched still hold one balanced <string>…</string>
//      per entry (Gradle couldn't run to catch a typo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const FR_RES = "app/src/main/res/values-fr";
const resFiles = readdirSync(join(ROOT, FR_RES)).filter((f) => f.endsWith(".xml")).map((f) => `${FR_RES}/${f}`);
const SOURCES = ["website/js/i18n/fr.mjs", ...resFiles];

// A digit, %s, or %1$s / %2$d, then optional (no-break) space, then "pieds".
const FIGURE_PIEDS = /(\d|%s|%\d\$[sd])[\s  ]*pieds\b/i;

test("no French figure is followed by 'pieds'", () => {
  for (const p of SOURCES) {
    const hits = read(p).split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => FIGURE_PIEDS.test(l));
    assert.deepEqual(hits.map(([n, l]) => `${p}:${n}: ${l.trim().slice(0, 120)}`), [], `${p} writes "N pieds"`);
  }
});

test("the noun in prose is left alone", () => {
  const fr = read("website/js/i18n/fr.mjs");
  assert.match(fr, /reSidesLbl:'C\\u00f4t\\u00e9s, en pieds'/);
  assert.match(fr, /bizColFeet:'Pieds'/);
});

const officeKey = (fr, key) => {
  const m = fr.match(new RegExp(`\\b${key}:'((?:[^'\\\\]|\\\\.)*)'`));
  assert.ok(m, `fr.mjs has ${key}`);
  return m[1];
};

test("the office strings this pass changed say 'pi'", () => {
  const fr = read("website/js/i18n/fr.mjs");
  assert.equal(officeKey(fr, "reTotalFt"), "%s pi en tout");
  assert.equal(officeKey(fr, "cancelFee"), "Travail non fait, %s pi à 1 $");
  assert.match(officeKey(fr, "settingsPaceNote"), /125 pi par jour/);
});

const phoneString = (xml, name) => {
  const m = xml.match(new RegExp(`<string name="${name}">([^<]*)</string>`));
  assert.ok(m, `values-fr has ${name}`);
  return m[1];
};

test("the phone strings this pass changed say 'pi'", () => {
  const xml = read(`${FR_RES}/strings.xml`);
  const sat = read(`${FR_RES}/strings_satellite.xml`);
  assert.equal(phoneString(xml, "word_ft"), "pi");
  assert.equal(phoneString(xml, "run_split_total"), "Ce côté mesure %1$s pi.");
  assert.equal(phoneString(xml, "run_split_corner"), "Coin à %1$s pi");
  assert.equal(phoneString(xml, "run_split_preview"), "Deux côtés : %1$s pi et %2$s pi.");
  assert.match(phoneString(xml, "run_split_done"), /^Divisé en %1\$s pi et %2\$s pi\. /);
  assert.match(phoneString(xml, "run_split_off_end"), /de %1\$s pi\.$/);
  assert.equal(phoneString(xml, "jd_cancel_fee"), "Travail non fait, %1$s pi à 1 $");
  assert.match(phoneString(xml, "rep_guide_post_spacing_body"), /de 6 à 8 pi d\\'axe/);
  assert.match(phoneString(sat, "sat_extent_note"), /environ %1\$d pi de large/);
});

test("the phone files touched stay well-formed", () => {
  for (const p of [`${FR_RES}/strings.xml`, `${FR_RES}/strings_satellite.xml`]) {
    const xml = read(p);
    const opens = (xml.match(/<string\b/g) || []).length;
    const closes = (xml.match(/<\/string>/g) || []).length;
    assert.equal(opens, closes, `${p}: every <string> is closed`);
    assert.match(xml.trim(), /<\/resources>$/, `${p} ends with </resources>`);
  }
});
