// The morning email (r143, NOT APPLIED), three faults a reader found on 30 Dec:
// a switch saved from a browser in a zone behind the last one could send a
// second letter the same morning; a person no longer the owner or a manager was
// claimed (and the function called) every day for nothing; and a reader without
// SEE_MONEY still had three price columns read. No network, no Postgres: the SQL
// is read as text, the columns as the function sends them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MORNING_JOB_COLUMNS, MORNING_MONEY_COLUMNS, morningFacts } from "../supabase/functions/_shared/morning-email.ts";

const SQL = readFileSync(new URL("../supabase_r143_the_morning_email.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DUE = SQL.slice(SQL.indexOf("create or replace function private.morning_email_due"),
  SQL.indexOf("revoke all on function private.morning_email_due"));
const cols = (s) => s.split(",").map((c) => c.trim()).filter(Boolean);
const PRICES = ["accepted_total", "signed_contract_total", "amount_paid", "contract_total", "refunded_amount", "deposit_amount"];

test("a reader without SEE_MONEY has no price column read; one with it has all six", () => {
  assert.deepEqual(cols(MORNING_JOB_COLUMNS).filter((c) => PRICES.includes(c)), []);
  assert.deepEqual(cols(MORNING_MONEY_COLUMNS).sort(), [...PRICES].sort());
});

test("what is owed is still worked out from the money columns alone", () => {
  const now = new Date("2026-12-29T11:05:00Z");
  const done = { sync_id: "j1", status: "COMPLETED", customer_name: "Pat", address: "1 Test St", created_at: "2026-11-01T00:00:00Z",
    signed_at: "2026-11-02T00:00:00Z", accepted_total: 1000, contract_total: 1000, amount_paid: 400, deposit_amount: 0, refunded_amount: 0 };
  const owed = (seesMoney, job) => morningFacts([job], { now, timeZone: "America/New_York", seesMoney }).owed;
  assert.equal(owed(true, done).length, 1);
  const bare = Object.fromEntries(Object.entries(done).filter(([k]) => !PRICES.includes(k)));
  assert.deepEqual(owed(false, bare), []);
});

// Found by the 30 Dec review of the change above: "money is on it, so the quote
// never runs out" read the price columns, which only one of the two readers has.
test("the owner and a manager without SEE_MONEY are told of the same quotes waiting", () => {
  const now = new Date("2026-12-29T11:05:00Z");
  const quote = (id, sentDaysAgo, money) => ({ sync_id: id, status: "SENT", customer_name: id, address: id + " Test St",
    created_at: "2026-10-01T00:00:00Z", quote_sent_at: new Date(now - sentDaysAgo * 864e5).toISOString(),
    quote_last_sent_at: new Date(now - sentDaysAgo * 864e5).toISOString(), ...money });
  // Sent 40 days ago with a deposit taken by hand, and one sent 5 days ago.
  const jobs = [quote("old", 40, { amount_paid: 200, contract_total: 1000 }), quote("new", 5, { contract_total: 900 })];
  const bare = jobs.map((j) => Object.fromEntries(Object.entries(j).filter(([k]) => !PRICES.includes(k))));
  const waiting = (seesMoney, list) => morningFacts(list, { now, timeZone: "America/New_York", seesMoney }).quotes.map((l) => l.name);
  assert.deepEqual(waiting(true, jobs), waiting(false, bare));
  assert.deepEqual(waiting(false, bare), ["new"]);
});

test("due only when no letter has gone for today or a later day", () => {
  assert.match(DUE, /\(m\.last_day is null or m\.last_day < \(now\(\) at time zone m\.timezone\)::date\)/);
  assert.doesNotMatch(DUE, /is distinct from/, "a day ahead of today (another zone's) would count as not sent");
});

test("due only for somebody still the owner or a manager of that company", () => {
  assert.match(DUE, /exists \(select 1 from public\.profiles p\s+where p\.id = m\.profile_id and p\.company_id = m\.company_id\s+and p\.role::text in \('OWNER', 'MANAGER'\)\)/);
  // The clock asks the same rule before it calls the function at all.
  const ifDue = SQL.slice(SQL.indexOf("function private.send_morning_emails_if_due"));
  assert.match(ifDue, /where private\.morning_email_due\(m\)/);
  assert.match(SQL, /NOT APPLIED/);
});
