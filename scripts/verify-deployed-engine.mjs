#!/usr/bin/env node
// VERIFY THAT THE DEPLOYED PRICING ENGINE IS THE ONE IN THIS TREE.
//
// On 24 Nov 2026 a joined zero-length run was putting a NEGATIVE post count on
// a quote. The fix landed in both engines (bc0f684) and the parity gate went
// green. Production never received it: the redeploy trigger is a bump of
// ENGINE_VERSION, the fix did not bump it, and nothing checked. Nine days
// later the live price-job was still computing negative posts, and the only
// reason anyone found out was that a revert happened to touch the same lines.
//
// a94 could not see any of that -- it reads source and asks source-level
// questions. This script is the part that goes and LOOKS:
//
//   supabase functions download  ->  throwaway workdir  ->  byte-diff vs source
//
// and then writes what it saw to supabase/deployed-engine.json, so that a94
// (which runs in CI, where there is no Supabase token) can hold the line: if
// an engine file changes and nobody re-verifies, a94 goes red and names it.
//
//   node scripts/verify-deployed-engine.mjs            # look, report, do not write
//   node scripts/verify-deployed-engine.mjs --record   # look, report, write the record
//
// Exit codes are distinct on purpose, because "I could not reach it" must
// never be mistaken for "it matches":
//   0  MATCH        every bundled file is byte-identical to this tree
//   1  DRIFT        at least one file differs -- the live engine is not this one
//   3  UNREACHABLE  no credentials, no network, or the CLI failed
//
// TWO DELIBERATE CHOICES, so nobody "fixes" them back:
//
// 1. Comparison is on NEWLINE-NORMALIZED bytes. This repo is checked out with
//    core.autocrlf=true, so price-job/index.ts is CRLF in the working tree and
//    the deployed copy carries those CRLFs back. A Linux checkout would be LF
//    and every file would read as DRIFT while the code was identical. Line
//    endings are reported separately, as a note, never as drift.
// 2. There is NO staleness check. A deployment can only fall behind if the
//    source moved, and that shows up as a hash mismatch in a94. A gate that
//    reddens on a date with no code change is noise, and noise gets ignored.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ROOT, ENTRY, RECORD, abs, normHash, importClosure, listTs }
  from "./engine-fingerprint.mjs";

const CLI = "supabase@2.115.0"; // pinned: `latest` has broken a publish before
const WRITE = process.argv.includes("--record");

const srcPath = (rel) => abs(ROOT, rel);

const say = (s) => console.log(s);
const die = (code, what) => { say(`\n${what}`); process.exit(code); };

// ---------------------------------------------------------------- 1. the ref
// Not a secret: it is in .github/workflows/*.yml and in the shipped app. Read
// it from a committed file rather than hardcoding it in two places.
function projectRef() {
  if (process.env.SUPABASE_PROJECT_REF) return process.env.SUPABASE_PROJECT_REF;
  for (const f of ["mail-sync", "follow-ups", "attention-sweep", "mail-scheduled"]) {
    const p = join(ROOT, ".github/workflows", `${f}.yml`);
    if (!existsSync(p)) continue;
    const m = readFileSync(p, "utf8").match(/https:\/\/([a-z]{20})\.supabase\.co/);
    if (m) return m[1];
  }
  return null;
}

// ------------------------------------------------------- 3. get the live copy
function download(ref) {
  const work = join(tmpdir(), `ff-deployed-engine-${process.pid}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, "supabase"), { recursive: true });
  // A minimal workdir, so the CLI unbundles THERE. Pointed at the real tree it
  // would overwrite the source it is supposed to be compared against.
  writeFileSync(join(work, "supabase", "config.toml"), 'project_id = "verify-only"\n');
  try {
    execFileSync("npx", ["-y", CLI, "functions", "download", "price-job",
                         "--project-ref", ref, "--use-api", "--workdir", work],
                 { stdio: "pipe", timeout: 300_000, shell: process.platform === "win32" });
  } catch (e) {
    rmSync(work, { recursive: true, force: true });
    const detail = [e.stderr, e.stdout].map((b) => (b ? b.toString() : "")).join("\n").trim();
    return { err: detail.split("\n").filter(Boolean).slice(-3).join(" | ") || String(e.message) };
  }
  return { work };
}

// --------------------------------------------------------------- 4. do it
const ref = projectRef();
if (!ref) die(3, "UNREACHABLE  no project ref -- set SUPABASE_PROJECT_REF");

say(`project ${ref}`);
say(`entry    ${ENTRY}`);

const expected = importClosure(ROOT, ENTRY);
say(`bundle   ${expected.length} files reachable by import from the entry point\n`);

const { work, err } = download(ref);
if (err) die(3, `UNREACHABLE  could not download the deployed function\n             ${err}\n` +
                `             (this is NOT a pass: the live engine was never looked at)`);

const rows = [];
let drift = 0, crlfOnly = 0;
try {
  for (const rel of expected) {
    const live = join(work, rel.split("/").join("/"));
    if (!existsSync(live)) { rows.push({ rel, state: "NOT-DEPLOYED" }); drift++; continue; }
    if (!existsSync(srcPath(rel))) { rows.push({ rel, state: "NOT-IN-TREE" }); drift++; continue; }
    const a = readFileSync(live), b = readFileSync(srcPath(rel));
    const ha = normHash(a), hb = normHash(b);
    if (ha !== hb) { rows.push({ rel, state: "DRIFT", live: ha, tree: hb }); drift++; continue; }
    const eol = a.equals(b) ? "" : " (line endings differ only)";
    if (eol) crlfOnly++;
    rows.push({ rel, state: "match", tree: hb, eol });
  }
  // A .ts file the deployment carries that the import closure did not predict
  // means the bundle is not what this tree says it is -- so say so rather than
  // quietly comparing only the files we expected to find.
  const want = new Set(expected);
  for (const rel of listTs(join(work, "supabase", "functions"), "supabase/functions"))
    if (!want.has(rel)) { rows.push({ rel, state: "UNEXPECTED" }); drift++; }
} finally {
  rmSync(work, { recursive: true, force: true });
}

for (const r of rows) {
  if (r.state === "match") say(`  match         ${r.rel.padEnd(52)} ${r.tree}${r.eol}`);
  else if (r.state === "DRIFT") say(`  DRIFT         ${r.rel.padEnd(52)} live ${r.live}  tree ${r.tree}`);
  else say(`  ${r.state.padEnd(13)} ${r.rel}`);
}

say("");
if (crlfOnly) say(`${crlfOnly} file(s) matched on content with different line endings -- not drift.`);

if (drift) die(1, `DRIFT  ${drift} of ${expected.length} bundled file(s) differ.\n` +
                  `       The live price-job is NOT the engine in this tree. Deploy it:\n` +
                  `         npx -y ${CLI} functions deploy price-job --project-ref ${ref} --no-verify-jwt\n` +
                  `       (--no-verify-jwt matches [functions.price-job] in supabase/config.toml)`);

if (WRITE) {
  const record = {
    comment: "Written by scripts/verify-deployed-engine.mjs after it byte-diffed the " +
             "LIVE price-job against this tree. a94 checks these hashes against the " +
             "source, so editing an engine file without re-verifying turns CI red. " +
             "Hashes are sha256-16 of newline-normalized UTF-8. Do not hand-edit.",
    project_ref: ref,
    entry: ENTRY,
    observed_utc: new Date().toISOString().slice(0, 19) + "Z",
    files: Object.fromEntries(rows.map((r) => [r.rel, r.tree])),
  };
  writeFileSync(join(ROOT, RECORD), JSON.stringify(record, null, 2) + "\n");
  say(`MATCH  all ${expected.length} bundled files are byte-identical to this tree.`);
  say(`       recorded in ${RECORD}`);
} else {
  say(`MATCH  all ${expected.length} bundled files are byte-identical to this tree.`);
  say(`       (pass --record to write ${RECORD})`);
}
process.exit(0);
