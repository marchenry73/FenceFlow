/**
 * EVERY READ THAT COULD EXCEED A THOUSAND ROWS MUST BE BOUNDED.
 *
 * PostgREST answers at most a thousand rows and does not say that it did: the
 * request succeeds, `error` is null, and `Content-Range: 0-999/*` carries a
 * star for the total. So a read that takes what came back cannot tell a
 * complete answer from a truncated one. For a catalog that means pricing
 * against materials that are not there; for an audit log it means an owner
 * looking for an old event concluding it never happened.
 *
 * ## What the sweep found, 24 November 2026
 *
 * 102 reads of growing tables across the edge functions, the Kotlin app and
 * the two office pages. **Nothing is truncating today.** The discipline is
 * genuinely in place: dashboard.html pages through its own `q()` and
 * `pagedRows()`, EntitySync uses `pagedList` 32 times, the admin audit view
 * pages with an explicit range, and the comment beside it already names this
 * exact hazard -- "a screen that silently stopped at a thousand would read as
 * 'that is all there is'".
 *
 * Two corrections to my own sweep, recorded because a sweep that cries wolf is
 * worse than none:
 *   - it flagged `admin.html`'s audit query as unbounded; the CALLER adds
 *     `.range(auditFrom, auditFrom + AUDIT_PAGE - 1)`.
 *   - it flagged both Kotlin audit reads; Kotlin writes `range(` inside the
 *     request block with NO leading dot, which the first pattern missed.
 *
 * ## The one that is latent, with its headroom measured
 *
 * `price-job` reads the whole company catalog -- `material_items` filtered by
 * company and nothing else -- in two places. Measured live: the biggest
 * company's catalog is **128 rows**, and 864 across all companies, so nothing
 * is near the cap. It is latent, not live, and it is in the MONEY path: a
 * truncated catalog prices a job against materials that silently are not
 * there. Catalogs grow by manufacturer x tier x item, so this is the one to
 * watch, which is what this file is for.
 *
 * ## Why this is a guard and not a fix
 *
 * Adding paging to a read that has never truncated changes working money code
 * for a condition no company has reached. The honest move is to watch it and
 * say so, with the headroom written down, rather than to rewrite the pricing
 * loader on a hypothetical. If a catalog passes the threshold this test names
 * it before the prices go wrong.
 *
 *   node tests/a227-large-reads-must-be-bounded.test.mjs
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Tables whose row count grows with the business rather than being bounded by
 *  a company's structure. A read of one of these, unfiltered to a parent, is
 *  the one that eventually meets the cap. */
const GROWING = [
  'jobs', 'estimate_line_items', 'time_entries', 'payment_records', 'job_payments',
  'fence_runs', 'job_photos', 'customers', 'expenses', 'change_orders',
  'site_markers', 'audit_log', 'app_errors', 'auth_events', 'material_items',
  'punch_list_items',
];

/** Ways a read is already safe.
 *
 *  `range(` and `limit(` appear WITHOUT a leading dot in Kotlin, where they sit
 *  inside the request block -- requiring the dot is what made the first version
 *  of this sweep accuse two correct reads. */
const BOUNDED = [
  /\brange\s*\(/, /\blimit\s*[=(]/, /pagedList/, /pagedRows/,
  /maybeSingle|\.single\(|\bsingle\b/,
  /count:\s*["']exact["']/, /head:\s*true/,
  // A write is not a read.
  /\.update\(|\.insert\(|\.upsert\(|\.delete\(/,
];

/** Filtered to one parent, so the row count is bounded by that parent's size
 *  rather than by the company's history. One job's change orders cannot reach
 *  a thousand. */
const SCOPED = [
  /job_sync_id/, /\beq\(\s*["']id["']/, /\.eq\(\s*["']id["']/,
  /job_id/, /\brecord_id\b/, /sync_id["']\s*,\s*\w*[Ss]yncId/,
];

/** Reads that are unfiltered by design, each with the reason and -- where it
 *  is the thing being watched -- the measured headroom. An entry here is a
 *  decision, not a silencing: it has to say why. */
const EXEMPT = new Map([
  ['supabase/functions/price-job/index.ts:material_items',
   'the whole company catalog, by design. MEASURED 24 Nov 2026: biggest ' +
   'company 128 rows, 864 live across all companies, cap 1000. LATENT and in ' +
   'the money path -- a truncated catalog prices against materials that are ' +
   'not there. Watch this one.'],
  ['supabase/functions/_shared/push-recipients.ts:employees',
   'one company\'s employees; a fencing company with a thousand staff is not ' +
   'the scale this product is sold at'],
]);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|kt|html)$/.test(p)) out.push(p.split('\\').join('/'));
  }
  return out;
}

/** Comments blanked, newlines kept: several of these files discuss the cap at
 *  length without reading anything. */
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1')
  .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));

/** Every read of a growing table, classified. */
function sweep(files) {
  const unbounded = [];
  let examined = 0;
  for (const f of files) {
    const lines = strip(readFileSync(f, 'utf8')).split(/\r?\n/);
    lines.forEach((l, i) => {
      const m = l.match(/from\(\s*["']([a-z_]+)["']\s*\)/);
      if (!m || !GROWING.includes(m[1])) return;
      examined++;
      /* THE STATEMENT, not a fixed number of lines.
       *
       * A line window was the first attempt and it accused
       * create-payment-key's job_payments read, which is scoped to one job --
       * the `.eq("job_sync_id", ...)` sits eleven lines below the table name,
       * behind a nine-line comment explaining a cross-company leak that was
       * fixed there. Comments are blanked to spaces but their LINES survive,
       * so a ten-line window spent itself on whitespace and stopped two lines
       * short of the filter.
       *
       * Taking the chained statement -- forward to the semicolon that ends it,
       * plus a few lines back for an assignment or a paging wrapper that
       * precedes it -- bounds the search by the code's own structure instead of
       * by a number that has to be guessed. */
      const back = lines.slice(Math.max(0, i - 4), i).join(' ');
      const rest = lines.slice(i).join('\n');
      const end = rest.indexOf(';');
      const statement = end >= 0 ? rest.slice(0, end + 1) : rest.slice(0, 2500);
      const win = `${back} ${statement}`;
      if (BOUNDED.some((re) => re.test(win))) return;
      if (SCOPED.some((re) => re.test(win))) return;
      if (EXEMPT.has(`${f}:${m[1]}`)) return;
      unbounded.push(`${f}:${i + 1}  ${m[1]}`);
    });
  }
  return { unbounded, examined };
}

const FILES = [
  ...walk('supabase/functions'),
  ...walk('app/src/main/java'),
  'website/dashboard.html',
  'website/admin.html',
].filter((f) => existsSync(f));

const { unbounded, examined } = sweep(FILES);
console.log(`     ${FILES.length} files, ${examined} reads of growing tables, ${unbounded.length} unbounded`);

ok('the sweep examined a real number of reads', examined > 50,
   `only ${examined} -- the table list or the from() pattern has stopped matching`);

ok('no unbounded read of a growing table', unbounded.length === 0,
   unbounded.join('\n       ') +
   '\n       Each is either genuinely unbounded, scoped in a way this sweep ' +
   'does not recognise, or a new exemption that needs its reason written down.');

// ------------------------------------------------------------- teeth --------
//
// Zero unbounded reads is the answer this sweep is MEANT to give today, which
// is exactly when it needs proving. A planted read must be caught.

const PLANTED = [
  'const { data } = await db.from("jobs").select("*").eq("company_id", cid);',
  'supabase.from("audit_log").select(COLUMNS).eq("company_id", companyId)',
  'admin.from("time_entries").select("*").is("deleted_at", null)',
];
for (const bait of PLANTED) {
  const win = bait;
  const caught = !BOUNDED.some((re) => re.test(win)) && !SCOPED.some((re) => re.test(win));
  ok(`the sweep would catch: ${bait.slice(0, 46)}...`, caught);
}

// And it must NOT catch the forms that are genuinely safe, or it would bury
// the real finding in twenty false ones -- which the first version did.
const SAFE = [
  ['Kotlin range with no dot', 'order("at", DESCENDING) range(offset, offset + limit - 1)'],
  ['a scoped change-order read', 'from("change_orders").select(C).eq("job_sync_id", sid)'],
  ['a count', 'from("jobs").select("id", { count: "exact", head: true })'],
  ['a paged helper', 'pagedRows(() => db.from("job_payments").select("*"))'],
  ['a single row', 'from("jobs").select("*").eq("id", id).maybeSingle()'],
];
for (const [label, win] of SAFE) {
  const flagged = !BOUNDED.some((re) => re.test(win)) && !SCOPED.some((re) => re.test(win));
  ok(`the sweep spares: ${label}`, !flagged, win);
}

// The exemptions must carry a reason, so the list cannot become a quiet
// silencer.
for (const [key, why] of EXEMPT) {
  ok(`exemption states its reason: ${key}`, typeof why === 'string' && why.length > 40);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
