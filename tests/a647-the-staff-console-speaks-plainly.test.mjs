// The Pricing drift screen named database rules, and said another company's row
// could not be changed. That stopped being true on 13 December 2026. Its rows
// gave eight letters of an id where the company's name belongs.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a647-the-staff-console-speaks-plainly.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/admin.html", "utf8");
const KEYS = ["driftNoteBody", "driftMarkNoRowsMsg", "driftSub", "driftNoneVisible", "releasesSub",
  "adminFlagButNoAccess", "platformBlindNotVisible", "crashMarkSeenDidNothing"];
const texts = (key) => [...src.matchAll(new RegExp(`\\b${key}:'((?:[^'\\\\]|\\\\.)*)'`, "g"))].map((m) => m[1]);

test("no database or tool name in what these screens say, in any language", () => {
  for (const key of KEYS) {
    const all = texts(key);
    assert.equal(all.length, 3, `${key}: one text a language`);
    for (const t of all) assert.doesNotMatch(t, /[a-z]+_[a-z]+|\bpolicy\b|\bCLI\b|\(\)/, `${key}: ${t}`);
  }
  // Control: the old words would have been caught.
  assert.match("pricing_drift has no admin update policy yet", /[a-z]+_[a-z]+|\bpolicy\b/);
});

test("the address still reaches the refusal that names it", () => {
  for (const t of texts("adminFlagButNoAccess")) assert.equal(t.split("%s").length, 2);
  for (const t of texts("driftNoteBody")) assert.doesNotMatch(t, /%s/, "nothing is passed to it any more");
});

function draw(clients, rows) {
  const a = src.indexOf("function renderDrift()");
  const body = src.slice(a, src.indexOf("\n}\n", a) + 2);
  const els = {};
  new Function("$", "tr", "esc", "money", "day", "document", "drift", "clients", body + "\nrenderDrift();")(
    (id) => (els[id] ||= {}), (k) => k, (s) => String(s ?? "").replace(/</g, "&lt;"), (n) => "$" + n, () => "day",
    { querySelectorAll: () => [] }, rows, clients);
  return els.driftRows.innerHTML;
}
const row = { id: "d1", company_id: "c0000000-1", job_sync_id: "j0000000-1", office_total: 1000, phone_total: 900 };

test("a difference names its company, and falls back to the id", () => {
  const named = draw([{ id: "c0000000-1", name: "Sample <b>Fence" }], [row]);
  assert.match(named, />Sample &lt;b>Fence</);
  assert.match(draw([], [row]), />c0000000…</);
  // Still a gap, never the two totals: a customer's price is not staff business.
  assert.match(named, /driftApart/);
  assert.doesNotMatch(named, /\$1000|\$900/);
});
