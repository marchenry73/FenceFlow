// a400 -- JOBS > MAP SHOWS THE MAP.
//
//   node --test tests/a400-jobs-map-is-visible.test.mjs
//
// WHY THIS EXISTS. When Map moved into the Jobs view bar (5 Dec 2026) its box
// stayed inside #tab-cal, the Schedule panel. #tab-cal is hidden whenever Jobs
// is open, so pressing Map drew the map into a hidden panel: the owner saw a
// blank page, and the Map tab stayed underlined next to Production.
//
// WHAT IT CHECKS.
//   1. #mapBox sits in its own top-level #jobsMapView panel, not inside #tab-cal or
//      any other panel.
//   2. switchTab() hides #jobsMapView and un-marks Map on every real tab switch.
//   3. The Map button hides List/Pipeline/Production, shows #jobsMapView, marks
//      only itself, and draws the map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");
const markup = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

// The ids of every open <div> enclosing the first element with id="target".
function ancestors(src, target) {
  const re = /<div\b([^>]*)>|<\/div>/g;
  const stack = [];
  let m;
  while ((m = re.exec(src))) {
    if (m[0].startsWith("</")) { stack.pop(); continue; }
    const id = (m[1].match(/\bid="([^"]+)"/) || [])[1] || "";
    if (id === target) return stack.slice();
    stack.push(id);
  }
  return null;
}

test("the map box lives in its own Jobs map panel, not in the Schedule", () => {
  const up = ancestors(markup, "mapBox");
  assert.ok(up, "#mapBox exists");
  const panels = up.filter((id) => id.startsWith("tab-") || id === "jobsMapView");
  assert.deepEqual(panels, ["jobsMapView"], `#mapBox is inside ${panels.join(" > ") || "no panel"}`);
  // #jobsMapView is a top-level panel, a sibling of #tab-jobs, not nested in one.
  const mapUp = ancestors(markup, "jobsMapView");
  const jobsUp = ancestors(markup, "tab-jobs");
  assert.deepEqual(mapUp, jobsUp, "#jobsMapView sits beside #tab-jobs");
  // The planted bug is caught: a map box inside #tab-cal fails the check.
  const planted = markup.replace('<div id="tab-cal" style="display:none">',
    '<div id="tab-cal" style="display:none"><div id="mapBoxX"></div>');
  assert.deepEqual(ancestors(planted, "mapBoxX").filter((id) => id.startsWith("tab-")), ["tab-cal"]);
});

test("switching to any real tab closes the map view", () => {
  const body = html.slice(html.indexOf("function switchTab(name){"));
  const fn = body.slice(0, body.indexOf("\n}\n"));
  assert.match(fn, /\$\('vtabMap'\)\.classList\.remove\('on'\)/, "switchTab un-marks Map");
  assert.match(fn, /\$\('jobsMapView'\)\.style\.display='none'/, "switchTab hides #jobsMapView");
});

test("the Map button shows the map in place of the other Jobs views", () => {
  const at = html.indexOf("$('vtabMap').addEventListener('click'");
  assert.ok(at > 0, "Map handler found");
  const h = html.slice(at, html.indexOf("\n});", at));
  assert.match(h, /\['jobs','pipe','prod'\]\.forEach\(n=>\{ \$\('tab-'\+n\)\.style\.display='none'; \}\)/);
  assert.match(h, /\.vbar\[data-ws="jobs"\] \.tab'\)\.forEach\(t=>t\.classList\.remove\('on'\)\)/);
  assert.match(h, /\$\('jobsMapView'\)\.style\.display='block'/);
  assert.match(h, /\$\('vtabMap'\)\.classList\.add\('on'\)/);
  assert.match(h, /renderJobsMap\(\)/);
});
