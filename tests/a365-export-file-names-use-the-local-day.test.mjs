// a365 -- EXPORT FILE NAMES CARRY THE DAY THE OWNER TOOK THEM, NOT THE UTC DAY.
//
//   node --test tests/a365-export-file-names-use-the-local-day.test.mjs
//
// WHY THIS EXISTS. admin.html's two CSV exports (clients, audit log) and the
// office's data export ZIP and backup JSON named their files with
// new Date().toISOString().slice(0,10), the UTC day. An export taken after 7pm
// in New York was filed as tomorrow's, so "last Friday's backup" was the file
// dated Saturday. The names now use the viewer's local day: admin.html's
// localDayStamp, and the office's existing localDayInput (a342).
//
// The backup's "taken" field and the ZIP manifest keep the full ISO moment with
// its Z: that is exact, and it is not what anyone files the export under.
//
// WHAT IT CHECKS.
//   1. localDayStamp is the local day late and early in the day, zero-padded
//      (positive control: in New York the old expression says tomorrow at 21:00).
//   2. Every export name on both pages uses the local helper, and no download
//      name on any page is built from toISOString().

// Set before any Date is made, so the New York case is real where the platform
// honours a runtime TZ; that assertion is skipped where it doesn't.
process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(resolve(ROOT, "website", f), "utf8").split("\r\n").join("\n");
const admin = read("admin.html");
const office = read("dashboard.html");

const head = "function localDayStamp(d = new Date()) {";
const at = admin.indexOf(head);
assert.ok(at >= 0, `admin.html is missing: ${head}`);
const helperSrc = admin.slice(at, admin.indexOf("\n}\n", at)) + "\n}";
const localDayStamp = new Function(helperSrc + "\nreturn localDayStamp;")();
const inNewYork = new Date(2026, 11, 11).getTimezoneOffset() === 300;

test("localDayStamp is the viewer's own day, zero-padded", () => {
  for (const [h, m] of [[0, 5], [8, 0], [19, 30], [23, 59]]) {
    assert.equal(localDayStamp(new Date(2026, 11, 11, h, m)), "2026-12-11", `${h}:${m} local`);
  }
  assert.equal(localDayStamp(new Date(2027, 0, 3, 9)), "2027-01-03", "month and day are zero-padded");
  assert.match(localDayStamp(), /^\d{4}-\d{2}-\d{2}$/, "no argument means today");
});

test("in New York at 9pm, the file is dated today, not tomorrow", { skip: !inNewYork && "runtime TZ not honoured here" }, () => {
  const ninePm = new Date(2026, 11, 11, 21, 0);
  // POSITIVE CONTROL: the old expression dated it the 12th.
  assert.equal(ninePm.toISOString().slice(0, 10), "2026-12-12");
  assert.equal(localDayStamp(ninePm), "2026-12-11");
});

test("every export name uses the local day", () => {
  for (const name of ["fenceflow-clients-", "fenceflow-audit-"]) {
    assert.ok(admin.includes("a.download = `" + name + "${localDayStamp()}.csv`"), `admin.html ${name}`);
  }
  assert.ok(office.includes("a.download = `fenceflow-export-${localDayInput(stamp)}.zip`"), "office ZIP");
  assert.ok(office.includes("a.download = `fenceflow-backup-${localDayInput(stamp)}.json`"), "office backup");
  // The exact moment stays in the file itself.
  assert.ok(office.includes("`taken: ${stamp}`") && office.includes("taken: stamp,"), "manifest keeps the ISO moment");
});

test("no page names a download from toISOString()", () => {
  const pages = readdirSync(resolve(ROOT, "website")).filter((f) => f.endsWith(".html"));
  assert.ok(pages.length > 5, "found the pages");
  const bad = [];
  for (const f of pages) {
    read(f).split("\n").forEach((line, i) => {
      if (/\.download\s*=/.test(line) && /toISOString|stamp\.slice\(0,\s*10\)/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
  // PLANTED: the old line is caught by the same pattern.
  const old = "  a.download = `fenceflow-audit-${new Date().toISOString().slice(0, 10)}.csv`;";
  assert.ok(/\.download\s*=/.test(old) && /toISOString/.test(old));
});
