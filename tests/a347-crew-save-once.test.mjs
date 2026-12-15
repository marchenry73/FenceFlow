// THE CREW EDITOR'S SAVE IS HELD WHILE ITS WRITE IS OUT.
//
// saveEmp had no in-flight guard. A double tap on Save for a NEW crew member
// inserted two employee rows (the same person twice on the Team list), and on
// an existing row both saves still read the old email and could each send an
// invitation. Save is now disabled around the write, the way saveJob is.
//
// This lifts the REAL saveEmp out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a347-crew-save-once.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grabFn = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const head = src.lastIndexOf("async ", start) === start - 6 ? start - 6 : start;
  let i = src.indexOf("{", start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(head, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

function harness({ openEmp = null, canEdit = true, fnSrc = grabFn(SRC, "saveEmp") } = {}) {
  const writes = [];      // pending db writes, answered by hand
  const msgs = [];
  const invites = [], rateAsks = [];
  const overlay = { removed: 0, classList: { remove() { overlay.removed++; } } };
  const els = {
    e_name: { value: "Ana" }, e_role: { value: "Crew" }, e_phone: { value: "" },
    e_email: { value: "ana@example.com" }, e_notes: { value: "" },
    e_hourly_rate: { value: "25" }, e_pay_type: { value: "HOURLY" }, e_per_foot_rate: { value: "" }, e_can_clock_in: { value: "yes" },
    e_profile_id: { value: "" },
    saveEmp: { disabled: false },
    empOverlay: overlay,
  };
  const pending = kind => new Promise(resolve => writes.push({ kind, resolve }));
  const db = {
    from: () => ({
      insert: row => ({ select: () => pending({ insert: row }) }),
      update: patch => ({ eq: () => ({ select: () => pending({ update: patch }) }) }),
    }),
  };
  const env = {
    canEdit: () => canEdit,
    $: id => els[id],
    employeesHavePay: true,
    num: v => Number(v) || 0,
    msg: (box, text, kind) => { msgs.push({ text, kind }); },
    tr: k => k,
    openEmp,
    linkedElsewhereMap: () => new Map(),
    db,
    profile: { company_id: "c1" },
    loadAll: async () => {},
    sw: null,
    swCurrentKey: () => null,
    swRenderStep: () => {},
    sendCrewInvite: async emp => { invites.push(emp); },
    offerNewRate: async (emp, rate) => { rateAsks.push([emp.sync_id, rate]); },   // a682
  };
  const names = Object.keys(env);
  const save = new Function(...names, fnSrc + "\nreturn saveEmp;")(...names.map(n => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => (els.saveEmp.disabled ? undefined : save());
  const tick = () => new Promise(r => setImmediate(r));
  return { click, writes, msgs, invites, rateAsks, els, overlay, tick };
}

test("a double tap on a new crew member inserts one row and sends one invitation", async () => {
  const h = harness();
  const first = h.click();
  await h.tick();
  assert.equal(h.els.saveEmp.disabled, true, "Save fades while the insert is out");
  h.click();
  h.click();
  await h.tick();
  assert.equal(h.writes.length, 1, "one insert, not three");
  h.writes[0].resolve({ data: [{ sync_id: "s1" }], error: null });
  await first;
  assert.equal(h.els.saveEmp.disabled, false);
  assert.equal(h.overlay.removed, 1);
  assert.equal(h.invites.length, 1);
});

test("an existing crew member's double-tapped email change sends one invitation", async () => {
  const h = harness({ openEmp: { id: 7, sync_id: "s7", email: "old@example.com" } });
  const first = h.click();
  await h.tick();
  h.click();
  await h.tick();
  assert.equal(h.writes.length, 1);
  h.writes[0].resolve({ data: [{ id: 7 }], error: null });
  await first;
  assert.equal(h.invites.length, 1);
});

test("an error, a zero-row answer or a throw gives Save back", async () => {
  const h = harness({ openEmp: { id: 7, sync_id: "s7", email: "ana@example.com" } });
  let p = h.click(); await h.tick();
  h.writes.shift().resolve({ data: null, error: { message: "boom" } });
  await p;
  assert.equal(h.els.saveEmp.disabled, false);
  assert.equal(h.msgs.at(-1).text, "boom");
  assert.equal(h.overlay.removed, 0, "the sheet stays open on a failed save");

  p = h.click(); await h.tick();
  h.writes.shift().resolve({ data: [], error: null });
  await p;
  assert.equal(h.els.saveEmp.disabled, false);
  assert.equal(h.msgs.at(-1).text, "empSaveNothingChangedErr");

  // Offline: a fetch that rejects becomes a message, not a stuck button.
  p = h.click(); await h.tick();
  h.writes.shift().resolve(Promise.reject(new TypeError("Failed to fetch")));
  await p;
  assert.equal(h.els.saveEmp.disabled, false);
  assert.match(h.msgs.at(-1).text, /Failed to fetch/);
});

test("a refused validation never touches the button, and a read-only role never re-enables it", async () => {
  const h = harness();
  h.els.e_hourly_rate.value = "-5";
  await h.click();
  assert.equal(h.writes.length, 0);
  assert.equal(h.els.saveEmp.disabled, false);
  assert.equal(h.msgs.at(-1).text, "empRateNegativeErr");

  // No name: Save used to add a blank line to the Team list.
  h.els.e_hourly_rate.value = "25"; h.els.e_name.value = "  ";
  await h.click();
  assert.equal(h.writes.length, 0);
  assert.equal(h.els.saveEmp.disabled, false);
  assert.equal(h.msgs.at(-1).text, "empNameRequiredErr");

  // The read-only sweep disables #saveEmp; saveEmp must return before its finally.
  const ro = harness({ canEdit: false });
  ro.els.saveEmp.disabled = true;
  await new Function("canEdit", "$", grabFn(SRC, "saveEmp") + "\nreturn saveEmp;")(() => false, id => ro.els[id])();
  assert.equal(ro.els.saveEmp.disabled, true);
});

test("PLANTED: without the guard a double tap inserts twice", async () => {
  const unguarded = grabFn(SRC, "saveEmp")
    .replace("saveBtn.disabled = true;", "")
    .replace("finally { saveBtn.disabled = false; }", "");
  const h = harness({ fnSrc: unguarded });
  h.click(); await h.tick();
  h.click(); await h.tick();
  assert.equal(h.writes.length, 2, "the planted copy must reproduce the bug");
});

const ROW = { id: 7, sync_id: "s7", name: "Ana", role: "Crew", phone: "", email: "ana@example.com", notes: null,
  hourly_rate: 25, pay_type: "HOURLY", per_foot_rate: null, profile_id: null };

test("only what was changed on the sheet is written", async () => {
  const h = harness({ openEmp: ROW });
  h.els.e_phone.value = "555";
  const p = h.click(); await h.tick();
  assert.deepEqual(h.writes[0].kind.update, { phone: "555" }, "an old pay rate went along with a phone number");
  h.writes[0].resolve({ data: [{ id: 7 }], error: null }); await p;
  assert.equal(h.overlay.removed, 1);
  assert.deepEqual(h.rateAsks, [], "old hours are only asked about when the rate moved");
});

test("a rate, a rate taken to zero and a login taken off are still written", async () => {
  const h = harness({ openEmp: { ...ROW, per_foot_rate: 2, profile_id: "u1" } });
  h.els.e_hourly_rate.value = "30";
  const p = h.click(); await h.tick();
  assert.deepEqual(h.writes[0].kind.update, { hourly_rate: 30, per_foot_rate: 0, profile_id: null });
  h.writes[0].resolve({ data: [{ id: 7 }], error: null }); await p;
  assert.deepEqual(h.rateAsks, [["s7", 30]]);
});

test("control: without the comparison the whole row goes", async () => {
  const src = grabFn(SRC, "saveEmp").replace("String(v || '') !== String(emp[k] || '')", "true");
  const h = harness({ openEmp: ROW, fnSrc: src });
  h.els.e_phone.value = "555";
  h.click(); await h.tick();
  assert.equal(h.writes[0].kind.update.hourly_rate, 25);
});
