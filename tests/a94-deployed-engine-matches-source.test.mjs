// a94: THE DEPLOYED PRICING FUNCTION MUST CARRY THE ENGINE THE SOURCE DOES.
//
// The parity gate compares the two SOURCE engines -- Kotlin and TypeScript --
// and proves they agree on 85 fixtures. It says nothing about what is actually
// RUNNING, and on 5 Oct 2026 that gap was open and live:
//
//   phone, shipped in 1.602 ............ engine 2026.10.9
//   supabase/functions/_shared/pricing .. engine 2026.10.9  (parity green)
//   price-job, as DEPLOYED .............. engine 2026.10.8  (deployed 2 Oct)
//
// Two days of the office pricing a job by the old rules -- two gate posts, and
// the TALLER side owning a shared corner post -- while the phone used the new
// ones. The whole point of carrying two engines is that they agree, and the
// gate that enforces it could not see the deployment.
//
// Sections 1-3 are SOURCE-ONLY: they cannot reach Supabase. They pin the
// things that make the divergence detectable -- that price-job is the only
// function bundling the engine, and that the version constant exists in both
// engines and matches. Whoever bumps it then knows exactly one function needs
// deploying, and the comment below says so.
//
// THAT WAS NOT ENOUGH, and 3 Dec 2026 proved it. On 24 Nov a fix for NEGATIVE
// post counts on joined zero-length runs landed in both engines, parity went
// green, and production never got it: the redeploy trigger is a bump of
// ENGINE_VERSION, and the fix did not bump it. Nine days of the office
// pricing with negative posts, found only because a revert happened to touch
// the same lines.
//
// Be precise about WHY, because the obvious reading is wrong: a gate could
// have caught it. scripts/check-deployed-engine.mjs asks whether price-job
// was deployed after the engine last changed, and on 25 Nov the honest answer
// was STALE. It never ran. It is wired into scripts/publish-release.mjs only,
// and no APK was published in those nine days. A correct check on a rarely
// taken path is close to no check: CI runs on every push, and CI had nothing
// that looked at the deployment at all. Sections 1-3 were green throughout,
// and correctly so -- none of them looked.
//
// Section 4 closes it. The looking is done by scripts/verify-deployed-engine.mjs,
// which downloads the LIVE price-job and byte-diffs it; CI cannot run that --
// the repo has no Supabase token, only HTTP trigger secrets -- so the verifier
// records what it saw in supabase/deployed-engine.json and section 4 holds the
// line here: change an engine file without re-verifying, and this goes red and
// names the file. A gate that could only SKIP in CI would be no gate at all.
//
// WHAT SECTION 4 STILL CANNOT SEE, stated plainly so nobody reads it as more
// than it is: it compares the RECORD against the SOURCE. If someone deploys a
// different tree over production out of band -- another checkout, another
// machine, the AI Studio integration -- the record and the source still agree
// and this stays green while production is wrong. Only running the verifier
// looks at production. Run it before you believe a pricing fix is live.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
// One definition of "which files ship" and "what is this file's hash",
// shared with the verifier. Two copies would drift, and a drifting
// fingerprint is a gate that agrees with itself while being wrong.
import { ENTRY, RECORD, abs, normHash, fileHash, importClosure }
  from "../scripts/engine-fingerprint.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

const kt = read("app/src/main/java/com/fenceestimator/app/estimate/EstimateEngine.kt");
const ts = read("supabase/functions/_shared/pricing/index.ts");

const ktVer = (kt.match(/PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/) || [])[1];
const tsVer = (ts.match(/PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/) || [])[1];

console.log("\n1. BOTH ENGINES DECLARE A VERSION, AND IT IS THE SAME ONE");
ok("1a", "the Kotlin engine declares a version", !!ktVer, String(ktVer));
ok("1b", "the TypeScript engine declares a version", !!tsVer, String(tsVer));
ok("1c", "and they are identical -- a mismatch here is the office quoting a different number from the phone",
  !!ktVer && ktVer === tsVer, `kotlin ${ktVer} vs typescript ${tsVer}`);

console.log("\n2. EXACTLY ONE EDGE FUNCTION BUNDLES THE ENGINE");
// If this ever becomes two, bumping the version means deploying both, and
// forgetting the second reopens exactly the gap this file is named for.
{
  const dir = join(ROOT, "supabase/functions");
  const fns = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
    .filter((e) => {
      try { return read(`supabase/functions/${e.name}/index.ts`).includes("_shared/pricing"); }
      catch { return false; }
    })
    .map((e) => e.name).sort();
  ok("2a", "price-job is the one that bundles it",
    JSON.stringify(fns) === JSON.stringify(["price-job"]),
    `bundling the engine: ${JSON.stringify(fns)}`);
  ok("2b", "CANARY: the scan really looked -- it found at least one function at all", fns.length >= 1);
}

console.log("\n3. THE DEPLOY STEP IS WRITTEN DOWN WHERE THE VERSION LIVES");
// A version constant with no note about deploying is how two days of
// divergence happened without anyone noticing.
ok("3a", "the TypeScript engine says price-job must be redeployed when the version moves",
  /redeploy|deploy/i.test(ts.slice(0, 4000)) && /price-job/.test(ts.slice(0, 4000)),
  "no deploy note near the top of _shared/pricing/index.ts");

console.log("\n4. THE DEPLOYED ENGINE WAS ACTUALLY LOOKED AT, AND IT WAS THIS ONE");
// supabase/deployed-engine.json is written ONLY by a verifier run that
// downloaded the live function and found it identical to the tree. Checking
// its hashes against the source here is what makes it more than a claim:
// the only way to turn this green after editing an engine file is to deploy
// and re-verify. Hand-editing the record would be forgery, not an oversight.
{
  const recPath = abs(ROOT, RECORD);
  const haveRec = existsSync(recPath);
  ok("4a", `${RECORD} exists, so someone has looked at the live function`, haveRec,
    "run: node scripts/verify-deployed-engine.mjs --record");

  let rec = null;
  if (haveRec) { try { rec = JSON.parse(readFileSync(recPath, "utf8")); } catch (e) { rec = null; } }
  ok("4b", "the record parses and names the project it looked at",
    !!rec && typeof rec.files === "object" && /^[a-z]{20}$/.test(String(rec.project_ref)),
    rec ? `project_ref ${rec.project_ref}` : "unparseable");

  const closure = importClosure(ROOT, ENTRY);
  ok("4c", "CANARY: the closure really resolved the engine, not an empty set",
    closure.length >= 10 && closure.includes("supabase/functions/_shared/pricing/joins.ts"),
    `${closure.length} files: ${closure.length < 3 ? JSON.stringify(closure) : "ok"}`);

  const recorded = rec ? Object.keys(rec.files).sort() : [];
  // Both directions. A file added to the bundle must be verified before it
  // ships; a file dropped from the bundle must leave the record, or the
  // record is pinning something that is no longer deployed.
  const missing = closure.filter((f) => !recorded.includes(f));
  const extra = recorded.filter((f) => !closure.includes(f));
  ok("4d", "the record covers exactly the files the bundle ships, both ways",
    rec && missing.length === 0 && extra.length === 0,
    `not verified: ${JSON.stringify(missing)}; no longer shipped: ${JSON.stringify(extra)}`);

  // THE ONE THAT CATCHES THE 24 NOV BUG.
  const moved = [];
  if (rec) for (const rel of closure) {
    if (!recorded.includes(rel)) continue;
    let now;
    try { now = fileHash(ROOT, rel); } catch { now = "unreadable"; }
    if (now !== rec.files[rel]) moved.push(`${rel} (deployed ${rec.files[rel]}, now ${now})`);
  }
  ok("4e", "every shipped engine file still matches what was verified live",
    rec && moved.length === 0,
    moved.length
      ? `${moved.length} changed since the live check: ${moved.join("; ")}. ` +
        `Deploy price-job, then: node scripts/verify-deployed-engine.mjs --record`
      : rec ? `all ${closure.length} match, verified ${rec.observed_utc}` : "no record");

  // Without these two, 4e is a comparison that cannot tell anything apart and
  // would pass on an empty record just as happily.
  ok("4f", "CANARY: the hash really distinguishes content",
    normHash(Buffer.from("const a = 0;\n")) !== normHash(Buffer.from("const a = 1;\n")));
  ok("4g", "CANARY: and deliberately does NOT distinguish line endings",
    normHash(Buffer.from("a\r\nb\r\n")) === normHash(Buffer.from("a\nb\n")),
    "CRLF vs LF must not read as drift: autocrlf makes this differ per machine");

  // The release gate runs the verifier, which is the one moment the live
  // function is actually looked at. A mistyped path there fails as a WARNING
  // ("could not byte-diff") -- the loudest possible way to ship the bug this
  // whole file is about, because the warning looks like a network blip. So
  // check the path it invokes resolves to a file that exists.
  const pub = readFileSync(abs(ROOT, "scripts/publish-release.mjs"), "utf8");
  const invoked = [...pub.matchAll(/"scripts",\s*"([^"]+\.mjs)"/g)].map((m) => m[1]);
  ok("4h", "the release gate invokes the live-engine verifier",
    invoked.includes("verify-deployed-engine.mjs"),
    `publish-release.mjs runs: ${JSON.stringify(invoked)}`);
  const broken = invoked.filter((f) => !existsSync(abs(ROOT, `scripts/${f}`)));
  ok("4i", "and every script the release gate invokes actually exists",
    broken.length === 0,
    `missing: ${JSON.stringify(broken)} -- a bad path warns instead of refusing`);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
