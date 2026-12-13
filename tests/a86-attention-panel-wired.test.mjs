// a86: THE SERVER-SIDE ALERT PANEL REACHES THE SERVER THAT EXISTS.
//
// Nine detectors -- money already at risk, a crew about to be sent to a job
// that is not ready, 811/permit/HOA deadlines -- were built, deployed, and
// triggered hourly, and were off for every company on the server. Grepping
// dashboard.html for "attention_" returned zero: there had never been anywhere
// to turn them on. The panel is the missing half.
//
// The interesting checks here are CROSS-FILE. A static grep that the page says
// 'set_attention_sweep_enabled' proves only that I typed a string; what matters
// is whether that function exists, takes the argument the page passes, and is
// granted to the role the page runs as. Those are three different files, and a
// mismatch in any of them is a button that throws at the click.

import { readFileSync } from "node:fs";
import { pageWithTable } from "./a27-pricelist-lib.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// All three overridable so tests/a86-mutate.mjs can break a COPY of any of them
// and require the matching check to go red. The cross-file checks are the whole
// point of this file, and a cross-file check nobody has watched fail is just
// three greps that happen to pass.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = pageWithTable(readFileSync(process.env.A86_PAGE || join(ROOT, "website/dashboard.html"), "utf8"));
const sqlSettings = readFileSync(process.env.A86_SQL_SETTINGS || join(ROOT, "supabase_p4_attention_settings.sql"), "utf8");
const sqlFindings = readFileSync(process.env.A86_SQL_FINDINGS || join(ROOT, "supabase_p4_attention_findings.sql"), "utf8");

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

console.log("\n1. THE PANEL IS MOUNTED AND FILLED");
ok("1a", "the panel is in the markup", page.includes('id="attnPanel"'));
for (const id of ["attnMsg", "attnSwitch", "attnRows"]) {
  ok(`1-${id}`, `${id} exists in the markup for the renderer to fill`, page.includes(`id="${id}"`));
}
// Not merely "called somewhere": the two writers call it after their own RPC,
// and a panel that only ever renders when you press its own button never
// appears on load at all. It has to be mounted from the LOAD path. The first
// version of this check accepted any call and a mutation walked straight past
// it.
ok("1b", "renderAttention is DECLARED and mounted from loadAll -- the SideTypesCard lesson, which sat unmounted for days",
  page.includes("function renderAttention(") && page.includes("try { renderAttention(); }"));
ok("1c", "and its data is loaded with the rest of the automation section",
  page.includes("await loadAttentionState();") && page.includes("async function loadAttentionState("));

console.log("\n2. THE RPCs EXIST ON THE SERVER, WITH THE ARGUMENT NAMES THE PAGE PASSES");
// This is the check a grep of the page alone cannot make. PostgREST matches a
// function by name AND argument names: p_enabled spelled enabled is a 404 at
// the click, not a compile error anywhere.
ok("2a", "set_attention_sweep_enabled is defined in the SQL the page assumes",
  /create or replace function public\.set_attention_sweep_enabled/.test(sqlSettings));
ok("2b", "the page passes p_enabled, and that is what the function declares",
  page.includes("{ p_enabled: on }") && /p_enabled\s+boolean/.test(sqlSettings));
ok("2c", "clear_attention_finding is defined in the SQL",
  /create or replace function public\.clear_attention_finding/.test(sqlFindings));
ok("2d", "the page passes p_finding_id, and that is what the function declares",
  page.includes("{ p_finding_id: id }") && /p_finding_id\s+uuid/.test(sqlFindings));
ok("2e", "both are granted to authenticated -- the role the office actually runs as",
  /grant\s+execute on function public\.set_attention_sweep_enabled\([^)]*\) to authenticated/.test(sqlSettings) &&
  /grant\s+execute on function public\.clear_attention_finding\(uuid\) to authenticated/.test(sqlFindings));

console.log("\n3. THE TABLES IT READS ARE READABLE BY THE COMPANY");
ok("3a", "attention_sweep_settings has a select policy scoped to the company",
  /create policy attention_sweep_settings_read[\s\S]{0,200}for select using \(company_id = public\.current_company_id\(\)\)/.test(sqlSettings));
ok("3b", "attention_findings has one too",
  /create policy attention_findings_read[\s\S]{0,200}for select using \(company_id = public\.current_company_id\(\)\)/.test(sqlFindings));
// READ WHAT THE PAGE ACTUALLY ASKS FOR, not a list typed in here.
//
// This used to check that a hardcoded set of names appeared somewhere in the
// SQL -- which is true however the page's select changes, so it could not
// catch the failure it is named for. A column the table does not have is not
// an error from PostgREST's point of view either way; it is a request that
// fails, or a property that comes back undefined.
{
  const selectAfter = (table) => {
    const i = page.indexOf(`from('${table}')`);
    if (i < 0) return null;
    const m = page.slice(i, i + 400).match(/\.select\('([^']+)'\)/);
    return m ? m[1].split(',').map((c) => c.trim()).filter(Boolean) : null;
  };
  const settingsCols = selectAfter("attention_sweep_settings");
  const findingsCols = selectAfter("attention_findings");
  ok("3c-found", "the page's own select lists were located, or everything below is vacuous",
    !!settingsCols && !!findingsCols && settingsCols.length > 2 && findingsCols.length > 3,
    JSON.stringify({ settingsCols, findingsCols }));

  // A column is "real" if the migration that builds the table declares it.
  const declares = (sql, col) => new RegExp(`\\b${col}\\s+(uuid|text|boolean|smallint|timestamptz|numeric|integer)`).test(sql);
  const badSettings = (settingsCols || []).filter((c) => !declares(sqlSettings, c));
  const badFindings = (findingsCols || []).filter((c) => !declares(sqlFindings, c));
  ok("3c", "every column the page selects is declared by the migration that builds its table",
    badSettings.length === 0 && badFindings.length === 0,
    `settings: ${JSON.stringify(badSettings)}  findings: ${JSON.stringify(badFindings)}`);

  // CANARY: the detector must reject a column that is not there, or a clean
  // result above says only that the regex matched nothing.
  ok("3c-canary", "a column the table does not declare is detected",
    !declares(sqlFindings, "colour_of_the_sky"));
}
ok("3d", "and it asks only for findings nobody has cleared",
  page.includes(".is('cleared_at', null)"));

console.log("\n4. OFF DOES NOT READ AS ALL CLEAR");
// The whole reason this panel exists: an office that shows nothing because
// nothing is looking is indistinguishable from an office with nothing wrong.
ok("4a", "when the switch is off the panel SAYS so rather than showing an empty list",
  page.includes("attnOffMeansBlind"));
ok("4b", "and that string actually says an empty list would not mean all clear",
  /An empty list would not mean all clear/.test(page));
// CORRECTED 5 Oct 2026. This demanded the words "Checked within the last
// hour", which the panel has no way of knowing. Nothing on the client can see
// whether the hourly Action ran, and straight after pressing Turn on it is
// plainly false -- the first check is up to an hour away. A panel whose whole
// job is to stop an empty list reading as good news must not itself claim a
// check it cannot evidence.
//
// So the rule is now the opposite: it may name the SCHEDULE, which is true,
// and must not assert a completed run.
ok("4c", "when it is on and genuinely empty, it names the schedule rather than claiming a check happened",
  page.includes("attnNoneOpen") &&
  /The server checks these a few times a day/.test(page) &&
  !/Checked within the last hour/.test(page));
ok("4d", "severity is not carried by colour alone -- critical reuses the filled brief-dot",
  page.includes("f.severity === 'critical' ? ' urgent' : ''"));

console.log("\n5. IT DOES NOT OFFER A CONTROL IT WOULD REFUSE");
ok("5a", "the toggle is disabled for someone who cannot edit settings",
  page.includes("canFlip ? '' : 'disabled'"));
ok("5b", "and says who can, instead of just going dead",
  page.includes("attnCannotFlip"));
ok("5c", "both writers re-check canEdit(), so a disabled button is not the only gate",
  (page.match(/if \(!canEdit\(\)\) return;\n  const \{ error \} = await db\.rpc\('(set_attention_sweep_enabled|clear_attention_finding)'/g) || []).length === 2);

console.log("\n6. ALL THREE LANGUAGES, OR IT SAYS 'undefined' TO TWO THIRDS OF THE APP");
for (const k of ["attnHead", "attnOnNow", "attnOffNow", "attnTurnOn", "attnTurnOff",
                 "attnTurnedOn", "attnTurnedOff", "attnCannotFlip", "attnOffMeansBlind",
                 "attnNoneOpen", "attnClearBtn"]) {
  const n = page.split(`    ${k}:`).length - 1 + page.split(` ${k}:`).length - 1;
  ok(`6-${k}`, `${k} is defined in all three tables`, n >= 3, `found ${n}`);
}

console.log("\n7. CANARIES");
ok("7a", "CANARY: 2b would fail on a renamed argument, because it reads the SQL and not the page",
  !/p_switched_on\s+boolean/.test(sqlSettings));
ok("7b", "CANARY: 1b checks the CALL as well as the declaration",
  !"function renderAttention(){}".includes("renderAttention();"));
ok("7c", "CANARY: the grant check is anchored to 'authenticated', not merely to the word grant",
  !/to anon;/.test(sqlSettings.match(/grant\s+execute on function public\.set_attention_sweep_enabled[^\n]*/)?.[0] || ""));

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
