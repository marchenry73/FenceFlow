// Run exactly the test gates .github/workflows/pages.yml runs before a deploy,
// in the order it runs them, and nothing else.
//
// scripts/run-website-tests.mjs runs every tests/*.test.mjs, and some of those
// talk to a live database -- fine for a full pass, wrong for a quick local
// "would the deploy go green?" check that must stay offline. This reads the
// gate list straight out of pages.yml, so a gate added there is picked up here
// with no second list to keep in step.
//
//   node scripts/run-pages-gates.mjs
//
// Exit code is the number of gates that failed (capped at 255).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const yml = readFileSync(resolve(ROOT, ".github/workflows/pages.yml"), "utf8");

const seen = new Set();
const gates = [];
for (const m of yml.matchAll(/^\s*run:\s*node\s+((?:--test\s+)?tests\/\S+)\s*$/gm)) {
  if (seen.has(m[1])) continue;
  seen.add(m[1]);
  gates.push(m[1].split(/\s+/));
}
if (gates.length === 0) {
  console.error("No `run: node tests/...` gates found in pages.yml -- the pattern has drifted.");
  process.exit(1);
}

let failed = 0;
for (const args of gates) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", timeout: 300_000 });
  const ms = Date.now() - t0;
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${args.join(" ")}  (${ms} ms)`);
  if (!ok) {
    failed++;
    const out = `${r.stdout || ""}${r.stderr || ""}`.trim().split("\n").slice(-20).join("\n");
    console.log(out.replace(/^/gm, "      "));
  }
}
console.log(`\n${gates.length - failed}/${gates.length} pages.yml gates green`);
process.exit(Math.min(failed, 255));
