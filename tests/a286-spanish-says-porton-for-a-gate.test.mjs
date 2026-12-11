// a286 -- SPANISH CALLS A GATE "PORTÓN" EVERYWHERE, NEVER "PUERTA".
//
//   node --test tests/a286-spanish-says-porton-for-a-gate.test.mjs
//
// WHY THIS EXISTS. Spanish named a fence gate two ways. The customer's quote
// page, the approval email, the public site, the satellite overlay, the
// catalog and most of the phone app said "portón"; the office's run editor,
// Settings' gate rate, the job wizard ("Cerca y puertas") and about twenty
// phone strings (the drawing screen's remove dialog, the pull sheet's "Herrajes
// de puerta", the posts explainer) said "puerta". To a Spanish-reading office
// that looks like two different things: "Agregar una puerta" in the run editor
// beside "Colocar un portón" on the satellite trace. "Portón" won because it
// was already what customers see. "Puerta" is feminine and "portón" masculine,
// so the articles and adjectives around each changed word were moved too
// ("Deshacer lo devuelve", "Los portones son tan anchos").
//
// WHAT IT CHECKS.
//   1. No Spanish string (office es.mjs, the public pages' es blocks, the
//      approval email, the phone's values-es resources) says "puerta(s)".
//   2. The keys that used to say "puerta" now say "portón", so a later
//      rewording can't quietly bring back a third word.
//   3. The phone resources this pass touched still hold one balanced
//      <string>…</string> per entry (Gradle couldn't run to catch a typo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const ES_RES = "app/src/main/res/values-es";
const resFiles = readdirSync(join(ROOT, ES_RES)).filter((f) => f.endsWith(".xml")).map((f) => `${ES_RES}/${f}`);

const SPANISH_SOURCES = [
  "website/js/i18n/es.mjs",
  "website/quote.html",
  "website/index.html",
  "website/lead.html",
  "supabase/functions/quote-approval-email/email.ts",
  ...resFiles,
];

test("no Spanish string calls a gate 'puerta'", () => {
  for (const p of SPANISH_SOURCES) {
    const hits = read(p).split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /\bpuertas?\b/i.test(l));
    assert.deepEqual(hits.map(([n, l]) => `${p}:${n}: ${l.trim().slice(0, 100)}`), [], `${p} still says "puerta"`);
  }
});

test("the office keys that said 'puerta' now say 'portón'", async () => {
  const { default: es } = await import("../website/js/i18n/es.mjs");
  const val = (k) => es[k];
  const expect = {
    opRunGateOne: "1 portón",
    opRunGates: "%s portones",
    opGateCharge: "Cargo por portones",
    reGatesLbl: "Portones",
    reAddGateBtn: "Agregar un portón",
    settingsLabelGateRate: "Tarifa de portón ($/pie)",
    tplFieldGateWidth: "Ancho del portón (pies)",
    tplFieldGateMount: "Montaje del portón",
    wizPriceGateRate: "Portón $/pie",
    wizStepRuns: "Cerca y portones",
    reapprovalChangeGates: "portones %s → %s",
  };
  for (const [k, v] of Object.entries(expect)) assert.equal(val(k), v, k);
  // The satellite overlay and catalog already said portón; they must agree.
  assert.match(val("satGateModeBtn"), /portón/);
  assert.equal(val("catCategoryGate"), "Portón");
});

test("the phone's gate strings say portón with matching articles", () => {
  const all = resFiles.map(read).join("\n");
  const str = (name) => {
    const m = all.match(new RegExp(`<string name="${name}">([^<]*)</string>`));
    assert.ok(m, `missing ${name}`);
    return m[1];
  };
  assert.equal(str("misc_survey_layers_gates"), "Portones");
  assert.equal(str("pull_sheet_section_gates"), "Herrajes de portón");
  assert.equal(str("num_gate_width_refused"), "No se añadió el portón.");
  assert.equal(str("gate_impact_gate"), "Portón de %1$s pies");
  assert.match(str("draw_remove_gate_body"), /^El portón de %1\$s en %2\$s .*Deshacer lo devuelve\.$/);
  assert.match(str("est_note_gate_alone"), /^Un portón solo: .* El portón, sus dos postes/);
  assert.match(str("est_note_gates_fill_side"), /^Los portones son tan anchos/);
  assert.match(str("run_split_gate"), /dentro de un portón, así que ese portón se queda con %1\$s\./);
});

test("the values-es resources stay well formed", () => {
  for (const p of resFiles) {
    const s = read(p);
    const opens = (s.match(/<string\b/g) || []).length;
    const closes = (s.match(/<\/string>/g) || []).length;
    assert.equal(opens, closes, `${p}: ${opens} <string> vs ${closes} </string>`);
    assert.match(s.trim(), /<\/resources>$/, `${p} ends with </resources>`);
  }
});
