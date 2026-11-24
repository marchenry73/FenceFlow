#!/usr/bin/env node
/**
 * Build a single pasteable briefing on FenceFlowApp for an outside AI
 * (ChatGPT, Gemini, whatever March is using that day).
 *
 * WHY THIS IS GENERATED AND NOT HAND-WRITTEN
 *
 * A hand-written brief is a snapshot that starts rotting the moment it is
 * saved, and the rot is invisible: the model answers confidently from a stale
 * screen list and nobody can tell. So everything countable here is COUNTED
 * from the working tree at the moment you run it -- version, screens,
 * entities, tables, functions, pages, open items. The only hand-written parts
 * are the business context and the hard-won gotchas, which are judgements,
 * not facts a grep can recover.
 *
 * Usage:  node scripts/chatgpt-brief.mjs            -> writes CHATGPT_BRIEF.md
 *         node scripts/chatgpt-brief.mjs --stdout   -> prints it instead
 *
 * Run it from the repo root. It reads; it changes nothing but its output file.
 */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const OUT = 'CHATGPT_BRIEF.md';

if (!existsSync(join(ROOT, 'app')) || !existsSync(join(ROOT, 'scripts'))) {
  console.error('Run this from the FenceEstimator repo root.');
  process.exit(1);
}

// ---------------------------------------------------------------- helpers

/** Run a command, return trimmed stdout, or '' if it fails. Never throws:
 *  a brief that dies because one grep found nothing is worse than a brief
 *  with one blank section. */
function sh(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function lines(s) {
  return s ? s.split(/\r?\n/).filter(Boolean) : [];
}

function read(p) {
  try { return readFileSync(join(ROOT, p), 'utf8'); } catch { return ''; }
}

/** Files git knows about, matching a pathspec. Tracked-only is deliberate:
 *  untracked scratch files are not part of the app. */
function tracked(...pathspecs) {
  return lines(sh(`git ls-files ${pathspecs.map(p => `"${p}"`).join(' ')}`));
}

/** The KDoc/JSDoc summary immediately above a declaration, first sentence only.
 *  This codebase documents its own reasoning heavily; borrowing those sentences
 *  gives a far better brief than any description I could invent here. */
function firstDocSentence(text) {
  const m = text.match(/\/\*\*([\s\S]*?)\*\//);
  if (!m) return '';
  const body = m[1]
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*\*ic?/, '').replace(/^\s*\*/, '').trim())
    .filter(l => l && !l.startsWith('@'))
    .join(' ')
    .trim();
  const sentence = body.split(/(?<=\.)\s/)[0] || body;
  return sentence.length > 220 ? sentence.slice(0, 217) + '...' : sentence;
}

function bullets(arr, max = 0) {
  const use = max && arr.length > max ? arr.slice(0, max) : arr;
  const out = use.map(x => `- ${x}`).join('\n');
  const rest = max && arr.length > max ? `\n- ...and ${arr.length - max} more` : '';
  return out + rest;
}

// ---------------------------------------------------------------- facts

const versionCode = sh('git rev-list --count HEAD');
const head = sh('git log -1 --format=%h');
const headSubject = sh('git log -1 --format=%s');
const headDate = sh('git log -1 --format=%cs');
const branch = sh('git rev-parse --abbrev-ref HEAD');
const dirty = lines(sh('git status --porcelain')).length;
const firstCommitDate = sh('git log --reverse --format=%cs | head -1') || sh('git log --format=%cs | tail -1');
const commitsLast30 = sh('git rev-list --count --since=30.days HEAD');

const versionName = (() => {
  const g = read('app/build.gradle.kts') || read('app/build.gradle');
  const m = g.match(/versionName\s*=?\s*"([^"]+)"/);
  if (m) return m[1];
  const m2 = g.match(/versionName[^\n]*?(\d+\.\d+)/);
  return m2 ? m2[1] : '(see app/build.gradle.kts)';
})();

const dbVersion = (() => {
  const m = read('app/src/main/java/com/fenceestimator/app/data/AppDatabase.kt').match(/version\s*=\s*(\d+)/);
  return m ? m[1] : '?';
})();

const kotlinFiles = tracked('*.kt');
const mainKotlin = kotlinFiles.filter(f => f.includes('src/main'));
const testKotlin = kotlinFiles.filter(f => f.includes('src/test') || f.includes('src/androidTest'));
const nodeTests = tracked('tests/*');
const sqlFiles = tracked('*.sql');
const htmlFiles = tracked('*.html');

const kotlinLoc = Number(sh(`git ls-files "*.kt" | xargs wc -l 2>/dev/null | tail -1 | awk '{print $1}'`)) || 0;

const packages = (() => {
  const counts = {};
  for (const f of mainKotlin) {
    const rel = f.replace('app/src/main/java/com/fenceestimator/app/', '');
    const pkg = rel.includes('/') ? rel.split('/')[0] : '(root)';
    counts[pkg] = (counts[pkg] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
})();

const screens = mainKotlin
  .filter(f => /Screen\.kt$/.test(f))
  .map(f => f.split('/').pop().replace('.kt', ''))
  .sort();

const viewModels = mainKotlin
  .filter(f => /ViewModel\.kt$/.test(f))
  .map(f => f.split('/').pop().replace('.kt', ''))
  .sort();

const entities = (() => {
  const src = read('app/src/main/java/com/fenceestimator/app/data/Entities.kt');
  return [...src.matchAll(/^\s*data class (\w+)/gm)].map(m => m[1]);
})();

const cloudFiles = mainKotlin.filter(f => f.includes('/cloud/'));
const cloudSummaries = cloudFiles.map(f => {
  const name = f.split('/').pop().replace('.kt', '');
  const doc = firstDocSentence(read(f));
  return doc ? `**${name}** — ${doc}` : `**${name}**`;
});

const estimateFiles = mainKotlin.filter(f => f.includes('/estimate/'));
const estimateSummaries = estimateFiles.map(f => {
  const name = f.split('/').pop().replace('.kt', '');
  const doc = firstDocSentence(read(f));
  return doc ? `**${name}** — ${doc}` : `**${name}**`;
});

const edgeFunctions = (() => {
  const dir = join(ROOT, 'supabase/functions');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(d => !d.startsWith('_') && statSync(join(dir, d)).isDirectory())
    .sort();
})();

const edgeSummaries = edgeFunctions.map(fn => {
  const src = read(`supabase/functions/${fn}/index.ts`);
  const doc = firstDocSentence(src);
  return doc ? `**${fn}** — ${doc}` : `**${fn}**`;
});

/** Tables the SQL in this repo creates. Not the whole live schema -- plenty was
 *  applied by hand or by the Supabase dashboard -- so the brief says so rather
 *  than implying this list is complete. */
const sqlTables = (() => {
  const found = new Set();
  for (const f of sqlFiles) {
    for (const m of read(f).matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?["']?(\w+)/gi)) {
      found.add(m[1]);
    }
  }
  return [...found].sort();
})();

const sqlFunctions = (() => {
  const found = new Set();
  for (const f of sqlFiles) {
    for (const m of read(f).matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?["']?(\w+)/gi)) {
      found.add(m[1]);
    }
  }
  return [...found].sort();
})();

const webPages = htmlFiles.map(f => {
  const src = read(f);
  const t = src.match(/<title>([^<]*)<\/title>/i);
  return `\`${f}\`${t ? ` — "${t[1].trim()}"` : ''}`;
});

/** Entitlements, read out of the gate rather than retyped, so the brief cannot
 *  disagree with the code about what a plan includes. */
const planMatrix = (() => {
  const src = read('app/src/main/java/com/fenceestimator/app/cloud/ServiceGate.kt');
  const block = src.match(/data class Entitlements\s*\(([\s\S]*?)\n\)/);
  const flags = block ? [...block[1].matchAll(/^\s*(?:\/\*\*[\s\S]*?\*\/\s*)?val (\w+):/gm)].map(m => m[1]) : [];
  const comp = src.match(/companion object \{([\s\S]*?)\n    \}/);
  return { flags, source: comp ? comp[1].trim() : '' };
})();

/** Open items, taken from the owner list's own checkboxes so this cannot drift
 *  from the document March actually reads.
 *
 *  THE BUG THIS FUNCTION ALREADY HAD, recorded so nobody reintroduces it:
 *  the first version required the bold title to close on the same line
 *  (`\*\*([^*]+)\*\*`). The one genuinely open item, B2, is written with its
 *  `**` spanning a line break, so it matched nothing and the brief announced
 *  "0 open items" -- which reads as "everything is finished". That is the
 *  house bug class exactly: an empty answer passing for good news. Hence the
 *  cross-check below, which refuses to report a comfortable zero it cannot
 *  justify against a second, dumber count of the same file.
 */
const ownerList = (() => {
  const file = 'OWNER_LIST_2026-09-25.md';
  const src = read(file);
  if (!src) return { open: [], done: 0, file: null, warning: `${file} not found` };

  const open = [];
  let done = 0;
  let uncheckedSeen = 0;

  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^- \[( |x)\] (.*)$/);
    if (!m) continue;
    if (m[1] === 'x') { done++; continue; }

    uncheckedSeen++;
    // A struck-through line is the superseded ORIGINAL wording of an item that
    // was reworded or resolved above it -- not an open item.
    const body = m[2].replace(/^\*\*/, '').trim();
    if (/^~~/.test(body)) continue;

    open.push(body.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 300));
  }

  // Independent count: unchecked lines that are not struck through. If the
  // parser above found fewer, it is silently dropping items.
  const crude = lines(sh(`grep -c "^- \\[ \\] [^~]" "${file}"`));
  const crudeCount = Number(crude[0] || 0);
  const warning = open.length < crudeCount
    ? `PARSER UNDERCOUNT: structured parse found ${open.length} open item(s) but a plain scan found ${crudeCount}. Read ${file} directly.`
    : null;

  return { open, done, file, uncheckedSeen, warning };
})();

const docFiles = tracked('*.md').filter(f => !f.includes('/')).sort();

// ---------------------------------------------------------------- the brief

const brief = `# FenceFlowApp — complete briefing for an AI assistant

You are being briefed on a real, live commercial product. Everything below was
extracted from the source tree on ${new Date(headDate).toDateString()} at commit \`${head}\`
(build ${versionCode}, app version ${versionName}). Treat it as current fact.
If you need something that is not here, ask for it rather than guessing — the
owner can run one command and paste more.

---

## 1. What the product is

FenceFlowApp is an Android app plus a web portal that runs a **fencing
contracting business end to end**: the first phone call from a homeowner,
the site visit, the measurement, the price, the quote the customer signs, the
crew's hours on site, the payment, and the books afterwards.

It is built and owned by one person, March Henry, who runs a fencing company
(Fence Solutions, Tampa area, Florida) and uses the app on his own jobs. It is
also sold to other fencing contractors as a subscription. So every change has
two audiences at once: his own crews in a yard today, and paying customers.

**Why this matters when you advise on it.** This is not a demo or a portfolio
project. Real money moves through it — deposits, card payments, crew wages —
and real customers see its output. A wrong number in an estimate is a loss the
owner eats. Favour correctness and reversibility over cleverness, and say
plainly when you are unsure rather than producing confident code.

### Who uses it, and what each one can do
- **OWNER** — the contractor. Sees everything: money, margins, crew pay, the
  whole pipeline. Approves hours, sends quotes, takes payments.
- **CREW** — a worker on site. Clocks in and out, sees their own shifts and the
  job they are on. Deliberately cannot see money, cannot delete a drawing, and
  cannot see other people's pay.
- **CUSTOMER** — never installs anything. Receives a link by email: sees their
  quote, approves it, signs it, pays it.
- **ADMIN** (the owner of the whole platform, i.e. March) — a separate web
  portal that manages every company subscribed to the product.

---

## 2. Shape of the codebase

| | |
|---|---|
| Repo root | \`C:\\Users\\march\\AndroidProjects\\FenceEstimator\` |
| Branch / HEAD | \`${branch}\` @ \`${head}\` — "${headSubject}" (${headDate}) |
| Build number | **${versionCode}** (= \`git rev-list --count HEAD\`; every commit is a build) |
| App version | ${versionName} |
| Uncommitted files right now | ${dirty} |
| First commit | ${firstCommitDate} |
| Commits in the last 30 days | ${commitsLast30} |
| Kotlin files | ${kotlinFiles.length} (${mainKotlin.length} main, ${testKotlin.length} test) |
| Kotlin lines | ~${kotlinLoc.toLocaleString()} |
| Node/JS test files | ${nodeTests.length} |
| SQL files in repo | ${sqlFiles.length} |
| Room database version | **${dbVersion}** |

**Stack**
- **App**: Kotlin, Jetpack Compose, Room (local SQLite), DataStore, Coroutines/Flow.
  Offline-first: the phone is the source of truth for the work in front of it and
  syncs when it can.
- **Backend**: Supabase — Postgres with Row Level Security, Auth, Storage, Realtime,
  and Deno edge functions. Project ref \`newcrgafcptspmapacrx\`.
- **Web**: hand-written HTML/CSS/JS, no framework, deployed by GitHub Pages
  (\`.github/workflows/pages.yml\`) to **fenceflowapp.com**.
- **Payments**: Stripe (cards, Connect) and Square. Cash App handled as a method.
- **Mail**: transactional mail through edge functions; customer-facing mail comes
  from **marc@fenceflowapp.com**.

**Main source packages** (\`app/src/main/java/com/fenceestimator/app/\`)
${bullets(packages.map(([p, n]) => `\`${p}/\` — ${n} files`))}

---

## 3. The screens (${screens.length})

${bullets(screens.map(s => `\`${s}\``))}

**ViewModels** (${viewModels.length}): ${viewModels.map(v => `\`${v}\``).join(', ')}

---

## 4. The data model

Room database **version ${dbVersion}**, entities in \`data/Entities.kt\`:

${bullets(entities.map(e => `\`${e}\``))}

Supporting data-layer files: ${tracked('app/src/main/java/com/fenceestimator/app/data/*').map(f => `\`${f.split('/').pop()}\``).join(', ')}

### Tables created by SQL in this repo (${sqlTables.length})
${sqlTables.map(t => `\`${t}\``).join(', ') || '_none found_'}

**Caveat you must respect:** that list is only what the repo's \`.sql\` files
create. The live schema is larger — plenty was applied by hand or through the
Supabase dashboard, and eight \`.sql\` files in the repo are written but
deliberately *not* applied, each waiting on a decision. **Never assume a table,
column, policy or function exists because you saw it in a file here.** Ask for a
live schema dump if you need certainty.

### Postgres functions defined in repo SQL (${sqlFunctions.length})
${sqlFunctions.map(f => `\`${f}\``).join(', ') || '_none found_'}

---

## 5. The money and estimating engine

This is the part to be most careful with. Files in \`estimate/\`:

${bullets(estimateSummaries)}

**There are two pricing engines and they must agree.** The phone prices a job in
Kotlin (\`EstimateEngine\`), and the server prices it in the \`price-job\` edge
function. Both carry a version stamp, and the newer one wins — so **deploy order
matters: ship \`price-job\` BEFORE the phone**, or a new phone overwrites an older
office. A test harness checks the two engines for parity. Note the trap the
project has already hit once: parity proves the two engines *agree*, not that
either is *right* — they once shared the same mistake.

**Money rules that are settled (do not re-derive these):**
- **Two different minimums, both per-job and both off by default.**
  \`Job.minimumLaborCharge\` lifts the labour subtotal only
  (\`maxOf(rawLabor, minimumLaborCharge)\`, applied only when > 0); \`Job.minimumJobCharge\`
  lifts the grand total after discount. Both default to \`0.0\` on the entity.
  A **company-level default of \$200** seeds the labour one
  (\`defaultMinimumLaborCharge\`, settable in Settings and syncable as
  \`min_labor_charge\`). So \$200 is a default an owner can change, **not** a
  hard floor in the engine — do not tell him the app enforces \$200
  unconditionally, and do not confuse the two minimums: a stored total that
  looks like a round minimum may be the job floor, not a priced job.
- Re-pricing a job that already has a deposit re-opens the deposit question
  rather than silently changing what the customer owes.
- Tax is computed on a specific base, and the estimate now states what the tax
  was charged *on* whenever that differs from materials — the missing line that
  hid a real tax bug through three audit passes.
- A paid-in-full job must not show a balance due. One meaning of "balance",
  the server's, is authoritative.

---

## 6. Sync, identity and the cloud layer

\`cloud/\` is the largest and most subtle package (${cloudFiles.length} files). Offline-first
sync, Row Level Security, device identity and crash reporting all live here.

${bullets(cloudSummaries)}

---

## 7. Supabase edge functions (${edgeFunctions.length})

${bullets(edgeSummaries)}

---

## 8. The web side

${bullets(webPages)}

- \`website/index.html\` — the public marketing site at fenceflowapp.com
- \`website/admin.html\` — the platform admin portal (every subscribed company,
  errors, subscriptions). Browser-only MFA.
- \`website/quote.html\` — what a **customer** opens from an email link: their
  quote, approval, signature, payment.
- \`website/dashboard.html\`, \`website/lead.html\`, \`website/welcome.html\` — owner
  dashboard, inbound lead capture, onboarding.

The site is deployed by GitHub Pages. One hard-won detail: a GitHub Actions
\`permissions:\` block is a **whitelist** — any scope it does not name becomes
\`none\`. The deploy silently stopped updating the live site for a day because
the job could not read the Actions API to find its own uploaded artifact. It
needs \`actions: read\` as well as \`contents: read\`, \`pages: write\`,
\`id-token: write\`.

---

## 9. Plans and entitlements

Three paid tiers: **Solo**, **Crew**, **Pro**. The *server* enforces what
matters (seats in \`join_company\`, card payments in \`create-payment-link\`);
the app's \`Entitlements\` only shapes the UI so an owner is never shown a door
the server will slam.

Entitlement flags: ${planMatrix.flags.map(f => `\`${f}\``).join(', ')}

\`\`\`kotlin
${planMatrix.source}
\`\`\`

The access gate **fails open when it cannot tell**: a company is blocked only
when the server said to block it, never because the phone could not ask. That is
deliberate — Row Level Security still refuses every read and write server-side,
so an unpaid company with no signal keeps only what is already on the phone.
Bricking a working crew over a dead zone costs more than it saves.

---

## 10. How it is built and shipped

\`\`\`bash
# JDK 17 must be exported by hand; Android Studio's bundled JDK 25 fails
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.9-hotspot"

./gradlew assembleLink            # -> app/build/outputs/apk/link/app-link.apk
node scripts/publish-release.mjs "release note"
\`\`\`

**Commit BEFORE building, and never commit between the build and the publish** —
the build stamps \`versionCode\` from the commit count, so a commit in between
makes the APK and the release disagree. A publish has silently shipped a stale
APK before, when an upload failed and the script fell back without saying so.

Other scripts worth knowing: \`scripts/run-website-tests.mjs\` (the JS suite),
\`scripts/whats-wrong.mjs\` (diagnostics), \`scripts/check-parity.mjs\` (the two
pricing engines), \`scripts/backup-db.mjs\` + \`verify-backup.mjs\`,
\`scripts/schema-diff.mjs\`, \`scripts/deploy-functions.mjs\`.

Kotlin tests: \`./gradlew testDebugUnitTest\`. JS tests: \`node scripts/run-website-tests.mjs\`.

---

## 11. Hard-won rules (violate these and you will break something real)

These are not style preferences. Each one is a bug that actually shipped.

1. **An empty answer reads as good news.** The signature bug class in this
   project: a list with no rows, a query that failed, and a permission refusal
   all render identically to the reader. Every count, list and total must
   distinguish "nothing" from "could not tell". Never let a silent zero stand in
   for success.
2. **Verify the built artifact, never a summary.** Check an APK's own
   \`output-metadata.json\` and its mtime. A truncated log tail reads as
   "finished"; read the summary line and the exit code.
3. **A passing test is not proof — prove the test can fail.** Several whole
   audits here were void because a fixture no longer contained the condition
   under test. Write the canary first, watch it fail with the real error, and
   only then fix the bug.
4. **A doc or a code comment claiming something is done is a claim, not
   evidence.** Comments in this repo have lied and fooled whole survey passes.
   Read the code that would have to exist.
5. **New Supabase tables are granted to \`anon\` by default.** Revoke, then
   canary the revocation.
6. **\`auth.uid()\` is null for \`anon\` too**, so a "service role" guard written
   as "uid is null" opens the door to everyone.
7. **PostgREST caps an unpaged read at 1000 rows, silently.** Any sync or report
   that could exceed it must page, and the paging must be proved.
8. **Stage explicit paths when committing.** A bare \`git add -A\` has swept
   half-finished work into a pushed commit here.
9. **Offline bookkeeping writes must not bump \`updated_at\`**, or sync treats a
   local housekeeping touch as a real user edit and wins conflicts it should lose.
10. **Local absence is not deletion.** A half-loaded client once tombstoned 64
    items cloud-wide because it read "not here" as "deleted".
11. **The signing key IS the app's identity** (\`C:/keys/fenceflow-release.jks\`).
    Lose it and no existing install can ever update again.
12. **Never deploy to production, apply live SQL, change prices, or charge a
    customer without the owner saying so explicitly.**

---

## 12. Where the project stands

The owner keeps a numbered list of everything he has asked for, in
\`${ownerList.file || 'OWNER_LIST_2026-09-25.md'}\` — **${ownerList.done} items marked done**, ${ownerList.open.length} still open.

${ownerList.warning ? `> **${ownerList.warning}**\n` : ''}${ownerList.open.length ? bullets(ownerList.open) : '_No unchecked items — and this was cross-checked against a second scan of the file, not merely a parse that found nothing._'}

Known waiting-on-a-human items: a trademark refusal document from the USPTO
(there is a live conflicting application in the same classes), supplier prices
for tan corner posts, and two crew managers who need to open the app so a
sync bug can be caught on a second phone.

### Project documents you can ask for by name
${bullets(docFiles.map(d => `\`${d}\``))}

---

## 13. How to be useful here

- **Ask before assuming schema.** The repo's SQL is not the live schema.
- **Give whole files or exact patches**, not "add something like this". The owner
  applies what you give him.
- **Name your uncertainty.** "I believe X, confirm by running Y" is worth far
  more here than a confident guess, because a confident wrong answer about money
  costs real money.
- **Respect the two-engine rule.** Any pricing change must land in BOTH
  \`EstimateEngine.kt\` and the \`price-job\` edge function, server first.
- **Assume the owner is the only developer.** Advice that needs a team, a
  staging cluster or a CI budget is not advice he can use.

_Generated by \`scripts/chatgpt-brief.mjs\`. Re-run it to refresh._
`;

// ---------------------------------------------------------------- output

if (process.argv.includes('--stdout')) {
  process.stdout.write(brief);
} else {
  writeFileSync(join(ROOT, OUT), brief, 'utf8');
  const kb = (Buffer.byteLength(brief, 'utf8') / 1024).toFixed(1);
  const words = brief.split(/\s+/).length;
  console.log(`wrote ${OUT}  —  ${kb} KB, ~${words.toLocaleString()} words, ~${Math.round(words * 1.4).toLocaleString()} tokens`);
  console.log(`counted: ${screens.length} screens, ${entities.length} entities, ${edgeFunctions.length} edge functions, ${sqlTables.length} repo tables, ${ownerList.open.length} open owner items`);
  if (ownerList.warning) console.log(`WARNING: ${ownerList.warning}`);
  // A brief with an empty section is worse than no brief: it reads as fact.
  for (const [what, n] of [['screens', screens.length], ['entities', entities.length],
                           ['edge functions', edgeFunctions.length], ['repo tables', sqlTables.length]]) {
    if (n === 0) console.log(`WARNING: counted 0 ${what} — the extractor is probably broken, not the repo empty.`);
  }
  if (Buffer.byteLength(brief, 'utf8') > 120 * 1024) {
    console.log('NOTE: over 120 KB — may be too big for one paste.');
  }
}
