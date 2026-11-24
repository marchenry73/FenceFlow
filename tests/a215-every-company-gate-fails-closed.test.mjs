/**
 * EVERY company_allowed GATE MUST FAIL CLOSED -- not just the ones we fixed.
 *
 * This is the FOURTH copy of one mistake. create-payment-link's own comment
 * says so, in the file, today:
 *
 *     FAILS CLOSED, and this is the third copy of the same mistake --
 *     lead-intake and send-follow-ups both had it. The error was dropped and
 *     the test was `=== false`.
 *
 * And yet on 24 Nov 2026 quote-view still read:
 *
 *     const { data: allowed } = await admin.rpc("company_allowed", { cid: ... });
 *     if (allowed === false) return json({ error: "..." }, 404);
 *
 * `company_allowed` is a bare scalar subquery, so an id matching no row
 * answers NULL, and a failed rpc gives undefined -- supabase-js does not
 * throw. Neither is `false`, so both walk through the gate.
 *
 * quote-view is the worst place left for it, because it is the one a homeowner
 * reaches with NO login: a suspended company's quote stayed viewable,
 * approvable and signable, and "Quote approved" went on pushing to the phones
 * of a company that was shut off.
 *
 * WHY THIS TEST IS GENERAL. Three previous fixes were each written for one
 * file, so the fourth copy was free to survive. a134 proves lead-intake's
 * BEHAVIOUR through a harness and should stay. This asks the cheaper question
 * of every caller at once -- does this gate read the error, and does it demand
 * a yes rather than merely the absence of a no -- so a fifth copy cannot be
 * written without something going red.
 *
 *   node tests/a215-every-company-gate-fails-closed.test.mjs
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FUNCTIONS = 'supabase/functions';
const CALL = /\.rpc\(\s*["']company_allowed["']/;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Source with comments blanked, LINE COUNT PRESERVED.
 *
 *  A comment that QUOTES the broken form -- and two files here do, on purpose,
 *  to explain why they were fixed -- must not be read as the broken form. This
 *  repo has corrupted a test by missing that distinction before.
 *
 *  The newlines must survive the strip. The first version of this function
 *  deleted block comments outright, which collapsed their lines and shifted
 *  every line number after them: it reported a gate at send-follow-ups:289,
 *  where the actual text is an unrelated env-var check. A fault report that
 *  points at the wrong line wastes the reader's trust before they even read
 *  the finding. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^([ \t]*)\/\/.*$/gm, '$1');
}

/** Every .ts file under supabase/functions, recursively. */
function sources(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

/**
 * The statement containing each call, plus the ~4 lines after it: enough to
 * see both the destructuring and the decision, which are routinely on
 * different lines.
 */
function callSites(src) {
  const lines = src.split(/\r?\n/);
  const sites = [];
  for (let i = 0; i < lines.length; i++) {
    if (!CALL.test(lines[i])) continue;

    // The destructuring may sit on a line ABOVE when the call is wrapped, so
    // walk back to the `const {` that owns this call.
    let start = i;
    for (let k = i; k >= Math.max(0, i - 3); k--) {
      if (/const\s*\{/.test(lines[k])) { start = k; break; }
    }

    // And the DECISION can be well below the call -- mail-sync caches the
    // answer and judges it six lines later. Too small a window reports a
    // correct gate as broken, which is how the first run of this test
    // libelled send-follow-ups.
    const text = lines.slice(start, i + 12).join('\n');

    // Split at the await, so the destructuring is judged separately from
    // everything after it. Without this, `json({ error: "..." })` in the
    // refusal counts as "the rpc error was read" -- the first version of this
    // test passed its own broken-form bait for exactly that reason, which is
    // a detector that cannot detect.
    const awaitAt = text.indexOf('await');
    sites.push({
      line: i + 1,
      text,
      binding: awaitAt >= 0 ? text.slice(0, awaitAt) : text,
      decision: awaitAt >= 0 ? text.slice(awaitAt) : text,
    });
  }
  return sites;
}

const files = sources(FUNCTIONS);
ok('found the edge functions at all', files.length > 0, `looked in ${FUNCTIONS}`);

let total = 0;
for (const f of files) {
  const src = stripComments(readFileSync(f, 'utf8'));
  for (const site of callSites(src)) {
    total++;
    const where = `${f}:${site.line}`;

    // 1. The error must be BOUND. Judged on the destructuring alone, because
    //    a refusal body like json({ error: "..." }) is not the rpc's error.
    ok(`${where} binds the rpc error`,
       /\berror\b/.test(site.binding),
       site.binding.trim().replace(/\s+/g, ' '));

    // 2. `=== false` is the signature of this bug: it asks "was I told no"
    //    instead of "was I told yes", and NULL/undefined answer neither.
    //    Judged on the decision, so a cache that stores `data === true` and
    //    later tests its own `null` sentinel is not mistaken for it.
    ok(`${where} does not gate on === false`,
       !/\ballowed\s*===\s*false/.test(site.decision) && !/\bentitled\s*===\s*false/.test(site.decision),
       site.decision.trim());

    // 3. It must demand a yes somewhere -- `!== true`, or `=== true` feeding
    //    the allow path.
    ok(`${where} demands a literal true`,
       /!==\s*true/.test(site.decision) || /===\s*true/.test(site.decision),
       site.decision.trim());
  }
}

ok('every known caller was examined', total >= 6, `examined ${total} call sites`);

// ------------------------------------------------- the check must have teeth
//
// Three green assertions above would look identical if the regexes simply
// never matched anything. So run them against the exact broken form, which
// must be caught on two counts, and against the fixed form, which must pass.

const BROKEN = `
  const { data: allowed } = await admin.rpc("company_allowed", { cid: job.company_id });
  if (allowed === false) return json({ error: "no." }, 404);
`;
const FIXED = `
  const { data: allowed, error: allowedError } = await admin.rpc("company_allowed", { cid: job.company_id });
  if (allowedError || allowed !== true) return json({ error: "no." }, 404);
`;

const brokenSite = callSites(stripComments(BROKEN))[0];
ok('the scan would catch a dropped error', !/\berror\b/.test(brokenSite.binding),
   brokenSite.binding.trim());
ok('the scan would catch === false', /\ballowed\s*===\s*false/.test(brokenSite.decision));
ok('the scan would catch a missing literal true',
   !/!==\s*true/.test(brokenSite.decision) && !/===\s*true/.test(brokenSite.decision));

const fixedSite = callSites(stripComments(FIXED))[0];
ok('the fixed shape satisfies all three',
   /\berror\b/.test(fixedSite.binding)
   && !/\ballowed\s*===\s*false/.test(fixedSite.decision)
   && /!==\s*true/.test(fixedSite.decision));

// And a comment quoting the broken form must NOT trip it, or the two files
// that explain this bug in prose would fail forever.
const COMMENTED = `
  /* The old shape was: if (allowed === false) ... with the error dropped. */
  const { data: allowed, error: e } = await admin.rpc("company_allowed", { cid: x });
  if (e || allowed !== true) return json({ error: "no." }, 404);
`;
const commentedSite = callSites(stripComments(COMMENTED))[0];
ok('a comment quoting the bug does not trip the scan',
   !/===\s*false/.test(commentedSite.text), commentedSite.text.trim());

console.log(`\n  ${pass} passed, ${fail} failed  (${total} gates examined)\n`);
process.exit(fail ? 1 : 0);
