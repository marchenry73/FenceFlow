// a308: the supplier price-sheet compare's unit check (ppUnitCode) reads
// Spanish and French units, the same ones the importer (impMaterial) reads.
//
// Applying a supplier's price list flags a row whose unit differs from the
// catalog item's ("$38 per box" against a catalog price per each), because
// that is the classic silent pricing error. The check knew only English, so a
// Spanish sheet's "caja" against a catalog EA, or a French "pied" against EA,
// went unflagged: ppUnitCode said '' and an unknown unit is never compared.
//
// ppUnitCode stays whole-cell (the PDF reader uses it to pick the unit cell
// out of a line), so a word must be the whole cell, and junk stays ''.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
const { ppUnitCode, impMaterial, ppBuildPlan } = new Function(
  ['ppNorm', 'ppNormSku', 'ppUnitCode', 'isSeededUnverifiedPrice', 'ppBuildPlan', 'impMaterial'].map(grab).join('\n\n') +
  '\nreturn {ppUnitCode, impMaterial, ppBuildPlan};')();

const expectAll = (cases) => {
  const wrong = cases.map(([raw, want]) => ({ raw, want, got: ppUnitCode(raw) })).filter(c => c.got !== c.want);
  assert.deepEqual(wrong, [], wrong.map(c => `"${c.raw}": got "${c.got}", want "${c.want}"`).join('\n'));
};

const SPANISH = [
  ['pie', 'LF'], ['Pies', 'LF'], ['pie lineal', 'LF'], ['pies lineales', 'LF'], ['por pie', 'LF'],
  ['pieza', 'EA'], ['Piezas', 'EA'], ['pza.', 'EA'], ['pzas', 'EA'], ['unidad', 'EA'], ['unidades', 'EA'],
  ['und', 'EA'], ['c/u', 'EA'], ['cada', 'EA'], ['cada uno', 'EA'],
  ['juego', 'SET'], ['juegos', 'SET'], ['jgo.', 'SET'], ['conjunto', 'SET'],
  ['par', 'PAIR'], ['pares', 'PAIR'],
  ['caja', 'BOX'], ['Cajas', 'BOX'],
];
const FRENCH = [
  ['pied', 'LF'], ['pieds', 'LF'], ['pi', 'LF'], ['pi.', 'LF'], ['p.l.', 'LF'], ['pied linéaire', 'LF'],
  ['pieds linéaires', 'LF'], ['le pied', 'LF'], ['par pied', 'LF'],
  ['pièce', 'EA'], ['pièces', 'EA'], ['unité', 'EA'], ['unités', 'EA'], ['ch.', 'EA'], ['chacun', 'EA'],
  ['ensemble', 'SET'], ['jeu', 'SET'], ['jeux', 'SET'],
  ['paire', 'PAIR'], ['paires', 'PAIR'],
  ['boîte', 'BOX'], ['boites', 'BOX'], ['caisse', 'BOX'], ['cartons', 'BOX'],
];

test('Spanish units are read', () => expectAll(SPANISH));
test('French units are read, with or without accents', () => expectAll(FRENCH));

test('English units read exactly as before', () => expectAll([
  ['LF', 'LF'], ['ft', 'LF'], ['Linear Feet', 'LF'], ['per foot', 'LF'],
  ['EA', 'EA'], ['each', 'EA'], ['pcs', 'EA'], ['piece', 'EA'],
  ['set', 'SET'], ['kits', 'SET'], ['pair', 'PAIR'], ['pr', 'PAIR'],
  ['box', 'BOX'], ['cs', 'BOX'], ['carton', 'BOX'], ['', ''], [null, ''],
]));

test('the whole cell must be the unit, so the PDF reader never takes a word or price for one', () => expectAll([
  ['u', ''], ['pieza de 6', ''], ['pied de biche', ''], ['parte', ''], ['paris', ''], ['pino', ''],
  ['pino tratado', ''], ['$12.50', ''], ['12', ''], ['chaîne', ''], ['cajón', ''], ['juego de bisagras', ''],
  ['pie de amigo', ''], ['unidad de medida', ''],
]));

test('every es/fr unit the importer reads, the price-sheet check reads the same way', () => {
  const disagree = SPANISH.concat(FRENCH)
    .map(([raw]) => ({ raw, imp: impMaterial('Something', raw).unit, pp: ppUnitCode(raw) }))
    .filter(c => c.imp !== c.pp);
  assert.deepEqual(disagree, [], disagree.map(c => `"${c.raw}": importer ${c.imp}, price-sheet ${c.pp}`).join('\n'));
});

// Found by the agreement check above: the importer read French "par pied"
// (per foot) as a PAIR, so a part sold by the foot was priced per pair, and it
// read "por pie", "le pied" and even English "carton" as nothing at all.
test('the importer reads "par pied" as feet, not pairs, and a carton as a box', () => {
  const unit = (raw) => impMaterial('Something', raw).unit;
  assert.equal(unit('par pied'), 'LF');
  assert.equal(unit('Par pied linéaire'), 'LF');
  assert.equal(unit('por pie'), 'LF');
  assert.equal(unit('le pied'), 'LF');
  assert.equal(unit('carton'), 'BOX');
  assert.equal(unit('par'), 'PAIR', 'a bare "par" is still a pair');
  assert.equal(unit('paire'), 'PAIR');
});

test('a Spanish box price against a catalog price per each is flagged when applying the sheet', () => {
  const A = 'aaaaaaaa-0000-4000-8000-000000000001';
  const item = (o) => ({ sync_id: 'i-' + o.name, fence_type: 'CHAIN_LINK', role: 'TENSION_BAND', unit_price: 1,
    manufacturer_sync_id: A, supplier_sku: null, source_doc: '', deleted_at: null, ...o });
  const rows = [
    { name: 'Banda de tensión', priceRaw: '38', price: 38, sku: '', unitRaw: 'caja' },
    { name: 'Collier de tension', priceRaw: '1.25', price: 1.25, sku: '', unitRaw: 'pièce' },
  ];
  const plan = ppBuildPlan([item({ name: 'Banda de tensión', unit: 'EA' }), item({ name: 'Collier de tension', unit: 'EA' })],
    A, rows, { nameOf: () => 'Acme' });
  const flagsOf = (n) => plan.changes.find(c => c.item.name === n).flags.map(f => f.k);
  assert.deepEqual(flagsOf('Banda de tensión'), ['jump', 'unit'], 'caja vs EA is a unit mismatch');
  assert.deepEqual(flagsOf('Collier de tension'), [], 'pièce vs EA is the same unit');
});
