// a301 -- THE OFFICE JOB SHEET'S ENGLISH PANEL HEADINGS USE ONE CASE STYLE.
//
//   node --test tests/a301-job-sheet-headings-share-one-case.test.mjs
//
// WHY THIS EXISTS. Down one job sheet the English headings switched style
// from panel to panel: "Fence Runs", "Punch List", "Time Logged",
// "Photos & Documents", "Estimate & Pricing", "Schedule & Status",
// "HOA & Permits" in Title Case, beside "Installation readiness",
// "Change orders", "Changes on this job", "Cancel this job" in sentence case.
// Sentence case won (pass 56): most of the newer headings and almost every
// other office label already use it.
//
// WHAT IT CHECKS.
//   1. Every English `jobSec*` string is sentence case: after the first word,
//      a word may start with a capital only if it is an all-caps acronym
//      (HOA). A planted Title Case heading is caught.
//   2. Each job-sheet `<h2 data-t="jobSec*">` fallback text is the English
//      string, so the page doesn't change its heading on the first language
//      pass. (a246 compares every data-t label; this pins the headings even
//      if a246's normaliser is loosened.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");
const en = (await import(pathToFileURL(resolve(ROOT, "website/js/i18n/en.mjs")).href)).default;

const unescape = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** Words after the first that start with a capital but aren't an acronym. */
const titleCased = (s) => s.split(/\s+/).slice(1).filter((w) => /^[A-Z]/.test(w) && w !== w.toUpperCase());

const secKeys = Object.keys(en).filter((k) => k.startsWith("jobSec"));

test("every English job-sheet heading is sentence case", () => {
  assert.ok(secKeys.length >= 15, `expected 15+ jobSec keys, found ${secKeys.length}`);
  const bad = secKeys.filter((k) => titleCased(en[k]).length).map((k) => `${k}: ${en[k]}`);
  assert.deepEqual(bad, [], "Title Case heading(s) in en.mjs");
  // The acronym stays capitalised.
  assert.equal(en.jobSecHoa, "HOA & permits");
  // Positive control: the old style is caught, and an acronym alone is not.
  assert.deepEqual(titleCased("Time Logged"), ["Logged"]);
  assert.deepEqual(titleCased("HOA & permits"), []);
  assert.deepEqual(titleCased("Go to HOA"), []);
});

test("each job-sheet heading's markup text is its English string", () => {
  const found = [...html.matchAll(/<h2 data-t="(jobSec[A-Za-z]+)">([^<]*)<\/h2>/g)];
  assert.ok(found.length >= 15, `expected 15+ job-sheet headings, found ${found.length}`);
  for (const [, key, text] of found) {
    assert.equal(typeof en[key], "string", `${key} is not in en.mjs`);
    assert.equal(unescape(text), en[key], `${key}: markup says "${text}", en.mjs says "${en[key]}"`);
  }
});
