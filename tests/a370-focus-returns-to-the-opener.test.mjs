// FOCUS GOES BACK TO THE BUTTON THAT OPENED A SHEET.
//
// When one of the office's 14 overlay sheets closed, focus stayed on its
// now-hidden Close button (or dropped to the page), so the next Tab started
// from the top of the office. a370 adds sheetFocusReturn, a MutationObserver
// callback on every overlay's class: when a sheet gains .on it remembers what
// had focus, and when it loses .on it puts focus back there -- only if focus
// is still inside the closed sheet or on <body>, the opener is still in the
// page, visible and enabled, is not a text field, and is not behind a sheet
// that is still open.
//
// This lifts the REAL function out of the office and runs it against small
// DOM stand-ins. No network.
//
// Run:  node --test tests/a370-focus-returns-to-the-opener.test.mjs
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
const constLine = (name, src = SRC) => {
  const m = src.match(new RegExp("const " + name + " = [\\s\\S]*?;\\n"));
  if (!m) throw new Error("not found: " + name);
  return m[0];
};

/** A focusable stand-in. */
function ctl(id, { hidden = false, disabled = false, connected = true, typing = false } = {}) {
  return {
    id, disabled, isConnected: connected, typing,
    getClientRects: () => (hidden ? [] : [{}]),
    matches: (sel) => { assert.ok(sel.includes("textarea")); return typing; },
  };
}

/** An overlay stand-in holding `kids`. */
function overlay(id, kids = []) {
  const cls = new Set();
  return {
    id, kids,
    classList: { contains: (c) => cls.has(c), add: (c) => cls.add(c), remove: (c) => cls.delete(c) },
    contains: (x) => kids.includes(x),
  };
}

function harness({ overlays, src = SRC }) {
  const body = { id: "body" };
  const focused = [];
  const doc = {
    body, activeElement: body,
    querySelectorAll: (sel) => { assert.equal(sel, ".overlay.on"); return overlays.filter((o) => o.classList.contains("on")); },
  };
  for (const o of overlays) for (const k of o.kids) k.focus = undefined;
  const fns = new Function("document", constLine("SHEET_ESC_TYPING", src) + constLine("sheetOpeners", src)
    + grab("sheetFocusReturn", src) + "\nreturn { sheetFocusReturn, sheetOpeners };")(doc);
  const focusable = (x) => { x.focus = (opts) => { assert.deepEqual(opts, { preventScroll: true }); focused.push(x.id); doc.activeElement = x; }; return x; };
  // Apply class changes, then deliver one batch of records like the observer does.
  const step = (...changes) => {
    for (const [o, on] of changes) on ? o.classList.add("on") : o.classList.remove("on");
    fns.sheetFocusReturn(changes.map(([o]) => ({ target: o, attributeName: "class" })));
  };
  return { ...fns, doc, focused, focusable, step };
}

test("closing a sheet puts focus back on the button that opened it", () => {
  const close = ctl("closeJob");
  const job = overlay("jobOverlay", [close]);
  const h = harness({ overlays: [job] });
  const opener = h.focusable(ctl("newJob"));
  h.doc.activeElement = opener;
  h.step([job, true]);
  h.doc.activeElement = close;            // the owner tabbed into the sheet and pressed Close / Escape
  h.step([job, false]);
  assert.deepEqual(h.focused, ["newJob"]);
  assert.equal(h.sheetOpeners.size, 0);
});

test("focus dropped to <body> (the hidden Close was blurred) still comes back", () => {
  const job = overlay("jobOverlay", [ctl("closeJob")]);
  const h = harness({ overlays: [job] });
  const opener = h.focusable(ctl("rowOpen"));
  h.doc.activeElement = opener;
  h.step([job, true]);
  h.doc.activeElement = h.doc.body;
  h.step([job, false]);
  assert.deepEqual(h.focused, ["rowOpen"]);
});

test("code that moved focus elsewhere on purpose wins", () => {
  const job = overlay("jobOverlay", [ctl("closeJob")]);
  const h = harness({ overlays: [job] });
  const opener = h.focusable(ctl("newJob"));
  h.doc.activeElement = opener;
  h.step([job, true]);
  h.doc.activeElement = ctl("search");    // e.g. the close path focused the search box
  h.step([job, false]);
  assert.deepEqual(h.focused, []);
});

test("no opener (a click that focused nothing) means no focus move", () => {
  const job = overlay("jobOverlay", [ctl("closeJob")]);
  const h = harness({ overlays: [job] });
  h.doc.activeElement = h.doc.body;
  h.step([job, true]);
  h.step([job, false]);
  assert.deepEqual(h.focused, []);
  assert.equal(h.sheetOpeners.size, 0);
});

test("an opener re-rendered away, hidden, disabled or a text field is skipped", () => {
  for (const opts of [{ connected: false }, { hidden: true }, { disabled: true }, { typing: true }]) {
    const job = overlay("jobOverlay", [ctl("closeJob")]);
    const h = harness({ overlays: [job] });
    const opener = h.focusable(ctl("opener", opts));
    h.doc.activeElement = opener;
    h.step([job, true]);
    h.doc.activeElement = h.doc.body;
    h.step([job, false]);
    assert.deepEqual(h.focused, [], JSON.stringify(opts));
    assert.equal(h.sheetOpeners.size, 0);
  }
});

test("stacked: closing the satellite tool returns focus to the job sheet's Measure button", () => {
  const measure = ctl("satBtn");
  const job = overlay("jobOverlay", [ctl("closeJob"), measure]);
  const satClose = ctl("satClose");
  const sat = overlay("satOverlay", [satClose]);
  const h = harness({ overlays: [job, sat] });
  h.focusable(measure);
  const opener = h.focusable(ctl("newJob"));
  h.doc.activeElement = opener;
  h.step([job, true]);
  h.doc.activeElement = measure;
  h.step([sat, true]);
  h.doc.activeElement = satClose;
  h.step([sat, false]);
  assert.deepEqual(h.focused, ["satBtn"]);
  // Then the job sheet closes and focus goes on back to New job.
  h.step([job, false]);
  assert.deepEqual(h.focused, ["satBtn", "newJob"]);
});

test("an opener behind a sheet that is still open is not focused", () => {
  const behind = ctl("behind");
  const job = overlay("jobOverlay", [ctl("closeJob")]);
  const mail = overlay("mailOverlay", [ctl("closeMail")]);
  const h = harness({ overlays: [job, mail] });
  h.focusable(behind);
  h.doc.activeElement = behind;
  h.step([mail, true]);                   // mail opened from the page
  h.step([job, true]);                    // job opened on top while focus is still behind
  h.doc.activeElement = h.doc.body;
  h.step([mail, false]);                  // mail closes under the open job sheet
  assert.deepEqual(h.focused, []);
});

test("one batch with repeated records for a sheet acts once, on its final state", () => {
  const job = overlay("jobOverlay", [ctl("closeJob")]);
  const h = harness({ overlays: [job] });
  const opener = h.focusable(ctl("newJob"));
  h.doc.activeElement = opener;
  job.classList.add("on");
  h.sheetFocusReturn([{ target: job }, { target: job }]);
  assert.equal(h.sheetOpeners.get(job), opener);
  // Closed and reopened inside one task: still open, opener kept, nothing focused.
  h.sheetFocusReturn([{ target: job }, { target: job }]);
  assert.deepEqual(h.focused, []);
  assert.equal(h.sheetOpeners.get(job), opener);
  // A class change that leaves .on alone does nothing.
  h.sheetFocusReturn([{ target: job }]);
  assert.deepEqual(h.focused, []);
});

test("a planted copy without the restore leaves focus on the hidden Close (positive control)", () => {
  const planted = SRC.replace(/back\.focus\(\{ preventScroll: true \}\);/, "");
  assert.notEqual(planted, SRC);
  const close = ctl("closeJob");
  const job = overlay("jobOverlay", [close]);
  const h = harness({ overlays: [job], src: planted });
  const opener = h.focusable(ctl("newJob"));
  h.doc.activeElement = opener;
  h.step([job, true]);
  h.doc.activeElement = close;
  h.step([job, false]);
  assert.deepEqual(h.focused, []);
});

test("wiring: one observer on every overlay's class, after the Tab trap; it only moves focus", () => {
  const at = SRC.indexOf("new MutationObserver(sheetFocusReturn)");
  assert.ok(at > 0);
  assert.equal((SRC.match(/new MutationObserver\(sheetFocusReturn\)/g) || []).length, 1);
  assert.ok(at > SRC.indexOf("document.addEventListener('keydown', sheetTabTrap)"));
  const wire = SRC.slice(at, at + 300);
  assert.match(wire, /document\.querySelectorAll\('\.overlay'\)\.forEach/);
  assert.match(wire, /attributeFilter: \['class'\]/);
  // All 14 overlays carry the class the observer selects.
  assert.equal([...SRC.matchAll(/<div class="overlay" id="(\w+)">/g)].length, 14);
  const body = grab("sheetFocusReturn");
  assert.doesNotMatch(body, /classList\.(add|remove|toggle)|\.click\(/);
});
