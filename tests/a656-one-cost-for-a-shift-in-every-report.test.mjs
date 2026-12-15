// A crew member's cost in the office reports counted unpaid breaks and shifts
// the office had refused, so it was higher than the Pay tab and the Business
// report say for the same person. Every report now asks shiftHourCost.
//
// Runs the functions out of website/dashboard.html. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const PAGE = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");

function fnSrc(name) {
  const start = PAGE.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} is not in dashboard.html`);
  let depth = 0;
  for (let i = PAGE.indexOf("{", start); i < PAGE.length; i++) {
    if (PAGE[i] === "{") depth++;
    else if (PAGE[i] === "}" && !--depth) return PAGE.slice(start, i + 1);
  }
  throw new Error(`${name} never closes`);
}

const NAMES = ["hoursOf", "breakRecorded", "breakHoursOf", "paidHoursOf", "shiftState", "isPerFootShift",
  "countedHoursOf", "shiftHourCost", "shiftOwner", "crewIndex", "renderDetailTables"];

function office({ employees, credits = [] }) {
  const els = {};
  const ctx = vm.createContext({
    employees, jobs: [{ sync_id: "j1", customer_name: "Smith" }], times: [], runs: [], arAging: [],
    employeesHavePay: true,
    perFootCredits: () => credits,
    $: (id) => (els[id] ||= { innerHTML: "" }),
    d: (s) => new Date(s), tr: (k) => `[${k}]`, esc: String, money: (n) => `$${Number(n || 0)}`,
    fmtHrs: (v) => String(v), dateLocale: () => "en-US", jobStatusLabel: String,
    jobBySync: (id) => ctx.jobs.find((j) => j.sync_id === id),
  });
  vm.runInContext(NAMES.map(fnSrc).join("\n"), ctx);
  return { ctx, els };
}

const shift = (day, from, to, over = {}) => ({
  employee_sync_id: "ana", job_sync_id: "j1", hourly_rate: 20,
  started_at: `2026-12-0${day}T${from}:00Z`, ended_at: `2026-12-0${day}T${to}:00Z`, ...over,
});
const ANA = { sync_id: "ana", name: "Ana", pay_type: "HOURLY" };
const YES = "2026-12-05T00:00:00Z";
const WEEK = [
  shift(1, "08:00", "16:30", { approved_at: YES, break_minutes: 30 }),   // 8 paid hours
  shift(2, "08:00", "12:00"),                                            // waiting: 4
  shift(3, "08:00", "18:00", { rejected_at: YES }),                      // refused: nothing
];

test("a person's card costs the paid hours, without the break and the refused shift", () => {
  const { ctx } = office({ employees: [ANA] });
  const [ana] = ctx.crewIndex(WEEK);
  assert.equal(ana.cost, 240, "12 hours at $20; it used to say $450");
  assert.equal(ana.hours, 12, "and the hours beside it are the ones it was made from");
  assert.deepEqual([ana.approvedH, ana.pendingH, ana.rejectedH], [8, 4, 10], "the refused hours stay visible in the sign-off bar");
  assert.equal(ana.shifts.length, 3, "and the refused shift stays in the list");
});

test("a refused shift that was signed off afterwards counts", () => {
  const { ctx } = office({ employees: [ANA] });
  assert.equal(ctx.shiftHourCost(shift(3, "08:00", "18:00", { rejected_at: YES, approved_at: YES })), 200);
});

test("a break nobody recorded is not a break, and a break longer than the shift is not a credit", () => {
  const { ctx } = office({ employees: [ANA] });
  assert.equal(ctx.shiftHourCost(shift(1, "08:00", "12:00", { break_minutes: null })), 80);
  assert.equal(ctx.shiftHourCost(shift(1, "08:00", "09:00", { break_minutes: 90 })), 0);
});

test("somebody paid by the foot costs their feet, not an old hourly rate on the shift", () => {
  const { ctx } = office({
    employees: [{ ...ANA, pay_type: "PER_FOOT" }],
    credits: [{ empSyncId: "ana", jobSyncId: "j1", pay: 1600 }],
  });
  assert.equal(ctx.crewIndex(WEEK)[0].cost, 1600);
});

test("the clock table marks a refused shift and puts no cost on it", () => {
  const { ctx, els } = office({ employees: [ANA] });
  ctx.renderDetailTables({}, WEEK.slice());
  const rows = els.repTimeRows.innerHTML.split("</tr>").filter((r) => r.includes("dt-date"));
  assert.match(rows[0], /\[repRejectedWord\]/);
  assert.match(rows[0], /dt-cost"[^>]*>\$0</);
  assert.match(rows[2], /dt-hours"[^>]*>8\.00</);
  assert.match(rows[2], /dt-cost"[^>]*>\$160</);
  assert.doesNotMatch(rows[2], /repRejectedWord/);
});

test("the crew table and its file are built from the same people as the cards", () => {
  const at = PAGE.indexOf("// Hours by crew\n");
  const block = PAGE.slice(at, PAGE.indexOf("barsH('chartCrew'", at));
  assert.ok(at > 0 && block.includes("crewIndex(timesIn)"), "a second sum here is how the two came to differ");
});

test("no page code prices a shift by its clock hours", () => {
  // Comments may quote the old line; code may not.
  const code = PAGE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const old = /(?:hoursOf\(t\)|\bh) ?\* ?\(t\.hourly_rate ?\|\| ?0\)/gi;
  assert.deepEqual(code.match(old) ?? [], []);
  assert.equal("b.cost += h * (t.hourly_rate || 0)".match(old)?.length, 1, "canary: the old line is still caught");
});
