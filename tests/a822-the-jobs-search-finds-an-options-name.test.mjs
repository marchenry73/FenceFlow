// THE OFFICE'S JOBS SEARCH FINDS A GOOD / BETTER / BEST OPTION BY ITS NAME.
//
// The jobs list shows "Better" on an option's pill, and typing "Better" in the
// search box found nothing: jobHasText looked in the name, street, email, notes
// and phone only. The marks are built here by the real optionMarks, the same
// read the pill uses.
//
//   node --test tests/a822-the-jobs-search-finds-an-options-name.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";
import { optionMarks } from "../website/js/lib/job-options.mjs";

const JOBS = [
  { id: 1, customer_name: "Ana Ruiz", address: "12 Oak St" },
  { id: 2, customer_name: "Ana Ruiz", address: "12 Oak St" },
  { id: 3, customer_name: "Ana Ruiz", address: "12 Oak St" },
  { id: 4, customer_name: "Bo Lind", address: "550 Pine Rd" },
  { id: 5, customer_name: "Bo Lind", address: "550 Pine Rd" },
  { id: 6, customer_name: "Cy Better", address: null },
  { id: 7, customer_name: "Di", address: "1 Elm" },
  { id: 8, customer_name: "Di", address: "1 Elm" },
];
const GROUPS = [
  { id: 1, option_group: "g1", option_label: "Good" },
  { id: 2, option_group: "g1", option_label: " Better " },
  { id: 3, option_group: "g1", option_label: "Best" },
  { id: 4, option_group: "g2", option_label: "Better cedar" },
  { id: 5, option_group: "g2", option_label: "Good" },
  // A group with no names: its pill reads "One of 2 options", and nothing to find.
  { id: 7, option_group: "g3", option_label: "" },
  { id: 8, option_group: "g3", option_label: null },
];
const find = (q, marks = optionMarks(GROUPS)) => load(["jobHasText", "jobsMatching"], {
  jobs: JOBS, jobView: { q, status: "ALL", view: "ALL" }, jobMatchesView: () => true, jobOptionMarks: marks,
}).jobsMatching().map((j) => j.id);

test("an option's name finds it, whatever the case or the spaces around it", () => {
  assert.deepEqual(find("better"), [2, 4, 6], "both Betters, and the customer named Better as before");
  assert.deepEqual(find("  BEST "), [3]);
  assert.deepEqual(find("cedar"), [4]);
  assert.deepEqual(find("good"), [1, 5]);
});

test("CANARY: with no marks read (before r123, or the read failed) it is the old search", () => {
  assert.deepEqual(find("better", new Map()), [6]);
  assert.deepEqual(find("best", new Map()), []);
});

test("an unnamed group, or a job in none, is found as before and never by a blank", () => {
  assert.deepEqual(find("options"), []);
  assert.deepEqual(find("one of"), []);
  assert.deepEqual(find("elm"), [7, 8]);
  assert.deepEqual(find("ruiz"), [1, 2, 3]);
  assert.equal(find("").length, JOBS.length);
});

test("a cancelled option leaves the group, so its name finds nothing", () => {
  const rows = GROUPS.map((r) => (r.id === 3 ? { ...r, cancelled_at: "2026-12-01T00:00:00Z" } : r));
  assert.deepEqual(find("best", optionMarks(rows)), []);
});

test("the phone's digit rule is untouched by an option name made of digits", () => {
  const rows = [{ id: 4, option_group: "g", option_label: "2026" }, { id: 5, option_group: "g", option_label: "B" }];
  assert.deepEqual(find("2026", optionMarks(rows)), [4]);
});
