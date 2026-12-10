#!/usr/bin/env node
/**
 * What does a table actually cost, before and after a policy change?
 *
 * PERFORMANCE_AUDIT.md §1 says 104 of 173 row-level-security policies call
 * current_company_id() bare, so PostgreSQL re-evaluates it once per row
 * instead of once per statement. The mechanism is certain. The SPEEDUP IS
 * NOT MEASURED, and nobody should rewrite 104 security policies on the
 * strength of a mechanism.
 *
 * So: apply supabase_r79_hoist_policy_helper_pilot.sql, which changes one
 * table, and use this to find out whether it helped.
 *
 *   node scripts/measure-policy-cost.mjs job_steps --save before
 *   ... apply r79, then USE the office and the phone for a day ...
 *   node scripts/measure-policy-cost.mjs job_steps --against before
 *
 * READ THIS BEFORE BELIEVING THE OUTPUT
 * -------------------------------------
 * pg_stat_statements counters are CUMULATIVE since the last reset. The mean
 * it reports is the mean over all calls ever, so a change made today barely
 * moves a mean built from six thousand earlier calls. That is why --against
 * works out the mean of the calls that happened IN BETWEEN:
 *
 *     (total_after - total_before) / (calls_after - calls_before)
 *
 * which is the only number here that says anything about the change. A
 * comparison with too few new calls says so and refuses to draw a conclusion
 * rather than reporting noise as a result.
 *
 * Read-only: it runs one SELECT against pg_stat_statements. It writes
 * nothing to the database.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// The core, not tests/_supabase-cli.mjs: that one adds the guard that stops a
// TEST from querying production by accident. Running this script is the
// deliberate act the guard asks for.
import { CLI_CMD, CLI_PREFIX } from '../tests/_supabase-cli-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAP_DIR = join(ROOT, 'supabase', 'dev', 'measurements');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'newcrgafcptspmapacrx';

const argv = process.argv.slice(2);
const table = argv.find((a) => !a.startsWith('-'));
const saveAs = argv.includes('--save') ? argv[argv.indexOf('--save') + 1] : null;
const against = argv.includes('--against') ? argv[argv.indexOf('--against') + 1] : null;

if (!table) {
  console.error('usage: node scripts/measure-policy-cost.mjs <table> [--save <name> | --against <name>]');
  process.exit(2);
}

/** How many new calls before a comparison means anything. Below this, the
 *  difference is a handful of samples and reporting it would be dressing
 *  noise up as a result. */
const MIN_NEW_CALLS = 50;

const sql = `
select substring(regexp_replace(query, '\\s+', ' ', 'g') from 1 for 70) as q,
       calls,
       round(total_exec_time)::bigint as total_ms
from extensions.pg_stat_statements
where query like '%"${table}"%' or query like '%${table} %'
order by total_exec_time desc
limit 20;
`;

/* SQL goes in on STDIN, not as an argument. Passed as an argument with
 * shell: true on Windows the newlines break the command line and the CLI
 * answers "no SQL provided via stdin" -- which looks like a CLI problem and
 * is really a quoting one. */
let raw;
try {
  raw = execFileSync(CLI_CMD, [...CLI_PREFIX, 'db', 'query', '--linked', '--project-ref', PROJECT_REF],
    { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' });
} catch (e) {
  console.error('query failed:\n' + (e.stdout || '') + (e.stderr || ''));
  process.exit(1);
}
if (/"_tag"\s*:\s*"Error"/.test(raw)) {
  // The CLI reports some failures on stdout with exit code 0, so a try/catch
  // alone would read an error as a result.
  console.error('query failed:\n' + raw);
  process.exit(1);
}

const jsonStart = raw.indexOf('{');
if (jsonStart < 0) { console.error('no result:\n' + raw); process.exit(1); }
const rows = JSON.parse(raw.slice(jsonStart, raw.lastIndexOf('}') + 1)).rows || [];

if (!rows.length) {
  // Not a pass. A table nobody has queried produces no evidence either way.
  console.error(`No statements recorded against "${table}". Either the name is ` +
                `wrong or nothing has touched it since the counters were reset, ` +
                `in which case there is nothing to compare.`);
  process.exit(1);
}

const key = (r) => r.q;
const now = Object.fromEntries(rows.map((r) => [key(r), { calls: Number(r.calls), total: Number(r.total_ms) }]));

const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);

console.log(`\n  ${table} -- cumulative since the counters were last reset\n`);
for (const r of rows) {
  const c = Number(r.calls), t = Number(r.total_ms);
  console.log(`  ${String(c).padStart(8)} calls  ${fmt(t / c).padStart(8)} ms mean   ${r.q}`);
}

if (saveAs) {
  mkdirSync(SNAP_DIR, { recursive: true });
  const p = join(SNAP_DIR, `${table}.${saveAs}.json`);
  writeFileSync(p, JSON.stringify(now, null, 2));
  console.log(`\n  saved: ${p}`);
  console.log(`  now apply the change, USE the app for a while, then:`);
  console.log(`    node scripts/measure-policy-cost.mjs ${table} --against ${saveAs}\n`);
}

if (against) {
  const p = join(SNAP_DIR, `${table}.${against}.json`);
  if (!existsSync(p)) { console.error(`\nno snapshot at ${p}`); process.exit(1); }
  const before = JSON.parse(readFileSync(p, 'utf8'));

  console.log(`\n  the calls that happened SINCE "${against}" -- the only number that`);
  console.log(`  says anything about the change\n`);

  let judged = 0;
  for (const [q, a] of Object.entries(now)) {
    const b = before[q];
    if (!b) { console.log(`  (new since the snapshot)  ${q}`); continue; }
    const dCalls = a.calls - b.calls;
    const dTotal = a.total - b.total;
    if (dCalls < MIN_NEW_CALLS) {
      console.log(`  only ${dCalls} new calls -- not enough to say anything   ${q}`);
      continue;
    }
    judged++;
    const wasMean = b.total / b.calls;
    const nowMean = dTotal / dCalls;
    const arrow = nowMean < wasMean ? 'faster' : 'SLOWER';
    const factor = wasMean / nowMean;
    console.log(`  ${fmt(wasMean).padStart(8)} ms  ->  ${fmt(nowMean).padStart(8)} ms   ` +
                `${arrow} ${factor >= 1 ? factor.toFixed(1) : (1 / factor).toFixed(1)}x   ` +
                `(${dCalls} new calls)   ${q}`);
  }

  if (!judged) {
    console.log(`\n  NOTHING was judged: no statement had ${MIN_NEW_CALLS} new calls.`);
    console.log(`  Use the office and the phone against this table, then run it again.`);
    console.log(`  An empty comparison is not a result.\n`);
    process.exit(1);
  }
  console.log('');
}
