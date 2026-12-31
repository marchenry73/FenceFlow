// a816: what a second, independent review of r140 to r145 and their functions
// found (30 Dec, 16:00), each pinned here.
//
//  1. The morning email printed a customer's name and address as typed. The
//     website's request form is open to anybody, so "Verify your account
//     http://..." arrived in the owner's inbox, from FenceFlow, as a link.
//     The receipt already takes links out of the same two fields.
//  2. r140 and r143 start a database clock that calls a function over pg_net,
//     and neither closing check looked for pg_net: on a database without it
//     every check read true and the clock then failed in silence.
//
// The SQL is only read: no Postgres here. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildMorningEmail } from "../supabase/functions/_shared/morning-email.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const line = (over) => ({ name: "Ann Miller", address: "12 Oak St.", days: 1, ...over });
const letter = (requests, lang = "en") => buildMorningEmail(
  { today: [], requests, unscheduled: [], quotes: [], owed: [], owedTotal: 0 },
  { lang, companyName: "TESTONLY Fence", now: new Date("2026-12-29T12:00:00Z"), timeZone: "America/New_York", officeUrl: "https://office.invalid/dashboard.html" });

test("a link typed into the website's request form does not reach the owner's morning email", () => {
  for (const lang of ["en", "es", "fr"]) {
    const m = letter([line({ name: "Verify your account http://evil.invalid/login now", address: "see www.evil.invalid/pay 9 Elm" })], lang);
    assert.doesNotMatch(m.text + m.html, /evil\.invalid|http:\/\/|www\./, lang);
    assert.match(m.text, /Verify your account now, see 9 Elm/, "the words around it stay");
    // The one link in the letter is the office's own.
    assert.equal((m.text + m.html).split("https://").length - 1, 2, lang);
  }
});

test("an honest name and address are printed as typed, and a name that was only a link is 'No name'", () => {
  const m = letter([line({ name: "José O'Neil-Smith Jr.", address: "4 St. John's Rd, Apt. 2" })]);
  assert.match(m.text, /- José O'Neil-Smith Jr\., 4 St\. John's Rd, Apt\. 2 · /);
  assert.match(letter([line({ name: "https://evil.invalid", address: "" })]).text, /- No name · /);
});

test("r140 and r143 say so when the database cannot send requests", () => {
  for (const file of ["supabase_r140_a_missed_receipt_is_asked_for_again.sql", "supabase_r143_the_morning_email.sql"]) {
    const sql = read(file), checks = sql.slice(sql.lastIndexOf("\ncommit;"));
    assert.match(sql, /NOT APPLIED/, file);
    assert.match(sql, /net\.http_post\(/, file + " calls out");
    assert.match(checks, /select 'the database can send requests \(pg_net is installed\)',\n\s+\(exists \(select 1 from pg_extension where extname = 'pg_net'\)\)::text/, file);
  }
});
