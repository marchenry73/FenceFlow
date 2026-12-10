// a261 -- THE 3D STUDIO OPENS FROM THE JOB, AND WHAT IT SENDS BACK IS SHOWN,
//         NOT WRITTEN.
//
//   node --test tests/a261-the-3d-studio-opens-from-the-job.test.mjs
//
// WHY THIS EXISTS. website/fence3d.html was built and tested (a256), but
// nothing linked to it. The only way in was typing the URL. The office's job
// sheet now has "View in 3D" beside "Measure from satellite". It opens the
// studio centred on the job's stored position and passes the address along.
//
// THE BOUNDARY THIS PINS. Writing a drawing into a job withdraws the
// customer's approval (the live reapproval_on_drawing_change trigger), so that
// step is a decision, not a wiring job. Until it is made, the office:
//   * accepts the studio's message only from its own origin, only from the
//     window it opened, and only the studio's own message type;
//   * shows the measurement and writes nothing;
//   * does not geocode on open, because openSatellite()'s geocode writes
//     site_lat/site_lon, and opening a viewer must not change a job.
//
// On the studio side it pins:
//   * a coordinate off the globe or with trailing junk is refused, not flown to;
//   * the full-screen button stays hidden unless the browser supports it;
//   * the anchors a256's canaries mutate still appear exactly once.
//
// Offline only: no Google script is loaded and no key is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const office = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const studio = readFileSync(resolve(ROOT, "website/fence3d.html"), "utf8");

// The body of a top-level `function name(){...}` or of the
// `window.addEventListener('message', e => {...})` handler, found by brace depth.
function bodyFrom(src, startIdx) {
  const open = src.indexOf("{", startIdx);
  assert.ok(open > 0, "no body found");
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error("unbalanced body");
}
const fnBody = (src, name) => {
  const at = src.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} is missing`);
  return bodyFrom(src, at);
};

test("the job sheet has a View in 3D button beside the satellite one, wired", () => {
  const btn = office.match(/<button[^>]*id="open3d"[^>]*>/);
  assert.ok(btn, "#open3d is missing from the job sheet");
  assert.match(btn[0], /data-t="job3dBtn"/);
  assert.match(btn[0], /type="button"/);
  const sat = office.indexOf('id="openSat"');
  const runsMsg = office.indexOf('id="jobRunsMsg"');
  const at = office.indexOf('id="open3d"');
  assert.ok(sat < at && at < runsMsg, "View in 3D belongs in the Fence Runs panel, beside Measure from satellite");
  assert.match(office, /\$\('open3d'\)\.addEventListener\('click',\s*open3dStudio\)/);
});

test("it opens the studio by relative path, in one named tab, keeping the opener", () => {
  const body = fnBody(office, "open3dStudio");
  assert.match(body, /window\.open\('fence3d\.html'/, "the studio is opened by relative path, so /dev/ opens /dev/fence3d.html");
  assert.match(body, /'fenceflow3d'\)/, "a named target, so repeated clicks reuse one studio tab");
  assert.doesNotMatch(body, /noopener/, "noopener would cut the only line the measurement comes back on");
  assert.match(body, /site_lat/);
  assert.match(body, /site_lon/);
  assert.match(body, /q\.set\('address'/);
  assert.match(body, /tr\('job3dBlocked'\)/, "a blocked pop-up must be said, not swallowed");
});

test("opening the studio changes nothing: no geocode, no database call", () => {
  const body = fnBody(office, "open3dStudio");
  assert.doesNotMatch(body, /\bfetch\s*\(/, "opening a viewer must not geocode (openSatellite's geocode writes site_lat/site_lon)");
  assert.doesNotMatch(body, /\bdb\s*\./, "opening a viewer must not touch the database");
});

test("the studio's message is accepted only from our origin, our window and its own type", () => {
  const at = office.search(/window\.addEventListener\(\s*'message'/);
  assert.ok(at >= 0, "the office does not listen for the studio's measurement");
  const body = bodyFrom(office, at);
  assert.match(body, /e\.origin\s*!==\s*location\.origin\)\s*return/);
  assert.match(body, /e\.source\s*!==\s*studio3d\.win\)\s*return/);
  assert.match(body, /d\.type\s*!==\s*'FENCEFLOW_3D_SAVED'/);
  // Shown, not written.
  assert.doesNotMatch(body, /\bdb\s*\.|\.(insert|update|upsert|delete|rpc)\s*\(|\bfetch\s*\(/,
    "the measurement is shown, not written: saving a drawing withdraws the customer's approval and needs a decision first");
  assert.match(body, /tr\('job3dMeasured'/);
  // And not under a different customer's runs.
  assert.match(body, /openJob\.id\s*===\s*studio3d\.jobId/);
  // Kept for its own job rather than flashed in a toast that fades in 2.5 s.
  assert.match(body, /studio3d\.measured\s*=\s*text/);
  assert.doesNotMatch(body, /showToast\s*\(/, "a measurement must not vanish in a toast");
});

test("a measurement that arrived while its job was closed is shown when that job reopens, and only that job", () => {
  const at = office.search(/async function showJob\s*\(/);
  assert.ok(at >= 0, "showJob not found");
  const body = bodyFrom(office, at);
  const clear = body.search(/\$\('jobRunsMsg'\)\.textContent\s*=\s*''/);
  const restore = body.search(/msg\('jobRunsMsg',\s*studio3d\.measured/);
  assert.ok(clear >= 0, "the last job's runs note is not cleared when another job opens");
  assert.ok(restore > clear, "the stored measurement is not put back after the clear");
  assert.match(body, /String\(studio3d\.jobId\)\s*===\s*String\(openJob\.id\)/);
});

test("the three new strings exist in English, Spanish and French", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const mod = readFileSync(resolve(ROOT, `website/js/i18n/${lang}.mjs`), "utf8");
    for (const key of ["job3dBtn", "job3dBlocked", "job3dMeasured"]) {
      assert.match(mod, new RegExp(`\\b${key}:'`), `${lang} has no ${key}`);
    }
    const measured = mod.match(/job3dMeasured:'([^']*)'/);
    assert.equal((measured[1].match(/%s/g) || []).length, 3, `${lang} job3dMeasured must take feet, points and gates`);
  }
});

test("the studio refuses a coordinate off the globe or with junk on it", () => {
  const m = studio.match(/const coord = \(v, limit\) => \{([\s\S]*?)\n  \};/);
  assert.ok(m, "the coordinate check is missing from fence3d.html");
  const coord = new Function("v", "limit", m[1]);
  assert.equal(coord("27.8661", 90), 27.8661);
  assert.equal(coord("-82.3265", 180), -82.3265);
  assert.equal(coord("999", 90), null, "a latitude past the pole was flown to");
  assert.equal(coord("181", 180), null);
  assert.equal(coord("12abc", 90), null, "trailing junk was read as a number");
  assert.equal(coord("0", 90), null, "0 means not placed, as the office reads it");
  assert.equal(coord(null, 90), null);
  assert.equal(coord("", 90), null);
  assert.equal(coord("NaN", 90), null);
  assert.equal(coord("Infinity", 180), null);
});

test("the studio reads the address it was opened with, as text and capped", () => {
  assert.match(studio, /currentAddress = \(urlParams\.get\('address'\) \|\| ''\)\.trim\(\)\.slice\(0, 200\)/);
  // say() writes textContent, so an address cannot inject markup.
  assert.match(studio, /function say\(text\) \{ \$\('hint'\)\.textContent = text; \}/);
});

test("full screen is offered only where the browser can do it", () => {
  assert.match(studio, /<button id="btn-full" hidden>/, "the button must start hidden");
  // ...and not inside the phone app, which has its own Full Screen and whose
  // WebView cannot honour the page's (app/ ui/earth3d/Earth3DScreen.kt).
  const gate = studio.indexOf("if (document.fullscreenEnabled && document.documentElement.requestFullscreen && !window.AndroidFence3D)");
  const reveal = studio.indexOf("fsBtn.hidden = false");
  assert.ok(gate >= 0 && reveal > gate, "the button is revealed only behind the Fullscreen API check");
});

test("a256's canary anchors still appear exactly once in the studio", () => {
  for (const anchor of ["location.origin);", "if (!MAPS_KEY) {", "    closedLoop: closed,",
    "  const kept = gates.filter((g) => g.segIndex < live);"]) {
    assert.equal(studio.split(anchor).length - 1, 1, `"${anchor}" must appear once or a256's canary goes stale`);
  }
});
