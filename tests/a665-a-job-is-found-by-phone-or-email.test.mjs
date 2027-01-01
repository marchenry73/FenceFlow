// A JOB IS FOUND BY ITS PHONE NUMBER, EMAIL OR NOTES.
//
// Somebody rings, the number is on the screen, and the jobs list could only
// look for a name or a street.
//
//   node --test tests/a665-a-job-is-found-by-phone-or-email.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, loadTL } from "./a27-pricelist-lib.mjs";

const JOBS = [
  { id: 1, customer_name: "Ana Ruiz", address: "12 Oak St", phone: "(555) 010-0123", email: "Ana@Example.test", notes: "gate code 4411" },
  { id: 2, customer_name: "Bo Lind", address: "550 Pine Rd", phone: "+1 555 010 0999", email: null, notes: null },
  { id: 3, customer_name: "Cy", address: null, phone: null, email: "cy@other.test", notes: "dog" },
];
const find = (q) => load(["jobHasText", "jobsMatching"], {
  jobs: JOBS, jobView: { q, status: "ALL", view: "ALL" }, jobMatchesView: () => true,
  jobOptionMarks: new Map([["2", { label: "Better", size: 2 }], ["3", { label: "", size: 2 }]]),
}).jobsMatching().map((j) => j.id);

test("the name of a Good / Better / Best option, alone or after the customer's", () => {
  assert.deepEqual(find("better"), [2]);
  assert.deepEqual(find("550 pine rd better"), [2]);
  assert.deepEqual(find("undefined"), [], "a job in no group, or with no name on its option");
});

test("a name or a street, as before", () => {
  assert.deepEqual(find("ruiz"), [1]);
  assert.deepEqual(find("  PINE "), [2]);
  assert.deepEqual(find(""), [1, 2, 3]);
  assert.deepEqual(find("ruiz 12 oak"), [1], "name and street together still match");
});

test("a phone number however it is typed, with or without the country code", () => {
  for (const q of ["5550100123", "555-010-0123", "(555) 010 0123", "+1 555 010 0123", "0123"]) assert.deepEqual(find(q), [1], q);
  for (const q of ["555 010 0999", "15550100999"]) assert.deepEqual(find(q), [2], q);
});

test("a short number is a house number, not a piece of every phone", () => {
  assert.deepEqual(find("12"), [1]);
  assert.deepEqual(find("550"), [2]);
});

test("digits inside words are never taken for a phone", () => {
  assert.deepEqual(find("unit 0123"), []);
});

test("an email or a word from the notes", () => {
  assert.deepEqual(find("ana@example"), [1]);
  assert.deepEqual(find("other.test"), [3]);
  assert.deepEqual(find("4411"), [1]);
});

test("the box says so in all three languages", () => {
  const TL = loadTL();
  assert.match(TL.en.jobSearchPh, /phone/);
  assert.match(TL.es.jobSearchPh, /tel[ée]fono/);
  assert.match(TL.fr.jobSearchPh, /téléphone/);
});
