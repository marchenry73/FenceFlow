// a289: the phone's Spanish names the crew one way, as the office does (a288).
//
// English keeps two words apart: "team" is everyone in the company (Account &
// team, invite codes, "Join the team"); "crew" is the people who build the
// fence. values-es said "equipo" for the crew in the hours screens (the note
// the crew sees, the dispute badge and heading, the correction reason), the
// crew-phone sync summary and the shift-fix messages, while the crew list,
// Team tab and assignment screens already said "cuadrilla". Rule: where the
// English says "crew" (and not "team"), the Spanish says "cuadrilla", never
// "equipo". "Equipo" stays for "team" and for "equipment".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const RES = join(HERE, '..', 'app', 'src', 'main', 'res');

function strings(dir) {
  const xml = readFileSync(join(RES, dir, 'strings.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const out = new Map();
  for (const m of xml.matchAll(/<string\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)) out.set(m[1], m[2]);
  // Plurals: join every quantity so one check covers them all.
  for (const m of xml.matchAll(/<plurals\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/plurals>/g)) out.set(m[1], m[2]);
  return out;
}
const en = strings('values'), es = strings('values-es');

test('the parser sees both files', () => {
  assert.ok(en.size > 1000 && es.size > 1000, `en ${en.size}, es ${es.size}`);
});

test('every Spanish string for an English "crew" says cuadrilla, not equipo', () => {
  const bad = [];
  for (const [k, v] of en) {
    const s = es.get(k);
    if (s === undefined) continue;
    if (/\bcrew\b/i.test(v) && !/\bteam\b/i.test(v) && /\bequipo\b/i.test(s)) bad.push(`${k}: ${s.slice(0, 80)}`);
  }
  assert.deepEqual(bad, [], 'Spanish says "equipo" where the English says "crew":\n' + bad.join('\n'));
});

test('the hours screens name the crew as the crew list does', () => {
  assert.equal(es.get('time_dispute_badge'), 'La cuadrilla disputó estas horas');
  assert.equal(es.get('time_note_crew_sees'), 'Nota (la cuadrilla la verá)');
  assert.match(es.get('time_disputed_heading'), /^%1\$d turno\(s\) que la cuadrilla dice/);
  assert.match(es.get('time_correction_reason_why'), /^El miembro de la cuadrilla /);
  assert.match(es.get('vm_time_correction_needs_reason'), /miembro de la cuadrilla/);
  assert.match(es.get('sync_crew_unsent_summary'), /teléfono de la cuadrilla.*%1\$s$/);
});

test('"team" and "equipment" keep "equipo"', () => {
  assert.equal(es.get('account_title'), 'Cuenta y equipo');
  assert.equal(es.get('acct_join_the_team'), 'Unirme al equipo');
  assert.match(es.get('acct_team_invite_code'), /equipo/);
  assert.match(es.get('vm_couldnt_load_team'), /equipo/);
  assert.match(es.get('enum_expense_equipment_rental'), /equipo/);
});
