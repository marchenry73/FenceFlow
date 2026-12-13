// Every Next in the new client wizard wrote all of that step's boxes back as
// they were when it opened. Going through "Finish setting up" could undo notes,
// a price or a crew member somebody had changed meanwhile, with no warning.
// Runs the real savers against boxes filled the way wizRenderStep fills them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const fn = (name) => {
  const i = html.search(new RegExp("\\n(async )?function " + name + "\\(")) + 1;
  assert.ok(i > 0, name);
  return html.slice(i, html.indexOf("\n}\n", i) + 3);
};
const SRC = ["localDayInput", "scheduledDatePatch", "wizPatchJob", "wizSaveEdited", "wizSaveWho", "wizSavePricing", "wizSaveSchedule"]
  .map(fn).join("\n");
const DAY = new Date(2026, 11, 14, 8).toISOString(), LATER = new Date(2026, 11, 21, 8).toISOString();

const START = {
  id: 7, sync_id: "S", customer_name: "Ann", phone: "555-0100", email: "a@x.test", address: "1 Elm", referral_source: "", notes: "gate code 1",
  tax_rate_percent: 7, markup_percent: 15, discount_percent: 0, labor_rate_per_ft: 8, labor_flat_fee: 0, minimum_job_charge: 200,
  minimum_labor_charge: 200, waste_percent: 0, gate_rate_per_ft: 20, teardown_enabled: false, teardown_feet: 0, teardown_flat_fee: 0,
  teardown_rate_per_ft: 0, trash_haul_fee: 0, scheduled_date: DAY, estimated_duration_hours: 4, assigned_employee_sync_id: "e9",
  deposit_amount: 0, hoa_name: "", hoa_email: "", hoa_approval_status: "NOT_REQUIRED", permit_number: "", permit_status: "NOT_REQUIRED", wizard_step: 1,
};
const BOXES = {
  wz_customer_name: "customer_name", wz_phone: "phone", wz_email: "email", wz_address: "address", wz_referral_source: "referral_source",
  wz_notes: "notes", wz_tax: "tax_rate_percent", wz_markup: "markup_percent", wz_discount: "discount_percent", wz_labor_ft: "labor_rate_per_ft",
  wz_labor_flat: "labor_flat_fee", wz_min_charge: "minimum_job_charge", wz_min_labor_charge: "minimum_labor_charge", wz_waste: "waste_percent",
  wz_gate_rate: "gate_rate_per_ft", wz_teardown_on: "teardown_enabled", wz_teardown_feet: "teardown_feet", wz_teardown_flat: "teardown_flat_fee",
  wz_teardown_ft: "teardown_rate_per_ft", wz_trash_haul: "trash_haul_fee", wz_sched_date: "scheduled_date", wz_sched_hours: "estimated_duration_hours",
  wz_sched_crew: "assigned_employee_sync_id", wz_deposit: "deposit_amount", wz_hoa_name: "hoa_name", wz_hoa_email: "hoa_email",
  wz_hoa_status: "hoa_approval_status", wz_permit_number: "permit_number", wz_permit_status: "permit_status",
};

/** The wizard open on START while the database already holds START + meanwhile. */
function open({ meanwhile = {}, type = {}, yes = false, revisit = false, read = "ok", src = SRC, close = false } = {}) {
  const row = { ...START, ...meanwhile }, updates = [], asked = [], said = [], el = {};
  const local = new Function(fn("localDayInput") + "return localDayInput;")();
  for (const [id, col] of Object.entries(BOXES)) {
    const v = START[col], box = typeof v === "boolean";
    const value = col === "scheduled_date" ? local(v) : String(v ?? "");
    el[id] = { type: box ? "checkbox" : "text", value, checked: v === true, filledWith: box ? v : value,
      closest: () => null, previousElementSibling: { textContent: col } };
  }
  // The crew member has left, so the picker has no such option and shows none.
  el.wz_sched_crew.value = el.wz_sched_crew.filledWith = "";
  for (const [id, v] of Object.entries(type)) el[id][typeof v === "boolean" ? "checked" : "value"] = v;
  const state = { wiz: { job: { ...START }, shown: { ...START }, revisit }, stale: 0, loads: 0 };
  const env = {
    $: (id) => el[id], state, jobs: [], num: (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; }, tr: (...a) => a.join("|"),
    msg: (_id, text) => said.push(text), d: (v) => new Date(v), dateLocale: () => "en-US",
    ask: async (q) => { asked.push(q); if (close) state.close(); return yes; },
    loadAll: async () => { state.loads++; }, wizPriceIsStale: async () => { state.stale++; },
    db: { from: () => ({
      select: (cols) => ({ eq: () => ({ maybeSingle: async () => {
        if (read === "thrown") throw new Error("offline");
        if (read === "error") return { data: null, error: { message: "busy" } };
        return { data: Object.fromEntries(cols.split(",").map((c) => [c, row[c]])), error: null };
      } }) }),
      update: (p) => ({ eq: () => ({ select: () => ({ maybeSingle: async () => { updates.push(p); Object.assign(row, p); return { data: { ...row }, error: null }; } }) }) }),
    }) },
  };
  // What the real one does after loadAll: the job is the fresh row, the boxes are not.
  const save = new Function(...Object.keys(env), `let wiz = state.wiz; state.close = () => { wiz = null; };
    function wizRefreshJob(){ wiz.job = { ...state.row }; }
    ${src}\nreturn { who: wizSaveWho, pricing: wizSavePricing, schedule: wizSaveSchedule };`)(...Object.values(env));
  state.row = row;
  return { row, updates, asked, said, state, ...save };
}

test("a box nobody touched is not written back over somebody else's change", async () => {
  const w = open({ meanwhile: { notes: "gate code 2", email: "new@x.test" }, type: { wz_phone: "555-0199" } });
  assert.equal(await w.who(), true);
  assert.deepEqual(w.updates, [{ phone: "555-0199", wizard_step: 2 }]);
  assert.equal(w.row.notes, "gate code 2");
  assert.deepEqual(w.asked, []);
});

test("the price step and the schedule step the same", async () => {
  const p = open({ meanwhile: { labor_rate_per_ft: 12 }, type: { wz_tax: "6.5", wz_teardown_on: true } });
  assert.equal(await p.pricing(), true);
  assert.deepEqual(p.updates, [{ tax_rate_percent: 6.5, teardown_enabled: true, wizard_step: 5 }]);
  assert.equal(p.state.stale, 1);
  const s = open({ meanwhile: { scheduled_date: LATER, deposit_amount: 900 }, type: { wz_hoa_name: "Oaks" } });
  assert.equal(await s.schedule(), true);
  assert.deepEqual(s.updates, [{ hoa_name: "Oaks", wizard_step: 7 }]);
  assert.equal(s.row.assigned_employee_sync_id, "e9", "a crew member the picker cannot show is not taken off");
});

test("the same box changed by both: shown and asked; No keeps theirs, and asks again next time", async () => {
  const w = open({ meanwhile: { notes: "dog bites" }, type: { wz_notes: "mine" } });
  assert.equal(await w.who(), false);
  assert.match(w.asked[0].body, /\nnotes: dog bites\n/);
  assert.equal(w.row.notes, "dog bites");
  assert.deepEqual(w.said, ["jobClashKept"]);
  assert.equal(w.state.loads, 1);
  assert.equal(await w.who(), false);
  assert.equal(w.asked.length, 2, "the refreshed job must not make the second Next silent");
  assert.deepEqual(w.updates, []);
});

test("No on the price step leaves the price alone", async () => {
  const w = open({ meanwhile: { markup_percent: 20 }, type: { wz_markup: "25" } });
  assert.equal(await w.pricing(), false);
  assert.equal(w.state.stale, 0);
  assert.deepEqual(w.updates, []);
});

test("Yes saves mine; a day is shown as a day", async () => {
  const w = open({ meanwhile: { scheduled_date: LATER }, type: { wz_sched_date: "2026-12-16" }, yes: true });
  assert.equal(await w.schedule(), true);
  assert.match(w.asked[0].body, /scheduled_date: Dec 21, 2026/);
  assert.equal(new Date(w.row.scheduled_date).getDate(), 16);
});

test("both typed the same thing: nothing to ask", async () => {
  const w = open({ meanwhile: { markup_percent: 25 }, type: { wz_markup: "25" } });
  assert.equal(await w.pricing(), true);
  assert.deepEqual(w.asked, []);
});

test("nothing edited: the step moves on, and a revisit writes nothing at all", async () => {
  const next = open();
  assert.equal(await next.who(), true);
  assert.deepEqual(next.updates, [{ wizard_step: 2 }]);
  const back = open({ revisit: true });
  assert.equal(await back.who(), true);
  assert.deepEqual(back.updates, []);
});

test("a failed look does not stop the save", async () => {
  for (const read of ["error", "thrown"]) {
    const w = open({ read, type: { wz_phone: "1" } });
    assert.equal(await w.who(), true, read);
    assert.equal(w.row.phone, "1");
  }
});

test("the wizard closed while asking: nothing is saved and nothing breaks", async () => {
  const w = open({ meanwhile: { notes: "x" }, type: { wz_notes: "mine" }, yes: true, close: true });
  assert.equal(await w.who(), false);
  assert.deepEqual(w.updates, []);
});

test("every box a step saves is one the step draws, and rendering notes what it held", () => {
  const steps = fn("wizStepWhoHtml") + fn("wizStepPricingHtml") + fn("wizStepScheduleHtml");
  const named = [...(fn("wizSaveWho") + fn("wizSavePricing") + fn("wizSaveSchedule")).matchAll(/(\w+):'(wz_\w+)'/g)];
  assert.deepEqual(named.map((m) => [m[2], m[1]]).sort(), Object.entries(BOXES).sort());
  for (const [, , id] of named) assert.ok(steps.includes(`id="${id}"`), id);
  const render = fn("wizRenderStep");
  assert.match(render, /wiz\.shown = \{ \.\.\.wiz\.job \}/);
  assert.ok(render.indexOf("el.filledWith =") > render.indexOf("wizWireWho()"), "after the pickers are filled");
});

test("CANARY: sending every box undoes their change", async () => {
  const src = SRC.replace("return el.filledWith === undefined ||", "return true ||");
  assert.notEqual(src, SRC);
  const w = open({ meanwhile: { notes: "gate code 2" }, type: { wz_phone: "1" }, yes: true, src });
  await w.who();
  assert.equal(w.row.notes, "gate code 1");
});
