// a307: a stored lead source is shown in the office's language everywhere the
// reports print it, and the Reports "Lead sources" chart groups the way the
// Business report does.
//
// referral_source is stored in English on purpose (REFERRAL_SOURCES' comment:
// translating what is written would split one channel into three). Only the
// job sheet's picker translated it, so a Spanish office's Reports tab read
// "Google search", "Customer referral" and the importer's "Imported" in
// English: on the Lead sources chart, in the Business report's source table,
// its explanation, its CSV and its Source filter.
//
// The chart also grouped by the raw trimmed value, so "Website" and "website"
// were two bars (the Business report already grouped them by sourceKey), and
// tapping a bar found its jobs by reading the source back out of the label
// with / \(\d+\)$/: a source someone typed as "Not recorded", or one whose own
// name ended in "(2)", picked up the wrong jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../website/js/i18n/en.mjs';
import es from '../website/js/i18n/es.mjs';
import fr from '../website/js/i18n/fr.mjs';

const SRC = readFileSync('website/dashboard.html', 'utf8');
const grab = (name) => {
  const start = SRC.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'not found: ' + name);
  let depth = 0;
  for (let j = SRC.indexOf('{', start); j < SRC.length; j++) {
    if (SRC[j] === '{') depth++;
    else if (SRC[j] === '}') { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
};
const constBlock = (name) => {
  const start = SRC.indexOf('const ' + name + ' =');
  assert.ok(start >= 0, 'const not found: ' + name);
  return SRC.slice(start, SRC.indexOf(';\n', start) + 1);
};

const DICTS = { en, es, fr };
const load = (lang) => {
  const dict = DICTS[lang];
  const tr = (k) => { assert.ok(k in dict, `${lang} is missing ${k}`); return dict[k]; };
  return new Function('tr',
    constBlock('REFERRAL_SOURCES') + '\n' + constBlock('REFERRAL_IMPORTED') + '\n'
    + ['sourceKey', 'referralLabel', 'bizSourceLabel', 'leadSourceBars'].map(grab).join('\n\n')
    + '\nreturn {REFERRAL_SOURCES, REFERRAL_IMPORTED, referralLabel, bizSourceLabel, leadSourceBars};')(tr);
};

test('every listed source and the importer stamp read in Spanish and French', () => {
  for (const lang of ['es', 'fr']) {
    const L = load(lang);
    const stillEnglish = L.REFERRAL_SOURCES
      .filter(([value, key]) => L.referralLabel(value) !== DICTS[lang][key])
      .map(([value]) => value);
    assert.deepEqual(stillEnglish, [], `${lang}: not translated: ${stillEnglish.join(', ')}`);
  }
  assert.equal(load('es').referralLabel('Imported'), 'Importado');
  assert.equal(load('fr').referralLabel('Imported'), 'Importé');
  assert.equal(load('es').referralLabel('Google search'), 'Búsqueda en Google');
  assert.equal(load('fr').referralLabel('Customer referral'), fr.refCustomerReferral);
});

test('the key is in all three languages, and English reads as it did', () => {
  assert.equal(en.refImported, 'Imported');
  assert.ok(es.refImported && fr.refImported);
  const L = load('en');
  assert.equal(L.referralLabel('Imported'), 'Imported');
  assert.equal(L.referralLabel('Website'), 'Website');
});

test('matching ignores case and spacing, like the grouping does; typed sources stay as typed', () => {
  const L = load('es');
  assert.equal(L.referralLabel('  website '), 'Sitio web');
  assert.equal(L.referralLabel('GOOGLE   search'), 'Búsqueda en Google');
  assert.equal(L.referralLabel('imported'), 'Importado');
  assert.equal(L.referralLabel('Vecino  Juan'), 'Vecino Juan');
  assert.equal(L.referralLabel('Websites'), 'Websites');
  assert.equal(L.referralLabel(''), '');
  assert.equal(L.referralLabel(null), '');
  assert.equal(L.referralLabel(undefined), '');
});

test('the Business report source table names a row in the office language', () => {
  const L = load('es');
  assert.equal(L.bizSourceLabel({ key: 'imported', label: 'Imported' }), 'Importado');
  assert.equal(L.bizSourceLabel({ key: 'mi tía', label: 'Mi tía' }), 'Mi tía');
  assert.equal(L.bizSourceLabel({ key: '', label: '' }), es.bizSourceNone);
});

test('the chart groups spellings of one source into one bar, ranked by value, each bar holding its own jobs', () => {
  const L = load('es');
  const won = [
    { id: 1, referral_source: 'Website', v: 1000 },
    { id: 2, referral_source: 'website ', v: 500 },
    { id: 3, referral_source: 'Imported', v: 4000 },
    { id: 4, referral_source: '', v: 200 },
    { id: 5, referral_source: null, v: 100 },
  ];
  const { rows, byValue } = L.leadSourceBars(won, j => j.v);
  assert.equal(byValue, true);
  assert.deepEqual(rows.map(r => r.label), ['Importado (1)', 'Sitio web (2)', 'No registrado (2)']);
  assert.deepEqual(rows.map(r => r.value), [4000, 1500, 300]);
  assert.deepEqual(rows[1].jobs.map(j => j.id), [1, 2]);
  assert.deepEqual(rows[2].jobs.map(j => j.id), [4, 5]);
  assert.equal(rows[1].name, 'Sitio web');
});

test('a typed source that reads like the no-source bar, or ends in "(n)", keeps its own jobs', () => {
  const L = load('en');
  const won = [
    { id: 1, referral_source: 'Not recorded', v: 300 },
    { id: 2, referral_source: '', v: 100 },
    { id: 3, referral_source: 'Expo (2)', v: 50 },
  ];
  const { rows } = L.leadSourceBars(won, j => j.v);
  const byKey = Object.fromEntries(rows.map(r => [r.key, r.jobs.map(j => j.id)]));
  assert.deepEqual(byKey['not recorded'], [1]);
  assert.deepEqual(byKey[''], [2]);
  assert.deepEqual(byKey['expo (2)'], [3]);
  // PLANTED FAILURE: the old tap handler stripped / \(\d+\)$/ from the label
  // and compared the raw source (or "Not recorded" for none) with it.
  const old = (label) => won.filter(j => ((j.referral_source || '').trim() || 'Not recorded') === label.replace(/ \(\d+\)$/, ''));
  assert.deepEqual(old('Not recorded (1)').map(j => j.id), [1, 2], 'the old lookup merged a typed "Not recorded" with no source');
  // In count mode a bar's label carries no "(n)", so the strip ate the name's own.
  assert.deepEqual(old('Expo (2)').map(j => j.id), [], 'the old lookup lost a source ending in (n)');
});

test('with no value anywhere it counts jobs, unlabelled by count, and keeps the top 8', () => {
  const L = load('fr');
  const won = [];
  for (let i = 0; i < 10; i++) for (let n = 0; n <= i; n++) won.push({ referral_source: 'Src' + i, v: 0 });
  won.push({ referral_source: 'Yard sign', v: 0 }, { referral_source: 'yard SIGN', v: 0 });
  const { rows, byValue } = L.leadSourceBars(won, j => j.v);
  assert.equal(byValue, false);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.slice(0, 3).map(r => [r.label, r.value]), [['Src9', 10], ['Src8', 9], ['Src7', 8]]);
  assert.ok(!rows.some(r => /\(\d+\)$/.test(r.label)));
});

test('the page wires it: the chart, the Source filter, the picker and the importer', () => {
  assert.match(SRC, /const \{ rows: leadShown, byValue \} = leadSourceBars\(won, agreedValue\);/);
  assert.match(SRC, /title: row\.name,/);
  assert.match(SRC, /rows: row\.jobs\.map\(/);
  assert.doesNotMatch(SRC, /row\.label\.replace\(\/ \\\(\\d\+\\\)\$\//, 'the tap handler no longer parses its label');
  assert.match(SRC, /srcs\.set\(k, referralLabel\(j\.referral_source\)\)/);
  assert.match(SRC, /cur === REFERRAL_IMPORTED \? tr\('refImported'\) : cur/);
  assert.match(SRC, /referral_source:REFERRAL_IMPORTED\b/);
  assert.doesNotMatch(SRC, /referral_source:'Imported'/, 'the stamp is written through its one constant');
});
