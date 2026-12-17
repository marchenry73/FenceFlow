// WHAT THE CREW SEES ON A JOB IS CHOSEN IN ONE PLACE, and the choice reaches them.
//
// Three switches, in the phone's Settings (Crew view) and the office's. The
// office half is run for real here against a stand-in server.
//
// Run:  node --test tests/a641-what-the-crew-sees.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/dashboard.html");
const APP = "app/src/main/java/com/fenceestimator/app/";
const CODE = PAGE.slice(PAGE.indexOf("const CREW_VIEW ="), PAGE.indexOf("async function loadPaymentMethods(){"));

function office({ stored = {}, role = "OWNER", readError = null, saveError = null, drops = false } = {}) {
  const els = { crewSeePhone: {}, crewSeeNotes: {}, crewSeeWalk: {}, crewViewMsg: {} };
  const said = [], sent = [];
  const env = {
    $: id => els[id], profile: { company_id: "c", role }, canEdit: () => role === "OWNER" || role === "MANAGER",
    tr: (k, a) => k + (a ? " " + a : ""), msg: (b, t, k) => said.push([t, k]), console: { error() {} },
    db: {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => readError
        ? { data: null, error: readError }
        : { data: { crew_show_phone: null, crew_show_notes: null, crew_show_walkthrough: null, ...stored }, error: null } }) }) }),
      rpc: async (n, p) => { sent.push(p.new_settings); if (!saveError && !drops) Object.assign(stored, p.new_settings); return { error: saveError }; },
    },
  };
  const api = new Function(...Object.keys(env), CODE + "\nreturn { loadCrewView, saveCrewView };")(...Object.values(env));
  return { els, said, sent, stored, ...api };
}

test("never chosen reads as shown", async () => {
  const o = office(); await o.loadCrewView();
  for (const id of ["crewSeePhone", "crewSeeNotes", "crewSeeWalk"]) assert.deepEqual([o.els[id].checked, o.els[id].disabled], [true, false]);
});
test("switching one off sends that one only, and is said once it is stored", async () => {
  const o = office(); await o.loadCrewView();
  o.els.crewSeePhone.checked = false; await o.saveCrewView("crewSeePhone");
  assert.deepEqual(o.sent, [{ crew_show_phone: false }]);
  assert.equal(o.els.crewSeePhone.checked, false);
  assert.deepEqual(o.said.at(-1), ["cvs_saved", "ok"]);
});
test("a save that did not land says so and the box goes back", async () => {
  for (const bad of [{ saveError: { message: "no" } }, { drops: true }]) {
    const o = office(bad); await o.loadCrewView();
    o.els.crewSeeNotes.checked = false; await o.saveCrewView("crewSeeNotes");
    assert.equal(o.els.crewSeeNotes.checked, true);
    assert.equal(o.said.at(-1)[1], "err");
  }
});
test("a failed read leaves them shut, and a salesperson cannot change them", async () => {
  const o = office({ readError: { message: "x" } }); await o.loadCrewView();
  assert.equal(o.els.crewSeePhone.disabled, true);
  const s = office({ role: "SALES" }); await s.loadCrewView(); await s.saveCrewView("crewSeePhone");
  assert.deepEqual([s.els.crewSeePhone.disabled, s.sent.length], [true, 0]);
});
test("the server's list for crew phones carries the three, and still no price", () => {
  const sql = read("supabase_r98_crew_phones_hear_what_to_show.sql");
  const list = sql.slice(sql.indexOf("array["), sql.indexOf("]) k"));
  for (const k of ["crew_show_phone", "crew_show_notes", "crew_show_walkthrough"]) assert.ok(list.includes(`'${k}'`), k);
  assert.doesNotMatch(list, /markup|labor_rate|tax_rate|min_|gate_rate|payment/);
});
test("the crew's screen obeys each one, and the safety parts obey none", () => {
  const s = read(APP + "ui/crew/CrewJobScreen.kt");
  assert.equal((s.match(/currentJob\.phone\.isNotBlank\(\)/g) || []).length, (s.match(/crewSeesPhone && currentJob\.phone\.isNotBlank\(\)/g) || []).length);
  assert.match(s, /crewSeesNotes && currentJob\.notes/);
  assert.match(s, /if \(crewProfile\.crewSeesWalkthrough\) item \{\s*StepSection\(\s*title = stringResource\(R\.string\.crew_walkthrough\)/);
  // The second phone is a phone. How to get in (a687) is for the crew, and hidden by none of the three,
  // only from somebody taken off the job.
  assert.equal((s.match(/currentJob\.secondPhone\.isNullOrBlank\(\)/g) || []).length, 1);
  assert.match(s, /crewSeesPhone && !currentJob\.secondPhone\.isNullOrBlank\(\)/);
  assert.match(s, /\n\s+if \(!kept && !currentJob\.siteAccess\.isNullOrBlank\(\)\) \{/);
  assert.equal((s.match(/crewProfile\.crewSees/g) || []).length, 5);
});
test("the job page does not print a phone number for somebody who may not see one", () => {
  const s = read(APP + "ui/jobs/JobDetailScreen.kt");
  assert.match(s, /currentJob\.phone\.takeIf \{ session\.canSeeCustomerContact \}/);
  assert.match(s, /val showNotes = profile\.crewShowNotes != false \|\| session\.seesAllJobs/);
});
test("a preferred manufacturer can be taken off again", () => {
  assert.match(read(APP + "ui/settings/SettingsScreen.kt"), /set_none_selected\)\) \},\s*onClick = \{ local = local\.copy\(preferredManufacturerId = 0L\)/);
});
