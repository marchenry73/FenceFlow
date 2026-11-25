// A COLUMN THAT MIGHT NOT EXIST MUST NOT BE SELECTED BESIDE ONE THAT MUST.
//
// Found on 25 Nov 2026 while checking the launch list's "mail fallback provider
// has no caller" line. The caller really is missing -- admin_set_mail_fallback
// has no caller anywhere -- but the interesting part was next door.
//
// supabase_r21_mail_fallback.sql adds mail_platform_settings.fallback_provider
// and is NOT in supabase/dev/apply-order.txt. Both send paths selected it in
// the same breath as sender_provider:
//
//   .select("sender_provider, fallback_provider").eq("id", 1).maybeSingle()
//
// On a database without r21, PostgREST answers "column does not exist" for the
// WHOLE select. mail-send's error arm returned { primary: "resend" } and
// admin-mail-send did not look at `error` at all, so in both the platform
// admin's CHOSEN sender was silently replaced by resend -- while the admin
// panel, which reads admin_mail_sender() and that function reads
// sender_provider on its own, went on saying "brevo". A disagreement between
// what the console showed and what carried the mail, caused by asking for a
// column that was not there yet.
//
// "A read that fails answers resend" is a sound default for a column that may
// be unset. It is not a sound default for a query that was malformed. The two
// are now separate reads: the primary from a column that certainly exists, the
// fallback on its own and allowed to be absent.
//
// THIS TEST IS THE RULE, not the instance: any column whose migration is
// unplaced must be read on its own, so its absence cannot take a neighbour
// down with it.
//
//   node tests/a237-an-unplaced-column-must-not-sink-its-neighbour.test.mjs
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? "\n       " + extra : ""}`); }
};

const ORDER = join("supabase", "dev", "apply-order.txt");
const order = existsSync(ORDER) ? readFileSync(ORDER, "utf8") : "";
const placed = (file) => order.split(/\r?\n/).some((l) => l.trim() === file);

// Columns this repository adds in a migration that is NOT in the order file,
// paired with the migration that would place them. Extend as more are found;
// the RULE below needs no list, only the columns it is asked about.
const AT_RISK = [
  { column: "fallback_provider", migration: "supabase_r21_mail_fallback.sql" },
];

ok("apply-order.txt is where it was", existsSync(ORDER),
   `${ORDER} not found, so placed-vs-unplaced cannot be told apart`);
ok("and it still lists files",
   order.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#")).length > 50);

for (const { column, migration } of AT_RISK) {
  ok(`${migration} still exists`, existsSync(migration),
     "if it was renamed, rename it here; if it was applied and deleted, drop this row");
  ok(`and ${column} is still the column it adds`,
     existsSync(migration) && readFileSync(migration, "utf8").includes(column));
}

// ---------------------------------------------------------- the source sweep

const ROOTS = ["supabase/functions", "website", "scripts"];
function sources(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    let isDir = false;
    try { isDir = statSync(p).isDirectory(); } catch { isDir = false; }
    if (isDir) sources(p, out);
    else if (/\.(ts|js|mjs|html)$/.test(p)) out.push(p);
  }
  return out;
}
const files = ROOTS.flatMap((r) => sources(r));
ok("found the source tree to scan", files.length > 100,
   `only ${files.length} files under ${ROOTS.join(", ")} -- a scan of nothing finds nothing`);

// Comments stripped: this file's own prose quotes the bad select, and so does
// the fix's explanation in both functions. A check that matches its own
// commentary is a check that cannot fail for the right reason.
const strip = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
  .replace(/<!--[\s\S]*?-->/g, "");

// A select() listing more than one column, where one of them is at risk.
const selects = (src) => [...src.matchAll(/\.select\(\s*["'`]([^"'`]*)["'`]/g)].map((m) => m[1]);

const offenders = [];
for (const file of files) {
  const src = strip(readFileSync(file, "utf8"));
  for (const list of selects(src)) {
    const cols = list.split(",").map((c) => c.trim()).filter(Boolean);
    if (cols.length < 2) continue;
    for (const { column, migration } of AT_RISK) {
      if (cols.includes(column) && !placed(migration)) {
        offenders.push(`${file}: .select("${list}") -- ${column} comes from ${migration}, which is not in ${ORDER}`);
      }
    }
  }
}

ok("no unplaced column is selected beside another",
   offenders.length === 0,
   `${offenders.length} place(s):\n       ${offenders.join("\n       ")}\n       ` +
   `On a database without that migration the WHOLE select fails, and whatever ` +
   `default the error arm picks replaces a value somebody configured on ` +
   `purpose. Read the at-risk column on its own, or place and apply its ` +
   `migration.`);

if (AT_RISK.every(({ migration }) => !placed(migration))) {
  console.log("note the state this is guarding, so a green run is not read as 'all applied':");
  for (const { column, migration } of AT_RISK) {
    console.log(`     ${migration} is NOT placed, so ${column} may not exist. Each read of it is on its own.`);
  }
  console.log("     admin_set_mail_fallback also still has no caller: nothing can CONFIGURE a fallback.");
}

// ------------------------------------------------------------------- teeth

ok("CANARY -- a two-column select naming an at-risk column is caught",
   (() => {
     const bait = `.select("sender_provider, fallback_provider").eq("id", 1)`;
     const cols = selects(strip(bait))[0].split(",").map((c) => c.trim());
     return cols.length > 1 && cols.includes("fallback_provider");
   })());
ok("CANARY -- the at-risk column alone is NOT caught",
   (() => {
     const cols = selects(strip(`.select("fallback_provider")`))[0].split(",").map((c) => c.trim());
     return cols.length === 1;
   })());
ok("CANARY -- a comment quoting the bad select is ignored",
   selects(strip(`// .select("sender_provider, fallback_provider")`)).length === 0);
ok("CANARY -- the placement check can tell placed from unplaced",
   !placed("supabase_this_file_is_not_in_the_order.sql"));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
