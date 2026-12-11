// Run every tests/*.test.mjs, with a per-test timeout and a line for anything
// that fails or drags.
//
// Why this exists: there are 191 of these files and, until 5 Oct 2026, about a
// dozen ran anywhere automatically -- the Pages workflow runs a handful, and
// the publish gate does not run tests/*.test.mjs at all. So they could be red
// for weeks with nobody looking, and three of them were sitting on real bugs:
//
//   * the Jobs tab's "Blocked" view read a column the page never selected, so
//     it had never matched a single job;
//   * can_see_pay() asks for SEE_MONEY rather than SEE_PAY;
//   * three files pinned the database version and went red when a legitimate
//     migration landed, one of them claiming "a phone at 49 would throw on
//     open" about a migration list that was perfectly correct.
//
// The first plain shell loop over these hung without printing anything for an
// hour and a half, which is why this has a timeout per test and prints as it
// goes: a hang that looks like "still working" is the thing to avoid.
//
//   node scripts/run-website-tests.mjs
//
// Full per-test timings land in the report file named at the end. Exit code is
// the number of files that failed or timed out, capped at 255.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 180_000 until 24 Nov 2026, when four live tests -- a165 (the cancellation
// figure a customer is told), a167 (the customer-facing email mirror), a173 and
// a174 -- all hit it and reported TIMEOUT.
//
// None of them was broken. Each shells out to the Supabase CLI once per query,
// and `npx --no-install supabase@2.115.0` cost 18-71 s per invocation that day
// against 5-9 s for the cached binary (measured interleaved). tests/
// _supabase-cli.mjs now calls the binary and a165 finishes in 110 s -- but 110 s
// of a 180 s budget is no margin at all once the network wanders, and the
// failure mode is the bad kind: a TIMEOUT proves nothing while looking like a
// result, so the guarantee goes unchecked with nothing red to show for it.
//
// 300 s is therefore the budget for a suite whose slow members are honest. A
// genuinely hung test now takes 5 minutes to say so, which is the right trade:
// waiting longer for the truth beats a fast answer that is merely absent.
const PER_TEST_MS = Number(process.env.TEST_TIMEOUT_MS || 300_000);
const SLOW_MS = 10_000;

// This runner is the deliberate full pass, live tests included, so it gives
// them the opt-in that tests/_live-only.mjs asks for. Children inherit it.
// Without it every live test would refuse (exit 2) and report as FAIL here.
process.env.FENCE_LIVE_TESTS = "1";

/* THE MUTATION HARNESSES ARE NOT *.test.mjs, AND THEY ARE DEPLOY GATES.
 *
 * tests/a84-mutate.mjs, a86-mutate.mjs and a90-mutate.mjs break a copy of the
 * page one way at a time and require the named check to go red. They are
 * named in .github/workflows/pages.yml, so a red one BLOCKS THE DEPLOY -- but
 * they do not end in .test.mjs, so this runner never discovered them. On
 * 8 Dec 2026 that gap read as a clean local 375/375 while a86-mutate was red
 * in CI and the live site did not publish. A local run that cannot see a
 * deploy gate is a run that says "ready to ship" without having asked.
 *
 * Not a looser glob either: a new tests/*-mutate.mjs is not a gate until
 * somebody names it in pages.yml, which is the rule pages.yml states about
 * itself. So the names are READ OUT OF pages.yml rather than typed here.
 *
 * They were typed here, as three literals, and that lasted a day: a255 was
 * named in pages.yml on 8 Dec 2026 and this list did not move, because a
 * second place to remember is a place to forget. Reading the workflow makes
 * the rule enforce itself -- whatever blocks the deploy is what runs here, and
 * the two cannot drift apart. tests/a216 holds the other direction: every gate
 * the workflow names has to exist on disk.
 *
 * An unreadable or unrecognisable workflow is a FAILURE, never an empty list.
 * Zero gates would make this runner quietly stop checking the one thing it was
 * written to check, and report a clean run while doing it. */
const WORKFLOW = ".github/workflows/pages.yml";
const GATE_RUN = /^\s*run:\s*node\s+(?:--test\s+)?tests\/(\S+)/;
let GATES = [];
let gatesUnreadable = "";
try {
  GATES = [...new Set(
    readFileSync(join(ROOT, WORKFLOW), "utf8").split(/\r?\n/)
      .filter((l) => !/^\s*#/.test(l))
      .map((l) => l.match(GATE_RUN))
      .filter(Boolean)
      .map((m) => m[1]))];
  if (!GATES.length) throw new Error("no `run: node tests/...` step in it -- its shape changed");
} catch (e) {
  gatesUnreadable = e.message;
}

const present = readdirSync(join(ROOT, "tests"));
const missingGates = GATES.filter((g) => !present.includes(g));
const tests = present
  .filter((f) => f.endsWith(".test.mjs") || GATES.includes(f)).sort();

const report = [];
const failures = [];
let pass = 0, fail = 0, timeout = 0;
for (const t of tests) {
  const started = process.hrtime.bigint();
  let state = "pass";
  let why = "";
  try {
    // "pipe", not "ignore". It was "ignore", and on 25 Nov 2026 that cost
    // something real: tests/notify-job-change.test.mjs had been UNPARSEABLE
    // since commit cfabfb4 -- an import inserted inside another import's
    // brace list -- and every run of this script reported it as a bare FAIL
    // line with no reason attached. A one-word fix, invisible for weeks,
    // because the message that named it was thrown away.
    execFileSync(process.execPath, [join("tests", t)],
      { cwd: ROOT, stdio: "pipe", timeout: PER_TEST_MS });
    pass++;
  } catch (e) {
    // A killed process is a hang, not a failing assertion, and the two want
    // very different responses -- so they are counted separately.
    if (e.killed || e.signal) { state = "TIMEOUT"; timeout++; } else { state = "FAIL"; fail++; }
    why = `${e.stdout || ""}${e.stderr || ""}`.trim();
    failures.push({ file: t, state, output: why.slice(-3000) });
  }
  const ms = Number((process.hrtime.bigint() - started) / 1000000n);
  const line = `${state.padEnd(8)} ${String(ms).padStart(6)}ms  ${t}`;
  if (state !== "pass" || ms > SLOW_MS) console.log(line);
  // A SyntaxError is not a failing assertion -- it means the file never ran at
  // all -- so it is called out as it happens rather than waiting for the tail.
  if (/SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND/.test(why)) {
    const first = why.split(/\r?\n/)
      .find((l) => /SyntaxError|Cannot find module|ERR_MODULE/.test(l)) || "";
    console.log(`         ^ this file did not RUN: ${first}`);
  }
  report.push(line);
}

// The reason each failure gave, last, so it is what the log ends with.
for (const f of failures) {
  console.log("");
  console.log(`===== ${f.state}: ${f.file} =====`);
  console.log(f.output || "(no output)");
}

const out = join(tmpdir(), "website-test-report.txt");
writeFileSync(out, report.join("\n") + "\n");
/* A gate that has been renamed or deleted must not drop out of the count in
   silence -- that is how a run keeps saying 375/375 while a deploy gate is no
   longer being asked anything at all. */
if (gatesUnreadable) {
  console.log(`\nWARNING: could not work out which tests are deploy gates: ${gatesUnreadable}`);
  console.log(`  Reading ${WORKFLOW}. Until that is fixed, this run cannot tell you whether`);
  console.log("  the checks that block the deploy pass, so it counts as a failure rather than");
  console.log("  letting an empty gate list read as a clean run.");
  fail += 1;
}
if (missingGates.length) {
  console.log(`\nWARNING: ${missingGates.length} deploy gate(s) named in the workflow are not in tests/: ${missingGates.join(", ")}`);
  console.log(`  They are named in ${WORKFLOW}. Either restore them or take them out of both places.`);
  fail += missingGates.length;
}

console.log(`\npass=${pass} fail=${fail} timeout=${timeout} of ${tests.length}`);
console.log(`full timings: ${out}`);
// NOTHING here is red on purpose any more. A clean run means every file passed.
//
// This note used to say two files were red ON PURPOSE -- a32-join-posts and
// a32-join-transition, "spec tests for joining work that has not landed" --
// and told the reader that a run which did not report them red was "a
// different failure wearing the same name". Checked on 24 Nov 2026, both
// halves of that were wrong:
//
//   * a32-join-posts is fully GREEN and self-reports the opposite: "Joining
//     has landed and every guard has a live control" (16 baseline ok, 19
//     landed, 8 guards, 0 vacuous).
//   * a32-join-transition DOES NOT EXIST. `ls tests/ | grep a32` returns
//     a32-join-posts and a32-panel-choice-ignores-height, and nothing else.
//
// So anyone using this note to read a clean run was being told to expect two
// reds that cannot come -- and, worse, to distrust a green run that was
// correct. A stale instruction about how to interpret results is more harmful
// than a stale comment about code: it mistrains the reader.
//
// a4-labour used to be the third. It is GREEN now: it was red because
// can_see_pay() asked for SEE_MONEY rather than SEE_PAY, and that was fixed in
// the function (supabase_a92_can_see_pay_checks_see_pay.sql) rather than in the
// test, which is what the note here always said to do.
//
// ONE DEPENDENCY IS NOT IN THIS REPO. tests/a45-pdf-synthetic and
// a45-pdf-real-files read real PDFs with PDF.js and look for it in
// node_modules/pdfjs-dist/build, here or in the system temp directory, or
// wherever A45_PDFJS_DIR points. Without it they fail with a message saying
// exactly that -- which is a missing install, not a broken page:
//
//   cd "$TMP" && npm install pdfjs-dist@4.6.82
//
// (289 assertions between the two, so it is worth the one install.)
process.exit(Math.min(255, fail + timeout));
