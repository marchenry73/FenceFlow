// SETTINGS → MAIL TEMPLATES "SAVE TEMPLATE" HOLDS ITSELF WHILE THE WRITE IS OUT.
//
// saveTemplate had no in-flight guard. The unique index on mail_templates
// (company, name) stops a second row, so a double tap on a NEW template never
// duplicated data -- but the second insert came back as a unique violation and
// painted it in red over "Saved", so the office was told a save that worked
// had failed. Save is now disabled while the write is out, and the function
// refuses while it is disabled (the a355 pattern). A thrown (offline) request
// gives Save back with a message and keeps the typed form.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a362-mail-template-saves-once.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

/** The in-flight check this cycle added, so a planted copy can be checked to fail without it. */
const stripGuard = (src) => src.replace("if (saveBtn && saveBtn.disabled) return;", "");

function harness({ plant = false, name = "Quote follow-up", editing = null } = {}) {
  const writes = [];   // answered by hand
  const msgs = [];
  let reloads = 0;
  const els = {
    mtp_save: { disabled: false },
    mtp_name: { value: name }, mtp_subject: { value: " Your fence quote " }, mtp_body: { value: "Hi {{first_name}}" },
    mtp_clear: { style: { display: "" } },
  };
  const chain = (kind, table, row, id) => {
    const w = { kind, table, row, id };
    const p = new Promise((resolve, reject) => { w.resolve = resolve; w.reject = reject; });
    writes.push(w);
    const end = { select: () => ({ maybeSingle: () => p }) };
    return end;
  };
  const env = {
    $: (id) => els[id] || null,
    tr: (k) => k,
    plainError: (m) => "plain:" + m,
    profile: { company_id: "co-1", id: "u-1" },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    db: { from: (table) => ({
      insert: (row) => chain("insert", table, row),
      update: (row) => ({ eq: (_c, id) => chain("update", table, row, id) }),
    }) },
    loadTemplateSettings: () => { reloads++; },
  };
  const names = Object.keys(env);
  const fn = plant ? stripGuard(grab("saveTemplate")) : grab("saveTemplate");
  const body = `let tplEditing = ${JSON.stringify(editing)};\n` + grab("tplFormFill") + "\n" + fn +
    "\nreturn { save: saveTemplate, editing: () => tplEditing };";
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => (els.mtp_save.disabled ? undefined : api.save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { ...api, click, writes, msgs, els, tick, reloads: () => reloads };
}

test("a double tap on a new template writes one row, then says Saved and clears the form", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.save();
  await h.tick();
  assert.equal(h.writes.length, 1, "one insert, not three");
  assert.equal(h.writes[0].kind, "insert");
  assert.equal(h.writes[0].table, "mail_templates");
  const { updated_at, ...rest } = h.writes[0].row;
  assert.deepEqual(rest, { company_id: "co-1", created_by: "u-1", name: "Quote follow-up", subject: "Your fence quote", body: "Hi {{first_name}}" });
  assert.match(updated_at, /^\d{4}-\d\d-\d\dT/);
  assert.equal(h.els.mtp_save.disabled, true, "Save is dimmed while the insert is out");

  h.writes[0].resolve({ data: { id: "t-1" }, error: null });
  await first;
  assert.equal(h.els.mtp_save.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "", kind: "" }, "tplFormFill clears the note last");
  assert.ok(h.msgs.some((m) => m.text === "setTplSaved" && m.kind === "ok"));
  assert.ok(!h.msgs.some((m) => m.kind === "err"), "no red over Saved");
  assert.equal(h.els.mtp_name.value, "", "form cleared");
  assert.equal(h.reloads(), 1);
});

test("editing an existing template updates by id, once", async () => {
  const h = harness({ editing: "t-9" });
  const p = h.click(); h.click();
  await h.tick();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].kind, "update");
  assert.equal(h.writes[0].id, "t-9");
  h.writes[0].resolve({ data: { id: "t-9" }, error: null });
  await p;
  assert.equal(h.editing(), null);
  assert.equal(h.els.mtp_save.disabled, false);
});

test("an error and an offline rejection give Save back with a message and keep the form", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.writes[0].resolve({ data: null, error: { message: "duplicate key value violates unique constraint" } });
  await p;
  assert.equal(h.els.mtp_save.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "plain:duplicate key value violates unique constraint", kind: "err" });
  assert.equal(h.els.mtp_name.value, "Quote follow-up");

  p = h.click(); await h.tick();
  h.writes[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.mtp_save.disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "plain:Failed to fetch", kind: "err" });
  assert.equal(h.els.mtp_name.value, "Quote follow-up", "the typed form is kept");
  assert.equal(h.reloads(), 0);
});

test("a blank name writes nothing and leaves Save alone", async () => {
  const h = harness({ name: "   " });
  await h.click();
  assert.equal(h.writes.length, 0);
  assert.equal(h.els.mtp_save.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "setTplNeedName", kind: "err" });
});

test("PLANTED: without the in-flight check, a second call writes a second row", async () => {
  assert.notEqual(stripGuard(grab("saveTemplate")), grab("saveTemplate"), "control: the guard was found and stripped");
  const h = harness({ plant: true });
  h.save(); h.save();
  await h.tick();
  assert.equal(h.writes.length, 2, "the defect: two inserts while the first is out");
  for (const w of h.writes) w.resolve({ data: null, error: null });
});

test("the Save button is still a type=button wired to saveTemplate", () => {
  assert.match(SRC, /<button class="btn btn-sm" id="mtp_save" type="button" data-t="setTplSave">/);
  assert.match(SRC, /\$\('mtp_save'\)\.addEventListener\('click', saveTemplate\);/);
});
