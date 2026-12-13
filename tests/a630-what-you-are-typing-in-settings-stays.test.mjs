// Settings: what somebody has typed and not saved is never refilled over, and
// an email colour nobody chose is never saved as black.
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

/** The real functions over a pretend form. `reads` counts trips to the server. */
function form({ stored = {}, edit = true } = {}) {
  const els = {
    s_tax: { value: "" },
    s_brandColor: { defaultValue: "#1f3b57", v: "#1f3b57",
      // As a browser does: a colour box given nothing turns black.
      get value() { return this.v; }, set value(x) { this.v = /^#[0-9a-f]{6}$/i.test(x) ? x : "#000000"; } },
    setDirty: { hidden: true },
  };
  const state = { reads: 0 };
  const fns = new Function("$", "SET", "canEdit", "state", "stored", `
    let SET_CLEAN = null; var colourUnset = false;
    ${lift("function settingsSnapshot(){")}
    function settingsMarkClean(){ SET_CLEAN = settingsSnapshot(); settingsDirtyPaint(); }
    ${lift("function settingsIsDirty(){")}
    ${lift("function settingsDirtyPaint(){")}
    function loadSettings(discard){
      ${page.match(/if \(!discard && typeof settingsIsDirty[^\n]*/)[0]}
      state.reads++; const s = stored;
      ${page.match(/Object\.entries\(SET\)\.forEach\(\(\[el,key\]\)=>\{const e=\$\(el\); if\(e\) e\.value=s\[key\][^\n]*/)[0]}
      ${page.match(/const colour=\$\('s_brandColor'\);\n[^\n]*/)[0]}
      settingsMarkClean();
    }
    function wouldSave(){
      const payload = {};
      for (const [el, key] of Object.entries(SET)) { const raw = $(el).value;
        (() => { ${page.match(/if\(el==='s_brandColor' &&[^\n]*/)[0]} payload[key] = raw; })(); }
      return payload;
    }
    return { loadSettings, settingsIsDirty, wouldSave };`)(
    id => els[id], { s_tax: "tax", s_brandColor: "brand_color" }, () => edit, state, stored);
  return { els, state, ...fns };
}

test("coming back to Settings does not refill a form somebody is typing in", () => {
  const f = form({ stored: { tax: "6" } });
  f.loadSettings();
  f.els.s_tax.value = "8.25";
  assert.equal(f.settingsIsDirty(), true);
  f.loadSettings();
  assert.equal(f.els.s_tax.value, "8.25");
  assert.equal(f.state.reads, 1);
});

test("Discard does put the saved values back", () => {
  const f = form({ stored: { tax: "6" } });
  f.loadSettings();
  f.els.s_tax.value = "8.25";
  f.loadSettings(true);
  assert.equal(f.els.s_tax.value, "6");
  assert.equal(f.settingsIsDirty(), false);
  assert.match(page, /\$\('setDirtyDiscard'\)[^\n]*loadSettings\(true\)/);
});

test("with nothing typed, the form is read again", () => {
  const f = form();
  f.loadSettings(); f.loadSettings();
  assert.equal(f.state.reads, 2);
});

test("a colour never chosen shows the product's blue and is not saved", () => {
  const f = form();
  f.loadSettings();
  assert.equal(f.els.s_brandColor.value, "#1f3b57");
  assert.equal("brand_color" in f.wouldSave(), false);
  f.els.s_brandColor.value = "#aa0000";
  assert.equal(f.wouldSave().brand_color, "#aa0000");
});

test("a chosen colour comes back, and the product's blue can be chosen again", () => {
  const f = form({ stored: { brand_color: "#aa0000" } });
  f.loadSettings();
  assert.equal(f.els.s_brandColor.value, "#aa0000");
  f.els.s_brandColor.value = "#1f3b57";
  assert.equal(f.wouldSave().brand_color, "#1f3b57");
});

test("after a save, only what was sent counts as saved", () => {
  const save = lift("async function saveSettings(){");
  assert.ok(save.indexOf("const sent = ") < save.indexOf("await writeSettings()"));
  assert.match(page, /if \(sent\) \{ SET_CLEAN = emailSkippedMsg && SET_CLEAN \? \{ \.\.\.sent, s_email: SET_CLEAN\.s_email \} : sent; settingsDirtyPaint\(\); \}/);
});

test("a customer's approval does not take the page from somebody typing", () => {
  const i = page.indexOf("tr('quoteApprovedLiveMsg'");
  assert.match(page.slice(i, i + 900), /settingsIsDirty\(\) \|\| document\.querySelector\('dialog\[open\]'\);\n\s*if \(!typing\) switchTab\('jobs'\);/);
});
