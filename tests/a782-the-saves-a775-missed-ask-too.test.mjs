// a782 -- the saves a775 missed ask too, and a late crew-sheet answer draws nothing.
//
// FOUND BY THE 28 DEC REVIEW of a775 and a776 (both on this branch, a775's
// fault itself LIVE). a775 put notANumber in seven saves. Six more read a
// number box with num() or as text and were not asked:
//   - the setup wizard's Rates step: "15%" in Markup went into the COMPANY's
//     settings as 0, and every new job was priced with it;
//   - the New client wizard's Copy link / Open quote / Mark sent: "$1500" in
//     an unset Deposit reads '' like the box it started as, so "nothing typed"
//     answered true before wizSaveSchedule's own question, and the customer's
//     link went out with no deposit and no word;
//   - the wizard's "add the missing catalog item": "$4.50" made a catalog item
//     at 0 on every phone;
//   - the time correction's and the missed shift's Break box: "30m" read as
//     "left blank", so the break was not recorded and was paid;
//   - the build template window: "6ft" saved a 0 height, width or spacing.
// And a776 made the crew sheet read the logins at every open: an answer that
// came after another sheet had been opened and closed put the sheet back up.
//
// The page's own functions run, lifted out of dashboard.html, with stand-ins
// for the DOM and a database that must not be reached.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a782-the-saves-a775-missed-ask-too.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unreadableNumberBox, numberBoxLabel } from "../website/js/lib/number-boxes.mjs";

const SRC = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function grabFn(name) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(SRC);
  if (!m) throw new Error("function not found: " + name);
  const start = m.index + m[1].length;
  const open = SRC.indexOf("{", SRC.indexOf(")", start));
  let depth = 0;
  for (let j = open; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
}

/** The line that asks, taken out: the function as it was before this fix. */
const unasked = (s) => {
  const out = s.replace(/\n[^\n]*notANumber\(\[[^\]]*\][^\n]*\n/, "\n");
  assert.notEqual(out, s, "the question is no longer in the function");
  return out;
};

function run(fnName, { bad = [], mutate = (s) => s, more = "" } = {}) {
  const els = {}, msgs = [], touched = [];
  const $ = (id) => (els[id] ||= {
    id, value: "", checked: false, disabled: false, style: {}, focused: false,
    validity: { badInput: bad.includes(id) }, labels: [], focus() { this.focused = true; },
  });
  const db = new Proxy({}, { get: (_, k) => (...a) => { touched.push(String(k)); throw new Error("the database was reached: " + String(k)); } });
  const env = { $, db, unreadableNumberBox, numberBoxLabel, tr: (k, ...a) => [k, ...a].join("|"),
    msg: (box, text, kind) => msgs.push({ box, text, kind }) };
  const fn = new Function("env", `
    const { $, db, tr, msg, unreadableNumberBox, numberBoxLabel } = env;
    const num = (v) => Number(v) || 0, canEdit = () => true, canCorrectTime = () => true;
    const profile = { company_id: "co-1", role: "MANAGER" }, employees = [];
    let sw = { settings: {} }, wiz = { job: { id: 7 }, step: 7 }, wizCatAdding = false;
    let fixingShift = { id: 5, sync_id: "shift-5" }, tplDraftSpec = {}, openTpl = null, tplDerivedFrom = null;
    const openAddTime = { id: "new-shift" };
    const planWorkerChange = () => ({ patch: {} }), fixTimeClockPatch = () => ({});
    const wizLockedSpacing = () => false, readTypeBlockFields = () => {};
    ${more}
    ${grabFn("notANumber")}
    ${mutate(grabFn(fnName))}
    return ${fnName};
  `)(env);
  return { fn, els, msgs, touched, $ };
}

const refused = (r, box, where) => {
  assert.equal(r.touched.length, 0, "nothing may reach the database");
  assert.equal(r.msgs.length, 1, "one sentence says why");
  assert.deepEqual([r.msgs[0].box, r.msgs[0].kind], [where, "err"]);
  assert.match(r.msgs[0].text, /^numUnreadable(Any)?Err/);
  assert.equal(r.els[box].focused, true, "the box that is wrong gets the cursor");
};

test("setup wizard, Rates: '15%' in any of the seven boxes is refused and the step does not go on", async () => {
  for (const id of ["sw_labor_rate", "sw_labor_flat", "sw_markup", "sw_tax", "sw_min", "sw_gate_rate", "sw_waste"]) {
    const r = run("swSaveRates", { bad: [id] });
    assert.equal(await r.fn(), false, "false keeps the wizard on the step");
    refused(r, id, "swMsg");
  }
});

test("setup wizard, Rates, as it was: the save went on to write markup 0", async () => {
  const r = run("swSaveRates", { bad: ["sw_markup"], mutate: unasked });
  await assert.rejects(r.fn(), /the database was reached: rpc/);
});

/* Copy link, Open quote and Mark sent all pass through wizSaveScheduleFirst.
   The boxes stand as they were filled: an unset deposit is ''. */
const scheduleScreen = (opts) => {
  const r = run("wizSaveScheduleFirst", { ...opts, more: "const wizSaveSchedule = async () => { throw new Error('saved'); };" });
  for (const id of ["wz_sched_date", "wz_sched_hours", "wz_sched_crew", "wz_deposit", "wz_hoa_name", "wz_hoa_email",
    "wz_hoa_status", "wz_permit_number", "wz_permit_status"]) r.$(id).filledWith = "";
  return r;
};

test("New client wizard, Copy link: '$1500' in an unset Deposit stops the link", async () => {
  for (const id of ["wz_deposit", "wz_sched_hours"]) {
    const r = scheduleScreen({ bad: [id] });
    assert.equal(await r.fn(), false, "false is what stops Copy link, Open quote and Mark sent");
    refused(r, id, "wizMsg");
  }
});

test("New client wizard, Copy link, as it was: 'nothing typed', and the link went out with no deposit", async () => {
  const r = scheduleScreen({ bad: ["wz_deposit"], mutate: unasked });
  assert.equal(await r.fn(), true);
  assert.equal(r.msgs.length, 0, "and not a word");
});

test("New client wizard, Copy link: boxes that read fine and were not touched still wait for nothing", async () => {
  const r = scheduleScreen({});
  assert.equal(await r.fn(), true, "Safari's clipboard needs the copy straight from the click");
  assert.equal(r.msgs.length, 0);
});

test("wizard's missing catalog item: '$4.50' in the price is refused before anything is added", async () => {
  const r = run("wizAddCatalogItem", { bad: ["wz_cat_price_2"] });
  r.$("wz_cat_name_2").value = "Vinyl post cap";
  await r.fn(2, "POST_CAP", "VINYL");
  refused(r, "wz_cat_price_2", "wizEstMsg");
});

const fixTimeFilled = (r) => {
  r.$("fixTimeReason").value = "Forgot to clock out";
  r.$("fixTimeStart").value = "2026-12-21T08:00";
  r.$("fixTimeEnd").value = "2026-12-21T16:00";
};

test("time correction: '30m' in Break is refused, not read as 'left blank'", async () => {
  const r = run("saveFixTime", { bad: ["fixTimeBreak"] });
  fixTimeFilled(r);
  await r.fn();
  refused(r, "fixTimeBreak", "fixTimeMsg");
});

test("time correction, as it was: the save went on without the break", async () => {
  const r = run("saveFixTime", { bad: ["fixTimeBreak"], mutate: unasked });
  fixTimeFilled(r);
  await r.fn().catch(() => {});
  assert.ok(!r.msgs.some((m) => /numUnreadable/.test(m.text)), "nothing stopped it");
});

test("missed shift: an unreadable Break is refused before the shift is built", async () => {
  const r = run("saveAddTime", { bad: ["addTimeBreak"], more: "const missedShiftOf = () => { throw new Error('built'); };" });
  await r.fn();
  refused(r, "addTimeBreak", "addTimeMsg");
});

test("build template window: '6ft' in a size box is refused before the build is read", async () => {
  for (const id of ["tpl_panel_h", "tpl_panel_w", "tpl_spacing", "tpl_bags", "tpl_gate_w"]) {
    const r = run("saveTplDialog", { bad: [id], more: "const tplSyncSpecFromDom = () => { throw new Error('read'); };" });
    r.$("tpl_name").value = "6 ft privacy";
    await r.fn();
    refused(r, id, "tplDialogMsg");
  }
});

test("each of the six asks before it reads its boxes", () => {
  for (const [fn, firstRead] of [["swSaveRates", "const payload = {"], ["wizSaveScheduleFirst", "const sent = ["],
    ["wizAddCatalogItem", "const name = "], ["saveFixTime", "const breakVal = "], ["saveAddTime", "missedShiftOf({"],
    ["saveTplDialog", "tplSyncSpecFromDom();"]]) {
    const body = grabFn(fn);
    const ask = body.indexOf("notANumber(");
    assert.ok(ask > 0, fn + " does not ask");
    assert.ok(ask < body.indexOf(firstRead), fn + " reads its boxes before asking");
  }
});

/* ---- the crew sheet: only the newest open may draw ---- */

function crewSheet(mutate = (s) => s) {
  const state = { on: false, drawn: [], waiting: [] };
  const els = {};
  const $ = (id) => (els[id] ||= { id, value: "", style: {}, disabled: false, placeholder: "",
    previousElementSibling: { style: {} },
    classList: { add: () => { state.on = true; }, remove: () => { state.on = false; } } });
  const showEmp = new Function("env", `
    const { $, state } = env;
    const employees = [{ id: 1, name: "Ana", profile_id: "login-a" }], employeesHavePay = true;
    let openEmp = null;
    const saveEmp = {}, canEdit = () => true, tr = (k) => k;
    const setT = () => {}, setUntranslated = () => {}, syncEmpPayNote = () => {};
    const renderLinkSelect = (members) => state.drawn.push([openEmp && openEmp.id, members]);
    const loadCompanyMemberOptions = () => new Promise((answer) => state.waiting.push(answer));
    ${mutate(grabFn("showEmp"))}
    return showEmp;
  `)({ $, state });
  return { showEmp, state, $ };
}

const tick = () => new Promise((r) => setImmediate(r));

test("crew sheet: an answer that comes after another sheet was opened and closed draws nothing", async () => {
  const { showEmp, state, $ } = crewSheet();
  const first = showEmp(1);                 // Ana's row, the logins on their way
  assert.equal(state.on, false, "not up until its picker can be drawn");
  await showEmp(null);                      // New crew member: up at once
  assert.equal(state.on, true);
  $("e_name").value = "Luis";               // typed, saved, closed
  state.on = false;
  state.waiting[0]([{ id: "login-a", full_name: "Ana" }]);
  await first; await tick();
  assert.equal(state.on, false, "the sheet is not put back up");
  assert.deepEqual(state.drawn, [], "and the old answer is drawn nowhere");
});

test("crew sheet: opened once, the answer draws the picker and the sheet comes up", async () => {
  const { showEmp, state } = crewSheet();
  const open = showEmp(1);
  state.waiting[0]([{ id: "login-a", full_name: "Ana" }]);
  await open;
  assert.equal(state.on, true);
  assert.deepEqual(state.drawn, [[1, [{ id: "login-a", full_name: "Ana" }]]]);
});

test("crew sheet: the same row opened twice draws once, from the newest answer", async () => {
  const { showEmp, state } = crewSheet();
  const a = showEmp(1), b = showEmp(1);
  state.waiting[1](null);                   // the second read failed
  state.waiting[0]([{ id: "login-a" }]);
  await a; await b;
  assert.deepEqual(state.drawn, [[1, null]]);
  assert.equal(state.on, true);
});

test("crew sheet, as it was: the late answer put the sheet back up", async () => {
  const { showEmp, state } = crewSheet((s) => {
    const out = s.replace("if (showEmp.asked !== mine) return;", "");
    assert.notEqual(out, s, "the newest-open rule is no longer in showEmp");
    return out;
  });
  const first = showEmp(1);
  await showEmp(null);
  state.on = false;
  state.waiting[0]([]);
  await first;
  assert.equal(state.on, true, "over a form already saved and closed");
});
