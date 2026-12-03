// HOW THE PRICING ENGINE IS FINGERPRINTED -- one definition, two callers.
//
// scripts/verify-deployed-engine.mjs downloads the LIVE price-job and compares
// it against this tree. tests/a94-deployed-engine-matches-source.test.mjs runs
// in CI, where there is no Supabase token, and checks the record the verifier
// wrote against the source.
//
// Both need the same two answers -- which files the bundle holds, and the hash
// of one of them. They live here because two copies drift, and a drifting
// fingerprint is a gate that agrees with itself while being wrong.
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, posix } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = "supabase/functions/price-job/index.ts";
export const RECORD = "supabase/deployed-engine.json";

export const abs = (base, rel) => join(base, ...rel.split("/"));

// Newline-normalized, because this repo is checked out with core.autocrlf=true:
// price-job/index.ts is CRLF in a Windows working tree and LF in a Linux one,
// and the deployed copy carries back whichever was deployed. Comparing raw
// bytes would call an identical engine "drift" on half the machines in use.
export const normHash = (buf) =>
  createHash("sha256").update(buf.toString("utf8").replace(/\r\n/g, "\n"), "utf8")
    .digest("hex").slice(0, 16);

export const fileHash = (base, rel) => normHash(readFileSync(abs(base, rel)));

// Which files the deployed bundle holds, resolved by following relative imports
// from the entry point. A hand-kept list would go stale silently; this cannot.
export function importClosure(base = ROOT, entry = ENTRY) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    let text;
    try { text = readFileSync(abs(base, rel), "utf8"); } catch { continue; }
    // Comments out first: a path mentioned in prose would widen the closure and
    // read as a file the deployment is missing -- a false DRIFT.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "")
                     .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    const dir = posix.dirname(rel);
    // Three forms reach a file, and the bundler follows all three:
    //   import x from "./a.ts" / export { y } from "./b.ts"   the `from` kind
    //   import "./c.ts"                                       side effect only
    //   await import("./d.ts")                                dynamic
    // Matching only the first kind is how a bundled file goes uncompared --
    // which is exactly what this resolver did until it was canaried.
    for (const re of [/\bfrom\s*["'](\.[^"']+)["']/g,
                      /\bimport\s*\(?\s*["'](\.[^"']+)["']/g])
      for (const m of code.matchAll(re))
        queue.push(posix.normalize(posix.join(dir, m[1])));
  }
  return [...seen].sort();
}

// Every .ts file under a downloaded tree, as repo-relative paths.
export function listTs(dir, pre) {
  const out = [];
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const rel = `${pre}/${e.name}`;
    if (e.isDirectory()) out.push(...listTs(join(dir, e.name), rel));
    else if (e.name.endsWith(".ts")) out.push(rel);
  }
  return out;
}
