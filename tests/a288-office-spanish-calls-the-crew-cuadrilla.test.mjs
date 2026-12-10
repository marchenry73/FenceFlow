// a288: the office's Spanish names the crew one way.
//
// English keeps two words apart: "Team" is the tab and everyone in the
// company (logins, notes "only your team sees"); "crew" is the people who
// build the fence. Spanish used both "equipo" and "cuadrilla" for the crew:
// the setup wizard's step was "Equipo" / "Su equipo" while the Team tab, the
// crew dialog and the wizard's own button said "cuadrilla", and "+ Nuevo >
// Miembro del equipo" opened the crew dialog titled "cuadrilla". Rule now:
// where the English says "crew" (and not "team"), the Spanish says
// "cuadrilla", never "equipo". "Equipo" stays for "Team" and for
// "equipment" ("Alquiler de equipo").
//
// Also pins a French typo found on the way: "+ Nouveau > Membre de léquipe"
// had lost its apostrophe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const I18N = join(HERE, '..', 'website', 'js', 'i18n');
const load = async (l) => (await import(pathToFileURL(join(I18N, `${l}.mjs`)).href)).default;
const en = await load('en'), es = await load('es'), fr = await load('fr');

test('every Spanish string for an English "crew" says cuadrilla, not equipo', () => {
  const bad = [];
  for (const [k, v] of Object.entries(en)) {
    if (typeof v !== 'string' || typeof es[k] !== 'string') continue;
    if (/\bcrew\b/i.test(v) && !/\bteam\b/i.test(v) && /\bequipo\b/i.test(es[k])) {
      bad.push(`${k}: ${es[k].slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, [], 'Spanish says "equipo" where the English says "crew":\n' + bad.join('\n'));
});

test('the setup wizard step, its checklist line and + New name the crew as the Team tab does', () => {
  assert.equal(es.swStepCrew, 'Cuadrilla');
  assert.equal(es.setupStepCrewLabel, 'Su cuadrilla');
  assert.equal(es.newCrewItem, 'Miembro de la cuadrilla');
  assert.equal(es.trashKindCrew, 'Miembro de la cuadrilla');
  // The words the crew dialog itself uses, so the two never drift apart again.
  assert.match(es.swCrewAddBtn, /cuadrilla/i);
});

test('"Team" and "equipment" keep "Equipo"', () => {
  assert.equal(es.tabTeam, 'Equipo');
  assert.equal(es.navTeam, 'Equipo');
  assert.match(es.expCatRental, /equipo/i);
});

test('French "+ New > Crew member" keeps its apostrophe', () => {
  assert.equal(fr.newCrewItem, 'Membre de l’équipe');
  const src = readFileSync(join(I18N, 'fr.mjs'), 'utf8');
  assert.doesNotMatch(src, /\bl[ée]quipe\b/, 'a French "l\'équipe" lost its apostrophe');
});

// Pass 38 found two more the same way: the Jobs view chip and the Home
// group heading both read "Aujourdhui".
test('French "Today" keeps its apostrophe', () => {
  assert.equal(fr.jobViewToday, 'Aujourd’hui');
  assert.equal(fr.dashGroupToday, 'Aujourd’hui');
  const src = readFileSync(join(I18N, 'fr.mjs'), 'utf8');
  assert.doesNotMatch(src, /ujourdhui/i, 'a French "aujourd\'hui" lost its apostrophe');
});
