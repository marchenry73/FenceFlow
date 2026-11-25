/**
 * THE MIGRATIONS MUST AGREE WITH THE SCHEMA THAT SHIPPED.
 *
 * a229 proves the chain has no gap. This proves the SQL in it does what the
 * entities expect, which only became checkable when `exportSchema` was turned
 * on: the exported JSON is the shape Room will insist on at runtime, so a
 * migration that produces anything else is a crash on open.
 *
 * Four questions, all decidable from the source plus the export:
 *
 *  1. ADD COLUMN ... NOT NULL with no DEFAULT. SQLite rejects it outright --
 *     "Cannot add a NOT NULL column with default value NULL" -- so the
 *     migration throws and Room's open fails. For everyone on that version, at
 *     once, with no way back but a new build.
 *
 *  2. CREATE TABLE / CREATE INDEX without IF NOT EXISTS. Room runs a migration
 *     once per upgrade, but a half-applied upgrade that is retried, or a table
 *     a later migration also creates, throws "table already exists".
 *
 *  3. Every column a migration adds must exist in the shipped schema. Room
 *     compares the database against its own identity hash on open and refuses
 *     a mismatch, so a migration that adds a column the entities do not
 *     declare bricks the upgrade just as surely as one that omits a column.
 *
 *  4. For a table a MIGRATION created, every column the shipped schema expects
 *     must be in that CREATE or added by a later ALTER. This is the direction
 *     that catches the real omission -- a column added to an entity with no
 *     migration to match -- and it is decidable without the old schemas,
 *     because the table's whole history is in this file. For tables that
 *     predate the migrations it is not decidable, and this says so rather than
 *     pretending the coverage is wider than it is.
 *
 *   node tests/a230-migrations-agree-with-the-shipped-schema.test.mjs
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const KT = 'app/src/main/java/com/fenceestimator/app/data/AppDatabase.kt';
const SCHEMA_DIR = 'app/schemas';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Every SQL statement written as a Kotlin string literal in this file,
 *  un-escaped. Taken from the literals rather than from execSQL call sites,
 *  because several migrations hand a List<String> to a forEach and the
 *  statements live in a SchemaV* object away from the call. */
function sqlLiterals(src) {
  /* JOIN KOTLIN CONCATENATION FIRST, and this is not a detail.
   *
   * Every long CREATE TABLE in this file is built one column per literal:
   *
   *     "CREATE TABLE IF NOT EXISTS `run_joins` (" +
   *         "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
   *         "`syncId` TEXT NOT NULL, " +
   *         ...
   *
   * Reading literals one at a time therefore yields a CREATE statement whose
   * body is empty. The first version of this test did exactly that and
   * reported that eleven tables were missing nearly every column they have --
   * `site_markers` lacking `id`, `time_entries` lacking `jobId`. Had any of
   * that been true the app would not start at all, which is the tell: a
   * finding that would mean nothing works is a broken check, not a broken
   * product. Eleven false accusations from one unjoined concatenation.
   *
   * `"a" + "b"` becomes `"ab"`. A concatenation with an expression between the
   * literals does not match, so nothing dynamic is silently glued together. */
  const joined = src.replace(/"\s*\+\s*"/g, '');
  return [...joined.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map((m) => m[1]
      .replace(/\\"/g, '"')
      .replace(/\\`/g, '`')
      .replace(/\\n/g, ' ')
      .replace(/\\\\/g, '\\'))
    .filter((s) => /^\s*(alter|create|update|drop|insert|delete)\s/i.test(s));
}

const SRC = readFileSync(KT, 'utf8');
const statements = sqlLiterals(SRC);

const alters = statements.filter((s) => /^\s*alter\s+table/i.test(s));
const creates = statements.filter((s) => /^\s*create\s+table/i.test(s));
const indexes = statements.filter((s) => /^\s*create\s+(unique\s+)?index/i.test(s));

console.log(`     ${statements.length} statements: ${alters.length} ALTER, ` +
            `${creates.length} CREATE TABLE, ${indexes.length} CREATE INDEX`);

ok('migration SQL was found at all', statements.length > 50,
   `${statements.length} statements -- the extractor has stopped matching`);
ok('ALTER TABLE statements were found', alters.length > 20, `${alters.length}`);

// ------------------------------------------- 1. NOT NULL with no default ----

const notNullNoDefault = (list) => list.filter((s) => /add\s+column/i.test(s)
  && /not\s+null/i.test(s) && !/default/i.test(s));

const bad1 = notNullNoDefault(alters);
ok('no ADD COLUMN is NOT NULL without a DEFAULT', bad1.length === 0,
   bad1.map((s) => s.slice(0, 160)).join('\n       ') +
   '\n       SQLite refuses this outright, so the migration throws and the app ' +
   'does not open -- for everyone on that version at once.');

// --------------------------------------------- 2. CREATE without a guard ----

const unguarded = (list) => list.filter((s) => !/if\s+not\s+exists/i.test(s));
const bad2 = unguarded([...creates, ...indexes]);
ok('every CREATE is guarded by IF NOT EXISTS', bad2.length === 0,
   bad2.map((s) => s.slice(0, 140)).join('\n       '));

// ------------------------------------- the shipped schema, as Room wrote it --

ok('the schema directory exists', existsSync(SCHEMA_DIR),
   'no app/schemas -- exportSchema must be on and a build must have run');

const pkg = existsSync(SCHEMA_DIR) ? readdirSync(SCHEMA_DIR)[0] : null;
const versions = pkg
  ? readdirSync(`${SCHEMA_DIR}/${pkg}`).filter((f) => /^\d+\.json$/.test(f))
      .map((f) => Number(f.replace('.json', ''))).sort((a, b) => a - b)
  : [];
ok('at least one version is exported', versions.length > 0, `found ${versions.join(', ')}`);

const latest = versions.length ? versions[versions.length - 1] : null;
const schema = latest
  ? JSON.parse(readFileSync(`${SCHEMA_DIR}/${pkg}/${latest}.json`, 'utf8'))
  : null;

/** table -> Set(column) exactly as the shipped build expects it. */
const live = new Map();
if (schema) {
  for (const e of schema.database.entities) {
    live.set(e.tableName, new Set(e.fields.map((f) => f.columnName)));
  }
}
ok('the exported schema holds the tables', live.size > 15, `${live.size} tables`);

// ----------------------------- 3. every added column is one the app wants ---

/** Table names bound to a Kotlin `listOf(...)` that a migration loops over.
 *
 *  MIGRATION_7_8 adds `syncId` to twelve tables with one interpolated
 *  statement:
 *
 *      val tables = listOf("fence_runs", "estimate_line_items", ...)
 *      tables.forEach { table ->
 *          db.execSQL("ALTER TABLE `$table` ADD COLUMN `syncId` ...")
 *
 *  Read literally that is an ALTER on a table called `$table`, so the twelve
 *  real tables look as though they never gained the column. The second version
 *  of this test said exactly that about site_markers and time_entries -- the
 *  only two of the twelve that a migration also created, so the only two the
 *  shortfall check examines. Both were false. */
function listVariables(src) {
  const out = new Map();
  for (const m of src.matchAll(/val\s+(\w+)\s*=\s*listOf\(([^)]*)\)/g)) {
    const names = [...m[2].matchAll(/"(\w+)"/g)].map((x) => x[1]);
    if (names.length) out.set(m[1], names);
  }
  /* AND THE LOOP VARIABLE, which is what the SQL actually interpolates.
     `val tables = listOf(...)` binds the list to `tables`, but the statement
     says ALTER TABLE `$table` -- so resolving the name in the SQL finds
     nothing unless `tables.forEach { table -> ... }` is read too. Looking up
     the wrong one of those two is what left this check still accusing
     site_markers and time_entries after the list was being parsed correctly. */
  for (const m of src.matchAll(/(\w+)\s*\.forEach\s*\{\s*(\w+)\s*->/g)) {
    if (out.has(m[1]) && !out.has(m[2])) out.set(m[2], out.get(m[1]));
  }
  return out;
}

/** { table, column } for each ADD COLUMN, expanding an interpolated table name
 *  over the list it loops. A statement whose table cannot be resolved is
 *  returned with `dynamic: true` so the narrowing is reported rather than
 *  silently swallowed. */
function addedColumns(list, lists = new Map()) {
  const out = [];
  for (const s of list) {
    const m = /alter\s+table\s+[`"']?\$?\{?(\w+)\}?[`"']?\s+add\s+column\s+[`"']?(\w+)[`"']?/i.exec(s);
    if (!m) continue;
    const raw = m[1];
    const interpolated = /\$\{?\w+\}?/.test(s.slice(0, s.toLowerCase().indexOf('add column')));
    if (interpolated && lists.has(raw)) {
      for (const t of lists.get(raw)) out.push({ table: t, column: m[2] });
    } else if (interpolated) {
      out.push({ table: raw, column: m[2], dynamic: true });
    } else {
      out.push({ table: raw, column: m[2] });
    }
  }
  return out;
}

const LISTS = listVariables(SRC);
const added = addedColumns(alters, LISTS);
const unresolved = added.filter((a) => a.dynamic);
ok('the ADD COLUMN parser read nearly all of them',
   added.length >= alters.length - 2,
   `parsed ${added.length} of ${alters.length} -- the rest are not ADD COLUMN, ` +
   `or the pattern missed a spelling and this check is quietly narrower than it looks`);

ok('every interpolated table name was resolved to its list',
   unresolved.length === 0,
   unresolved.map((a) => `${a.table}.${a.column}`).join(', ') +
   '\n       An ALTER whose table is built at runtime and cannot be traced to ' +
   'a listOf() leaves the shortfall check below blind to those tables.');

const unknownTable = added.filter((a) => !a.dynamic && !live.has(a.table));
ok('every ALTER targets a table the app still has', unknownTable.length === 0,
   unknownTable.map((a) => `${a.table}.${a.column}`).join(', '));

const unknownColumn = added.filter((a) => !a.dynamic && live.has(a.table) && !live.get(a.table).has(a.column));
ok('every column a migration adds is one the shipped schema declares',
   unknownColumn.length === 0,
   unknownColumn.map((a) => `${a.table}.${a.column}`).join(', ') +
   '\n       Room checks the database against its identity hash on open and ' +
   'refuses a mismatch, so an extra column bricks the upgrade as surely as a ' +
   'missing one.');

const createdTables = [...new Set(creates
  .map((s) => /create\s+table\s+(?:if\s+not\s+exists\s+)?[`"']?(\w+)[`"']?/i.exec(s))
  .filter(Boolean).map((m) => m[1]))];
const goneTables = createdTables.filter((t) => !live.has(t));
ok('every table a migration creates still exists in the shipped schema',
   goneTables.length === 0, goneTables.join(', '));

// --------------- 4. a migration-created table must gain all of its columns --
//
// Decidable only for these tables, because their entire history is in this
// file. For a table that predates the migrations the original CREATE is not
// here, so a missing ALTER cannot be distinguished from an original column --
// and that limit is stated rather than papered over.

{
  const columnsInCreate = (sql) => {
    const open = sql.indexOf('(');
    if (open < 0) return new Set();
    const body = sql.slice(open + 1, sql.lastIndexOf(')'));
    const cols = new Set();
    let depth = 0, cur = '';
    for (const ch of body) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { cur = ''; continue; }
      cur += ch;
      if (cur.trim() && depth === 0) {
        const m = /^\s*[`"']?(\w+)[`"']?/.exec(cur);
        if (m && !/^\s*(primary|foreign|unique|check|constraint)\b/i.test(cur)) cols.add(m[1]);
      }
    }
    return cols;
  };

  let checked = 0;
  const shortfalls = [];
  for (const sql of creates) {
    const m = /create\s+table\s+(?:if\s+not\s+exists\s+)?[`"']?(\w+)[`"']?/i.exec(sql);
    if (!m || !live.has(m[1])) continue;
    const table = m[1];
    checked++;
    const have = columnsInCreate(sql);
    for (const a of added) if (a.table === table) have.add(a.column);
    const missing = [...live.get(table)].filter((c) => !have.has(c));
    if (missing.length) shortfalls.push(`${table}: ${missing.join(', ')}`);
  }
  ok('migration-created tables were found to check', checked > 5, `${checked} tables`);
  ok('a migration-created table gains every column the app expects',
     shortfalls.length === 0,
     shortfalls.join('\n       ') +
     '\n       The table is created by a migration and the app expects a column ' +
     'that no CREATE or ALTER in this file provides, so a phone that upgrades ' +
     'through that migration arrives without it and Room refuses to open.');
  console.log(`     (decidable for ${checked} migration-created tables; tables ` +
              `predating the migrations cannot be checked this way)`);
}

// ------------------------------------------------------------- teeth --------
//
// Every answer above is the clean one, which is when a check most needs
// proving. Each detector is run against the fault it exists to catch.

ok('the NOT NULL check catches the fault',
   notNullNoDefault(['ALTER TABLE `jobs` ADD COLUMN `x` TEXT NOT NULL']).length === 1);
ok('the NOT NULL check spares one with a default',
   notNullNoDefault(["ALTER TABLE `jobs` ADD COLUMN `x` TEXT NOT NULL DEFAULT ''"]).length === 0);
ok('the NOT NULL check spares a nullable column',
   notNullNoDefault(['ALTER TABLE `jobs` ADD COLUMN `x` TEXT']).length === 0);

ok('the CREATE guard check catches an unguarded table',
   unguarded(['CREATE TABLE `t` (`id` INTEGER)']).length === 1);
ok('and spares a guarded one',
   unguarded(['CREATE TABLE IF NOT EXISTS `t` (`id` INTEGER)']).length === 0);

ok('the ADD COLUMN parser reads the real spelling',
   (() => {
     const p = addedColumns(['ALTER TABLE `time_entries` ADD COLUMN `breakMinutes` INTEGER']);
     return p.length === 1 && p[0].table === 'time_entries' && p[0].column === 'breakMinutes';
   })());

ok('an unknown column would be caught',
   (() => {
     const fake = addedColumns(['ALTER TABLE `jobs` ADD COLUMN `not_a_real_column_zz` TEXT']);
     return fake.length === 1 && live.has('jobs') && !live.get('jobs').has(fake[0].column);
   })(),
   'the live schema claims to have a column that cannot exist, so this check ' +
   'would never fire');

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
