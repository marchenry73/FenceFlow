// a402 -- THE 3D VIEW STOPS ITSELF BEFORE GOOGLE WOULD CHARGE.
//
//   node --test tests/a402-3d-view-stops-before-it-costs.test.mjs
//
// WHY THIS EXISTS. The owner's rule (10 Dec 2026): once 3D use reaches the
// point of costing money, stop using it. Google has no such switch and the 3D
// tiles daily quota cannot be lowered on this account, so the stop is ours:
// fence3d.html asks map3d_start() (supabase_map3d_cap.sql) before it loads
// anything from Google.
//
// WHAT IT CHECKS.
//   1. The page asks for a start before the Google script is created, and
//      loads it only on an explicit allowed === true.
//   2. It fails closed: a network error or a non-OK answer loads nothing.
//   3. The cap sits below Google's ~1,000 free a month, counts every start
//      (signed in or not), on Pacific months, and nobody touches the rows.
//   4. The phone app shows "paused" for the cap, not "connection problem".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").split("\r\n").join("\n");
const page = read("website/fence3d.html");
const sql = read("supabase_map3d_cap.sql");
const screen = read("app/src/main/java/com/fenceestimator/app/ui/earth3d/Earth3DScreen.kt");

test("the page asks for a start before anything comes from Google", () => {
  const ask = page.indexOf("askForStart().then(start => {");
  const refuse = page.indexOf("if (!start.allowed) { showPaused(start.why); return; }");
  const script = page.indexOf("s.src = 'https://maps.googleapis.com/maps/api/js?'");
  assert.ok(ask > 0 && refuse > ask && script > refuse, "ask, refuse, then load");
  assert.ok(page.indexOf("if (!MAPS_KEY) {") < ask, "the key check still comes first");
  assert.match(page, /d && d\.allowed === true \? \{ allowed: true \}/, "only an explicit yes loads the map");
});

test("it fails closed", () => {
  const at = page.indexOf("async function askForStart() {");
  const fn = page.slice(at, page.indexOf("\n}\n", at));
  assert.match(fn, /if \(!r\.ok\) return \{ allowed: false, why: 'unreachable' \};/);
  assert.match(fn, /catch \(_\) \{\s+return \{ allowed: false, why: 'unreachable' \};/);
  assert.match(fn, /\/rest\/v1\/rpc\/map3d_start/);
  assert.ok(!/createClient|auth\./.test(fn), "still no session on this page");
});

test("the cap is under Google's free allowance and counts every start", () => {
  const cap = Number(sql.match(/MAP3D_MONTHLY_CAP constant int := (\d+);/)[1]);
  assert.ok(cap > 0 && cap < 1000, `cap ${cap} is below ~1,000 free`);
  assert.match(sql, /America\/Los_Angeles/);
  assert.match(sql, /pg_advisory_xact_lock/, "simultaneous opens cannot both take the last place");
  assert.match(sql, /if used >= MAP3D_MONTHLY_CAP then\s+return jsonb_build_object\('allowed', false/);
  assert.match(sql, /revoke all on public\.map3d_starts from anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.map3d_start\(\) to anon, authenticated;/);
  assert.ok(!/current_company_id|auth\.uid/.test(sql), "signed-out opens are billed too, so they count too");
});

test("the phone app says paused, not offline, when the month is used up", () => {
  assert.match(screen, /"limit" -> StudioState\.PAUSED/);
  assert.match(screen, /StudioState\.PAUSED -> Notice\(\s+title = stringResource\(R\.string\.earth3d_paused_title\)/);
  for (const d of ["values", "values-es", "values-fr"]) {
    const x = read(`app/src/main/res/${d}/strings.xml`);
    assert.match(x, /name="earth3d_paused_title"/, d);
    assert.match(x, /name="earth3d_paused_body"/, d);
  }
  assert.match(page, /onSetupNeeded\(why === 'cap' \? 'limit' : 'failed'\)/);
});
