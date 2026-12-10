/* Pure helpers behind three of the five office-page asks: the materials
   catalog editor (organized per fence type, "Start from FenceFlow's
   catalog", what the estimate will flag as missing), the fence run viewer
   in the job drawer, and the satellite tool's gate-placement and precision
   aids. No DOM, no network -- pulled straight out of dashboard.html and run
   standalone, same grab()/new Function() idiom as
   tests/satellite-measure.test.mjs and tests/wizard-encoding.test.mjs. */
import { readFileSync } from 'node:fs';
import { loadTL } from './a27-pricelist-lib.mjs';
const src = readFileSync('website/dashboard.html', 'utf8');
// decodeRunPoints and runLengthFt now live in website/js/lib/pay.mjs (the
// first slice of the split -- see docs/OFFICE_SPLIT_PLAN.md), exported there
// instead of declared as a bare `function name(...)`, so both are searched.
const moduleSrc = readFileSync('website/js/lib/pay.mjs', 'utf8');

const grab = (name) => {
  for (const [text, prefix] of [[src, 'function '], [moduleSrc, 'export function ']]) {
    const start = text.indexOf(prefix + name + '(');
    if (start < 0) continue;
    let i = text.indexOf('{', start), depth = 0;
    for (let j = i; j < text.length; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}') { depth--; if (!depth) return text.slice(start + (prefix.length - 'function '.length), j + 1); }
    }
    throw new Error('unbalanced: ' + name);
  }
  throw new Error('not found: ' + name);
};

/* Same idea as grab(), but for a top-level `const NAME = [...]` or
   `const NAME = {...}` -- balanced on whichever bracket opens the value,
   since CATALOG_SEED (an array of plain objects) needs both. */
const grabConst = (name) => {
  const marker = 'const ' + name + ' = ';
  const start = src.indexOf(marker);
  if (start < 0) throw new Error('not found: ' + name);
  const i = start + marker.length;
  const open = src[i];
  const close = { '[': ']', '{': '}' }[open];
  if (!close) throw new Error('unexpected const shape: ' + name);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === open) depth++;
    else if (src[j] === close) { depth--; if (!depth) return src.slice(start, j + 1) + ';'; }
  }
  throw new Error('unbalanced const: ' + name);
};

const code = [
  grabConst('CATALOG_FENCE_TYPES'),
  grabConst('MATERIAL_CATEGORIES'),
  grabConst('CATALOG_SEED'),
  ...[
    'wizFenceTypeLabel', 'catFenceTypeLabel',
    'catalogSeedCounts', 'catalogExpectedRoles', 'catalogMissingRoles',
    'catalogGroupByType', 'catalogFilterItems', 'catalogSeedRowsToAdd', 'catalogItemPayload',
    'decodeRunPoints', 'decodeRunGates', 'classifyRunVertices', 'effectiveClosedLoop',
    'runLengthFt', 'runBoundsFit', 'runScaleBarFeet', 'runFootageLabel',
    'satWorld', 'satFeetPerPx',
    'nearestPointOnSegment', 'nearestPointOnPolyline', 'snapPointToPrev', 'satGatesToRunSpace',
    'swSupplierFenceTypes',
  ].map(grab),
].join('\n\n');

// These helpers now render their labels through the page translator, which is
// defined far outside the slice this harness evaluates. Without it the test
// dies with "tr is not defined" -- a translation pass broke it, not a change
// in the logic it exists to guard. The real TL table is lifted from the page
// and read in English here, so the assertions still compare against the words
// the page actually ships rather than a stub that could drift from them.
/* The translation table comes from the shared lib, which knows where it lives:
   it moved out of this page into website/js/i18n/<lang>.mjs so a browser
   downloads only the language in use.  A slice that looked for `const TL = {`
   HERE would find nothing, and a check that reads nothing passes. */
const TL_EN = loadTL(src).en;
const trShim = "const tr = (k, ...a) => { let s = (" + JSON.stringify(TL_EN) +
  ")[k] ?? k; for (const v of a) s = s.replace('%s', v); return s; };";

// runFootageLabel reads feet through the page's fmtFeet (office number style).
const lineOf = (s) => { const i = src.indexOf(s); if (i < 0) throw new Error('missing: ' + s);
  const end = src.slice(i).search(/;\r?\n/); return src.slice(i, i + end + 1); };
const feetHelpers = "const LANG = 'en';\n" +
  ['const HRS_LOCALE =', 'const fmtHrs =', 'const fmtFeet ='].map(lineOf).join('\n') + '\n';

const M = new Function(trShim + feetHelpers + code + `
  return { CATALOG_FENCE_TYPES, MATERIAL_CATEGORIES, CATALOG_SEED,
    wizFenceTypeLabel, catFenceTypeLabel,
    catalogSeedCounts, catalogExpectedRoles, catalogMissingRoles,
    catalogGroupByType, catalogFilterItems, catalogSeedRowsToAdd, catalogItemPayload,
    decodeRunPoints, decodeRunGates, classifyRunVertices,
    runLengthFt, runBoundsFit, runScaleBarFeet, runFootageLabel,
    satWorld, satFeetPerPx,
    nearestPointOnSegment, nearestPointOnPolyline, snapPointToPrev, satGatesToRunSpace,
    swSupplierFenceTypes };
`)();

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log('FAIL  ' + label + '\n      got  ' + JSON.stringify(got)
    + '\n      want ' + JSON.stringify(want)); }
};
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.log('FAIL  ' + label); } };
const near = (label, got, want, tol) => {
  if (Math.abs(got - want) <= (tol == null ? 0.5 : tol)) pass++;
  else { fail++; console.log('FAIL  ' + label + '  got ' + got + '  want ' + want); }
};

/* =====================================================================
   CATALOG_SEED against SeedData.kt itself -- not against a number typed
   into this test, but a live re-parse of the Kotlin file, the same
   balanced item(...) counting the array was generated with. If someone
   edits SeedData.kt and forgets to update CATALOG_SEED, this fails. */
{
  const kt = readFileSync(
    'app/src/main/java/com/fenceestimator/app/data/SeedData.kt', 'utf8');
  const grabKtFn = (name) => {
    const exprMarker = `private fun ${name}(): List<MaterialItem> = listOf(`;
    const exprStart = kt.indexOf(exprMarker);
    if (exprStart >= 0) {
      let depth = 0;
      for (let j = exprStart + exprMarker.length - 1; j < kt.length; j++) {
        if (kt[j] === '(') depth++;
        else if (kt[j] === ')') { depth--; if (!depth) return kt.slice(exprStart, j + 1); }
      }
      throw new Error('unbalanced (expr): ' + name);
    }
    const marker = `private fun ${name}(): List<MaterialItem> {`;
    const start = kt.indexOf(marker);
    if (start < 0) throw new Error('not found in SeedData.kt: ' + name);
    let depth = 0;
    for (let j = start + marker.length - 1; j < kt.length; j++) {
      if (kt[j] === '{') depth++;
      else if (kt[j] === '}') { depth--; if (!depth) return kt.slice(start, j + 1); }
    }
    throw new Error('unbalanced: ' + name);
  };
  const countItemCalls = (body) => (body.match(/\bitem\(/g) || []).length;
  // Same key order CATALOG_SEED's own array produces (VINYL through
  // UNIVERSAL) -- eq() compares via JSON.stringify, which is order-
  // sensitive on object keys, and this is a count comparison, not a proof
  // that either side orders its keys the same way for its own reasons.
  const kotlinCounts = {
    VINYL: countItemCalls(grabKtFn('vinylItems')),
    WOOD: countItemCalls(grabKtFn('woodItems')),
    CHAIN_LINK: countItemCalls(grabKtFn('chainLinkItems')),
    ALUMINUM: countItemCalls(grabKtFn('aluminumItems')),
    ORNAMENTAL_IRON: countItemCalls(grabKtFn('ornamentalIronItems')),
    SPLIT_RAIL: countItemCalls(grabKtFn('splitRailItems')),
    COMPOSITE: countItemCalls(grabKtFn('compositeItems')),
    UNIVERSAL: countItemCalls(grabKtFn('universalItems')),
  };
  // Key order normalised on both sides: eq() compares JSON.stringify output, so
  // two identical count maps written in a different order read as a mismatch.
  // That is exactly what happened on 2026-10-02 -- got and want both said
  // VINYL 18, UNIVERSAL 3, WOOD 10 ... and differed only in where UNIVERSAL
  // appeared, because the HANDLE move changed which function declares it. The
  // counts are a set of facts, not a sequence.
  const byKey = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1));
  eq('CATALOG_SEED\'s per-type counts match a live re-parse of SeedData.kt\'s '
    + 'own item(...) calls', byKey(M.catalogSeedCounts()), byKey(kotlinCounts));
  eq('92 seed items total (19+10+18+14+11+8+10+2)',
    M.CATALOG_SEED.length, Object.values(kotlinCounts).reduce((a,b)=>a+b,0));
  // Necessary but nowhere near sufficient -- see the source_doc value
  // comparison below for why this passing meant very little on its own.
  ok('every seed row carries a source_doc at all',
    M.CATALOG_SEED.every(r => r.source_doc && r.source_doc.length>0));

  /* ---- source_doc VALUES, not counts and not non-emptiness --------------

     The two checks above compare how MANY rows each side has and ask only
     that the office copy's source_doc is a non-empty string. Both pass
     unchanged while the office page labels a row something the phone never
     writes, which is exactly how the two drifted apart on this one field.

     source_doc is not decoration, and it is not a display string either: it is
     STORED on every seeded catalog row, and isPlaceholderPrice() in SeedData.kt
     matches it by exact equality to decide whether a price is flagged unverified
     before a quote goes out. SeedData.kt's own note records what that costs when
     it is wrong -- sixteen rows once shipped under "From a real supplier quote",
     which the check deliberately does NOT match, so they "passed the
     unverified-price check in silence and could be quoted off untouched".

     Whichever wording each side seeds, it is the one its customers' rows keep.
     PLACEHOLDER is kept alive only so catalogs seeded by OLDER builds keep
     answering the same way; a copy of the seed still stamping it on rows created
     today is writing a legacy value into new companies, indistinguishable
     afterwards from a catalog seeded in 2025. Every future narrowing of
     isPlaceholderPrice() -- exactly the narrowing that retired the supplier-quote
     wording -- then lands on whichever half drifted.

     Both sides are read from their own file and compared only against each
     other. No expected string is typed into this test, so whatever wording
     the two files settle on, this asks one thing: that they say the same. */

  // Kotlin string escapes, so `5\"x5\" Co-Ex Line Post` compares equal to the
  // same characters after JavaScript has already unescaped the office copy.
  const unescapeKt = (s) => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (m, c) =>
    c[0] === 'u' ? String.fromCharCode(parseInt(c.slice(1), 16))
    : ({ n: '\n', t: '\t', r: '\r', b: '\b', '\\': '\\', '"': '"', "'": "'", $: '$' }[c] ?? c));

  // SEEDED / PLACEHOLDER, read from SeedData.kt rather than restated here --
  // the point is to compare two files, not to compare both against a third
  // copy of the string living in a test.
  const KT_CONSTS = Object.fromEntries(
    [...kt.matchAll(/const val ([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"/g)]
      .map(m => [m[1], unescapeKt(m[2])]));

  /* Every item(...) call in a seed function, in file order, with the name it
     gives and the source_doc it resolves to. The paren scan skips string
     literals deliberately: "Wood Gate Frame Kit, Steel-Reinforced (up to 4'W)"
     carries an unbalanced-looking paren inside quotes, and a naive depth
     counter swallows the rest of the list from there. */
  const ktItems = (body) => {
    const out = [];
    const re = /\bitem\(/g;
    let m;
    while ((m = re.exec(body))) {
      const open = m.index + m[0].length - 1;
      let depth = 0, end = -1;
      for (let j = open; j < body.length; j++) {
        if (body[j] === '"') {
          j++;
          while (j < body.length && body[j] !== '"') { if (body[j] === '\\') j++; j++; }
          continue;
        }
        if (body[j] === '(') depth++;
        else if (body[j] === ')') { depth--; if (!depth) { end = j; break; } }
      }
      if (end < 0) throw new Error('unbalanced item( call in SeedData.kt');
      const args = body.slice(open + 1, end);
      // The name is the fourth positional argument and the first string
      // literal in the call; unit/colorOrFinish are named and come after it.
      const nameM = args.match(/"((?:[^"\\]|\\.)*)"/);
      const docM = args.match(/sourceDoc\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_]*))/);
      if (!nameM) throw new Error('item(...) with no name literal in SeedData.kt');
      if (!docM) throw new Error('item(...) with no sourceDoc in SeedData.kt: ' + nameM[1]);
      const doc = docM[1] !== undefined ? unescapeKt(docM[1]) : KT_CONSTS[docM[2]];
      if (doc === undefined) throw new Error('sourceDoc names a constant this file could not '
        + 'find in SeedData.kt: ' + docM[2]);
      out.push({ name: unescapeKt(nameM[1]), source_doc: doc });
      re.lastIndex = end;
    }
    return out;
  };

  const kotlinSeed = {
    VINYL: ktItems(grabKtFn('vinylItems')),
    WOOD: ktItems(grabKtFn('woodItems')),
    CHAIN_LINK: ktItems(grabKtFn('chainLinkItems')),
    ALUMINUM: ktItems(grabKtFn('aluminumItems')),
    ORNAMENTAL_IRON: ktItems(grabKtFn('ornamentalIronItems')),
    SPLIT_RAIL: ktItems(grabKtFn('splitRailItems')),
    COMPOSITE: ktItems(grabKtFn('compositeItems')),
    UNIVERSAL: ktItems(grabKtFn('universalItems')),
  };

  /* Pairs the two lists per fence type, in each file's own order, and reports
     a NAME mismatch separately from a SOURCE_DOC one. Without that split, one
     row inserted on one side slides every later pair by one and reports thirty
     label drifts that do not exist -- a checker crying about the wrong thing
     is a checker nobody reads twice. */
  const compareSourceDocs = (office) => {
    const problems = [];
    for (const [type, ktRows] of Object.entries(kotlinSeed)) {
      const webRows = office.filter(r => r.fence_type === type);
      if (ktRows.length !== webRows.length) {
        problems.push({ kind: 'count', type, kt: ktRows.length, web: webRows.length });
        continue;
      }
      // Matched BY NAME, not by position.
      //
      // This walked the two lists in parallel by index until 2026-10-02, when
      // the gate HANDLE moved from the vinyl list to the universal one in all
      // three seed copies. It landed FIRST in the office array and LAST in the
      // Kotlin one, so all three UNIVERSAL rows reported as name mismatches
      // while the two lists held exactly the same rows with exactly the same
      // source_doc. The real defect it was hiding -- four office rows still
      // shipping untaxed -- was two checks further down and easy to miss in the
      // noise.
      //
      // Position carries no meaning here: nothing derives sort_order from the
      // array index (the office only counts these rows and lists their roles),
      // so two copies in different orders are the same catalog. Matching by
      // name loses nothing -- a row REPLACED by a different one still shows up,
      // as a leftover on one side or the other, and the count check above
      // already catches a row added or dropped.
      // Grouped by name, and the group compared as a MULTISET.
      //
      // A plain name -> row Map is wrong here and I got it wrong first: several
      // types legitimately carry two rows of the same name (CHAIN_LINK has two
      // `2" Galvanized Terminal Post, 8'`, differing in a column this parse
      // does not expose), and a Map collapses them, so both sides agreeing read
      // as two mismatches. Comparing the sorted source_doc list per name
      // handles duplicates without caring which order either file lists them in.
      const group = (rows) => {
        const m = new Map();
        for (const r of rows) {
          if (!m.has(r.name)) m.set(r.name, []);
          m.get(r.name).push(r.source_doc);
        }
        for (const v of m.values()) v.sort();
        return m;
      };
      const ktByName = group(ktRows);
      const webByName = group(webRows);
      for (const [name, ktDocs] of ktByName) {
        const webDocs = webByName.get(name);
        if (!webDocs) {
          problems.push({ kind: 'name', type, kt: name, web: '(no row of this name)' });
          continue;
        }
        webByName.delete(name);
        if (ktDocs.length !== webDocs.length) {
          problems.push({ kind: 'count', type, item: name, kt: ktDocs.length, web: webDocs.length });
          continue;
        }
        for (let i = 0; i < ktDocs.length; i++) {
          if (ktDocs[i] !== webDocs[i]) {
            problems.push({ kind: 'source_doc', type, item: name, kt: ktDocs[i], web: webDocs[i] });
          }
        }
      }
      // Anything left is a name the office has and the phone does not. The
      // per-type count check above makes this reachable only when the two copies
      // hold the same NUMBER of rows under different names, which is exactly
      // the drift worth hearing about.
      for (const leftover of webByName.keys()) {
        problems.push({ kind: 'name', type, kt: '(no row of this name)', web: leftover });
      }
    }
    return problems;
  };

  const realProblems = compareSourceDocs(M.CATALOG_SEED);

  /* CANARY. The label SeedData.kt's own comment records as the one that used to
     ship -- the wording that told a brand-new company somebody else's negotiated
     price had been verified. Planted on a COPY, never on CATALOG_SEED itself and
     never on the file, so there is nothing to restore: the real comparison above
     already ran against the untouched array.

     The plant deliberately goes on a row the comparison currently calls CLEAN,
     found rather than assumed. Planting on index 0 was the first version and it
     is a trap: if that row is already one of the disagreements, the plant swaps
     one problem for another, the count does not move, and a canary that proves
     the check works reports the check is broken. */
  const OLD_WRONG_LABEL = 'From a real supplier quote';
  // Every name already implicated in a disagreement, from either side: a
  // 'name' problem names two different rows and both are unusable as a plant
  // target. A 'count' problem makes its whole fence type unusable, because the
  // comparison skips that type entirely and the plant would land nowhere.
  const dirty = new Set(realProblems.flatMap(p =>
    p.kind === 'source_doc' ? [p.item] : p.kind === 'name' ? [p.kt, p.web] : []));
  const dirtyTypes = new Set(realProblems.filter(p => p.kind === 'count').map(p => p.type));
  const plantIdx = M.CATALOG_SEED.findIndex(
    r => !dirty.has(r.name) && !dirtyTypes.has(r.fence_type) && r.source_doc !== OLD_WRONG_LABEL);
  ok('CANARY: there is a clean seed row to plant the old label on '
    + '(without one the canary below proves nothing)', plantIdx >= 0);
  const plantedProblems = compareSourceDocs(
    M.CATALOG_SEED.map((r, i) => (i === plantIdx ? { ...r, source_doc: OLD_WRONG_LABEL } : r)));
  ok('CANARY: the old "From a real supplier quote" label, planted on one clean office row, is '
    + 'reported as a source_doc mismatch (proves this comparison can fail)',
    plantIdx >= 0 && plantedProblems.some(p =>
      p.kind === 'source_doc' && p.web === OLD_WRONG_LABEL
      && p.item === M.CATALOG_SEED[plantIdx].name));
  ok('CANARY: planting exactly one wrong label adds exactly one problem -- the comparison '
    + 'is reacting to the plant, not to noise',
    plantIdx >= 0 && plantedProblems.length === realProblems.length + 1);

  const shown = realProblems.slice(0, 6);
  ok('office CATALOG_SEED and SeedData.kt agree on the source_doc of every seed row'
    + (realProblems.length
      ? '\n      ' + realProblems.length + ' disagreement(s); first ' + shown.length + ':\n      '
        + shown.map(p => JSON.stringify(p)).join('\n      ')
      : ''),
    realProblems.length === 0);
}

/* ---------- catFenceTypeLabel ---------- */

eq('UNIVERSAL gets its own label, not a raw enum string', M.catFenceTypeLabel('UNIVERSAL'), 'Universal');
eq('everything else defers to wizFenceTypeLabel', M.catFenceTypeLabel('CHAIN_LINK'), 'Chain link');

/* ---------- catalogExpectedRoles / catalogMissingRoles ---------- */

// THREE since 2026-10-02, not two. HANDLE moved here from the vinyl list: a 7"
// stainless pull bolts through any leaf, and filed as vinyl it meant a wood or
// chain-link gate silently got no handle and showed as an unmatched role. The
// phone seed and the SQL moved it on 1 Oct; the office copy was missed until the
// following day, which is what this family of checks exists to catch.
eq('UNIVERSAL\'s own expected roles are exactly its three seed roles',
  M.catalogExpectedRoles('UNIVERSAL'), ['CONCRETE_BAG','HANDLE','HOLE_PLUG']);
{
  const splitRail = M.catalogExpectedRoles('SPLIT_RAIL');
  ok('a real fence type\'s expected roles include its own seed roles (LINE_POST)', splitRail.includes('LINE_POST'));
  ok('...and the UNIVERSAL roles too (CONCRETE_BAG), matching the catalog '
    + 'lookup\'s own fenceType==type||UNIVERSAL rule', splitRail.includes('CONCRETE_BAG'));
  ok('...and HOLE_PLUG, the other UNIVERSAL role', splitRail.includes('HOLE_PLUG'));
}
{
  // A company with nothing but a universal concrete row should see every
  // section still missing its OWN roles (there is no vinyl panel here).
  const items = [{ fence_type:'UNIVERSAL', role:'CONCRETE_BAG', is_active:true }];
  const missing = M.catalogMissingRoles(items, 'VINYL');
  ok('CONCRETE_BAG is satisfied by a universal row', !missing.includes('CONCRETE_BAG'));
  ok('but VINYL-specific roles are still reported missing', missing.includes('LINE_POST'));
}
{
  // Deleting/deactivating the universal concrete row should make EVERY
  // section flag it, not just a UNIVERSAL section nobody is looking at.
  const missing = M.catalogMissingRoles([], 'WOOD');
  ok('with no catalog at all, CONCRETE_BAG is missing for WOOD too', missing.includes('CONCRETE_BAG'));
}
{
  // An inactive item does not count as "have this role" -- the estimate
  // will not actually use it.
  const items = [{ fence_type:'UNIVERSAL', role:'CONCRETE_BAG', is_active:false }];
  ok('an inactive item does not clear its role from the missing list',
    M.catalogMissingRoles(items, 'UNIVERSAL').includes('CONCRETE_BAG'));
}

/* ---------- catalogGroupByType ---------- */

{
  const items = [
    { sync_id:'1', fence_type:'VINYL', category:'PANEL', role:'PANEL', is_active:true },
    { sync_id:'2', fence_type:'VINYL', category:'POST', role:'LINE_POST', is_active:true },
    { sync_id:'3', fence_type:'WOOD', category:'PICKET', role:'WOOD_PICKET', is_active:true },
  ];
  const groups = M.catalogGroupByType(items);
  eq('one group per CATALOG_FENCE_TYPES member, in that order',
    groups.map(g=>g.type), M.CATALOG_FENCE_TYPES);
  const vinyl = groups.find(g=>g.type==='VINYL');
  eq('VINYL group holds only its own two rows', vinyl.items.map(i=>i.sync_id).sort(), ['1','2']);
  eq('grouped again by category', Object.keys(vinyl.byCategory).sort(), ['PANEL','POST']);
  const universal = groups.find(g=>g.type==='UNIVERSAL');
  eq('a fence type with nothing in the catalog yet is still an (empty) group', universal.items, []);
  ok('UNIVERSAL group\'s own missing list flags both its seed roles with nothing catalogued',
    universal.missing.includes('CONCRETE_BAG') && universal.missing.includes('HOLE_PLUG'));
}

/* ---------- catalogFilterItems ---------- */

{
  const items = [
    { name:'Panel T&G Vinyl Privacy', fence_type:'VINYL', category:'PANEL', role:'PANEL' },
    { name:'Concrete Mix 60lb Bag', fence_type:'UNIVERSAL', category:'CONCRETE', role:'CONCRETE_BAG' },
  ];
  eq('empty filter returns everything', M.catalogFilterItems(items, ''), items);
  eq('matches by name, case-insensitively',
    M.catalogFilterItems(items, 'vinyl').map(i=>i.name), ['Panel T&G Vinyl Privacy']);
  eq('matches by category', M.catalogFilterItems(items, 'concrete').map(i=>i.role), ['CONCRETE_BAG']);
  eq('matches by role', M.catalogFilterItems(items, 'panel').length, 1);
  eq('matches by fence type', M.catalogFilterItems(items, 'universal').length, 1);
  eq('no match returns nothing', M.catalogFilterItems(items, 'aluminum'), []);
}

/* ---------- catalogSeedRowsToAdd ---------- */

{
  const seed = [
    { fence_type:'WOOD', role:'WOOD_PICKET', name:'6\' Dog-Ear Wood Picket, Pressure-Treated Pine' },
    { fence_type:'WOOD', role:'WOOD_RAIL', name:'2x4x8\' Pressure-Treated Rail' },
  ];
  eq('nothing existing => every seed row is offered',
    M.catalogSeedRowsToAdd([], seed).length, 2);
  eq('an exact (fence_type, role, name) match is excluded', M.catalogSeedRowsToAdd(
    [{ fence_type:'WOOD', role:'WOOD_PICKET', name:'6\' Dog-Ear Wood Picket, Pressure-Treated Pine' }],
    seed
  ).map(r=>r.role), ['WOOD_RAIL']);
  eq('the name match is case-insensitive', M.catalogSeedRowsToAdd(
    [{ fence_type:'WOOD', role:'WOOD_PICKET', name:'6\' DOG-EAR WOOD PICKET, PRESSURE-TREATED PINE' }],
    seed
  ).map(r=>r.role), ['WOOD_RAIL']);
  eq('a different role for the same name is still offered (not the same part)', M.catalogSeedRowsToAdd(
    [{ fence_type:'WOOD', role:'WOOD_RAIL', name:'6\' Dog-Ear Wood Picket, Pressure-Treated Pine' }],
    seed
  ).length, 2);
}

/* ---------- catalogItemPayload ---------- */

{
  const form = { name:'Test Post', fence_type:'WOOD', category:'POST', role:'LINE_POST',
    color_or_finish:'', unit:'EA', unit_price:9.5, covers_ft:null, taxable:true, is_active:true };
  const created = M.catalogItemPayload(null, form, 'new-id');
  eq('a new item takes the caller\'s fresh sync_id', created.sync_id, 'new-id');
  ok('never carries updated_at -- the touch trigger owns that clock',
    !('updated_at' in created));
  const edited = M.catalogItemPayload({ sync_id:'existing-id' }, form, 'new-id');
  eq('editing keeps the existing row\'s own sync_id', edited.sync_id, 'existing-id');
}

/* ---------- decodeRunPoints / decodeRunGates (FenceCodec, reproduced) ---------- */

eq('two points', M.decodeRunPoints('0:0,100:0'), [{x:0,y:0},{x:100,y:0}]);
eq('empty string decodes to nothing', M.decodeRunPoints(''), []);
eq('a malformed pair is dropped, not thrown on', M.decodeRunPoints('0:0,bad,100:50'), [{x:0,y:0},{x:100,y:50}]);

eq('3-part gate (no mounting/swing recorded) defaults to LINE/IN',
  M.decodeRunGates('50:0:4'), [{x:50,y:0,widthFt:4,mounting:'LINE',swing:'IN'}]);
eq('4-part gate (mounting recorded, swing not) defaults swing to IN',
  M.decodeRunGates('50:0:4:WALL'), [{x:50,y:0,widthFt:4,mounting:'WALL',swing:'IN'}]);
eq('full 5-part gate reads intact',
  M.decodeRunGates('10:20:6:LINE_TO_WALL:OUT'), [{x:10,y:20,widthFt:6,mounting:'LINE_TO_WALL',swing:'OUT'}]);
eq('an unrecognised mounting/swing value falls back rather than propagating garbage',
  M.decodeRunGates('0:0:4:SIDEWAYS:MAYBE'), [{x:0,y:0,widthFt:4,mounting:'LINE',swing:'IN'}]);
eq('two gates, comma-joined', M.decodeRunGates('0:0:4:LINE:IN,10:10:6:WALL:OUT').length, 2);

/* ---------- classifyRunVertices (FenceGeometryEngine.analyze) ---------- */

{
  // A 90-degree corner square, open (four points, three segments).
  const square = [{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}];
  const v = M.classifyRunVertices(square, false);
  eq('open run: first and last vertex are END', [v[0].kind, v[3].kind], ['END','END']);
  eq('the two interior 90-degree turns are CORNER', [v[1].kind, v[2].kind], ['CORNER','CORNER']);
}
{
  // Same square, closed -- every vertex is now interior and a 90-degree corner.
  const square = [{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}];
  const v = M.classifyRunVertices(square, true);
  ok('closed loop: every vertex classifies as CORNER', v.every(x=>x.kind==='CORNER'));
}
{
  // Three colinear points: the middle one is a LINE point, not a corner.
  const line = [{x:0,y:0},{x:50,y:0},{x:100,y:0}];
  eq('a straight run\'s middle point is LINE, not CORNER',
    M.classifyRunVertices(line, false)[1].kind, 'LINE');
}

/* ---------- runLengthFt ---------- */

near('a 200px segment at 20px/ft is 10 ft', M.runLengthFt([{x:0,y:0},{x:200,y:0}], false, 20), 10, 0.01);
eq('fewer than two points measures nothing', M.runLengthFt([{x:0,y:0}], false, 20), 0);
eq('no calibration measures nothing rather than dividing by zero', M.runLengthFt([{x:0,y:0},{x:100,y:0}], false, 0), 0);
{
  const closed = M.runLengthFt([{x:0,y:0},{x:100,y:0},{x:100,y:100}], true, 20);
  const open = M.runLengthFt([{x:0,y:0},{x:100,y:0},{x:100,y:100}], false, 20);
  ok('closing the loop adds the return leg\'s length', closed > open);
}

/* ---------- runBoundsFit ---------- */

{
  // A 100x50 box, no padding, fit into a 200x200 canvas: scale is capped by
  // the wider dimension (100 -> 200 is 2x; 50 -> 200 would be 4x).
  const fit = M.runBoundsFit([{x:0,y:0},{x:100,y:0},{x:100,y:50}], 200, 200, 0);
  near('scale picks the tighter-fitting axis', fit.scale, 2, 0.001);
}
eq('no points at all still returns a usable (centred, unscaled) fit',
  M.runBoundsFit([], 300, 200, 10).scale, 1);

/* ---------- runScaleBarFeet ---------- */

{
  // scale=1 canvas-px-per-survey-px, 20 px/ft => 20 canvas px per foot.
  // Target 70px => closest "nice" length is either 4 (missing) or the
  // nearest option; among [1,2,5,10,20,25,50,...], 5ft*20=100px (30 off),
  // 2ft*20=40px (30 off) -- pick whichever the function actually lands on
  // and just confirm it's one of the tidy options, not an arbitrary number.
  const bar = M.runScaleBarFeet(1, 20, 70);
  ok('picks one of the recognised "nice" survey lengths',
    [1,2,5,10,20,25,50,100,200,250,500,1000].includes(bar));
}

/* ---------- runFootageLabel ---------- */

eq('manual feet with no drawing reads as typed',
  M.runFootageLabel({manual_linear_feet:120}, [], 20), '120 ft (typed)');
eq('a drawn run reads as measured',
  M.runFootageLabel({manual_linear_feet:0}, [{x:0,y:0},{x:200,y:0}], 20), '10 ft measured');
eq('neither typed nor drawn says so honestly',
  M.runFootageLabel({manual_linear_feet:0}, [], 20), 'No geometry yet');

/* ---------- nearestPointOnSegment / nearestPointOnPolyline ---------- */

{
  const np = M.nearestPointOnSegment({x:50,y:10}, {x:0,y:0}, {x:100,y:0});
  eq('perpendicular projection lands on the segment', [np.x,np.y], [50,0]);
}
{
  const np = M.nearestPointOnSegment({x:-20,y:5}, {x:0,y:0}, {x:100,y:0});
  eq('projection is clamped to the segment\'s own start', [np.x,np.y], [0,0]);
}
{
  // Two segments (an L-shape); a click near the second leg should land
  // there, not on the first.
  const pts = [{x:0,y:0},{x:100,y:0},{x:100,y:100}];
  const near1 = M.nearestPointOnPolyline({x:100,y:60}, pts, false);
  eq('picks the segment actually closest to the click', near1.segIndex, 1);
  eq('and lands exactly on it', [near1.x, near1.y], [100,60]);
}
eq('fewer than two points has nothing to click on', M.nearestPointOnPolyline({x:0,y:0}, [{x:0,y:0}], false), null);
{
  // A closed triangle's third segment wraps from the last point back to
  // the first -- same segment numbering autoPlaceGateMarkers already uses.
  const tri = [{x:0,y:0},{x:100,y:0},{x:0,y:100}];
  const n = M.nearestPointOnPolyline({x:-10,y:50}, tri, true);
  eq('the wrap-around segment (2) is reachable when closed', n.segIndex, 2);
}

/* ---------- snapPointToPrev ---------- */

eq('within threshold on x snaps to the previous point\'s column',
  M.snapPointToPrev({x:103,y:80}, {x:100,y:0}, 6), {x:100,y:80});
eq('within threshold on y snaps to the previous point\'s row',
  M.snapPointToPrev({x:80,y:4}, {x:0,y:0}, 6), {x:80,y:0});
eq('outside the threshold on both axes, nothing snaps',
  M.snapPointToPrev({x:50,y:50}, {x:0,y:0}, 6), {x:50,y:50});
eq('no previous point, nothing to snap to',
  M.snapPointToPrev({x:5,y:5}, null, 6), {x:5,y:5});

/* ---------- satGatesToRunSpace ---------- */

{
  // Same worked example as satellite-measure.test.mjs #7: an 80 ft east-west
  // leg comes out to 1600 survey pixels at 20 px/ft. A gate sitting at the
  // SAME point as the second trace point should convert to the same x, with
  // its width/mounting/swing carried through untouched.
  const LAT=27.78, LON=-82.34, Z=20, FT_PER_M=3.280839895, M_PER_DEG=40075016.686/360;
  const side=80;
  const degLon = side / FT_PER_M / (M_PER_DEG * Math.cos(LAT*Math.PI/180));
  const origin = { lat:LAT, lon:LON };
  const gate = { lat:LAT, lon:LON+degLon, widthFt:4, mounting:'WALL', swing:'OUT' };
  // The scale is now an ARGUMENT, not a constant inside the function: the job's
  // own units per foot (jobDrawingScale), because a trace saved at a hardcoded
  // 20 px/ft onto a job drawn at any other grid size was stored, and priced, at
  // the wrong length. 20 here keeps this worked example exactly as it was.
  const [converted] = M.satGatesToRunSpace([gate], origin, LAT, Z, 20);
  near('gate x matches the same-position trace point (1600 survey px)', converted.x, side*20, 1);
  near('and does not drift off the line', Math.abs(converted.y), 0, 1);
  eq('width/mounting/swing pass through untouched',
    [converted.widthFt, converted.mounting, converted.swing], [4,'WALL','OUT']);

  // ...and the scale really is the scale. The same gate on a job drawn at
  // 100ft (8000/100 = 80 units per foot) is four times further out in survey
  // pixels, because a survey pixel is four times smaller. A function that
  // ignored the argument would give 1600 both times.
  const [atHundredFt] = M.satGatesToRunSpace([gate], origin, LAT, Z, 80);
  near('a finer grid puts the same gate at four times the survey-pixel distance',
    atHundredFt.x, side*80, 4);
  ok('the two scales genuinely differ, so the check above discriminates',
    Math.abs(atHundredFt.x - converted.x) > 1000);
}
eq('no gates converts to nothing', M.satGatesToRunSpace([], {lat:0,lon:0}, 0, 20, 20), []);
eq('no origin (no trace drawn yet) converts to nothing',
  M.satGatesToRunSpace([{lat:1,lon:1,widthFt:4,mounting:'LINE',swing:'IN'}], null, 0, 20, 20), []);

/* ---------- swSupplierFenceTypes ---------- */

{
  const templates = [
    { fence_type:'VINYL', is_shipped:false },
    { fence_type:'WOOD', is_shipped:false },
    { fence_type:'VINYL', is_shipped:false }, // duplicate type, own template
    { fence_type:'ALUMINUM', is_shipped:true },
  ];
  eq('a company with its own templates is checked on those fence types, deduped',
    M.swSupplierFenceTypes(templates).sort(), ['VINYL','WOOD']);
}
{
  // A brand-new company has no templates of its own yet -- falls back to
  // whatever shipped templates it is currently choosing from.
  const templates = [{ fence_type:'VINYL', is_shipped:true }, { fence_type:'WOOD', is_shipped:true }];
  eq('no company templates yet => falls back to the shipped ones on offer',
    M.swSupplierFenceTypes(templates).sort(), ['VINYL','WOOD']);
}
eq('no templates at all => nothing to check', M.swSupplierFenceTypes([]), []);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
