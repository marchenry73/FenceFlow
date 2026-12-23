// a735: a failed read of the company's "at the job" radius is asked again.
//
// loadClockPlaceRadius() noted "read" BEFORE it asked, so one lost request
// (both doors: company_settings and crew_settings) left the page judging every
// punch by the 500 ft default until a reload. A company that set 1500 ft then
// saw "820 ft away" in red on Clock In / Out and, since a734, "2 clock taps
// away from the job" on the weekly timesheet: an accusation the company's own
// rule does not make. A second renderTime() started while the first was still
// asking also returned at once and painted with 500.
//
// The page's own functions run here against a fake database; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";
import { clockRadiusFt, punchFlags } from "../website/js/lib/clock-place.mjs";

const PRELUDE = "let clockPlaceRadiusFt = clockRadiusFt(null);\nlet clockPlaceRadiusRead = false;\nlet clockPlaceRadiusAsk = null;";

function page({ settings, crew }) {
  const asked = { settings: 0, crew: 0 };
  const scope = {
    clockRadiusFt,
    profile: { company_id: "c1" },
    db: {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { asked.settings++; return settings(asked.settings); } }) }) }),
      rpc: async () => { asked.crew++; return crew(asked.crew); },
    },
  };
  const api = load(["loadClockPlaceRadius", "companySettingsRow", "settingOr"], scope, PRELUDE,
    { radius: "() => clockPlaceRadiusFt" });
  return { ...api, asked };
}

// A punch 820 ft from the job: away by 500 ft, at the job by the company's 1500.
const SHIFT = { clock_in_fix: "ok", clock_in_lat: 40, clock_in_lng: -75, clock_in_distance_ft: 820 };
const awayBy = (radius) => punchFlags([SHIFT], () => null, radius).away;

test("a read that failed on both doors is asked again, and the company's radius then judges", async () => {
  const lost = { data: null, error: { message: "Failed to fetch" } };
  const p = page({
    settings: (n) => (n === 1 ? lost : { data: { settings: { clock_location_radius_ft: 1500 } }, error: null }),
    crew: () => { throw new Error("Failed to fetch"); },
  });
  await p.loadClockPlaceRadius();
  assert.equal(p.radius(), 500, "nothing was read: the default stands for this paint");
  assert.equal(awayBy(p.radius()), 1);
  await p.loadClockPlaceRadius();
  assert.equal(p.asked.settings, 2, "the failed read was never asked again: 500 ft until a reload");
  assert.equal(p.radius(), 1500);
  assert.equal(awayBy(p.radius()), 0, "a punch inside the company's own radius is still called away");
});

test("an answer is read once per page, whichever door gave it", async () => {
  const own = page({
    settings: () => ({ data: { settings: { clock_location_radius_ft: 900 } }, error: null }),
    crew: () => ({ data: null, error: null }),
  });
  await own.loadClockPlaceRadius();
  await own.loadClockPlaceRadius();
  assert.equal(own.radius(), 900);
  assert.deepEqual(own.asked, { settings: 1, crew: 0 });

  // A login that may not read company_settings: the phones' door answers.
  const crewDoor = page({
    settings: () => ({ data: null, error: null }),
    crew: () => ({ data: { clock_location_radius_ft: 2000 }, error: null }),
  });
  await crewDoor.loadClockPlaceRadius();
  await crewDoor.loadClockPlaceRadius();
  assert.equal(crewDoor.radius(), 2000);
  assert.deepEqual(crewDoor.asked, { settings: 1, crew: 1 });

  // The phones' door answered with no radius set: the default IS the answer.
  const unset = page({
    settings: () => ({ data: { settings: {} }, error: null }),
    crew: () => ({ data: { clock_location_radius_ft: null }, error: null }),
  });
  await unset.loadClockPlaceRadius();
  await unset.loadClockPlaceRadius();
  assert.equal(unset.radius(), 500);
  assert.deepEqual(unset.asked, { settings: 1, crew: 1 });
});

test("a second caller waits for the read under way instead of painting with the default", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const p = page({
    settings: async () => { await gate; return { data: { settings: { clock_location_radius_ft: 1500 } }, error: null }; },
    crew: () => ({ data: null, error: null }),
  });
  const first = p.loadClockPlaceRadius();
  let secondDone = false;
  const second = p.loadClockPlaceRadius().then(() => { secondDone = true; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(secondDone, false, "the second caller went on to paint before the radius was read");
  release();
  await Promise.all([first, second]);
  assert.equal(p.radius(), 1500);
  assert.equal(p.asked.settings, 1, "one read, shared");
});
