// a401 -- THE OFFICE COUNTS 3D EARTH VIEWS AGAINST GOOGLE'S FREE ALLOWANCE.
//
//   node --test tests/a401-3d-views-are-counted.test.mjs
//
// WHY THIS EXISTS. Google bills the 3D imagery past about 1,000 uses a month.
// The owner asked to see the month's 3D views in Reports (10 Dec 2026) so a
// busy month shows up before the invoice does.
//
// WHAT IT CHECKS.
//   1. fence3d.html announces a started map only AFTER Google's map is built
//      (never on "not configured"), to its own origin only, carrying nothing
//      but its type, and through the app bridge when inside the phone app.
//   2. The office records the open only from the studio window it opened, and
//      a failed count never reaches the screen.
//   3. Reports shows the counts, and says so when they cannot be read rather
//      than showing 0.
//   4. The SQL keeps the rows server-side: no direct table access, counts for
//      the caller's own company only, a repeat within seconds ignored.
//   5. The phone app records through its bridge, off the binder thread.
//   6. The wording exists in English, Spanish and French.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").split("\r\n").join("\n");
const studio = read("website/fence3d.html");
const office = read("website/dashboard.html");
const sql = read("supabase_map3d_views.sql");
const screen = read("app/src/main/java/com/fenceestimator/app/ui/earth3d/Earth3DScreen.kt");
const views = read("app/src/main/java/com/fenceestimator/app/cloud/Map3dViews.kt");

test("the studio announces a started map, after the map exists, to its own origin", () => {
  const built = studio.indexOf("$('map-host').append(map3d);");
  const told = studio.indexOf("{ type: 'FENCEFLOW_3D_OPENED' }");
  assert.ok(built > 0 && told > built, "announced after Google's map is in the page");
  assert.ok(told > studio.indexOf("async function init()"), "inside init(), which a missing key never reaches");
  // The options form, so a256's canary anchor ("location.origin);") stays
  // unique to the drawing's own postMessage.
  assert.match(studio, /postMessage\(\{ type: 'FENCEFLOW_3D_OPENED' \}, \{ targetOrigin: location\.origin \}\)/);
  assert.match(studio, /window\.AndroidFence3D\.onMapStarted\(\)/);
  // The no-key path returns before init() is called.
  const noKey = studio.indexOf("if (!MAPS_KEY) {");
  assert.ok(noKey > 0, "the no-key guard is still there");
});

test("the office counts only its own studio's message, and quietly", () => {
  const at = office.indexOf("window.addEventListener('message', e => {");
  const h = office.slice(at, office.indexOf("\n});", at));
  const guardOrigin = h.indexOf("if(e.origin !== location.origin) return;");
  const guardSource = h.indexOf("if(!studio3d || e.source !== studio3d.win) return;");
  const count = h.indexOf("d.type === 'FENCEFLOW_3D_OPENED'");
  assert.ok(guardOrigin > 0 && guardSource > guardOrigin && count > guardSource, "both guards come before the count");
  assert.match(h, /d\.type === 'FENCEFLOW_3D_OPENED'\)\{ recordMap3dView\(\); return; \}/);
  const rf = office.indexOf("function recordMap3dView(){");
  assert.ok(rf > 0 && rf < at, "the write lives outside the handler");
  assert.match(office.slice(rf, at), /db\.rpc\('record_map3d_view', \{ p_source: 'web' \}\)/);
  const branch = h.slice(count, h.indexOf("return;", count));
  assert.ok(!/msg\(|toast|alert\(/.test(branch), "a failed count is not put on screen");
});

test("Reports shows the month's 3D views, and an unreadable count is not a zero", () => {
  assert.match(office, /<div class="panel" id="rep3dPanel">/);
  const at = office.indexOf("async function renderMap3dViews(){");
  const fn = office.slice(at, office.indexOf("\n}\n", at));
  assert.match(fn, /db\.rpc\('map3d_view_counts'\)/);
  assert.match(fn, /tr\('rep3dLine', month, MAP3D_FREE_PER_MONTH, today, last\)/);
  assert.equal((fn.match(/tr\('rep3dUnreadable'\)/g) || []).length, 2, "both a missing row and an error say unreadable");
  const rr = office.indexOf("async function renderReports(){");
  assert.match(office.slice(rr, rr + 200), /renderMap3dViews\(\);/, "Reports draws it every time it opens");
});

test("the SQL keeps the rows on the server and counts one company", () => {
  assert.match(sql, /alter table public\.map3d_views enable row level security;/);
  assert.match(sql, /revoke all on public\.map3d_views from anon, authenticated;/);
  assert.equal((sql.match(/security definer/g) || []).length, 2);
  assert.equal((sql.match(/set search_path = public/g) || []).length, 2);
  assert.match(sql, /the_company uuid := public\.current_company_id\(\);/);
  assert.match(sql, /on v\.company_id = public\.current_company_id\(\)/);
  assert.match(sql, /interval '10 seconds'/, "a reload or double tap is one look");
  assert.match(sql, /revoke all on function public\.record_map3d_view\(text\) from public, anon;/);
  assert.match(sql, /America\/Los_Angeles/, "months on Google's clock");
});

test("the phone app records through its bridge, off the binder thread", () => {
  assert.match(screen, /@JavascriptInterface\s+fun onMapStarted\(\) \{\s+Map3dViews\.record\(\)/);
  assert.match(views, /CoroutineScope\(SupervisorJob\(\) \+ Dispatchers\.IO\)/);
  assert.match(views, /runCatching \{/);
  assert.match(views, /rpc\("record_map3d_view", buildJsonObject \{ put\("p_source", "app"\) \}\)/);
});

test("the wording is in English, Spanish and French", () => {
  for (const c of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${c}.mjs`);
    for (const k of ["rep3dHead", "rep3dLoading", "rep3dUnreadable", "rep3dLine", "rep3dNearCap"]) {
      assert.match(src, new RegExp(`\\b${k}:'[^']+'`), `${k} in ${c}`);
    }
    const line = src.match(/rep3dLine:'([^']+)'/)[1];
    assert.equal((line.match(/%s/g) || []).length, 4, `rep3dLine in ${c} has four counts`);
  }
});
