// BUSINESS SETTINGS' SAVE IS HELD WHILE ITS SAVE IS OUT.
//
// saveSettings had no in-flight guard. A double tap ran every write twice, and
// on a company's first vinyl defaults (no own default template yet) each
// save_build_template call went out with no sync_id, so the server minted two
// templates: a second "Vinyl privacy 6 ft" in every run's template picker and
// on every phone. Save is now disabled while the save is out, the way saveJob
// and saveEmp (a347) are.
//
// This lifts the REAL saveSettings (and the real vinylDefaultTemplatePayload)
// out of the office and runs them against a hand-answered db stub. No network.
//
// Run:  node --test tests/a348-settings-save-once.test.mjs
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
const grabConst = (name) => {
  let start = SRC.indexOf("const " + name + "=");
  if (start < 0) start = SRC.indexOf("const " + name + " =");
  if (start < 0) throw new Error("not found: " + name);
  return SRC.slice(start, SRC.indexOf(";\n", start) + 1);
};

const FALLBACK_VINYL = {
  is_shipped: true, sync_id: "00000000-0000-4000-8000-000000000001", fence_type: "VINYL",
  name: "Vinyl privacy 6 ft", panel_width_ft: 6, panel_height_ft: 6, concrete_bags_per_post: 2,
};

function harness({ canEdit = true, fnSrc = grab("saveSettings"), values = { s_pw: "8" } } = {}) {
  const pending = [];     // save_company_settings calls, answered by hand
  const templates = [];   // save_build_template payloads
  const msgs = [];
  const els = { saveSettings: { disabled: false } };
  for (const [id, value] of Object.entries(values)) els[id] = { value };
  const $ = (id) => els[id] || (els[id] = { value: "", style: {} });
  const db = {
    rpc: (name, args) => {
      if (name === "save_company_settings") return new Promise((resolve) => pending.push(resolve));
      if (name === "save_build_template") { templates.push(args.p); return Promise.resolve({ error: null }); }
      return Promise.resolve({ data: [], error: null });
    },
  };
  const env = {
    canEdit: () => canEdit, $, db,
    profile: { role: "MANAGER", company_id: "co-1" },
    msg: (box, text, kind) => { msgs.push({ text, kind }); },
    tr: (k) => k,
    num: (v) => Number(v) || 0,
    buildTemplates: [FALLBACK_VINYL],
    vinylDefaultTemplatePayload: new Function(grab("vinylDefaultTemplatePayload") + "\nreturn vinylDefaultTemplatePayload;")(),
    reloadTemplates: async () => {},
    renderSetup: () => {},
    setupSteps: [],
  };
  const names = Object.keys(env);
  const save = new Function(
    ...names,
    grabConst("SET") + "\n" + grabConst("SET_NUM") + "\n" + fnSrc + "\nreturn saveSettings;"
  )(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => (els.saveSettings.disabled ? undefined : save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { click, pending, templates, msgs, els, tick };
}

test("a triple tap saves once and makes one vinyl default template", async () => {
  const h = harness();
  const first = h.click();
  await h.tick();
  assert.equal(h.els.saveSettings.disabled, true, "Save fades while the save is out");
  h.click();
  h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one settings write, not three");
  h.pending[0]({ error: null });
  await first;
  assert.equal(h.templates.length, 1, "one template, not a duplicate");
  assert.equal(h.templates[0].panel_width_ft, 8);
  assert.equal(h.els.saveSettings.disabled, false, "Save comes back afterwards");
  assert.equal(h.msgs.at(-1).text, "settingsSavedMsg");
});

test("an error or a throw (offline) gives Save back with a message", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending.shift()({ error: { message: "boom" } });
  await p;
  assert.equal(h.els.saveSettings.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { text: "boom", kind: "err" });
  assert.equal(h.templates.length, 0);

  p = h.click(); await h.tick();
  h.pending.shift()(Promise.reject(new TypeError("Failed to fetch")));
  await p;
  assert.equal(h.els.saveSettings.disabled, false);
  assert.match(h.msgs.at(-1).text, /Failed to fetch/);
  assert.equal(h.msgs.at(-1).kind, "err");
});

test("a refused validation leaves Save usable, and a read-only role's Save stays disabled", async () => {
  const h = harness({ values: { s_waste: "250" } });
  await h.click();
  assert.equal(h.pending.length, 0, "nothing written");
  assert.equal(h.els.saveSettings.disabled, false);
  assert.equal(h.msgs.at(-1).text, "settingsWasteMsg");

  // The read-only sweep disables #saveSettings; saveSettings returns before its finally.
  const ro = harness({ canEdit: false });
  ro.els.saveSettings.disabled = true;
  const save = new Function("canEdit", "$", grab("saveSettings") + "\nreturn saveSettings;")(
    () => false, (id) => ro.els[id]);
  await save();
  assert.equal(ro.els.saveSettings.disabled, true);
});

test("PLANTED: without the guard a double tap makes two vinyl default templates", async () => {
  const unguarded = grab("saveSettings")
    .replace("if (saveBtn) saveBtn.disabled = true;", "")
    .replace("finally { if (saveBtn) saveBtn.disabled = false; }", "");
  assert.notEqual(unguarded, grab("saveSettings"), "the strip must match the source");
  const h = harness({ fnSrc: unguarded });
  const a = h.click(); await h.tick();
  const b = h.click(); await h.tick();
  assert.equal(h.pending.length, 2, "the planted copy must reproduce the double write");
  h.pending.forEach((resolve) => resolve({ error: null }));
  await Promise.all([a, b]);
  assert.equal(h.templates.length, 2);
  assert.ok(h.templates.every((t) => t.sync_id === undefined), "each one asks the server for a new template");
});
