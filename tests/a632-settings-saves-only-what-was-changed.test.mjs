// Office Settings: Save sends only what was changed on the page. It sent every
// box, so a tab left open undid what a phone or another person had set since.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(join(ROOT, "website", "dashboard.html"), "utf8").replace(/\r\n/g, "\n");
const lift = (head) => {
  const i = page.indexOf(head);
  assert.ok(i > 0, "not on the page: " + head);
  return page.slice(i, page.indexOf("\n}", i) + 2);
};
const constant = (head) => { const i = page.indexOf(head); return page.slice(i, page.indexOf(";\n", i) + 1); };

const VINYL = { is_shipped: true, sync_id: "00000000-0000-4000-8000-000000000001", panel_width_ft: 6 };
const LOADED = { s_businessName: "Ridgeline", s_phone: "1", s_email: "a@b.co", s_markup: "15", s_labor: "8",
  s_spacing: "6", s_ot_after: "40", s_ot_mult: "1.5", s_review: "Old words" };

/** The real saveSettings over a pretend form, as loaded, then `type`d on. */
async function save(type, { loaded = true, fail = false, source = lift("async function saveSettings") } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { value: LOADED[id] ?? "" });
  const sent = { fail: false, blob: null, company: [], templates: 0, msgs: [] };
  const db = {
    rpc: async (name, args) => {
      if (name === "save_company_settings") sent.blob = args.new_settings;
      if (name === "save_build_template") sent.templates++;
      return { data: [], error: null };
    },
    from: () => ({ update: (patch) => ({ eq: () => ({ select: async () => { if (sent.fail) return { data: null, error: { message: 'down' } }; sent.company.push(patch); return { data: [{}], error: null }; } }) }) }),
  };
  const api = new Function("canEdit", "$", "db", "profile", "msg", "tr", "buildTemplates", "renderSetup",
    "num", "reloadTemplates", "tplFindLost", "tplNoAnswer", `
    ${constant("const SET=")} ${constant("const SET_NUM=")}
    let SET_CLEAN = null; var colourUnset = false; let setupSteps;
    ${lift("function settingsSnapshot(){")} ${lift("function settingsIsDirty(){")} ${lift("function settingsDirtyPaint(){")}
    ${lift("function vinylDefaultTemplatePayload(")}
    ${source}
    return { saveSettings, clean: () => { SET_CLEAN = settingsSnapshot(); }, dirty: settingsIsDirty };`)(
    () => true, $, db, { role: "OWNER", company_id: "c" }, (_, t) => sent.msgs.push(t), (k) => k, [VINYL], () => {},
    Number, async () => {}, async () => null, () => {});
  if (loaded) api.clean();
  for (const [id, v] of Object.entries(type)) $(id).value = v;
  sent.fail = fail;
  await api.saveSettings();
  const again = async (more) => { for (const [id, v] of Object.entries(more)) $(id).value = v; sent.fail = false; sent.blob = null; await api.saveSettings(); return sent; };
  return { ...sent, dirty: api.dirty(), api, $, again };
}

test("one box changed: only that one is sent", async () => {
  const r = await save({ s_markup: "20" });
  assert.deepEqual(r.blob, { markup: 20 });
  assert.deepEqual(r.company, []);
  assert.equal(r.templates, 0, "a template edited elsewhere was written over");
  assert.equal(r.dirty, false);
  assert.ok(r.msgs.includes("settingsSavedMsg"));
});

test("control: without the check the old markup goes along", async () => {
  const src = lift("async function saveSettings");
  const planted = src.replace("if(!typedHere(el)) return;", "");
  assert.notEqual(planted, src);
  const r = await save({ s_phone: "2" }, { source: planted });
  assert.equal(r.blob.markup, 15);
});

test("the phone number still reaches both records, and nothing else does", async () => {
  const r = await save({ s_phone: "2" });
  assert.deepEqual(r.blob, { phone: "2" });
  assert.deepEqual(r.company, [{ phone: "2" }]);
});

test("the email reaches both records, and only when it was changed", async () => {
  const r = await save({ s_email: "new@b.co" });
  assert.deepEqual(r.blob, { email: "new@b.co" });
  assert.deepEqual(r.company, [{ email: "new@b.co" }]);
});

test("an overtime rule goes as a pair", async () => {
  assert.deepEqual((await save({ s_ot_mult: "2" })).blob, { ot_after_hours: 40, ot_multiplier: 2 });
});

test("a build default changed here still reaches the template", async () => {
  assert.equal((await save({ s_spacing: "8" })).templates, 1);
});

test("nothing changed: nothing is sent", async () => {
  const r = await save({});
  assert.equal(r.blob, null);
  assert.deepEqual(r.company, []);
});

test("an address that was refused stays unsaved, and the rest does not", async () => {
  const r = await save({ s_email: "nonsense", s_markup: "20" });
  assert.deepEqual(r.blob, { markup: 20 });
  assert.equal(r.dirty, true);
  r.$("s_email").value = LOADED.s_email;
  assert.equal(r.api.dirty(), false);
});

test("when what was loaded is not known, everything goes as before", async () => {
  const r = await save({}, { loaded: false });
  assert.equal(r.blob.markup, 15);
  assert.equal(r.blob.business_name, "Ridgeline");
});

test("a markup put back after the second half failed is sent again, and the phone with it", async () => {
  const r = await save({ s_markup: "20", s_phone: "2" }, { fail: true });
  assert.deepEqual(r.blob, { markup: 20, phone: "2" });
  assert.equal(r.dirty, true);
  const then = await r.again({ s_markup: "15" });
  assert.deepEqual(then.blob, { markup: 15, phone: "2" });
  assert.deepEqual(then.company, [{ phone: "2" }]);
  assert.equal(r.api.dirty(), false);
});
