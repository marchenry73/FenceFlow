// a309 -- THE OFFICE'S DATA TABS FOLLOW A LANGUAGE CHANGE.
//
//   node --test tests/a309-office-tabs-follow-a-language-change.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's setLang() rewrote every [data-t]
// element (applyStaticText) and repainted a handful of panels by name, but the
// data tabs -- Home, Jobs, Pipeline, Production, Materials, Team, Time,
// Reports, Automation -- are drawn by code from what loadAll() fetched, and
// nothing repainted them. Their status words, stage names, empty states and
// buttons stayed in the old language until the next data reload, and opening
// another tab repainted nothing either.
//
// Worse, four Home lists (#chaseList, #attention, #briefingBody, #thisWeek)
// and Trash carried data-t="loadingSection" ON THE LIST BOX ITSELF. Their
// renderers fill that box with innerHTML, so the next language change wrote
// "Loading…" over a drawn list: the Follow-ups list, This week and the daily
// briefing went blank until the data reloaded. The same boxes kept
// .section-loading after drawing, so the drawn list sat muted and 13px.
//
// WHAT IT CHECKS.
//   1. No element a renderer fills with innerHTML also carries a data-t (the
//      whole class of the "Loading…" bug, not just the five boxes found).
//   2. The five placeholders are inner spans; .section-loading is a block.
//   3. repaintTabForLang, run for real: a language change repaints the tab on
//      screen at once, every other data tab once when it is opened, nothing
//      before the first paint, and one renderer failing (sync or async) stops
//      neither the others nor the language change.
//   4. The wiring: setLang marks and repaints, switchTab repaints on open,
//      loadAll's full paint sets dataPainted and clears the stale set.
//   5. Every tab in the list exists, has renderers, and each renderer exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}

// Markup only (scripts and comments stripped), so code or an explanatory
// comment cannot match.
const markup = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<!--[\s\S]*?-->/g, "");

test("no element a renderer fills with innerHTML also carries a data-t", () => {
  const tagged = new Set();
  for (const m of markup.matchAll(/<[a-z][^>]*>/gi)) {
    const tag = m[0];
    const id = tag.match(/\sid="([^"]+)"/);
    if (id && /\sdata-t="/.test(tag)) tagged.add(id[1]);
  }
  const filled = new Set([...html.matchAll(/\$\('([\w-]+)'\)\.innerHTML\s*=/g)].map(m => m[1]));
  const clash = [...tagged].filter(id => filled.has(id));
  assert.deepEqual(clash, [],
    "applyStaticText writes textContent over every [data-t], so a language change wipes what these renderers drew: "
    + clash.join(", "));
});

test("the five loading placeholders are inner spans, and the box is not muted", () => {
  for (const id of ["chaseList", "attention", "briefingBody", "thisWeek", "trashList"]) {
    const m = markup.match(new RegExp(`<div id="${id}"([^>]*)>([\\s\\S]*?)</div>`));
    assert.ok(m, `#${id} missing`);
    assert.doesNotMatch(m[1], /data-t=|section-loading/, `#${id} carries the placeholder on the list box itself`);
    assert.match(m[2], /^<span class="section-loading" data-t="loadingSection">Loading(…|&hellip;)<\/span>$/,
      `#${id} lost its translated "Loading…" placeholder`);
  }
  assert.match(html, /\.section-loading\{display:block;/, "a span placeholder needs display:block for its padding");
  // loadTrash writes its own placeholder on every open; it must be the same muted span.
  const loadTrash = region("async function loadTrash(){", "\nfunction renderTrash(");
  assert.match(loadTrash, /box\.innerHTML = '<span class="section-loading">' \+ esc\(tr\('loadingSection'\)\) \+ '<\/span>';/);
  assert.doesNotMatch(region("function renderTrash(){", "\n}\n"), /section-loading/,
    "renderTrash no longer needs to strip a class from the box");
});

const machinery = region("let dataPainted = false;", "\nfunction applyStaticText() {");
const setLangTail = region("try { if ($('impPreviewBox').style.display !== 'none') paintImportPreview(); }", "\n}\n");

// Runs the real machinery with stub renderers that log their calls. The
// setLang tail is run as written (minus its leading import-preview line).
function harness({ failing = {} } = {}) {
  const calls = [];
  const errors = [];
  // The renderers, plus the tab repainters (repaintMailForLang,
  // repaintSettingsForLang) -- but not repaintTabForLang, the machinery itself.
  const names = [...machinery.matchAll(/\b(render\w+|repaint\w+ForLang)\b/g)].map(m => m[1])
    .filter(n => n !== "repaintTabForLang");
  const ctx = { console: { error: (...a) => errors.push(a.join(" ")) }, calls };
  for (const n of new Set(names)) {
    ctx[n] = () => {
      calls.push(n);
      if (failing[n] === "throw") throw new Error(n + " broke");
      if (failing[n] === "reject") return Promise.reject(new Error(n + " broke"));
      return undefined;
    };
  }
  vm.createContext(ctx);
  const tail = setLangTail.slice(setLangTail.indexOf("// The data tabs"));
  vm.runInContext(machinery + `
    this.langChange = () => { ${tail} };
    this.open = (name) => { shownTab = name; repaintTabForLang(name); };
    this.painted = () => { dataPainted = true; langStaleTabs.clear(); };
    this.staleIn = () => [...langStaleTabs].sort();
  `, ctx);
  // Copied into this realm: a vm array fails deepStrictEqual on its prototype.
  ctx.stale = () => Array.from(ctx.staleIn());
  return { ctx, calls, errors };
}

test("a language change repaints the tab on screen now and the others when opened, once each", async () => {
  const { ctx, calls } = harness();
  // Before the first paint: nothing to repaint, nothing marked.
  ctx.langChange();
  assert.deepEqual(calls, []);
  assert.deepEqual(ctx.stale(), []);

  ctx.painted();
  ctx.open("jobs");
  assert.deepEqual(calls, [], "opening a tab with no language change must not repaint it");

  ctx.langChange();
  assert.deepEqual(calls, ["renderJobs"], "the Jobs tab on screen is repainted at once, and only it");
  assert.equal(ctx.stale().includes("jobs"), false);

  calls.length = 0;
  ctx.open("reports");
  assert.deepEqual(calls, ["renderReports", "renderCycles", "renderCosting", "renderAudit", "renderAging"]);
  calls.length = 0;
  ctx.open("reports");
  ctx.open("jobs");
  assert.deepEqual(calls, [], "a tab is repainted once per language change, not on every open");

  ctx.open("dash");
  assert.deepEqual(calls, ["renderDash", "renderChase"]);
  calls.length = 0;
  // Settings' read-only panels (tiers, templates, alerts) are drawn only by
  // loadAll, so they are on the list too (a319); its editors never are.
  ctx.open("settings");
  assert.deepEqual(calls, ["repaintSettingsForLang"]);
  calls.length = 0;
  ctx.open("cal");
  ctx.open("catalog");
  assert.deepEqual(calls, [], "Schedule and Catalog are not this list's job (setLang repaints them itself)");

  // A full data reload repaints everything, so nothing is left stale.
  ctx.painted();
  ctx.open("crew");
  assert.deepEqual(calls, []);
});

test("one renderer failing, sync or async, stops neither the others nor the language change", async () => {
  const { ctx, calls, errors } = harness({ failing: { renderReports: "reject", renderCycles: "throw" } });
  ctx.painted();
  ctx.open("reports");
  assert.doesNotThrow(() => ctx.langChange());
  assert.deepEqual(calls, ["renderReports", "renderCycles", "renderCosting", "renderAudit", "renderAging"]);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(errors.filter(e => /could not redraw reports/.test(e)).length, 2,
    "both the throw and the rejection are reported, not swallowed silently or left unhandled");
});

test("setLang, switchTab and loadAll are wired to it", () => {
  const setLang = region("async function setLang(code) {", "\n}\n");
  assert.match(setLang,
    /if \(dataPainted\) \{\s*LANG_REPAINT_TABS\.forEach\(t => langStaleTabs\.add\(t\)\);\s*repaintTabForLang\(shownTab\);\s*\}$/,
    "setLang must mark the data tabs stale and repaint the one on screen, as its last step");

  const switchTab = region("function switchTab(name){", "\n}\n");
  const shown = switchTab.indexOf("shownTab = name;\n  repaintTabForLang(name);");
  assert.ok(shown > 0, "switchTab must record the tab and repaint it if stale");
  assert.ok(shown > switchTab.indexOf(".forEach(n=>$('tab-'+n).style.display"),
    "after the plan check and the show/hide, so the tab repainted is the one actually shown");

  const loadAll = region("async function loadAll(){", "\n}\n");
  assert.match(loadAll,
    /renderCosting\(\); renderAudit\(\); renderAging\(\);\n[\s\S]{0,200}?dataPainted = true;\n\s*langStaleTabs\.clear\(\);/,
    "loadAll's full paint must mark the page painted and clear what a language change left stale");
});

test("every listed tab exists and has renderers, and every renderer exists", () => {
  const tabs = JSON.parse(machinery.match(/const LANG_REPAINT_TABS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  const cases = new Set([...machinery.matchAll(/case '(\w+)':/g)].map(m => m[1]));
  assert.deepEqual([...cases].sort(), [...tabs].sort(), "the list and the switch must name the same tabs");
  for (const t of tabs) assert.match(markup, new RegExp(`id="tab-${t}"`), `no tab-${t} in the page`);
  for (const n of new Set([...machinery.matchAll(/return \[([^\]]+)\]/g)].flatMap(m => m[1].split(/,\s*/)))) {
    assert.match(html, new RegExp(`\\n(async )?function ${n}\\(`), `${n} is listed but not defined`);
  }
});
