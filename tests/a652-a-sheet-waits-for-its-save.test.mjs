// Closing a crew, supplier, tier, template or catalog sheet during a slow save
// and opening the next one let the first save finish on the second sheet: its
// invitation went out on the wrong crew record, or the second sheet was shut.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a652-a-sheet-waits-for-its-save.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab, src } from "./a27-pricelist-lib.mjs";

function page() {
  const close = { disabled: false }, on = new Set(["on"]);
  let watch = null, late = null;
  class MutationObserver { constructor(f) { this.f = f; } observe() { watch = this.f; } disconnect() { watch = null; } }
  const sheet = { querySelector: () => close, classList: { contains: (c) => on.has(c) } };
  const { whileSaving } = load(["whileSaving"], { $: () => sheet, MutationObserver, setTimeout: (f) => { late = f; return 1; }, clearTimeout() { late = null; } });
  return { close, whileSaving, stall: () => late(), watching: () => !!watch, hide: () => { on.delete("on"); watch?.(); } };
}

test("Close waits for the save, and comes back when it was refused", async () => {
  const p = page();
  let answer; const held = new Promise((r) => { answer = r; });
  const run = p.whileSaving("empOverlay", () => held)();
  assert.equal(p.close.disabled, true);
  answer(); await run;
  assert.equal(p.close.disabled, false);
  assert.equal(p.watching(), false);
});

test("a save that never answers does not trap anybody", async () => {
  const p = page();
  p.whileSaving("empOverlay", () => new Promise(() => {}))();
  assert.equal(p.close.disabled, true);
  p.stall();
  assert.equal(p.close.disabled, false);
});

test("a click beside the sheet waits like Close does, and the crew save keeps to the person it began with", () => {
  for (const [o, b] of [["tier", "tierDialogClose"], ["tpl", "tplDialogClose"], ["catItem", "catItemDialogClose"], ["sup", "supDialogClose"]])
    assert.ok(src.includes(`if(e.target.id==='${o}Overlay' && !$('${b}').disabled)`), o);
  assert.equal((grab("saveEmp").match(/openEmp/g) || []).length, 1, "read once, when Save is pressed");
});

test("and when it threw", async () => {
  const p = page();
  await assert.rejects(p.whileSaving("empOverlay", async () => { throw new Error("x"); })());
  assert.equal(p.close.disabled, false);
});

test("the next sheet can be closed although the reload behind the save still runs", async () => {
  const p = page();
  let done; const reload = new Promise((r) => { done = r; });
  const run = p.whileSaving("empOverlay", async () => { p.hide(); await reload; })();
  assert.equal(p.close.disabled, false, "freed the moment the sheet went");
  p.close.disabled = true;   // the next sheet is saving now
  done(); await run;
  assert.equal(p.close.disabled, true, "and the first save's end does not free the second sheet");
});

test("every sheet that saves by closing itself is wrapped, and its Close is the first button in its head", () => {
  for (const [button, overlay, fn] of [["saveEmp", "empOverlay", "saveEmp"], ["supDialogSave", "supOverlay", "saveSupplierDialog"],
    ["tierDialogSave", "tierOverlay", "saveTierDialog"], ["tplDialogSave", "tplOverlay", "saveTplDialog"], ["catItemDialogSave", "catItemOverlay", "saveCatItemDialog"]]) {
    assert.ok(src.includes(`$('${button}').addEventListener('click', whileSaving('${overlay}', ${fn}));`), button);
    const head = src.slice(src.indexOf(`id="${overlay}"`), src.indexOf("sheet-body", src.indexOf(`id="${overlay}"`)));
    assert.match(head, /sheet-head[\s\S]*?<button[^>]*data-t="\w*CloseBtn"/, overlay);
    assert.equal((head.match(/<button/g) || []).length, 1, overlay);
  }
});
