/**
 * ONE ALLOWANCE, TWO FILES THAT HAD DIFFERENT IDEAS OF IT.
 *
 * Google's photorealistic 3D tiles are paid per load. `supabase_map3d_cap.sql`
 * enforces a monthly ceiling: `map3d_start()` refuses once the month's starts
 * reach `MAP3D_MONTHLY_CAP`, and the office page shows the month's usage with a
 * warning as it approaches the allowance.
 *
 * On 11 Dec 2026 those were 800 in the SQL and 1000 in the page. The warning
 * fired at 80% of 1000 -- 800 -- which is exactly the point where the server had
 * already started refusing and 3D was already paused. The one message the owner
 * was meant to get in advance could only ever arrive after the fact, and it said
 * "Google may charge for more this month", which is the single thing the cap
 * makes impossible: it stops instead of letting it.
 *
 * Nothing was watching, because each file was self-consistent. The number has to
 * be read out of the SQL and compared, which is what this does.
 *
 * It also pins the honesty of the figure. `record_map3d_view()` returns early
 * when `auth.uid()` is null and skips any open within 10 seconds of the same
 * viewer's last, so the Reports number is a FLOOR: a lapsed sign-in, a failed
 * send or a quick second open costs a paid start and records nothing. The
 * wording says "at least" in all three languages. If anyone makes that counter
 * exact, check 5 fails on purpose, to say the wording may now overstate the
 * doubt -- a guard that only bites in one direction would leave the page
 * apologising for a count that had become exact.
 *
 *   node tests/a325-the-office-and-the-server-agree-on-the-3d-allowance.test.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const PAGE_PATH = process.env.A325_PAGE || "website/dashboard.html";
const CAP_SQL_PATH = process.env.A325_CAP_SQL || "supabase_map3d_cap.sql";
const VIEWS_SQL_PATH = process.env.A325_VIEWS_SQL || "supabase_map3d_views.sql";

const pageSrc = readFileSync(PAGE_PATH, "utf8");
const capSql = readFileSync(CAP_SQL_PATH, "utf8");
const viewsSql = readFileSync(VIEWS_SQL_PATH, "utf8");

let passed = 0, failed = 0;
const ok = (id, what, cond, detail = "") => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? ` -- ${detail}` : ""}`); }
};

/* Comments stripped before the "is this literal still here" questions, with
   `[^:]` before the slashes so a URL is not read as a comment. The explanatory
   comment added beside this fix NAMES the old 1000, so a naive search for it
   would accuse the very note that explains it. */
const strip = (s) => s
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n").map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1")).join("\n");
const page = strip(pageSrc);

console.log("\n1. THE SERVER'S CEILING IS THE ONE THE OFFICE SHOWS");
let sqlCap = null;
{
  const m = capSql.match(/MAP3D_MONTHLY_CAP\s+constant\s+int\s*:=\s*(\d+)/);
  sqlCap = m ? Number(m[1]) : null;
  ok("1a", "the SQL declares a monthly cap this test can read", sqlCap !== null,
     "no `MAP3D_MONTHLY_CAP constant int := N` in the SQL -- its shape changed, so every check below is vacuous");
}
let pageCap = null;
{
  const m = page.match(/const\s+MAP3D_MONTHLY_CAP\s*=\s*(\d+)/);
  pageCap = m ? Number(m[1]) : null;
  ok("1b", "the office declares one too", pageCap !== null,
     "the page has no `const MAP3D_MONTHLY_CAP = N`");
}
ok("1c", `the two agree (SQL ${sqlCap}, office ${pageCap})`,
   sqlCap !== null && pageCap !== null && sqlCap === pageCap,
   "the office measures usage against a different ceiling than the server enforces, so its warning fires at the wrong time");

/* The old constant's NAME is gone as well as its value. Keeping
   MAP3D_FREE_PER_MONTH alongside would let a later edit set it back and leave
   two allowances in one file again. */
ok("1d", "and the old separate 'free per month' constant is gone",
   !/MAP3D_FREE_PER_MONTH/.test(page),
   "a second allowance in the same file is how these drifted apart");

console.log("\n2. THE WARNING ARRIVES BEFORE THE STOP, NOT WITH IT");
{
  /* Derived from the constant, never a literal: `month >= 800 * 0.8` would
     survive a cap change and start warning at the wrong number again. */
  const fromConst = /MAP3D_MONTHLY_CAP\s*\*\s*0?\.\d+/.test(page);
  ok("2a", "the near-cap threshold is computed from the cap", fromConst,
     "a literal threshold drifts the moment the cap changes");
  const m = page.match(/MAP3D_MONTHLY_CAP\s*\*\s*(0?\.\d+)/);
  const frac = m ? Number(m[1]) : null;
  ok("2b", `and it is strictly below the cap (${frac})`,
     frac !== null && frac > 0 && frac < 1,
     "a threshold at or above 1 can only fire once 3D is already paused");
}
ok("2c", "at the cap and near the cap are different messages",
   /rep3dAtCap/.test(page) && /rep3dNearCap/.test(page),
   "one message for both states told the owner 3D was 'close to' a limit it had already hit");
ok("2d", "and the at-cap branch tests for the cap itself, not the fraction",
   /month\s*>=\s*MAP3D_MONTHLY_CAP\s*\?/.test(page),
   "the exhausted state has to be recognised before the approaching one");

console.log("\n3. THE FIGURE IS PRESENTED AS A FLOOR, IN EVERY LANGUAGE");
{
  /* Per-language phrases, each checked against its OWN table -- the subject of
     this check IS the wording, so there is nothing else to compare against;
     what would be wrong is checking one language's phrase against all three. */
  const FLOOR = { en: /At least %s/, es: /Al menos %s/, fr: /Au moins %s/ };
  for (const [lang, re] of Object.entries(FLOOR)) {
    const t = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    const m = t.match(/rep3dLine:'((?:[^'\\]|\\.)*)'/);
    ok(`3-${lang}`, `${lang} says the count is a minimum`, !!m && re.test(m[1]),
       m ? `reads: ${m[1].slice(0, 70)}` : "no rep3dLine in that table");
  }
  for (const lang of ["en", "es", "fr"]) {
    const t = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    ok(`3-${lang}-atcap`, `${lang} has the at-cap sentence`, /rep3dAtCap:/.test(t));
  }
}

console.log("\n4. THE AT-CAP SENTENCE DOES NOT PROMISE A CHARGE THE CAP PREVENTS");
{
  const en = readFileSync("website/js/i18n/en.mjs", "utf8");
  const m = en.match(/rep3dAtCap:'((?:[^'\\]|\\.)*)'/);
  const txt = m ? m[1] : "";
  ok("4a", "it does not say Google may charge for more",
     !!txt && !/may charge/i.test(txt),
     `reads: ${txt.slice(0, 80)}`);
  ok("4b", "and it says 3D is off rather than merely 'close'",
     /off|paused/i.test(txt), `reads: ${txt.slice(0, 80)}`);
}

console.log("\n5. WHY THE FIGURE IS A FLOOR -- AND A NOTICE IF IT STOPS BEING ONE");
{
  const silentWhenAnon = /if\s+who\s+is\s+null\s+or\s+the_company\s+is\s+null\s+then\s*\n\s*return;/.test(viewsSql);
  const dedupes = /at\s*>\s*now\(\)\s*-\s*interval\s*'10 seconds'/.test(viewsSql);
  ok("5a", "the counter is still the lossy one the wording describes",
     silentWhenAnon && dedupes,
     "record_map3d_view() no longer drops anonymous or rapid opens -- if the count is exact now, " +
     "drop the 'at least' from rep3dLine in all three languages and delete this check, " +
     "because the page would be casting doubt on a number that deserves none");
  /* The exact number exists; nothing can read it yet. Recorded so that adding
     map3d_usage() is a known next step and not a rediscovery. */
  ok("5b", "the exact per-start table exists to replace it with",
     /create table if not exists public\.map3d_starts/.test(capSql));
}

/* ------------------------------------------------------------- the canaries
 * Each breaks one file one way, re-runs this test against the broken copy, and
 * requires the NAMED check to go red. */
if (!process.env.A325_CHILD) {
  console.log("\n6. CANARIES -- EACH ONE RUN");
  const dir = mkdtempSync(join(tmpdir(), "a325-mutants-"));
  const MUTATIONS = [
    ["page", "1c", "the office measures against a different ceiling",
      "const MAP3D_MONTHLY_CAP = 800;", "const MAP3D_MONTHLY_CAP = 1000;"],
    ["page", "1d", "a second 'free per month' constant comes back",
      "const MAP3D_MONTHLY_CAP = 800;",
      "const MAP3D_MONTHLY_CAP = 800; const MAP3D_FREE_PER_MONTH = 1000;"],
    ["page", "2a", "the warning threshold becomes a literal",
      "month >= MAP3D_MONTHLY_CAP * 0.8", "month >= 640"],
    ["page", "2c", "one message serves both states again",
      "? ' ' + tr('rep3dAtCap')", "? ' ' + tr('rep3dNearCap')"],
    ["cap", "1c", "the server's ceiling moves and the office does not follow",
      "MAP3D_MONTHLY_CAP constant int := 800;", "MAP3D_MONTHLY_CAP constant int := 500;"],
    ["views", "5a", "the counter stops dropping anonymous opens",
      "    if who is null or the_company is null then\n        return;",
      "    if false then\n        return;"],
  ];

  for (const [which, id, what, from, to] of MUTATIONS) {
    const base = which === "page" ? pageSrc : which === "cap" ? capSql : viewsSql;
    const n = base.split(from).length - 1;
    if (n !== 1) {
      ok(`6-${which}-${id}`, `CANARY: ${what}`, false,
         `anchor found ${n} times in ${which}, expected 1 -- stale canary, proves nothing`);
      continue;
    }
    const ext = which === "page" ? "html" : "sql";
    const p = join(dir, `mutant-${which}-${id}.${ext}`);
    writeFileSync(p, base.split(from).join(to), "utf8");
    const env = { ...process.env, A325_CHILD: "1" };
    env[which === "page" ? "A325_PAGE" : which === "cap" ? "A325_CAP_SQL" : "A325_VIEWS_SQL"] = p;
    let out = "", red = false;
    try {
      out = execFileSync(process.execPath, [process.argv[1]], { env, encoding: "utf8" });
    } catch (e) { red = true; out = String(e.stdout || ""); }
    const named = out.split("\n").filter((l) => l.startsWith("  FAIL"))
      .some((l) => l.includes(`  ${id} `));
    ok(`6-${which}-${id}`, `CANARY: ${what} -- ${id} goes red`, red && named,
       red ? `it failed, but not on ${id}` : "the files still passed");
  }
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
