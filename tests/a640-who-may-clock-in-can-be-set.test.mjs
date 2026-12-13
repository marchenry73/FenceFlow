// WHO MAY CLOCK IN CAN BE SET WHERE THE OWNER LOOKS FOR IT.
//
// The phone's Settings had a "Crew view" card whose switch had moved to each
// person, leaving one sentence behind; the owner read it as an empty card. The
// office had no such control at all, though the server kept the answer.
// Also here: no screen may promise a timed job sooner than it runs
// (docs/TIMED_JOBS.md).
//
// Run:  node --test tests/a640-who-may-clock-in-can-be-set.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/dashboard.html");
const APP = "app/src/main/java/com/fenceestimator/app/ui/settings/";
const fn = name => {
  const start = PAGE.indexOf("async function " + name + "(");
  return PAGE.slice(start, PAGE.indexOf("\n}\n", start) + 3);
};

async function save(openEmp, clock, seesPay = true) {
  const sent = [];
  const box = value => ({ value, disabled: false, classList: { remove() {} } });
  const els = {
    e_name: box("Ana"), e_role: box("Crew"), e_phone: box(""), e_email: box(""), e_notes: box(""),
    e_hourly_rate: box("25"), e_pay_type: box("HOURLY"), e_per_foot_rate: box(""),
    e_profile_id: box(""), e_can_clock_in: box(clock), saveEmp: box(), empOverlay: box(),
  };
  const answer = row => { sent.push(row); return Promise.resolve({ data: [{ id: 1, sync_id: "s" }], error: null }); };
  const env = {
    $: id => els[id], canEdit: () => true, employeesHavePay: seesPay, num: v => Number(v) || 0,
    msg() {}, tr: k => k, openEmp, linkedElsewhereMap: () => new Map(), profile: { company_id: "c" },
    loadAll: async () => {}, sw: null, swCurrentKey() {}, swRenderStep() {}, sendCrewInvite: async () => {},
    db: { from: () => ({
      insert: row => ({ select: () => answer(row) }),
      update: row => ({ eq: () => ({ select: () => answer(row) }) }),
    }) },
  };
  await new Function(...Object.keys(env), fn("saveEmp") + "\nreturn saveEmp;")(...Object.values(env))();
  return sent[0];
}
const ana = { id: 1, name: "Ana", role: "Crew", hourly_rate: 25, pay_type: "HOURLY", can_clock_in: true };

test("the office can switch a person's clock-in off and on again", async () => {
  assert.deepEqual(await save(ana, "no"), { can_clock_in: false });
  assert.deepEqual(await save({ ...ana, can_clock_in: false }, "yes"), { can_clock_in: true });
});
test("an unrelated save leaves the answer alone, and so does an account that cannot see it", async () => {
  assert.ok(!("can_clock_in" in await save({ ...ana, can_clock_in: false }, "no")));
  assert.ok(!("can_clock_in" in await save({ id: 1, name: "Ana", role: "Crew" }, "yes", false)));
});
test("a new person carries the choice", async () => {
  assert.equal((await save(null, "no")).can_clock_in, false);
});
test("the form opens on the stored answer", () => {
  assert.match(fn("showEmp"), /clockSel\.value = openEmp\?\.can_clock_in === false \? 'no' : 'yes'/);
});
test("the phone's Crew view card holds a switch per person, saved onto a fresh copy of them", () => {
  const screen = read(APP + "SettingsScreen.kt");
  const card = screen.slice(screen.indexOf("SettingsCardId.CREW_VIEW ->"), screen.indexOf("SettingsCardId.JOB_DEFAULTS ->"));
  assert.match(card, /crew\.forEach/);
  assert.match(card, /viewModel\.setCanClockIn\(person\.id, on\)/);
  assert.match(card, /session\.canSeePay/);
  const model = read(APP + "SettingsViewModel.kt");
  assert.match(model, /getAllEmployees\(\)\.firstOrNull \{ it\.id == employeeId \}[\s\S]{0,160}now\.copy\(canClockIn = allowed\)/);
  assert.match(model, /fun setCanClockIn[\s\S]{0,80}if \(guestDemo\(\)\) return/);
});
test("no screen promises the timed work sooner than it happens", () => {
  for (const l of ["en", "es", "fr"]) {
    const t = read(`website/js/i18n/${l}.mjs`);
    assert.doesNotMatch(t, /server (checks these|every) every hour|revisa(n)? (en el servidor )?cada hora|toutes les heures[.,]|every 5 minutes otherwise/);
  }
  assert.match(read("app/src/main/res/values/strings.xml"), /jd_quote_scheduled_ok">Queued for %1\$s\. It leaves within about 5 minutes after/);
});
