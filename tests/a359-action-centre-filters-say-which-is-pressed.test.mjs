// a359 -- the action centre's four filters tell a screen reader which is on.
//
// WHY. Follow-ups / Deposits & risks / Production / All showed the chosen
// filter only with `.on`, a colour. A screen reader heard "Production, button"
// whether that list was showing or not. They filter one list on one page, so
// they are toggle buttons (aria-pressed), not a tablist (no arrow keys, no
// tabpanels) and not nav (aria-current="page" is a345's, for real pages).
// The container is left exactly as a242 pins it.
// 11 Dec 2026, night shift cycle 39.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

const region = (start, end) => {
  const i = html.indexOf(start);
  assert.ok(i >= 0, `found ${start}`);
  return html.slice(i, html.indexOf(end, i) + end.length);
};
const paintSrc = region("function acPaintTabs(){", "\n}\n");
const KEYS = ["follow", "money", "prod", "all"];

function btn(ac) {
  const cls = new Set(), attrs = {};
  return {
    dataset: { ac },
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), has: (c) => cls.has(c) },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
  };
}

function paint(acTab, src = paintSrc) {
  const buttons = KEYS.map(btn);
  const els = {};
  const $ = (id) => (els[id] ||= { style: {}, textContent: "" });
  const document = { querySelectorAll: (sel) => (sel === "#acTabs .vtab" ? buttons : []) };
  const acCounts = { follow: 2, money: 0, prod: 1, all: 3 };
  new Function("$", "document", "acCounts", "acTab", `${src}\nacPaintTabs();`)(
    $, document, acCounts, acTab);
  return { buttons, els };
}

test("markup: each filter starts with aria-pressed, true only on the one marked .on", () => {
  for (const k of KEYS) {
    const m = html.match(new RegExp(`<button class="vtab( on)?" type="button" data-ac="${k}" aria-pressed="(true|false)">`));
    assert.ok(m, `${k} has aria-pressed in the markup`);
    assert.equal(m[2] === "true", Boolean(m[1]), `${k}: pressed matches .on`);
  }
  assert.equal((html.match(/data-ac="[a-z]+" aria-pressed="true"/g) || []).length, 1);
});

test("acPaintTabs presses exactly the open filter, whichever it is", () => {
  for (const open of KEYS) {
    const { buttons } = paint(open);
    for (const b of buttons) {
      const on = b.dataset.ac === open;
      assert.equal(b.getAttribute("aria-pressed"), on ? "true" : "false", `${open}: ${b.dataset.ac}`);
      assert.equal(b.classList.has("on"), on, `${open}: .on on ${b.dataset.ac}`);
    }
  }
});

test("switching back clears the old press (no two filters pressed at once)", () => {
  const { buttons } = paint("money");
  assert.deepEqual(buttons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.ac), ["money"]);
});

test("PLANTED: with the aria-pressed line stripped, the state is colour-only again", () => {
  const stripped = paintSrc.replace(/\n\s*b\.setAttribute\('aria-pressed'[^\n]*/, "");
  assert.notEqual(stripped, paintSrc, "the line was found to strip");
  const { buttons } = paint("prod", stripped);
  assert.equal(buttons[2].getAttribute("aria-pressed"), null);
});

test("they stay toggles: no role=tab, no aria-current, container unchanged for a242", () => {
  const bar = region('<div class="acbar" id="acTabs">', "</div>");
  assert.doesNotMatch(bar, /role="tab"|aria-current/);
  assert.doesNotMatch(paintSrc, /aria-current|markCurrent/);
  // The lists still swap with the filter.
  const { els } = paint("prod");
  assert.equal(els.chaseList.style.display, "none");
  assert.equal(els.attention.style.display, "");
});
