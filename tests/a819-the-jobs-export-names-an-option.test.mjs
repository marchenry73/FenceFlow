// a819: the Jobs list's export had no option column (a759's "Left"). The list
// marks a Good/Better/Best option on screen, but the CSV did not, so three
// options of one quote read in a spreadsheet as three quotes: a pipeline three
// times its size, and no way to tell which one she took.
//
// The page's own jobsCsv, with the real optionMarks / optionCsvCell.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src } from "./a27-pricelist-lib.mjs";
import { optionMarks, optionCsvCell } from "../website/js/lib/job-options.mjs";

const job = (id, extra = {}) => ({ id, sync_id: id, status: "SENT", price: 1000, amount_paid: 0, customer_name: "Kim", ...extra });

function csv(list, marks, money = true) {
  const P = load(["jobsCsv", "netPaid", "jobCrewList", "openAssignmentsFor", "jobOwedOf", "customerMoney", "owedAgainstOf",
    "cancelledKeptOf", "cancelledRefundDueOf", "stillOwed", "balanceOf", "jobHasCrew"], {
    jobs: list, jobAssignments: [], workerBySync: () => null, contractTotalOf: (j) => j.price,
    canSeeMoney: () => money, optionCsvCell, d: (s) => new Date(s),
  });
  const [header, rows] = marks === undefined ? P.jobsCsv(list, () => "") : P.jobsCsv(list, () => "", marks);
  return { header, rows: rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))) };
}

const GROUP = [
  { id: 1, option_group: "g", option_label: "Good", status: "SENT" },
  { id: 2, option_group: "g", option_label: "Better", status: "SENT", quote_approved_at: "2026-12-30T10:00:00Z" },
  { id: 3, option_group: "g", option_label: "", status: "SENT" },
  { id: 7, option_group: "h", option_label: "", status: "SENT" },
  { id: 8, option_group: "h", option_label: "", status: "SENT" },
];

test("each option says which it is, and which one she chose", () => {
  const { header, rows } = csv([job(1), job(2), job(3), job(7), job(4)], optionMarks(GROUP));
  assert.equal(header.at(-1), "Option");
  assert.deepEqual(rows.map((r) => r.Option),
    ["Good (not chosen)", "Better (chosen)", "One of 3 options (not chosen)", "One of 2 options", ""]);
});

test("a company with no options exports exactly what it did before, header and rows", () => {
  const list = [job(4), job(5, { status: "ACCEPTED" })];
  for (const money of [true, false]) {
    const before = csv(list, undefined, money), none = csv(list, optionMarks([]), money);
    assert.deepEqual(none, before);
    assert.ok(!before.header.includes("Option"));
    assert.equal(before.header.at(-1), "Notes");
  }
});

test("the first columns stay put, and every row is as long as the header, with or without money", () => {
  for (const money of [true, false]) {
    const { header, rows } = csv([job(1), job(4)], optionMarks(GROUP), money);
    assert.deepEqual(header.slice(0, 5), ["Customer", "Address", "Status", "Scheduled", "Paid"]);
    assert.ok(rows.every((r) => Object.keys(r).length === header.length && !Object.values(r).includes(undefined)));
  }
});

test("the cell's words, alone", () => {
  assert.equal(optionCsvCell(null), "");
  assert.equal(optionCsvCell({ label: "6 ft vinyl", size: 2, chosen: false, otherChosen: false }), "6 ft vinyl");
});

test("the button hands the page's marks to the export", () => {
  assert.match(src, /\.\.\.jobsCsv\(picked, v => v \? d\(v\)\.toLocaleDateString\(\) : '', jobOptionMarks\)\)/);
  assert.match(src, /import \{[^}]*\boptionCsvCell\b[^}]*\} from '\.\/js\/lib\/job-options\.mjs'/);
});
