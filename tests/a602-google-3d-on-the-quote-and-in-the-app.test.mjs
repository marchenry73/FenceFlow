// a602 -- GOOGLE'S 3D GROUND on the customer's quote, and the app's 3D screen.
//
// "View in 3D" on the phone opened a blank screen: its web view told the page it
// had no height, so a map set to 100% of it had none either. And the customer's
// 3D used a county photo where the company already has Google's.
// Pure: no browser, no network, no Google.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heightOf, heightPixel } from "../website/js/lib/ground-height.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const frame = read("website/quote3d.html"), quote = read("website/quote.html"), studio = read("website/fence3d.html");

test("the height of the land is read from the right square, and nonsense is no height", () => {
  const p = heightPixel(27.8477, -82.3115);
  assert.deepEqual([p.tx, p.ty], [4445, 6871]);
  assert.ok(p.px >= 0 && p.px < 256 && p.py >= 0 && p.py < 256);
  assert.equal(heightOf(128, 9, 128), 9.5);
  assert.equal(heightOf(0, 0, 0), 0, "32 km under the sea is a missing tile");
});

test("Google's map is never started before the monthly stop has said yes", () => {
  const start = frame.slice(frame.indexOf("async function start()"));
  assert.ok(start.indexOf("askForStart()") > 0 && start.indexOf("askForStart()") < start.indexOf("maps.googleapis.com"));
  assert.match(start, /if \(!ok\.allowed\) return giveUp/);
  assert.match(frame, /rpc\/map3d_start/);
});

test("the 3D frame is told where the fence is and nothing about the customer", () => {
  const code = frame.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /customer|quote_token|[?&]t=|contract_total/i);
  assert.match(frame, /e\.origin !== location\.origin \|\| e\.source !== window\.parent/);
  assert.doesNotMatch(frame, /postMessage\([^)]*'\*'\)/);
});

test("no Google means the photo, not an empty picture", () => {
  assert.match(quote, /attachEarth\(/);
  assert.match(quote, /attachSatellite\(/);
  assert.match(quote, /FENCEFLOW_QUOTE3D_UNAVAILABLE/);
});

test("the app's web view fills its screen, and an app already installed is rescued by the page", () => {
  const screen = read("app/src/main/java/com/fenceestimator/app/ui/earth3d/Earth3DScreen.kt");
  assert.ok(screen.indexOf("created.layoutParams = ViewGroup.LayoutParams(") < screen.indexOf("created.loadUrl(url)"));
  const body = studio.match(/function fillBlankView\(\) \{[\s\S]*?\n\}/)[0];
  const run = (window) => {
    const document = { documentElement: { style: {} }, body: { style: {} } };
    new Function("window", "document", body + "fillBlankView();")(window, document);
    return document.body.style.height;
  };
  assert.equal(run({ AndroidFence3D: {}, innerHeight: 0, screen: { height: 900 } }), "750px");
  assert.equal(run({ AndroidFence3D: {}, innerHeight: 700, screen: { height: 900 } }), undefined, "a view with a height is left alone");
  assert.equal(run({ innerHeight: 0, screen: { height: 900 } }), undefined, "and so is a browser");
});

test("one button says 3D, and the other says it opens the quote page", () => {
  const sheet = read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt");
  assert.doesNotMatch(sheet, /jd_show_3d_short/);
  for (const d of ["values", "values-es", "values-fr"]) {
    const words = read(`app/src/main/res/${d}/strings.xml`);
    assert.doesNotMatch(words, /jd_show_3d_short/);
    assert.match(words, /name="jd_open_quote_page">[^<3]+</);
  }
});
