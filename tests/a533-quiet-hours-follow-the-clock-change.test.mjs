// Quiet hours mean the company's own clock, in winter as well as in summer.
//
// THE DEFECT. The zone was turned into hours with a fixed table of SUMMER
// offsets. From November to March a New York company's "no messages from 9pm
// to 8am" really ran 8pm to 7am, so customers were emailed, and the office's
// phones buzzed, from seven in the morning.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as office from "../website/js/lib/follow-ups.mjs";

const WINTER = new Date("2026-01-15T12:30:00Z");
const SUMMER = new Date("2026-07-15T12:30:00Z");
/** [zone, winter, summer] */
const ZONES = [
  ["America/New_York", -5, -4], ["America/Chicago", -6, -5], ["America/Denver", -7, -6],
  ["America/Phoenix", -7, -7], ["America/Los_Angeles", -8, -7], ["America/Anchorage", -9, -8],
  ["Pacific/Honolulu", -10, -10],
];

for (const [name, lib] of [["server", server], ["office", office]]) {
  test(`${name}: every zone offered has its winter and its summer hours`, () => {
    for (const [zone, winter, summer] of ZONES) {
      assert.equal(lib.approximateUtcOffsetHours(zone, WINTER), winter, `${zone} in January`);
      assert.equal(lib.approximateUtcOffsetHours(zone, SUMMER), summer, `${zone} in July`);
    }
  });

  test(`${name}: half past seven on a January morning is still quiet, half past eight is not`, () => {
    const quiet = (iso) => {
      const at = new Date(iso);
      return lib.isQuietHour(at, 21, 8, lib.approximateUtcOffsetHours("America/New_York", at));
    };
    assert.equal(quiet("2026-01-15T12:30:00Z"), true, "7:30am");
    assert.equal(quiet("2026-01-15T13:30:00Z"), false, "8:30am");
    assert.equal(quiet("2026-01-16T01:30:00Z"), false, "8:30pm");
    assert.equal(quiet("2026-01-16T02:30:00Z"), true, "9:30pm");
    assert.equal(quiet("2026-07-15T11:30:00Z"), true, "7:30am in July");
    assert.equal(quiet("2026-07-15T12:30:00Z"), false, "8:30am in July");
  });

  test(`${name}: it changes at the hour the clocks do`, () => {
    const ny = (iso) => lib.approximateUtcOffsetHours("America/New_York", new Date(iso));
    assert.deepEqual([ny("2026-03-08T06:59:00Z"), ny("2026-03-08T07:01:00Z")], [-5, -4]);
    assert.deepEqual([ny("2026-11-01T05:59:00Z"), ny("2026-11-01T06:01:00Z")], [-4, -5]);
  });

  test(`${name}: a zone nobody can read is a whole number of hours, never a crash`, () => {
    for (const zone of ["Not/AZone", "", null, undefined]) {
      assert.equal(lib.approximateUtcOffsetHours(zone, WINTER), -5, String(zone));
    }
  });
}

test("the office's list is empty while the sender is being quiet on a winter morning", () => {
  const settings = { ...office.DEFAULT_SETTINGS, enabled: true, new_lead_not_contacted_enabled: true,
    quiet_hours_start: 21, quiet_hours_end: 8, timezone: "America/New_York", daily_cap: 10 };
  const jobs = [{ sync_id: "j1", status: "DRAFT", email: "pat@example.test", created_at: "2026-01-01T12:00:00Z" }];
  assert.deepEqual(office.previewDueFollowUps(jobs, settings, WINTER, 0), []);
  // Control: the same lead is listed an hour later.
  assert.equal(office.previewDueFollowUps(jobs, settings, new Date("2026-01-15T13:30:00Z"), 0).length, 1);
});
