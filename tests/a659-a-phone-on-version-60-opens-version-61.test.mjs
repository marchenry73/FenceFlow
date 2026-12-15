/**
 * Room compares the database it opens with the one it expects, column by column,
 * and the app does not start when they differ. The migration chain was only ever
 * checked for gaps (a229). Schemas are exported since version 59, so from there on
 * a migration can really be run: build the old database from its export, run the
 * statements from AppDatabase.kt, and compare the result with the new export.
 *
 * No network. SQLite is the one inside Node.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const SRC = readFileSync("app/src/main/java/com/fenceestimator/app/data/AppDatabase.kt", "utf8");
const DIR = "app/schemas/com.fenceestimator.app.data.AppDatabase";
const schema = (v) => JSON.parse(readFileSync(`${DIR}/${v}.json`, "utf8")).database;
const VERSIONS = readdirSync(DIR).map((f) => parseInt(f, 10)).sort((a, b) => a - b);

/** The SQL strings of MIGRATION_a_b_STATEMENTS, comments left out. */
function statements(from, to, src = SRC) {
  const at = src.indexOf(`MIGRATION_${from}_${to}_STATEMENTS: List<String> = listOf(`);
  assert.ok(at > 0, `no statements for ${from} to ${to}`);
  const body = src.slice(at, src.indexOf("\n    )", at)).replace(/^\s*\/\/.*$/gm, "");
  return [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
}

function build(db, s) {
  for (const e of s.entities) {
    db.exec(e.createSql.replaceAll("${TABLE_NAME}", e.tableName));
    for (const i of e.indices ?? []) db.exec(i.createSql.replaceAll("${TABLE_NAME}", e.tableName));
  }
  return db;
}
/** What Room looks at: every column's name, type and whether it may be empty, and the indices. */
const shape = (db, s) => Object.fromEntries(s.entities.map((e) => [e.tableName, {
  columns: db.prepare(`PRAGMA table_info(\`${e.tableName}\`)`).all().map((c) => `${c.name} ${c.type} ${c.notnull} ${c.pk}`).sort(),
  indices: db.prepare(`PRAGMA index_list(\`${e.tableName}\`)`).all().map((i) => `${i.name} ${i.unique}`).sort(),
}]));
const open = (s) => build(new DatabaseSync(":memory:"), s);

function migrated(from, to, sql = statements(from, to)) {
  const db = open(schema(from));
  for (const q of sql) db.exec(q);
  return db;
}

test("every recorded version upgrades to exactly the next one", () => {
  assert.ok(VERSIONS.length >= 3, "59, 60 and 61 are on file");
  for (let i = 1; i < VERSIONS.length; i++) {
    const [from, to] = [VERSIONS[i - 1], VERSIONS[i]];
    assert.equal(to, from + 1, "no version is missing its export");
    const want = schema(to);
    assert.deepEqual(shape(migrated(from, to), want), shape(open(want), want), `${from} to ${to}`);
  }
});

test("60 to 61 keeps the crew and their ticks, and marks nothing as changed here", () => {
  const db = open(schema(60));
  const insert = (table, given) => {
    const cols = schema(60).entities.find((e) => e.tableName === table).fields;
    const values = cols.map((c) => given[c.columnName] ?? (c.notNull ? (c.affinity === "TEXT" ? "" : 0) : null));
    db.prepare(`INSERT INTO ${table} (${cols.map((c) => `\`${c.columnName}\``)}) VALUES (${cols.map(() => "?")})`).run(...values);
  };
  insert("jobs", { id: 1 });
  insert("employees", { id: 1, syncId: "p1", name: "Sam", hourlyRate: 25 });
  insert("job_steps", { id: 1, syncId: "s1", jobId: 1, checked: 1 });
  insert("punch_list_items", { id: 1, syncId: "a1", jobId: 1, resolved: 1 });
  for (const q of statements(60, 61)) db.exec(q);
  assert.deepEqual({ ...db.prepare("SELECT name, hourlyRate, cloudBase FROM employees").get() }, { name: "Sam", hourlyRate: 25, cloudBase: null });
  assert.deepEqual({ ...db.prepare("SELECT checked, tickOwed FROM job_steps").get() }, { checked: 1, tickOwed: null });
  assert.deepEqual({ ...db.prepare("SELECT resolved, tickOwed FROM punch_list_items").get() }, { resolved: 1, tickOwed: null });
});

test("TEETH: a forgotten column and a column of the wrong kind are both caught", () => {
  const sql = statements(60, 61), want = schema(61), good = shape(open(want), want);
  assert.ok(sql.length >= 3);
  assert.notDeepEqual(shape(migrated(60, 61, sql.slice(1)), want), good);
  assert.notDeepEqual(shape(migrated(60, 61, sql.map((q) => q.replace("INTEGER", "TEXT"))), want), good);
});
