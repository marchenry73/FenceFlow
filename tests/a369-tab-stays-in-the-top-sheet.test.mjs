// TAB STAYS INSIDE THE TOP OVERLAY SHEET.
//
// The office's 14 overlay sheets are drawn over the page, but Tab walked
// off the last control into the sidebar and the tables hidden behind the
// backdrop. a369 adds sheetTabTrap on the document: Tab from the last stop
// wraps to the first, Shift+Tab from the first wraps to the last, and a Tab
// while focus is still behind the sheet moves into it. Only the top sheet
// counts (the same rule as a368's sheetEscape), and the confirm dialog,
// a modal <dialog> that traps focus itself, is left alone.
//
// This lifts the REAL functions out of the office and runs them against
// small DOM stand-ins. No network.
//
// Run:  node --test tests/a369-tab-stays-in-the-top-sheet.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name, src = SRC) => {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  let i = src.indexOf("{", src.indexOf(")", start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};
const constLine = (name) => {
  const m = SRC.match(new RegExp("const " + name + " = [\\s\\S]*?;\\n"));
  if (!m) throw new Error("not found: " + name);
  return m[0];
};

/** A focusable stand-in. `hidden` = no client rects (display:none). */
const el = (id, { tabIndex = 0, hidden = false, type, name, checked, disabled = false, refuses = false } = {}) => ({
  id, tabIndex, type, name, checked, disabled, refuses,
  getClientRects: () => (hidden ? [] : [{}]),
});

/** A sheet stand-in holding `stops` in DOM order. */
function sheet(id, stops) {
  const node = {
    id, stops,
    contains: (x) => x === node || stops.includes(x),
    querySelectorAll: (sel) => {
      assert.equal(sel, SHEET_FOCUSABLE_VALUE);
      return stops;
    },
    querySelector: (sel) => {
      const m = sel.match(/^input\[type=radio\]\[name="(.*)"\]:checked$/);
      assert.ok(m, "unexpected selector " + sel);
      return stops.find((s) => s.type === "radio" && s.name === m[1] && s.checked) || null;
    },
  };
  return node;
}

let SHEET_FOCUSABLE_VALUE;
SHEET_FOCUSABLE_VALUE = new Function(constLine("SHEET_FOCUSABLE") + "return SHEET_FOCUSABLE;")();

function harness({ open = [], active = null, askOpen = false, src = SRC } = {}) {
  const focused = [];
  for (const s of open) for (const x of s.stops) x.focus = () => { if (x.refuses) return; focused.push(x.id); doc.activeElement = x; };
  const doc = {
    activeElement: active,
    querySelectorAll: (sel) => { assert.equal(sel, ".overlay.on"); return open; },
  };
  const $ = (id) => (id === "askDialog" ? { open: askOpen } : null);
  const CSS = { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };
  const body = constLine("SHEET_FOCUSABLE") + grab("sheetTabStops", src) + grab("sheetTabTrap", src)
    + "\nreturn { sheetTabTrap, sheetTabStops };";
  const fns = new Function("document", "$", "CSS", body)(doc, $, CSS);
  return { ...fns, focused, doc };
}

const tab = (shift = false, extra = {}) => ({
  key: "Tab", shiftKey: shift, altKey: false, ctrlKey: false, metaKey: false,
  defaultPrevented: false, ...extra,
  preventDefault() { this.defaultPrevented = true; },
});

test("Tab on the last stop wraps to the first, and claims the key", () => {
  const close = el("close"), name = el("name"), save = el("save");
  const s = sheet("jobOverlay", [close, name, save]);
  const h = harness({ open: [s], active: save });
  const ev = tab();
  h.sheetTabTrap(ev);
  assert.deepEqual(h.focused, ["close"]);
  assert.equal(ev.defaultPrevented, true);
});

test("Shift+Tab on the first stop wraps to the last", () => {
  const close = el("close"), name = el("name"), save = el("save");
  const h = harness({ open: [sheet("jobOverlay", [close, name, save])], active: close });
  const ev = tab(true);
  h.sheetTabTrap(ev);
  assert.deepEqual(h.focused, ["save"]);
  assert.equal(ev.defaultPrevented, true);
});

test("Tab in the middle of the sheet is left to the browser", () => {
  const close = el("close"), name = el("name"), save = el("save");
  const h = harness({ open: [sheet("jobOverlay", [close, name, save])], active: name });
  for (const shift of [false, true]) {
    const ev = tab(shift);
    h.sheetTabTrap(ev);
    assert.equal(ev.defaultPrevented, false);
  }
  assert.deepEqual(h.focused, []);
});

test("focus still behind the sheet (the opener, or the page) moves into it", () => {
  const opener = el("newJob");
  const close = el("close"), save = el("save");
  const h = harness({ open: [sheet("jobOverlay", [close, save])], active: opener });
  h.sheetTabTrap(tab());
  assert.deepEqual(h.focused, ["close"]);
  const h2 = harness({ open: [sheet("jobOverlay", [el("c2"), el("s2")])], active: null });
  h2.sheetTabTrap(tab(true));
  assert.deepEqual(h2.focused, ["s2"]);
});

test("with sheets stacked, only the top one (last in the DOM) traps", () => {
  const jobClose = el("jobClose"), jobSave = el("jobSave");
  const satClose = el("satClose"), satSave = el("satSave");
  const job = sheet("jobOverlay", [jobClose, jobSave]);
  const sat = sheet("satOverlay", [satClose, satSave]);
  // Focus left on the job sheet under the satellite tool: Tab goes up into the tool.
  const h = harness({ open: [job, sat], active: jobSave });
  h.sheetTabTrap(tab());
  assert.deepEqual(h.focused, ["satClose"]);
  const h2 = harness({ open: [job, sat], active: satSave });
  h2.sheetTabTrap(tab());
  assert.deepEqual(h2.focused, ["satClose"]);
});

test("hidden, disabled-by-tabindex and unchecked grouped radios are not stops", () => {
  const close = el("close");
  const hiddenBtn = el("hidden", { hidden: true });
  const minus = el("minus", { tabIndex: -1 });
  const rOn = el("rOn", { type: "radio", name: "tpl_default_wood", checked: true });
  const rOff = el("rOff", { type: "radio", name: "tpl_default_wood", checked: false });
  const lone = el("lone", { type: "radio", name: "solo", checked: false }); // no checked peer: a stop
  const s = sheet("tplOverlay", [close, hiddenBtn, minus, rOn, rOff, lone]);
  const h = harness({ open: [s] });
  assert.deepEqual(h.sheetTabStops(s).map((x) => x.id), ["close", "rOn", "lone"]);
  // The last *real* stop is `lone`, so Tab from it wraps even though rOff/hidden come later in DOM.
  const s2 = sheet("tplOverlay", [close, rOn, rOff, hiddenBtn]);
  const h2 = harness({ open: [s2], active: rOn });
  h2.sheetTabTrap(tab());
  assert.deepEqual(h2.focused, ["close"]);
});

test("a disabled control is never a stop, and a control that refuses focus leaves Tab to the browser", () => {
  const close = el("close"), save = el("save"), off = el("off", { disabled: true });
  const s = sheet("jobOverlay", [close, save, off]);
  const h = harness({ open: [s], active: save });
  assert.deepEqual(h.sheetTabStops(s).map((x) => x.id), ["close", "save"]);
  const ev = tab();
  h.sheetTabTrap(ev);
  assert.deepEqual(h.focused, ["close"]);
  assert.equal(ev.defaultPrevented, true);
  // `stuck` looks focusable but focus() does nothing: the key is not claimed.
  const stuck = el("stuck", { refuses: true });
  const h2 = harness({ open: [sheet("jobOverlay", [stuck, el("b")])], active: el("opener") });
  const ev2 = tab();
  h2.sheetTabTrap(ev2);
  assert.deepEqual(h2.focused, []);
  assert.equal(ev2.defaultPrevented, false);
});

test("does nothing with no sheet, no stops, other keys, modifiers, the confirm dialog, or a handled event", () => {
  const a = el("a"), b = el("b");
  const mk = (o) => harness({ open: [sheet("jobOverlay", [a, b])], active: b, ...o });
  const cases = [
    [harness({ open: [], active: b }), tab()],
    [harness({ open: [sheet("xpOverlay", [el("x", { hidden: true })])], active: null }), tab()],
    [mk(), { ...tab(), key: "Enter" }],
    [mk(), tab(false, { altKey: true })],
    [mk(), tab(false, { ctrlKey: true })],
    [mk(), tab(false, { metaKey: true })],
    [mk({ askOpen: true }), tab()],
    [mk(), tab(false, { defaultPrevented: true })],
  ];
  for (const [h, ev] of cases) {
    const before = ev.defaultPrevented;
    h.sheetTabTrap(ev);
    assert.deepEqual(h.focused, []);
    assert.equal(ev.defaultPrevented, before);
  }
});

test("a planted copy without the trap lets Tab walk off the sheet (positive control)", () => {
  const planted = SRC.replace(/else if \(!e\.shiftKey && at === last\) to = first;/, "");
  assert.notEqual(planted, SRC);
  const close = el("close"), save = el("save");
  const h = harness({ open: [sheet("jobOverlay", [close, save])], active: save, src: planted });
  const ev = tab();
  h.sheetTabTrap(ev);
  assert.equal(ev.defaultPrevented, false);
  assert.deepEqual(h.focused, []);
});

test("wiring: one document listener, after sheetEscape, and every sheet has stops to trap", () => {
  assert.equal((SRC.match(/document\.addEventListener\('keydown', sheetTabTrap\)/g) || []).length, 1);
  assert.ok(SRC.indexOf("addEventListener('keydown', sheetTabTrap)") > SRC.indexOf("addEventListener('keydown', sheetEscape)"));
  // The focusable list covers what the sheets actually hold.
  for (const part of ["button:not([disabled])", "input:not([disabled]):not([type=hidden])", "select:not([disabled])",
    "textarea:not([disabled])", "a[href]", "summary", "[tabindex]"]) {
    assert.ok(SHEET_FOCUSABLE_VALUE.includes(part), part);
  }
  // Each of the 14 overlays opens with a sheet head holding a Close button, so a stop always exists.
  const ids = [...SRC.matchAll(/<div class="overlay" id="(\w+)">/g)].map((m) => m[1]);
  assert.equal(ids.length, 14);
  for (const id of ids) {
    const at = SRC.indexOf('<div class="overlay" id="' + id + '">');
    const chunk = SRC.slice(at, at + 1500);
    assert.match(chunk, /class="sheet-head"[\s\S]*?<button[^>]*data-t="\w*CloseBtn"/, id);
  }
  // The trap only moves focus; it never hides or closes anything.
  const body = grab("sheetTabTrap");
  assert.doesNotMatch(body, /classList|\.click\(|remove\(/);
});
