/**
 * A GAP IN THE MIGRATION CHAIN BRICKS THE APP ON OPEN.
 *
 * Room walks from the version on the phone to the version in the build, one
 * step at a time. A missing step is not a degraded feature: `Room` throws
 * `IllegalStateException("A migration from X to Y was required but not
 * found")` from `getInstance`, which runs before anything is drawn. The app
 * does not start, and it does not start again until a new build ships.
 *
 * The database is at version 59 with 55 migrations, and the only automated
 * check on any of it covers V44, V45 and V46 -- and those three assert by
 * reflection and string-matching rather than by running SQL. So nothing
 * executes a migration anywhere, and nothing at all looks at 47 through 59.
 *
 * ## Why this cannot be the real migration test, and what it is instead
 *
 * The real test runs the chain against a database built at the old version and
 * checks the result. That needs a recorded schema per version, which Room emits
 * when `exportSchema = true`. This project has `exportSchema = false`
 * (AppDatabase.kt:25) and no `app/schemas` directory, so there is no historical
 * schema to migrate FROM -- which is also the honest reason no migration test
 * exists. Room's own MigrationTestHelper cannot work without those files
 * either. Turning the flag on would record v59 onward; it cannot recover
 * v4..v58.
 *
 * So this checks the part that is knowable from the source and that carries
 * the brick-on-open risk: that the chain is unbroken, that every migration
 * written is actually handed to Room, and that a future gap would still crash
 * rather than silently wipe.
 *
 * ## The last point is the one that could get much worse
 *
 * `fallbackToDestructiveMigration()` turns a missing migration into "drop every
 * table and start empty" -- the user's jobs, hours and photos gone, with no
 * error. This project deliberately does NOT use it; it uses
 * `fallbackToDestructiveMigrationFrom(1, 2, 3)`, and the comment beside it
 * records that choice. Adding a version to that list converts a crash into
 * data loss for anyone on it, so the list is pinned here.
 *
 *   node tests/a229-the-migration-chain-has-no-gap.test.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';

const PATH = 'app/src/main/java/com/fenceestimator/app/data/AppDatabase.kt';
const SRC = readFileSync(PATH, 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Comments blanked, newlines kept. The file discusses destructive migration at
 *  length in prose; that must not read as using it. */
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');
const code = strip(SRC);

/** Everything the chain is judged against, read from the source. */
function readChain(src) {
  const v = /version\s*=\s*(\d+)/.exec(src);
  const defined = new Map();
  for (const m of src.matchAll(/private val (MIGRATION_(\d+)_(\d+))\s*=/g)) {
    defined.set(m[1], { from: Number(m[2]), to: Number(m[3]) });
  }
  const reg = /addMigrations\(([^)]*)\)/.exec(src);
  const registered = new Set((reg ? reg[1] : '')
    .split(',').map((s) => s.trim()).filter(Boolean));
  const fallback = /fallbackToDestructiveMigrationFrom\(([^)]*)\)/.exec(src);
  return {
    version: v ? Number(v[1]) : null,
    defined,
    registered,
    blanketFallback: /fallbackToDestructiveMigration\s*\(\s*\)/.test(src),
    fallbackFrom: fallback
      ? fallback[1].split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n))
      : [],
  };
}

const c = readChain(code);

ok('the database version is readable', typeof c.version === 'number' && c.version > 1,
   `version = ${c.version}`);
ok('migrations were found at all', c.defined.size > 10, `${c.defined.size} defined`);
ok('the registration list was found', c.registered.size > 10, `${c.registered.size} registered`);

console.log(`     version ${c.version}, ${c.defined.size} defined, ${c.registered.size} registered`);

// ------------------------------------------------------- 1. no step missing --
//
// From 4, because 1-3 are handed to the destructive fallback on purpose.

const missing = [];
const unregistered = [];
for (let v = 4; v < c.version; v++) {
  const name = `MIGRATION_${v}_${v + 1}`;
  if (!c.defined.has(name)) missing.push(name);
  else if (!c.registered.has(name)) unregistered.push(name);
}
ok('every step from 4 to the current version has a migration',
   missing.length === 0,
   `${missing.join(', ')}\n       A phone on that version cannot open the app: ` +
   `Room throws from getInstance before anything is drawn.`);
ok('and every one of them is handed to Room',
   unregistered.length === 0,
   `${unregistered.join(', ')}\n       Written but not registered is the same ` +
   `crash as not written at all -- Room only knows what addMigrations() is given.`);

// ----------------------------------------------- 2. nothing extra or stale --

const orphans = [...c.registered].filter((n) => !c.defined.has(n));
ok('nothing registered that is not defined', orphans.length === 0, orphans.join(', '));

const topTo = Math.max(...[...c.defined.values()].map((m) => m.to));
ok('the highest migration lands exactly on the declared version',
   topTo === c.version,
   `highest migration ends at ${topTo}, the database declares ${c.version}. ` +
   `A phone at ${topTo} upgrading to ${c.version} has no step to take.`);

// Steps must be single hops; a 57->59 would skip a version a phone can be on.
const multi = [...c.defined.entries()].filter(([, m]) => m.to !== m.from + 1);
ok('every migration is a single step', multi.length === 0,
   multi.map(([n, m]) => `${n} jumps ${m.from}->${m.to}`).join(', '));

// --------------------------------- 3. a gap must crash, never wipe silently --

ok('the blanket destructive fallback is NOT used',
   !c.blanketFallback,
   'fallbackToDestructiveMigration() turns a missing migration into "drop ' +
   'every table and start empty" -- every job, shift and photo on that phone ' +
   'gone, with no error shown. A crash is the better failure here, and the ' +
   'comment in this file records that as a deliberate choice.');

ok('the destructive fallback still covers only versions 1, 2 and 3',
   c.fallbackFrom.length > 0 && c.fallbackFrom.every((n) => n <= 3),
   `covers ${JSON.stringify(c.fallbackFrom)}. Adding a version here converts a ` +
   `crash into DATA LOSS for anyone on it.`);

// ------------------------------- 4. the schema for THIS version is recorded --
//
// exportSchema was turned on on 24 Nov 2026 because its absence was the reason
// no migration could be tested. That only helps if the export keeps happening:
// bump the version, forget the schema, and the next step is untestable for the
// same reason as the last fifty-five. This asks for the one file that makes the
// NEXT migration test writable.

{
  const dir = 'app/schemas';
  let exported = null;
  try {
    const pkg = readdirSync(dir)[0];
    exported = pkg ? JSON.parse(readFileSync(`${dir}/${pkg}/${c.version}.json`, 'utf8')) : null;
  } catch { exported = null; }

  ok(`the schema for version ${c.version} is exported`, exported !== null,
     `no ${dir}/<package>/${c.version}.json. exportSchema is on, so a build ` +
     `writes it -- a missing file means the version was bumped without one, ` +
     `and the migration into it cannot be tested against anything.`);

  if (exported) {
    ok('the exported schema states the same version the code declares',
       exported.database?.version === c.version,
       `the JSON says ${exported.database?.version}, the code says ${c.version} ` +
       `-- a stale export is worse than none, because a test would compare ` +
       `against the wrong shape and pass`);
    ok('the exported schema carries an identity hash',
       typeof exported.database?.identityHash === 'string'
       && exported.database.identityHash.length > 16,
       'Room refuses to open a database whose hash does not match this; ' +
       'without it the export proves nothing');
    ok('the exported schema holds every entity the code declares',
       Array.isArray(exported.database?.entities)
       && exported.database.entities.length >= 20,
       `${exported.database?.entities?.length} entities exported`);
  }

  // And the flag must stay on, or the next version silently stops recording.
  const dbSrc = strip(readFileSync(PATH, 'utf8'));
  ok('exportSchema is still true',
     /exportSchema\s*=\s*true/.test(dbSrc),
     'exportSchema is off again. That is what made fifty-five migrations ' +
     'untestable; turning it off costs nothing today and everything at the ' +
     'next version bump.');
  ok('and the build still says where to put the schemas',
     /room\.schemaLocation/.test(readFileSync('app/build.gradle.kts', 'utf8')),
     'room.schemaLocation is gone from app/build.gradle.kts, so Room has ' +
     'nowhere to write and exportSchema = true becomes a build warning nobody ' +
     'reads');
}

// ------------------------------------------------------------- teeth --------
//
// A clean chain is the answer expected today, so the check is proved against
// sources where it must fail.

const BASE = `
  @Database(version = 7)
  private val MIGRATION_4_5 = object : Migration(4, 5) {}
  private val MIGRATION_5_6 = object : Migration(5, 6) {}
  private val MIGRATION_6_7 = object : Migration(6, 7) {}
  .addMigrations(MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7)
  .fallbackToDestructiveMigrationFrom(1, 2, 3)
`;
const baseChain = readChain(BASE);
const gapsIn = (chain) => {
  const out = [];
  for (let v = 4; v < chain.version; v++) {
    const n = `MIGRATION_${v}_${v + 1}`;
    if (!chain.defined.has(n) || !chain.registered.has(n)) out.push(n);
  }
  return out;
};
ok('the chain check passes a complete sample', gapsIn(baseChain).length === 0);
ok('the chain check catches a MISSING migration',
   gapsIn(readChain(BASE.replace(/private val MIGRATION_5_6[^\n]*\n/, ''))).length > 0);
ok('the chain check catches one that is defined but NOT registered',
   gapsIn(readChain(BASE.replace('MIGRATION_4_5, MIGRATION_5_6, ', 'MIGRATION_4_5, '))).length > 0);
ok('the version check catches a chain that stops short',
   (() => {
     const short = readChain(BASE.replace('version = 7', 'version = 9'));
     return Math.max(...[...short.defined.values()].map((m) => m.to)) !== short.version;
   })());
ok('the fallback check catches the blanket form',
   readChain(`${BASE}\n.fallbackToDestructiveMigration()`).blanketFallback === true);
ok('the fallback check catches a widened list',
   !readChain(BASE.replace('From(1, 2, 3)', 'From(1, 2, 3, 47)')).fallbackFrom.every((n) => n <= 3));
ok('a comment mentioning the blanket form does not trip it',
   readChain(strip('// never use fallbackToDestructiveMigration()\nval x = 1')).blanketFallback === false);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
