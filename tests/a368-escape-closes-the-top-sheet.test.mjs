// ESCAPE CLOSES THE TOP OVERLAY SHEET, THROUGH ITS OWN CLOSE BUTTON.
//
// The office has 14 overlay sheets. Only the Reports "Where this comes from"
// sheet listened for Escape, and its handler hid it directly, so with it
// stacked on another sheet a single key press could close both. a368 puts
// one handler, sheetEscape, on the document. It presses the top open
// sheet's own Close button (so each sheet's close path -- compose saving a
// draft, the price-change busy hold, the wizard's satellite hand-back -- runs
// as for a tap) and stays out of the way while the owner is typing, while
// an IME is composing, and while the confirm dialog is open.
//
// This lifts the REAL function out of the office and runs it against small
// DOM stand-ins. No network.
//
// Run:  node --test tests/a368-escape-closes-the-top-sheet.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  const start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};
const constLine = (name) => {
  const m = SRC.match(new RegExp("const " + name + " = [\\s\\S]*?;\\n"));
  if (!m) throw new Error("not found: " + name);
  return m[0];
};

/** A tiny stand-in for the bits of the DOM sheetEscape touches. */
function harness({ open = [], askOpen = false, disabled = {} } = {}) {
  const clicks = [];
  const sheet = (id) => ({
    id,
    querySelector: (sel) => {
      assert.equal(sel, '.sheet-head button[data-t$="CloseBtn"]');
      return { disabled: !!disabled[id], click: () => clicks.push(id) };
    },
  });
  const document = {
    querySelectorAll: (sel) => { assert.equal(sel, ".overlay.on"); return open.map(sheet); },
  };
  const $ = (id) => (id === "askDialog" ? { open: askOpen } : null);
  const body = constLine("SHEET_ESC_TYPING") + grab("sheetEscape") + "\nreturn sheetEscape;";
  const fn = new Function("document", "$", body)(document, $);
  return { fn, clicks };
}

/** A key event. `typing` makes target.closest(SHEET_ESC_TYPING) match. */
const key = (k, { typing = false, composing = false, prevented = false, noClosest = false, repeat = false } = {}) => {
  const ev = {
    key: k, isComposing: composing, defaultPrevented: prevented, repeat,
    target: noClosest ? {} : { closest: (sel) => (typing ? { sel } : null) },
    preventDefault() { this.defaultPrevented = true; },
  };
  return ev;
};

test("Escape presses the Close button of the only open sheet, and claims the key", () => {
  const h = harness({ open: ["jobOverlay"] });
  const ev = key("Escape");
  h.fn(ev);
  assert.deepEqual(h.clicks, ["jobOverlay"]);
  assert.equal(ev.defaultPrevented, true);
});

test("with sheets stacked, only the top one (last in the DOM) closes", () => {
  const h = harness({ open: ["jobOverlay", "satOverlay"] });
  h.fn(key("Escape"));
  assert.deepEqual(h.clicks, ["satOverlay"]);
});

test("nothing happens with no sheet open, for other keys, or for a disabled Close", () => {
  const none = harness({ open: [] });
  const ev = key("Escape");
  none.fn(ev);
  assert.deepEqual(none.clicks, []);
  assert.equal(ev.defaultPrevented, false, "the drawer and menus keep their own Escape");

  const other = harness({ open: ["jobOverlay"] });
  other.fn(key("Enter"));
  other.fn(key("Esc"));
  assert.deepEqual(other.clicks, []);

  const dis = harness({ open: ["ppOverlay"], disabled: { ppOverlay: true } });
  dis.fn(key("Escape"));
  assert.deepEqual(dis.clicks, []);
});

test("it stays out of the way while typing, composing, in the confirm dialog, or if already handled", () => {
  for (const [why, ev, opts] of [
    ["typing in a field", key("Escape", { typing: true }), {}],
    ["IME composing", key("Escape", { composing: true }), {}],
    ["a held key repeating", key("Escape", { repeat: true }), {}],
    ["already handled", key("Escape", { prevented: true }), {}],
    ["confirm dialog open", key("Escape"), { askOpen: true }],
  ]) {
    const h = harness({ open: ["jobOverlay"], ...opts });
    h.fn(ev);
    assert.deepEqual(h.clicks, [], why);
  }
  // A target with no closest() (the document itself) still works.
  const h = harness({ open: ["tplOverlay"] });
  h.fn(key("Escape", { noClosest: true }));
  assert.deepEqual(h.clicks, ["tplOverlay"]);
});

test("the typing selector covers text entry but not checkboxes or buttons", () => {
  const sel = new Function(constLine("SHEET_ESC_TYPING") + "return SHEET_ESC_TYPING;")();
  for (const part of ["textarea", "select", '[contenteditable="true"]', "input:not([type=checkbox])",
    ":not([type=radio])", ":not([type=button])", ":not([type=submit])", ":not([type=range])", ":not([type=file])"]) {
    assert.ok(sel.includes(part), part);
  }
});

test("every overlay sheet has a Close button the handler can find, and it is wired once", () => {
  const ids = [...SRC.matchAll(/<div class="overlay" id="(\w+)">/g)].map((m) => m[1]);
  assert.equal(ids.length, 14, "14 overlay sheets today; add a Close button to any new one");
  for (const id of ids) {
    const at = SRC.indexOf(`<div class="overlay" id="${id}">`);
    const head = SRC.slice(at, SRC.indexOf("</div>", SRC.indexOf('class="sheet-head"', at)) + 6);
    assert.match(head, /class="sheet-head"/, id);
    assert.match(head, /<button[^>]*data-t="\w+CloseBtn"/, id + " needs a Close button in its head");
  }
  assert.equal((SRC.match(/document\.addEventListener\('keydown', sheetEscape\)/g) || []).length, 1);
  // The explain sheet's own Escape line is gone: it ran first and let one
  // key press close two stacked sheets.
  assert.doesNotMatch(SRC, /if\(e\.key === 'Escape'\) hideExplain\(\)/);
  // Its button and backdrop still close it (a360 pins the button too).
  assert.match(SRC, /\$\('xpClose'\)\.addEventListener\('click', hideExplain\)/);
});

test("it presses the button and never hides a sheet itself (so compose still saves its draft)", () => {
  // The point of pressing the button: closeCompose saves a typed draft.
  const fn = grab("sheetEscape");
  assert.match(fn, /btn\.click\(\)/);
  assert.doesNotMatch(fn, /classList\.remove\('on'\)/);
});
