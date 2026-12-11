// a345 -- the office nav tells a screen reader which page is open.
//
// WHY. The sidebar and the view bars show the open page with `.on`, which is
// only a colour. A screen reader heard "Jobs, button" whether Jobs was open or
// not, and the Jobs map's view button (#vtabMap) had no state at all. The
// backlog asked for `role="tab"` on #vtabMap. That was rejected: these buttons
// switch whole pages, and a tablist promises arrow-key handling the sidebar
// doesn't have; a241 also pins #vtabMap as NOT a `.tab`. aria-current="page"
// is the nav pattern, and it's set and cleared exactly where `.on` is.
// 11 Dec 2026, night shift cycle 25.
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
const switchTabSrc = region("function switchTab(name){", "\n}\n");
const markCurrentSrc = region("function markCurrent(el, on){", "\n}\n");
const mapHandlerSrc = region("$('vtabMap').addEventListener('click',()=>{", "\n});\n");

function el(tab, { side = false } = {}) {
  const cls = new Set(), attrs = {};
  return {
    dataset: tab ? { tab } : {},
    style: {},
    classList: {
      toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)),
      add: (c) => cls.add(c),
      remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c),
    },
    closest: (sel) => (sel === "#officeSide" && side ? {} : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
  };
}

function office(markSrc = markCurrentSrc, switchSrc = switchTabSrc, mapSrc = mapHandlerSrc) {
  const side = ["dash", "jobs", "materials", "settings"].map((t) => el(t, { side: true }));
  const jobsViews = ["jobs", "pipe", "prod"].map((t) => el(t));
  const tabs = [...side, ...jobsViews];
  const map = el(null);
  const panels = {};
  const vbars = [{ dataset: { ws: "jobs" }, style: {} }];
  let mapClick = null;
  map.addEventListener = (_, fn) => { mapClick = fn; };
  const $ = (id) => {
    if (id === "vtabMap") return map;
    return (panels[id] ||= { style: {}, textContent: "" });
  };
  const document = {
    querySelector: (sel) => tabs.find((t) => sel === `.tab[data-tab="${t.dataset.tab}"]`) || null,
    querySelectorAll: (sel) =>
      sel === ".tab" ? tabs
      : sel === ".vbar" ? vbars
      : sel === '.vbar[data-ws="jobs"] .tab' ? jobsViews
      : [],
  };
  const run = new Function(
    "$", "document", "repaintTabForLang", "renderJobsMap", "tr",
    `let shownTab; let canUseMail = false;\n${markSrc}\n${switchSrc}\n${mapSrc}\nreturn switchTab;`,
  );
  const switchTab = run($, document, () => {}, () => Promise.resolve(), (k) => k);
  const current = () =>
    [...tabs.map((t) => [(t.closest("#officeSide") ? "side:" : "view:") + t.dataset.tab, t]), ["view:map", map]]
      .filter(([, t]) => t.getAttribute("aria-current") === "page")
      .map(([k]) => k);
  return { switchTab, clickMap: () => mapClick(), current, tabs, map };
}

test("switchTab marks the workspace in the sidebar and the view in the bar", () => {
  const o = office();
  o.switchTab("dash");
  assert.deepEqual(o.current(), ["side:dash"]);
  o.switchTab("pipe");
  assert.deepEqual(o.current(), ["side:jobs", "view:pipe"]);
  o.switchTab("jobs");
  assert.deepEqual(o.current(), ["side:jobs", "view:jobs"]);
  // aria-current always agrees with the coloured `.on`.
  for (const t of [...o.tabs, o.map])
    assert.equal(t.getAttribute("aria-current") === "page", t.classList.contains("on"));
});

test("Map takes the mark from the other Jobs views, and any real switch takes it back", () => {
  const o = office();
  o.switchTab("prod");
  o.clickMap();
  assert.deepEqual(o.current(), ["side:jobs", "view:map"]);
  o.switchTab("materials");
  assert.deepEqual(o.current(), ["side:materials"]);
  o.clickMap();
  o.switchTab("jobs");
  assert.deepEqual(o.current(), ["side:jobs", "view:jobs"]);
});

test("PLANTED: without markCurrent nothing is announced", () => {
  const o = office("function markCurrent(){}");
  o.switchTab("pipe");
  o.clickMap();
  assert.deepEqual(o.current(), []);
});

test("the page loads with Dashboard marked, matching its `.on`; Map stays a non-.tab", () => {
  assert.match(html, /<button class="tab on" data-tab="dash" aria-current="page">/);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1, "only the one button marked at load");
  assert.match(html, /<button type="button" class="vtab" id="vtabMap">/);
  assert.doesNotMatch(html, /role="tab"[^>]*id="vtabMap"|id="vtabMap"[^>]*role="tab"/);
});
