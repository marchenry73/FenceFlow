// SETTINGS → MAIL TEMPLATES: SAVING A TEMPLATE THAT IS NO LONGER THERE SAYS SO.
//
// Editing a template another tab (or a colleague) has deleted: the update
// matches no row (mail_templates_rw's USING covers update and select alike),
// PostgREST answers data: null with no error, and saveTemplate said
// "Template saved." when nothing was saved. It now says setTplGone, keeps the
// typed text, forgets the dead id (so the next Save adds it as new), and
// reloads the list. The id is read once before the write, so opening another
// template while the write is out cannot confuse it.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a363-mail-template-gone-not-saved.test.mjs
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

/** The check this cycle added, so a planted copy can be checked to fail without it. */
const stripGone = (src) => src.replace("if (editId && !res.data) {", "if (false) {");

function harness({ plant = false, editing = "t-9" } = {}) {
  const writes = [];   // answered by hand
  const msgs = [];
  let reloads = 0;
  const els = {
    mtp_save: { disabled: false },
    mtp_name: { value: "Quote follow-up" }, mtp_subject: { value: "Your fence quote" }, mtp_body: { value: "Hi {{first_name}}" },
    mtp_clear: { style: { display: "" } },
  };
  const chain = (kind, row, id) => {
    const w = { kind, row, id };
    const p = new Promise((resolve, reject) => { w.resolve = resolve; w.reject = reject; });
    writes.push(w);
    return { select: () => ({ maybeSingle: () => p }) };
  };
  const env = {
    $: (id) => els[id] || null,
    tr: (k) => k,
    plainError: (m) => "plain:" + m,
    profile: { company_id: "co-1", id: "u-1" },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    db: { from: () => ({
      insert: (row) => chain("insert", row),
      update: (row) => ({ eq: (_c, id) => chain("update", row, id) }),
    }) },
    loadTemplateSettings: () => { reloads++; },
  };
  const names = Object.keys(env);
  const fn = plant ? stripGone(grab("saveTemplate")) : grab("saveTemplate");
  const body = `let tplEditing = ${JSON.stringify(editing)};\n` + grab("tplFormFill") + "\n" + fn +
    "\nreturn { save: saveTemplate, editing: () => tplEditing, open: (t) => tplFormFill(t) };";
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  const tick = () => new Promise((r) => setImmediate(r));
  return { ...api, writes, msgs, els, tick, reloads: () => reloads };
}

test("an update that matched no row says the template is gone, keeps the text, and the next Save adds it", async () => {
  const h = harness();
  let p = h.save(); await h.tick();
  assert.equal(h.writes[0].kind, "update");
  assert.equal(h.writes[0].id, "t-9");
  h.writes[0].resolve({ data: null, error: null });
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "setTplGone", kind: "err" });
  assert.ok(!h.msgs.some((m) => m.text === "setTplSaved"), "never told Saved");
  assert.equal(h.els.mtp_name.value, "Quote follow-up", "typed text kept");
  assert.equal(h.els.mtp_body.value, "Hi {{first_name}}");
  assert.equal(h.editing(), null, "the dead id is forgotten");
  assert.equal(h.reloads(), 1, "the list is reloaded so it drops the template too");
  assert.equal(h.els.mtp_save.disabled, false);

  p = h.save(); await h.tick();
  assert.equal(h.writes[1].kind, "insert", "the next Save adds it as a new template");
  assert.equal(h.writes[1].row.name, "Quote follow-up");
  h.writes[1].resolve({ data: { id: "t-10" }, error: null });
  await p;
  assert.ok(h.msgs.some((m) => m.text === "setTplSaved" && m.kind === "ok"));
});

test("a normal update and a new insert still say Saved", async () => {
  const h = harness();
  let p = h.save(); await h.tick();
  h.writes[0].resolve({ data: { id: "t-9" }, error: null });
  await p;
  assert.ok(h.msgs.some((m) => m.text === "setTplSaved"));
  assert.ok(!h.msgs.some((m) => m.text === "setTplGone"));

  const n = harness({ editing: null });
  p = n.save(); await n.tick();
  n.writes[0].resolve({ data: { id: "t-1" }, error: null });
  await p;
  assert.ok(n.msgs.some((m) => m.text === "setTplSaved"));
});

test("opening another template while the write is out: the gone check is about the one saved, and the opened one stays open", async () => {
  const h = harness();
  const p = h.save(); await h.tick();
  h.open({ id: "t-2", name: "Deposit reminder", subject: "", body: "" });
  h.writes[0].resolve({ data: null, error: null });
  await p;
  assert.equal(h.writes[0].id, "t-9", "the update went to the template being saved");
  assert.deepEqual(h.msgs.at(-1), { box: "mtp_msg", text: "setTplGone", kind: "err" });
  assert.equal(h.editing(), "t-2", "the template opened meanwhile is not forgotten");
});

test("PLANTED: without the check, a deleted template is reported as saved", async () => {
  assert.notEqual(stripGone(grab("saveTemplate")), grab("saveTemplate"), "control: the check was found and stripped");
  const h = harness({ plant: true });
  const p = h.save(); await h.tick();
  h.writes[0].resolve({ data: null, error: null });
  await p;
  assert.ok(h.msgs.some((m) => m.text === "setTplSaved"), "the defect: Saved when nothing saved");
});

test("setTplGone is translated in en, es and fr", () => {
  for (const l of ["en", "es", "fr"]) {
    assert.match(readFileSync(`website/js/i18n/${l}.mjs`, "utf8"), /setTplGone:'[^']+'/, l);
  }
});
