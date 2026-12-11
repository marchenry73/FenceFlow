// a306: the price-list importer's guess of what a part IS (impMaterial) reads
// Spanish and French part names and units, and reads the app's own seed
// catalog names the way the seed files them.
//
// Pass 60 taught the importer Spanish and French column headings, so a
// Spanish price list now arrives as a price list. But every row in it was
// still filed as an unchecked MISC/TRIM item, because the part guess knew only
// English words: "Bisagra para portón" was not a hinge, "Poteau d'extrémité"
// not a post, "pie" not a foot. A wrong role is a wrong product on a quote.
//
// Running the guess over the seed catalog's own English names also found four
// real misfiles, guarded below:
//   - "Gate Support Brace" was a GATE PANEL (the hinge bug's twin: the word
//     gate says what it is for, not what it is);
//   - "Rail End Cup" was a UNIVERSAL WOOD RAIL (the rail-end branch sat after
//     the rail branch and could never be reached), so a $1.60 cup could be
//     picked as every wood fence's rail;
//   - "3-Strand Barbed Wire Arm" was tension wire sold by the foot;
//   - "Composite Post w/ Aluminum Insert" was an aluminum post.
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
const lib = new Function(
  ['parseCsv', 'impMoney', 'impStatus', 'impMaterial', 'impDetectKind', 'mapImportColumns'].map(grab).join('\n\n') +
  '\nreturn {parseCsv,impMaterial,mapImportColumns};')();
const { impMaterial } = lib;

const guess = (name, unit = '') => {
  const g = impMaterial(name, unit);
  return [g.fence_type, g.category, g.role, g.unit].join('/');
};
const expectAll = (cases) => {
  const wrong = cases
    .map(([name, want, unit]) => ({ name, unit, want, got: guess(name, unit) }))
    .filter(c => c.got !== c.want);
  assert.deepEqual(wrong, [], wrong.map(c => `${c.name}${c.unit ? ' [' + c.unit + ']' : ''}: got ${c.got}, want ${c.want}`).join('\n'));
};

test('Spanish part names are read as the parts they are', () => {
  expectAll([
    ['Juego de bisagras para portón', 'UNIVERSAL/HARDWARE/HINGE_SET/SET'],
    ['Bisagra de vinilo', 'VINYL/HARDWARE/HINGE_SET/SET'],
    ['Pestillo para portón', 'UNIVERSAL/HARDWARE/LATCH/EA'],
    ['Manija de portón', 'UNIVERSAL/HARDWARE/HANDLE/EA'],
    ['Portón sencillo de madera 4 pies', 'WOOD/GATE/GATE_PANEL/EA'],
    ['Puerta peatonal de aluminio', 'ALUMINUM/GATE/GATE_PANEL/EA'],
    ['Poste para portón 4x4', 'UNIVERSAL/POST/GATE_POST/EA'],
    ['Kit de marco para portón', 'UNIVERSAL/GATE/GATE_FRAME_KIT/EA'],
    ['Tapa para poste de vinilo', 'VINYL/CAP/POST_CAP/EA'],
    ['Poste de línea de vinilo 5x5', 'VINYL/POST/LINE_POST/EA'],
    ['Poste de esquina de aluminio', 'ALUMINUM/POST/CORNER_POST/EA'],
    ['Poste terminal galvanizado', 'CHAIN_LINK/POST/END_POST/EA'],
    ['Poste final de cedro', 'WOOD/POST/END_POST/EA'],
    ['Tabla de cedro 6 pies', 'WOOD/PICKET/WOOD_PICKET/EA'],
    ['Riel superior galvanizado', 'CHAIN_LINK/RAIL/TOP_RAIL/LF'],
    ['Larguero de pino tratado 2x4', 'WOOD/RAIL/WOOD_RAIL/EA'],
    ['Panel de privacidad de vinilo 6x8', 'VINYL/PANEL/PANEL/EA'],
    ['Abrazadera de tensión', 'UNIVERSAL/HARDWARE/TENSION_BAND/EA'],
    ['Abrazadera para riel', 'UNIVERSAL/HARDWARE/BRACE_BAND/EA'],   // a clamp that names its rail is still a clamp
    ['Abrazadera 2 3/8', 'UNIVERSAL/HARDWARE/BRACE_BAND/EA'],
    ['Copa de riel', 'UNIVERSAL/HARDWARE/RAIL_END/EA'],
    ['Saco de concreto 50 lb', 'UNIVERSAL/CONCRETE/CONCRETE_BAG/EA'],
    ['Cemento rápido', 'UNIVERSAL/CONCRETE/CONCRETE_BAG/EA'],
    ['Tablilla de privacidad', 'UNIVERSAL/FABRIC/PRIVACY_SLAT/LF'],
    ['Brazo para alambre de púas', 'UNIVERSAL/HARDWARE/BARBED_WIRE_ARM/EA'],
    ['Malla ciclónica 4 pies', 'CHAIN_LINK/FABRIC/CHAIN_FABRIC/LF'],
    ['Alambre de tensión', 'UNIVERSAL/MISC/TENSION_WIRE/LF'],
    ['Alambre de púas', 'UNIVERSAL/MISC/TENSION_WIRE/LF'],
    ['Refuerzo de aluminio', 'ALUMINUM/HARDWARE/STIFFENER/EA'],
    ['Tapón', 'UNIVERSAL/HARDWARE/HOLE_PLUG/EA'],
    ['Moldura de madera', 'WOOD/TRIM/TRIM/LF'],
    ['Tirante para portón', 'UNIVERSAL/HARDWARE/BRACE/EA'],
  ]);
});

test('French part names are read as the parts they are', () => {
  expectAll([
    ['Charnières de portail (jeu)', 'UNIVERSAL/HARDWARE/HINGE_SET/SET'],
    ['Pentures robustes', 'UNIVERSAL/HARDWARE/HINGE_SET/SET'],
    ['Loquet de portail', 'UNIVERSAL/HARDWARE/LATCH/EA'],
    ['Poignée de porte', 'UNIVERSAL/HARDWARE/HANDLE/EA'],
    ['Portail simple en bois 4 pi', 'WOOD/GATE/GATE_PANEL/EA'],
    ['Porte de jardin en aluminium', 'ALUMINUM/GATE/GATE_PANEL/EA'],
    ['Poteau de portail', 'UNIVERSAL/POST/GATE_POST/EA'],
    ['Cadre de portail ajustable', 'UNIVERSAL/GATE/GATE_FRAME_KIT/EA'],
    ['Capuchon de poteau en vinyle', 'VINYL/CAP/POST_CAP/EA'],
    ['Poteau de ligne en vinyle', 'VINYL/POST/LINE_POST/EA'],
    ['Poteau de coin en aluminium', 'ALUMINUM/POST/CORNER_POST/EA'],
    ["Poteau d'angle galvanisé", 'CHAIN_LINK/POST/CORNER_POST/EA'],
    ["Poteau d'extrémité en cèdre", 'WOOD/POST/END_POST/EA'],
    ['Planche de cèdre 6 pi', 'WOOD/PICKET/WOOD_PICKET/EA'],
    ['Traverse supérieure galvanisée', 'CHAIN_LINK/RAIL/TOP_RAIL/LF'],
    ['Traverse en bois traité 2x4', 'WOOD/RAIL/WOOD_RAIL/EA'],
    ['Panneau intimité vinyle 6x8', 'VINYL/PANEL/PANEL/EA'],
    ['Bande de tension', 'UNIVERSAL/HARDWARE/TENSION_BAND/EA'],
    ['Collier 2 3/8', 'UNIVERSAL/HARDWARE/BRACE_BAND/EA'],
    ['Embout de traverse', 'UNIVERSAL/HARDWARE/RAIL_END/EA'],
    ['Sac de béton 30 kg', 'UNIVERSAL/CONCRETE/CONCRETE_BAG/EA'],
    ['Ciment à prise rapide', 'UNIVERSAL/CONCRETE/CONCRETE_BAG/EA'],
    ["Lattes d'intimité", 'UNIVERSAL/FABRIC/PRIVACY_SLAT/LF'],
    ['Bras de barbelé', 'UNIVERSAL/HARDWARE/BARBED_WIRE_ARM/EA'],
    ['Grillage galvanisé 4 pi', 'CHAIN_LINK/FABRIC/CHAIN_FABRIC/LF'],
    ['Fil de tension', 'UNIVERSAL/MISC/TENSION_WIRE/LF'],
    ['Fil barbelé', 'UNIVERSAL/MISC/TENSION_WIRE/LF'],
    ['Raidisseur en aluminium', 'ALUMINUM/HARDWARE/STIFFENER/EA'],
    ['Bouchon', 'UNIVERSAL/HARDWARE/HOLE_PLUG/EA'],
    ['Moulure en pin', 'WOOD/TRIM/TRIM/LF'],
    ['Clôture Frost 4 pi', 'CHAIN_LINK/MISC/TRIM/EA'],   // a type with no part word stays an unchecked trim guess
    ['Fer forgé noir', 'ORNAMENTAL_IRON/MISC/TRIM/EA'],
  ]);
});

test('a word inside another word is not read as that word', () => {
  expectAll([
    // "porte" inside "support" is not a gate.
    ['Support mural de poteau', 'UNIVERSAL/POST/LINE_POST/EA'],
    // A reinforced post is a post, not a brace.
    ['Poteau avec renfort', 'UNIVERSAL/POST/LINE_POST/EA'],
    // French "pin" (pine) only as a word: "pinces" are clips.
    ['Pinces de fixation', 'UNIVERSAL/MISC/TRIM/EA'],
    // "coin" (corner) only as a word.
    ['Poteau à coincer', 'UNIVERSAL/POST/LINE_POST/EA'],
    ['Collier de poteau', 'UNIVERSAL/HARDWARE/BRACE_BAND/EA'],
    // "tela" only as a word.
    ['Portela poste', 'UNIVERSAL/POST/LINE_POST/EA'],
    // A plug ("tapón") is not a cap ("tapa").
    ['Tapón de agujero', 'UNIVERSAL/HARDWARE/HOLE_PLUG/EA'],
  ]);
});

test('the seed catalog\'s own names are filed as the seed files them', () => {
  const rows = [...SRC.matchAll(/\{category:"(\w+)",role:"(\w+)",fence_type:"(\w+)",name:"((?:[^"\\]|\\.)*)",unit:"(\w+)"[^\n]*source_doc:"Starting price/g)]
    .map(m => ({ category: m[1], role: m[2], fence: m[3], name: JSON.parse('"' + m[4] + '"'), unit: m[5] }));
  assert.ok(rows.length >= 80, `the seed catalog was found (${rows.length} rows)`);

  // One name is often seeded under several roles (the same post stocked as a
  // line, end, corner and gate post). A name cannot say which, so the guess
  // must be one of that name's roles.
  const byName = new Map();
  for (const r of rows) {
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name).push(r);
  }
  // Known, accepted differences, each with its reason.
  const FENCE_OK = new Map([
    ['5" Round Wood Post, 7\'', 'WOOD'],   // a split-rail post says only "wood"
  ]);
  const CATEGORY_OK = new Map([
    ['HOLE_PLUG', 'HARDWARE'],             // the seed files a plug under MISC; either band is fine, the role is what prices
  ]);
  const wrong = [];
  for (const [name, seeded] of byName) {
    const g = impMaterial(name, '');
    const hit = seeded.find(r => r.role === g.role);
    if (!hit) { wrong.push(`${name}: role ${g.role}, seeded ${seeded.map(r => r.role).join('|')}`); continue; }
    if (g.category !== hit.category && CATEGORY_OK.get(g.role) !== g.category)
      wrong.push(`${name}: category ${g.category}, seeded ${hit.category}`);
    if (g.fence_type !== hit.fence && g.fence_type !== 'UNIVERSAL' && FENCE_OK.get(name) !== g.fence_type)
      wrong.push(`${name}: fence ${g.fence_type}, seeded ${hit.fence}`);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));

  // The four misfiles this pass found, by name, so a reorder can't bring one back.
  expectAll([
    ['Gate Support Brace, 8\'', 'UNIVERSAL/HARDWARE/BRACE/EA'],
    ['Rail End Cup', 'UNIVERSAL/HARDWARE/RAIL_END/EA'],
    ['3-Strand Barbed Wire Arm', 'UNIVERSAL/HARDWARE/BARBED_WIRE_ARM/EA'],
    ['4x4 Composite Post w/ Aluminum Insert, 8\'', 'COMPOSITE/POST/LINE_POST/EA'],
  ]);
});

test('English guesses that were right stay right', () => {
  expectAll([
    ['Gate Hinge Set', 'UNIVERSAL/HARDWARE/HINGE_SET/SET'],
    ['Gate Frame Kit', 'UNIVERSAL/GATE/GATE_FRAME_KIT/EA'],
    ['Gate Brace Kit', 'UNIVERSAL/GATE/GATE_FRAME_KIT/EA'],   // a brace KIT is a frame kit, not a brace
    ['Brace Band 2 3/8', 'UNIVERSAL/HARDWARE/BRACE_BAND/EA'],
    ['Tension Band', 'UNIVERSAL/HARDWARE/TENSION_BAND/EA'],
    ['Top Rail 1 3/8 galv', 'CHAIN_LINK/RAIL/TOP_RAIL/LF'],
    ['2x4 Cedar Rail', 'WOOD/RAIL/WOOD_RAIL/EA'],
    ['Chain Link Fabric 4ft', 'CHAIN_LINK/FABRIC/CHAIN_FABRIC/LF'],
    ['Tension Wire', 'UNIVERSAL/MISC/TENSION_WIRE/LF'],
    ['Vinyl Post Cap', 'VINYL/CAP/POST_CAP/EA'],
    ['Corner Post Aluminum', 'ALUMINUM/POST/CORNER_POST/EA'],
    ['Concrete Bag 50lb', 'UNIVERSAL/CONCRETE/CONCRETE_BAG/EA'],
    ['Wrought iron panel', 'ORNAMENTAL_IRON/PANEL/PANEL/EA'],
    ['Pine Picket', 'WOOD/PICKET/WOOD_PICKET/EA'],
  ]);
});

test('Spanish and French units are read; "pie" is a foot but "pieza" and "pièce" are each', () => {
  const unitOf = (u, name = 'Widget') => impMaterial(name, u).unit;
  const cases = [
    ['pie', 'LF'], ['pies', 'LF'], ['pie lineal', 'LF'], ['p.l.', 'LF'], ['Lineal', 'LF'],
    ['pi', 'LF'], ['pi.', 'LF'], ['pi lin.', 'LF'], ['pied', 'LF'], ['pieds', 'LF'], ['Linéaire', 'LF'],
    ['c/u', 'EA'], ['cada uno', 'EA'], ['pieza', 'EA'], ['pza', 'EA'], ['Unidad', 'EA'], ['und', 'EA'],
    ['ch.', 'EA'], ['chacun', 'EA'], ['pièce', 'EA'], ['piece', 'EA'], ['Unité', 'EA'],
    ['juego', 'SET'], ['jgo', 'SET'], ['conjunto', 'SET'], ['ensemble', 'SET'], ['jeu', 'SET'],
    ['par', 'PAIR'], ['pares', 'PAIR'], ['paire', 'PAIR'],
    ['caja', 'BOX'], ['boîte', 'BOX'], ['caisse', 'BOX'],
    // English stays as it was.
    ['feet', 'LF'], ['LF', 'LF'], ['each', 'EA'], ['pc', 'EA'], ['set', 'SET'], ['pair', 'PAIR'], ['box', 'BOX'],
  ];
  const wrong = cases.filter(([u, want]) => unitOf(u) !== want).map(([u, want]) => `${u}: got ${unitOf(u)}, want ${want}`);
  assert.deepEqual(wrong, [], wrong.join('\n'));
  // A word it doesn't know keeps the name's guess (a hinge stays a set).
  assert.equal(unitOf('bolsa', 'Bisagra'), 'SET');
  assert.equal(unitOf('', 'Malla ciclónica'), 'LF');
});

test('a Spanish price list goes from paste to guessed parts end to end', () => {
  const csv = [
    'Artículo,Unidad,Precio',
    'Juego de bisagras para portón,juego,32.00',
    'Poste de esquina galvanizado,pieza,24.50',
    'Malla ciclónica 4 pies,pie,6.25',
  ].join('\n');
  const r = lib.mapImportColumns(lib.parseCsv(csv));
  assert.equal(r.kind, 'pricelist');
  const got = r.records.map(p => { const g = impMaterial(p.name, p.unitRaw); return [p.name, g.role, g.unit].join(' | '); });
  assert.deepEqual(got, [
    'Juego de bisagras para portón | HINGE_SET | SET',
    'Poste de esquina galvanizado | CORNER_POST | EA',
    'Malla ciclónica 4 pies | CHAIN_FABRIC | LF',
  ]);
});
